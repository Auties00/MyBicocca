// The emulator through appium-adb 18: readiness, ports, typing and keys, and shell
// commands use its methods, each with its own time limit and, around it, a hard limit here (a
// frozen emulator never answers, and one command without a limit would hold the job until GitHub
// ends it). Hand-written, where appium-adb has no equivalent that fits:
// - the screenshot: appium-adb's `takeScreenshot` has no time limit, so `exec-out screencap` runs
//   here with one, killed with SIGKILL;
// - `adb reboot`: appium-adb's `reboot` restarts the framework as root, which Play Store images refuse;
// - readiness beyond boot (SystemUI stable across checks, a provisioned device), after appium-adb's
//   `waitForEmulatorReady`;
// - taps and swipes, which are `input` shell commands through appium-adb's `shell`;
// - the rotation, from `dumpsys display`: appium-adb's `getScreenOrientation` reads `dumpsys input`,
//   wrong or empty from API 30 on (see `rotation`);
// - installs: appium-adb's install methods cannot pass `--no-streaming` (see `installArgs`);
// - processes.log, which filters `logcat -b all` (through appium-adb's `adbExec`).
// No command blocks the event loop: this process also serves the page to the emulator through
// `adb reverse`, over the same adb connection.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ADB } from 'appium-adb';
import { within } from '../../time.ts';
import { messageOf } from '../../errors.ts';
import { displayRotation } from './ui.ts';

/** Gives up on an appium-adb call a little after its own limit, should that limit not hold. */
const bounded = <T>(what: string, ms: number, work: () => Promise<T>) => within(work, ms + 10_000, what);

