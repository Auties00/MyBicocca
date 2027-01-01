// The emulator through appium-adb 18: readiness, ports, typing and keys, and shell
// commands use its methods, each with its own time limit and, around it, a hard limit here (a
// frozen emulator never answers, and one command without a limit would hold the job until GitHub
// ends it). Hand-written, where appium-adb has no equivalent that fits:
// - the screenshot: appium-adb's `takeScreenshot` has no time limit, so `exec-out screencap` runs
//   here with one, killed with SIGKILL;
// - `adb reboot`: appium-adb's `reboot` restarts the framework as root, which Play Store images refuse;
// - readiness beyond boot (SystemUI stable across checks, a provisioned device), after appium-adb's
//   `waitForEmulatorReady`;
// - taps and swipes, which are `input` shell commands through appium-adb's `shell` (on Android 9
//   the emulator's console instead, see `#ownTouches`);
// - the rotation, from `dumpsys display`: appium-adb's `getScreenOrientation` reads `dumpsys input`,
//   wrong or empty from API 30 on (see `rotation`);
// - installs: appium-adb's install methods cannot pass `--no-streaming` (see `installArgs`);
// - processes.log, which filters `logcat -b all` (through appium-adb's `adbExec`).
// No command blocks the event loop: this process also serves the page to the emulator through
// `adb reverse`, over the same adb connection.
import { execFile } from 'node:child_process';
import { mkdtempDisposable, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { ADB } from 'appium-adb';
import { untilSeen } from '../../core/wait.ts';
import { freePort } from '../../net.ts';
import { within } from '../../time.ts';
import { messageOf } from '../../errors.ts';
import { unfitOff } from './markers.ts';
import { displayShape, overrideSize, physicalSize, touchAt } from './screen.ts';
import { defaultPhysicalDisplay, displayRotation, severalDisplays } from './ui.ts';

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
 * - `-r -d`: replace, also with an older build than the image's own copy (pins may be older);
 * - `-g`, with `grant`: every runtime permission the APK asks for, granted at install, as appium-adb's
 *   installOrUpgrade does with grantPermissions.
 */
export function installArgs(paths: string[], grant = false): string[] {
	if (!paths.length) throw Error('Nothing to install');
	return [paths.length === 1 ? 'install' : 'install-multiple', '--no-streaming', '-r', '-d', ...(grant ? ['-g'] : []), ...paths];
}

export class Emulator {
	readonly serial: string;
	/** appium-adb's client for this emulator. */
	readonly adb: ADB;
	#api?: number;
	/** Set once `screencap` said it found several displays (a foldable's inner and outer ones). */
	#severalDisplays = false;

	/** `connect` finds the emulator; the tests give an adb of their own. */
	constructor(adb: ADB, serial: string) {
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
	 * appium-adb's `takeScreenshot` has no time limit. A foldable has two physical displays: given no
	 * display, `screencap` writes a warning ahead of the image and captures the first one it finds,
	 * which need not be the one shown (the outer one, off while unfolded). Once it has said so, every
	 * screenshot names the physical display behind the default display, read again each time since
	 * folding moves the default display to the other one.
	 *
	 * Android 9 gives the panel's pixels where `wm size` overrides the display, and every other
	 * coordinate (taps, windows) counts the display's: its picture is brought back to those. Later
	 * releases give the display's pixels themselves.
	 */
	async screenshot(): Promise<Buffer> {
		const png = await this.#capture();
		if ((await this.api()) > 28) return png;
		const [wm, rotation] = await Promise.all([this.sh(['wm', 'size'], 15_000), this.rotation()]);
		const size = overrideSize(wm);
		if (!size) return png;
		return unfitOff(png, displayShape(size, rotation));
	}

	async #capture(again = false): Promise<Buffer> {
		const display = this.#severalDisplays ? await this.#shownDisplay() : undefined;
		const out = await this.bytes(['screencap', '-p', ...(display ? ['-d', display] : [])], 60_000);
		if (isPng(out)) {
			if (isWhole(out)) return out;
			// adb ended well with the picture's end missing (android-30-tablet-chrome-1, CI run 52878852159: one of
			// some thousand): what was on the screen is not known, so it is taken once more, and said.
			const cut = `screencap gave a picture cut short, ${out.length} bytes of it`;
			if (again) throw Error(`${cut}, twice`);
			console.log(`::warning title=Picture cut short::${this.serial}: ${cut}: taken again`);
			return this.#capture(true);
		}
		if (!display && severalDisplays(out)) {
			this.#severalDisplays = true;
			return this.#capture(again);
		}
		const text = out.subarray(0, 300).toString('latin1').replace(/[^\x20-\x7e\n]/g, '.').trim();
		throw Error(`screencap${display ? ` -d ${display}` : ''} gave no PNG (${out.length} bytes)${text ? `: ${text}` : ''}`);
	}

	/** What a command on the device writes, byte for byte: `adb exec-out`, past appium-adb, which gives text alone. Killed with SIGKILL after `timeout` ms. */
	bytes(command: readonly string[], timeout: number): Promise<Buffer> {
		return execOut(this.adb.executable.path, this.serial, command, timeout);
	}

	/** The physical display the default display is on now (`dumpsys display`), for `screencap -d`. */
	async #shownDisplay(): Promise<string> {
		const id = defaultPhysicalDisplay(await this.sh(['dumpsys', 'display'], 30_000));
		if (!id) throw Error('`dumpsys display` names no physical display behind the default display, so screencap cannot pick one');
		return id;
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
		await untilSeen(async () => (await this.alive()) || undefined, {
			limit: 400_000,
			every: 2000,
			late: async () => Error('The emulator did not boot again.\n' + (await this.crashes()))
		});
		await this.ready();
	}

	/** Whether adb still reaches a booted emulator. */
	async alive(): Promise<boolean> {
		return (await this.sh(['getprop', 'sys.boot_completed'], 15_000).catch(() => '')).trim() === '1';
	}

	/** Makes the host's port reachable from the device at the same number (the site, the probe). */
	async reverse(port: number) {
		await bounded(`reverse ${port}`, 30_000, () => this.adb.reversePort(port, port));
	}

	/** Forwards a free port here to an abstract socket on the device (a DevTools socket), for as long as it is held. */
	async forward(socket: string): Promise<{ readonly port: number } & AsyncDisposable> {
		const port = await freePort();
		await bounded(`forward ${port}`, 30_000, () => this.adb.forwardAbstractPort(port, socket));
		return {
			port,
			[Symbol.asyncDispose]: () => bounded(`forward --remove ${port}`, 30_000, () => this.adb.removePortForward(port)).then(() => {}, () => {})
		};
	}

	/** What a DevTools socket answers on an HTTP path (`/json/version`, `/json/list`), forwarded for the one call. */
	async devtools(socket: string, path: string): Promise<unknown> {
		await using forwarded = await this.forward(socket);
		return await (await fetch(`http://127.0.0.1:${forwarded.port}${path}`, { signal: AbortSignal.timeout(10_000) })).json();
	}

	async pidof(pkg: string): Promise<string> {
		return (await this.sh(['pidof', pkg], 15_000).catch(() => '')).trim();
	}

	/**
	 * Installs an APK, or a set of split APKs, again after a framework restart if it must. Android's
	 * refusal (`Failure [INSTALL_FAILED_…]`) is not tried again, and its error carries adb's answer:
	 * appium-adb puts that on the error's `stdout`, not in its message, where a caller looking for the
	 * reason (provision.ts trying a WebView signed with the other key) did not find it.
	 */
	async install(paths: string[], options: { grant?: boolean } = {}) {
		const what = `Installing ${paths.join(', ')}`;
		let refused: string | undefined;
		await this.retry(
			what,
			async () => {
				const answer = await this.exec(installArgs(paths, options.grant), 400_000).catch((error: unknown) => {
					const output = commandOutput(error);
					if (!REFUSED.test(output)) throw error;
					return output;
				});
				if (REFUSED.test(answer)) refused = answer.trim();
				else if (!/\bSuccess\b/.test(answer)) throw Error(answer.trim());
			},
			3
		);
		if (refused) throw Error(`${what}: ${refused}`);
	}

	/** Writes a text file on the device (pushed from a temporary file, so no quoting is involved). */
	async write(path: string, text: string) {
		await using dir = await mkdtempDisposable(join(tmpdir(), 'mybicocca-'));
		const file = join(dir.path, 'file');
		await writeFile(file, text);
		await bounded(`push ${path}`, 120_000, () => this.adb.push(file, path, { timeout: 120_000 }));
		await this.sh(['chmod', '644', path]);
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

	/** A short tap at a point of the display. */
	async tap(x: number, y: number) {
		if (await this.#ownTouches()) {
			const at = await this.#onPanel();
			await this.#touch([...DOWN, ...at({ x, y }), REPORT, ...UP]);
		} else await this.sh(['input', 'tap', String(Math.round(x)), String(Math.round(y))]);
	}

	/** Swipes made since the browser last started (the device sets it to 0 there: firstSwipe.ts). */
	swipes = 0;

	/** A swipe between two points of the display, taking `ms`. */
	async swipe(x1: number, y1: number, x2: number, y2: number, ms: number) {
		this.swipes++;
		if (!(await this.#ownTouches())) {
			await this.sh(['input', 'swipe', ...[x1, y1, x2, y2].map((n) => String(Math.round(n))), String(Math.round(ms))]);
			return;
		}
		const at = await this.#onPanel();
		const start = Date.now();
		// The finger goes down and starts moving in one command: one command can take longer than a
		// long press, and a finger that stayed put until the next one opened the menu of the image or
		// link under it (the dish's photo in landscape on the API 28 emulator, its swipe sent as down,
		// one move 450 ms on, up).
		const lead = 0.1;
		await this.#touch([...DOWN, ...at({ x: x1, y: y1 }), REPORT, ...at({ x: x1 + (x2 - x1) * lead, y: y1 + (y2 - y1) * lead }), REPORT]);
		try {
			// Each command takes some tens of milliseconds: the finger is where the time gone by puts it.
			for (let part = 0; part < 1; ) {
				part = Math.min(1, (Date.now() - start) / ms);
				await this.#touch([...at({ x: x1 + (x2 - x1) * part, y: y1 + (y2 - y1) * part }), REPORT]);
			}
		} finally {
			await this.#touch(UP);
		}
	}

	/**
	 * Whether touches go in through the emulator's console, as the touch screen's own events. `input
	 * tap` and `input swipe` wait after each event until the app has dealt with it: on Android 9's
	 * image, twice as slow as the others, Firefox took longer over the finger going down than a long
	 * press lasts. Taps then pressed nothing, and swipes opened the menu of the link they started on, or
	 * left the page with a finger down that swallowed the next tap. The touch screen waits for nobody.
	 */
	async #ownTouches(): Promise<boolean> {
		return (await this.api()) <= 28;
	}

	/** Gives a point of the display as the touch screen's events, for the display as it is turned now. */
	async #onPanel(): Promise<(at: { x: number; y: number }) => string[]> {
		const [size, rotation] = await Promise.all([this.sh(['wm', 'size'], 15_000), this.rotation()]);
		const [panel, shown] = [physicalSize(size), overrideSize(size)];
		return (at) => {
			const { x, y } = touchAt(at, rotation, panel, shown);
			return [`EV_ABS:ABS_MT_POSITION_X:${x}`, `EV_ABS:ABS_MT_POSITION_Y:${y}`];
		};
	}

	/** Sends touch events to the console. Not through `emu`: appium-adb escapes their colons, which the console refuses. */
	async #touch(events: readonly string[]) {
		const answer = await this.exec(['emu', 'event', 'send', ...events], 30_000);
		if (/^KO\b/m.test(answer)) throw Error(`The emulator refused a touch: ${answer.trim()}`);
	}

	/** Whether the on-screen keyboard is up. */
	async keyboardShown(): Promise<boolean> {
		return (await bounded('Keyboard state', 30_000, () => this.adb.isSoftKeyboardPresent())).isKeyboardShown;
	}
}

