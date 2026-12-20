// The emulator through adb. appium-adb finds the adb binary of the SDK (and the device's API level);
// every command then runs through `execFile` here, with a time limit and SIGKILL when it is passed:
// a frozen emulator never answers, and one command without a limit would hold the job until GitHub
// ends it. appium-adb's own calls end a late command with SIGTERM, which a wedged adb can ignore, and
// its screenshot has no limit at all. No command blocks the event loop: this process also serves the
// page to the emulator through `adb reverse`, over the same adb connection.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ADB } from 'appium-adb';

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
export const PROCESS_EVENTS = /am_(kill|proc_died|crash|anr)|Force stopping|lowmemorykiller|Killing \d+|Fatal signal|updatedPkg/;

export class Emulator {
	readonly serial: string;
	readonly #adb: string;
	#api?: number;

	private constructor(adb: string, serial: string) {
		this.#adb = adb;
		this.serial = serial;
	}

	/** The emulator ANDROID_SERIAL names, or the only one attached. */
	static async connect(serial = process.env.ANDROID_SERIAL): Promise<Emulator> {
		const adb = (await ADB.createADB({ adbExecTimeout: 90_000, suppressKillServer: true })).executable.path;
		if (serial) return new Emulator(adb, serial);
		const end = Date.now() + 120_000;
		for (;;) {
			const list = String(await run(adb, ['devices'], 30_000));
			const emulators = [...list.matchAll(/^(emulator-\d+)\s+device$/gm)].map((m) => m[1]);
			if (emulators.length === 1) return new Emulator(adb, emulators[0]);
			if (emulators.length > 1) throw Error(`Set ANDROID_SERIAL: ${emulators.length} emulators attached (${emulators.join(', ')})`);
			if (Date.now() > end) throw Error(`No emulator attached:\n${list}`);
			await delay(2000);
		}
	}

	/** `adb -s <serial> …`, killed after `timeout` ms. */
	exec(args: string[], timeout = 90_000): Promise<string> {
		return run(this.#adb, ['-s', this.serial, ...args], timeout).then(String);
	}

	/** Runs a command on the device; each argument is quoted, so it reaches the command as it is. */
	sh(args: string[], timeout = 90_000): Promise<string> {
		return this.exec(['shell', ...args.map(quote)], timeout);
	}

	/** A constant shell expression (a redirection, a pipe). Never pass data from outside into it. */
	expr(expression: string, timeout = 90_000): Promise<string> {
		return this.exec(['shell', expression], timeout);
	}

	/** `adb emu …`: the emulator console (fold, sensors). An answer starting with KO is an error. */
	async emu(...args: string[]): Promise<string> {
		const answer = await this.exec(['emu', ...args], 30_000);
		if (/^KO\b/m.test(answer)) throw Error(`adb emu ${args.join(' ')}: ${answer.trim()}`);
		return answer;
	}

	async api(): Promise<number> {
		this.#api ??= Number.parseInt((await this.sh(['getprop', 'ro.build.version.sdk'], 15_000)).trim(), 10);
		return this.#api;
	}

	async setting(namespace: 'system' | 'secure' | 'global', key: string, value: string | number) {
		await this.sh(['settings', 'put', namespace, key, String(value)]);
	}

	async getSetting(namespace: 'system' | 'secure' | 'global', key: string): Promise<string> {
		return (await this.sh(['settings', 'get', namespace, key])).trim();
	}

	/** PNG of the whole screen, as the student sees it, in the current rotation. */
	async screenshot(): Promise<Buffer> {
		const png = (await run(this.#adb, ['-s', this.serial, 'exec-out', 'screencap', '-p'], 60_000, true)) as Buffer;
		if (png.length < 24 || png.readUInt32BE(0) !== 0x89504e47) throw Error(`screencap gave no PNG (${png.length} bytes)`);
		return png;
	}

	/** The crash buffer, for the logs of a failed step. */
	async crashes(lines = 100): Promise<string> {
		return this.exec(['logcat', '-b', 'crash', '-d', '-t', String(lines)], 30_000).catch((e: Error) => 'No crash buffer: ' + e.message);
	}

	/** What Android killed or crashed, from every buffer (as android.sh kept in processes.log). */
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
				if (attempt === attempts) throw Error(`${what}: ${(error as Error).message}`, { cause: error });
				console.warn(`${what} failed (${(error as Error).message}); waiting for Android`);
				console.warn(await this.crashes());
				await this.ready();
			}
		}
	}

	/** Restarts the emulator and waits until it is usable again; port reversals are gone after it. */
	async reboot(): Promise<void> {
		await this.exec(['reboot'], 60_000).catch(() => {});
		await this.exec(['wait-for-device'], 400_000);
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
		for (const port of ports) await this.exec(['reverse', `tcp:${port}`, `tcp:${port}`], 30_000);
	}

	/** Forwards a host port to an abstract socket on the device (a DevTools socket). */
	async forward(port: number, socket: string) {
		await this.exec(['forward', `tcp:${port}`, `localabstract:${socket}`], 30_000);
	}

	async unforward(port: number) {
		await this.exec(['forward', '--remove', `tcp:${port}`], 30_000).catch(() => {});
	}

	async pidof(pkg: string): Promise<string> {
		return (await this.sh(['pidof', pkg], 15_000).catch(() => '')).trim();
	}

	/** Installs an APK, or a set of split APKs, again after a framework restart if it must. */
	async install(paths: string[]) {
		await this.retry(
			`Installing ${paths.join(', ')}`,
			async () => {
				const args = paths.length === 1 ? ['install', '--no-streaming', '-r', '-d', paths[0]] : ['install-multiple', '--no-streaming', '-r', '-d', ...paths];
				const answer = await this.exec(args, 400_000);
				if (!/\bSuccess\b/.test(answer)) throw Error(answer.trim());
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
			await this.exec(['push', file, path], 120_000);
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
			await this.sh(['input', 'text', inputText(char)]);
			await delay(pause);
		}
	}

	async keyevent(code: number) {
		await this.sh(['input', 'keyevent', String(code)]);
	}

	async tap(x: number, y: number) {
		await this.sh(['input', 'tap', String(Math.round(x)), String(Math.round(y))]);
	}

	async swipe(x1: number, y1: number, x2: number, y2: number, ms: number) {
		await this.sh(['input', 'swipe', ...[x1, y1, x2, y2].map((n) => String(Math.round(n))), String(Math.round(ms))]);
	}

	/** Whether the on-screen keyboard is up. */
	async keyboardShown(): Promise<boolean> {
		return /mInputShown=true|isInputViewShown=true/.test(await this.sh(['dumpsys', 'input_method'], 30_000));
	}
}

/** One adb command, killed with SIGKILL after `timeout` ms. */
function run(file: string, args: string[], timeout: number, binary = false): Promise<string | Buffer> {
	return new Promise((done, fail) => {
		execFile(
			file,
			args,
			{ timeout, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 * 1024, encoding: binary ? 'buffer' : 'utf8', windowsHide: true },
			(error, stdout, stderr) => {
				if (!error) return done(stdout);
				const killed = (error as NodeJS.ErrnoException & { killed?: boolean }).killed;
				const why = killed ? `no answer within ${timeout} ms (killed)` : error.message.split('\n')[0];
				fail(Error(`adb ${args.join(' ')}: ${why}${stderr ? ' ' + String(stderr).trim().slice(0, 500) : ''}`, { cause: error }));
			}
		);
	});
}