/** Quotes one argument for the device's shell, which re-reads what `adb shell` passes it. */
export function quote(arg: string): string {
	return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** Text for `input text`: a space is `%s`; only printable ASCII goes through it. */
export function inputText(text: string): string {
	if (!/^[\x20-\x7e]*$/.test(text)) throw Error(`input text takes printable ASCII only: ${JSON.stringify(text)}`);
	return text.replace(/ /g, '%s');
}

/** The processes logcat names when Android kills one, for processes.log. */
const PROCESS_EVENTS = /am_(kill|proc_died|crash|anr)|Force stopping|lowmemorykiller|Killing \d+|Fatal signal|updatedPkg/;

/**
 * The arguments of `adb install` (one APK) or `install-multiple` (split APKs). appium-adb's install
 * methods take neither flag, so this is a plain adb command (through appium-adb's `adbExec`, with our
 * time limit):
 * - `--no-streaming`: recent images lack the space to stage a streamed APK of this size;
 * - `-r -d`: replace, also with an older build than the image's own copy (pins may be older).
 */
export function installArgs(paths: string[]): string[] {
	if (!paths.length) throw Error('Nothing to install');
	return [paths.length === 1 ? 'install' : 'install-multiple', '--no-streaming', '-r', '-d', ...paths];
}

export class Emulator {
	readonly serial: string;
	/** appium-adb's client for this emulator. */
	readonly adb: ADB;
	#api?: number;

	private constructor(adb: ADB, serial: string) {
		this.adb = adb;
		this.serial = serial;
	}

	/** The emulator ANDROID_SERIAL names, or the only one attached. */
	static async connect(serial = process.env.ANDROID_SERIAL): Promise<Emulator> {
		const adb = await bounded('Starting adb', 120_000, () => ADB.createADB({ adbExecTimeout: 90_000, suppressKillServer: true }));
		let id = serial;
		if (!id) {
			const devices = await bounded('Listing devices', 120_000, () => adb.getDevicesWithRetry(120_000));
			const emulators = devices.filter((d) => d.udid.startsWith('emulator-') && d.state === 'device');
			if (emulators.length !== 1)
				throw Error(`Set ANDROID_SERIAL: ${emulators.length} emulators attached (${devices.map((d) => d.udid).join(', ')})`);
			id = emulators[0].udid;
		}
		adb.setDeviceId(id);
		return new Emulator(adb, id);
	}

	/** `adb -s <serial> …` through appium-adb. */
	exec(args: string[], timeout = 90_000): Promise<string> {
		return bounded(`adb ${args.join(' ')}`, timeout, () => this.adb.adbExec(args, { timeout }));
	}

	/** Runs a command on the device; appium-adb quotes each argument, so it reaches the command as it is. */
	sh(args: string[], timeout = 90_000): Promise<string> {
		return bounded(`adb shell ${args.join(' ')}`, timeout, () => this.adb.shell(args, { timeout }));
	}

	/** A constant shell expression (a redirection, a pipe). Never pass data from outside into it. */
	expr(expression: string, timeout = 90_000): Promise<string> {
		return bounded(`adb shell ${expression}`, timeout, () => this.adb.shell(expression, { timeout, quoteArgs: false }));
	}

	/** The emulator console (fold, sensors), through appium-adb. An answer starting with KO is an error. */
	async emu(...args: string[]): Promise<string> {
		const answer = await bounded(`emu ${args.join(' ')}`, 30_000, () => this.adb.execEmuConsoleCommand(args, { execTimeout: 30_000 }));
		if (/^KO\b/m.test(answer)) throw Error(`emu ${args.join(' ')}: ${answer.trim()}`);
		return answer;
	}

	async api(): Promise<number> {
		this.#api ??= await bounded('API level', 30_000, () => this.adb.getApiLevel());
		return this.#api;
	}

	async setting(namespace: 'system' | 'secure' | 'global', key: string, value: string | number) {
		await bounded(`settings put ${key}`, 30_000, () => this.adb.setSetting(namespace, key, value));
	}

	async getSetting(namespace: 'system' | 'secure' | 'global', key: string): Promise<string> {
		return (await bounded(`settings get ${key}`, 30_000, () => this.adb.getSetting(namespace, key))).trim();
	}

	/**
	 * PNG of the whole screen, as the student sees it, in the current rotation. Hand-written:
	 * appium-adb's `takeScreenshot` has no time limit.
	 */
	async screenshot(): Promise<Buffer> {
		const png = await screencap(this.adb.executable.path, this.serial, 60_000);
		if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) throw Error(`screencap gave no PNG (${png.length} bytes)`);
		return png;
	}

	/**
	 * The default display's rotation (0–3, quarter turns from the natural orientation), from
	 * `dumpsys display` (ui.ts `displayRotation`). Hand-written: appium-adb's `getScreenOrientation`
	 * reads the first `SurfaceOrientation` of `dumpsys input`, which Android 13 no longer writes and
	 * which on the API 30–32 emulators belongs to another touch device than the screen's.
	 */
	async rotation(): Promise<number> {
		const rotation = displayRotation(await this.sh(['dumpsys', 'display'], 30_000));
		if (rotation === null) throw Error('The screen orientation cannot be read: `dumpsys display` shows no rotation for display 0');
		return rotation;
	}
	/** The crash buffer, for the logs of a failed step. */
	async crashes(lines = 100): Promise<string> {
		return this.exec(['logcat', '-b', 'crash', '-d', '-t', String(lines)], 30_000).catch((e: Error) => 'No crash buffer: ' + e.message);
	}

	/** What Android killed or crashed, from every buffer (what processes.log keeps). */
	async processes(lines = 200): Promise<string> {
		const all = await this.exec(['logcat', '-b', 'all', '-d'], 60_000).catch((e: Error) => 'No log: ' + e.message);
		return all
			.split('\n')
			.filter((line) => PROCESS_EVENTS.test(line))
			.slice(-lines)
			.join('\n');
	}

	/** Empties every log buffer, so a failure's logs hold only what came after. */
	async clearLogs() {
		await this.exec(['logcat', '-b', 'all', '-c'], 30_000).catch(() => {});
	}

	/**
	 * Waits until Android is usable, not only booted: `sys.boot_completed` stays set while
	 * system_server restarts, and SystemUI can crash while the navigation bar changes, which leaves a
	 * browser started meanwhile black. Ready means four checks in a row, 3 s apart, with the same
	 * SystemUI process, a package manager, a window manager and a provisioned device.
	 */
	async ready(timeout = 300_000): Promise<void> {
		const end = Date.now() + timeout;
		await bounded('Waiting for the emulator', timeout, () => this.adb.waitForEmulatorReady(timeout));
		let consecutive = 0,
			last = '';
		while (Date.now() < end) {
			const ui = await this.pidof('com.android.systemui');
			if (ui !== last) {
				consecutive = 0;
				last = ui;
			}
			const ok =
				ui !== '' &&
				(await this.alive()) &&
				(await this.sh(['pm', 'path', 'android'], 15_000).catch(() => '')).includes('package:') &&
				(await this.sh(['wm', 'size'], 15_000).catch(() => '')).includes('Physical size:') &&
				(await this.getSetting('global', 'device_provisioned').catch(() => '')) === '1';
			consecutive = ok ? consecutive + 1 : 0;
			if (consecutive === 4) return;
			await delay(3000);
		}
		throw Error('Android did not become ready.\n' + (await this.crashes()));
	}

	/** Runs an idempotent step again after Android restarted its framework under it. */
	async retry<T>(what: string, step: () => Promise<T>, attempts = 4): Promise<T> {
		for (let attempt = 1; ; attempt++) {
			try {
				return await step();
			} catch (error) {
				if (attempt === attempts) throw Error(`${what}: ${messageOf(error)}`, { cause: error });
				console.warn(`${what} failed (${messageOf(error)}); waiting for Android`);
				console.warn(await this.crashes());
				await this.ready();
			}
		}
	}

	/** Restarts the emulator and waits until it is usable again; port reversals are gone after it. */
	async reboot(): Promise<void> {
		await this.exec(['reboot'], 60_000).catch(() => {});
		await bounded('Waiting for the device', 400_000, () => this.adb.waitForDevice(400));
		const end = Date.now() + 400_000;
		while (!(await this.alive())) {
			if (Date.now() > end) throw Error('The emulator did not boot again.\n' + (await this.crashes()));
			await delay(2000);
		}
		await this.ready();
	}

	/** Whether adb still reaches a booted emulator. */
	async alive(): Promise<boolean> {
		return (await this.sh(['getprop', 'sys.boot_completed'], 15_000).catch(() => '')).trim() === '1';
	}

	/** Makes the host's ports reachable from the device at the same numbers (the site, the probe). */
	async reverse(ports: number[]) {
		for (const port of ports) await bounded(`reverse ${port}`, 30_000, () => this.adb.reversePort(port, port));
	}

	/** Forwards a host port to an abstract socket on the device (a DevTools socket). */
	async forward(port: number, socket: string) {
		await bounded(`forward ${port}`, 30_000, () => this.adb.forwardAbstractPort(port, socket));
	}

	async unforward(port: number) {
		await bounded(`forward --remove ${port}`, 30_000, () => this.adb.removePortForward(port)).catch(() => {});
	}

	async pidof(pkg: string): Promise<string> {
		return (await this.sh(['pidof', pkg], 15_000).catch(() => '')).trim();
	}

	/** Installs an APK, or a set of split APKs, again after a framework restart if it must. */
	async install(paths: string[]) {
		await this.retry(
			`Installing ${paths.join(', ')}`,
			async () => {
				const answer = await this.exec(installArgs(paths), 400_000);
				if (!/\bSuccess\b/.test(answer) || /INSTALL_[A-Z_]*FAILED|Failure \[/.test(answer)) throw Error(answer.trim());
			},
			3
		);
	}

	/** Writes a text file on the device (pushed from a temporary file, so no quoting is involved). */
	async write(path: string, text: string) {
		const dir = await mkdtemp(join(tmpdir(), 'mybicocca-'));
		try {
			const file = join(dir, 'file');
			await writeFile(file, text);
			await bounded(`push ${path}`, 120_000, () => this.adb.push(file, path, { timeout: 120_000 }));
			await this.sh(['chmod', '644', path]);
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	/**
	 * Types printable ASCII with the device's own input, a character at a time: typed at once, a
	 * slow emulator puts letters in the wrong order.
	 */
	async type(text: string, pause = 60) {
		for (const char of text) {
			inputText(char);
			await bounded('input text', 30_000, () => this.adb.inputText(char));
			await delay(pause);
		}
	}

	async keyevent(code: number) {
		await bounded(`keyevent ${code}`, 30_000, () => this.adb.keyevent(code));
	}

	async tap(x: number, y: number) {
		await this.sh(['input', 'tap', String(Math.round(x)), String(Math.round(y))]);
	}

	async swipe(x1: number, y1: number, x2: number, y2: number, ms: number) {
		await this.sh(['input', 'swipe', ...[x1, y1, x2, y2].map((n) => String(Math.round(n))), String(Math.round(ms))]);
	}

	/** Whether the on-screen keyboard is up. */
	async keyboardShown(): Promise<boolean> {
		return (await bounded('Keyboard state', 30_000, () => this.adb.isSoftKeyboardPresent())).isKeyboardShown;
	}
}

/** `adb exec-out screencap -p`, killed with SIGKILL after `timeout` ms. */
function screencap(adb: string, serial: string, timeout: number): Promise<Buffer> {
	return new Promise((done, fail) => {
		execFile(
			adb,
			['-s', serial, 'exec-out', 'screencap', '-p'],
			{ timeout, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 * 1024, encoding: 'buffer', windowsHide: true },
			(error, stdout, stderr) => {
				if (!error) return done(stdout);
				const killed = (error as NodeJS.ErrnoException & { killed?: boolean }).killed;
				fail(Error(`screencap: ${killed ? `no answer within ${timeout} ms (killed)` : error.message.split('\n')[0]} ${String(stderr).trim().slice(0, 300)}`, { cause: error }));
			}
		);
	});
}