/** The touch screen's events (Linux multi-touch, protocol B): a finger down, a report, the finger up. */
const REPORT = 'EV_SYN:0:0';
const DOWN = ['EV_ABS:ABS_MT_SLOT:0', 'EV_ABS:ABS_MT_TRACKING_ID:1', 'EV_ABS:ABS_MT_PRESSURE:1024'];
const UP = ['EV_ABS:ABS_MT_TRACKING_ID:-1', REPORT];

/** adb's answer when Android refuses an install. */
const REFUSED = /INSTALL_[A-Z_]*FAILED|Failure \[/;

/**
 * What a failed command printed: the `stdout` and `stderr` appium-adb (teen_process) puts on its
 * error and the errors it wraps, else the message.
 */
export function commandOutput(error: unknown): string {
	const parts: string[] = [];
	let at: unknown = error;
	for (let depth = 0; at && typeof at === 'object' && depth < 5; depth++, at = (at as { cause?: unknown }).cause)
		for (const key of ['stdout', 'stderr'] as const) {
			const text = (at as Record<string, unknown>)[key];
			if (typeof text === 'string' && text.trim() && !parts.includes(text.trim())) parts.push(text.trim());
		}
	return parts.length ? parts.join('\n') : messageOf(error);
}

/** Whether the bytes start with PNG's signature. */
const isPng = (data: Buffer) => data.length >= 24 && data.readUInt32BE(0) === 0x89504e47 && data.readUInt32BE(4) === 0x0d0a1a0a;

/** PNG's last chunk: empty, `IEND`, its checksum. */
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex');

/** Whether a PNG holds its last chunk. One cut short ends anywhere, and its reader says only "read requests waitng on finished stream". */
export const isWhole = (png: Buffer) => png.subarray(-64).includes(PNG_END);

function execOut(adb: string, serial: string, command: readonly string[], timeout: number): Promise<Buffer> {
	return new Promise((done, fail) => {
		execFile(
			adb,
			['-s', serial, 'exec-out', ...command],
			{ timeout, killSignal: 'SIGKILL', maxBuffer: 128 * 1024 * 1024, encoding: 'buffer', windowsHide: true },
			(error, stdout, stderr) => {
				if (!error) return done(stdout);
				const killed = (error as NodeJS.ErrnoException & { killed?: boolean }).killed;
				fail(Error(`${command[0]}: ${killed ? `no answer within ${timeout} ms (killed)` : error.message.split('\n')[0]} ${String(stderr).trim().slice(0, 300)}`, { cause: error }));
			}
		);
	});
}
