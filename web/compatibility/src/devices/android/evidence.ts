// What the Android device keeps and reads of a failure: the screen, the logs, what its DevTools sockets say, what lay
// around a control no press could reach. None of it ever fails a step itself.
import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { Device, DeviceInfo } from '../device.ts';
import type { Emulator } from './adb.ts';
import { devtoolsSockets, targetsText } from './capabilities.ts';
import { APPIUM_LOG } from './drivers.ts';
import type { AndroidSetup, Common, Notes } from './parts.ts';
import { pageView, shownNames, type UiNode } from './ui.ts';
import { firstLine, messageOf } from '../../errors.ts';

/** What it asks of the device. */
interface EvidenceNeeds {
	/** Whether a UiAutomator2 session is there to read the screen with. */
	session(): boolean;
	pkg(): string;
	running(): Promise<boolean>;
	native<T>(work: (session: WebdriverIO.Browser) => Promise<T>): Promise<T>;
	tree(): Promise<UiNode[]>;
	windows(): Promise<string[]>;
	measureBars(): Promise<{ top: number; bottom: number }>;
	call: Device['call'];
}

/** The evidence of one device, its files numbered through its life. */
export class Evidence {
	readonly #setup: AndroidSetup;
	readonly #e: Emulator;
	readonly info: DeviceInfo;
	readonly #notes: Notes;
	readonly #d: EvidenceNeeds;
	#deaths = 0;
	/** Sessions that did not start, for their logs' file names. */
	#sessionFailures = 0;
	/** system_server's process as last read (`#systemRestarted`). */
	systemServer?: string;
	/** Screens kept so far (`#keepScreen`), numbering their files; and how many of each label. */
	#kept = 0;
	#keptOf = new Map<string, number>();

	constructor(common: Common, device: EvidenceNeeds) {
		this.#setup = common.setup;
		this.#e = common.e;
		this.info = common.info;
		this.#notes = common.notes;
		this.#d = device;
	}

	/**
	 * Which image and which emulator ran, as one line for the start's notes: the image's build fingerprint
	 * and the emulator's version (`emulator -version` from ANDROID_HOME). sdkmanager installs the newest
	 * image revision each run, and API 37.0's changed between 23 and 25 December with nothing in the
	 * reports to say so. A part that cannot be read says so; never throws.
	 */
	async readImage(): Promise<string> {
		const fingerprint = (await this.#e.sh(['getprop', 'ro.build.fingerprint']).catch(() => '')).trim() || 'unread';
		const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
		const emulator = sdk
			? await promisify(execFile)(join(sdk, 'emulator', process.platform === 'win32' ? 'emulator.exe' : 'emulator'), ['-version'], { timeout: 30_000 }).then(
					({ stdout }) => /Android emulator version (\S+ \(build_id \d+\))/.exec(stdout)?.[1] ?? 'unread',
					() => 'unread'
				)
			: 'unread (no ANDROID_HOME)';
		return `The image: ${fingerprint}; the emulator: ${emulator}`;
	}

	/**
	 * For the error of a browser that did not start: whether it runs, its first crash (a Java
	 * exception's or a native signal's line), what the screen shows, and the screen, crash.log and
	 * processes.log kept in the results (`#keepScreen`, `#saveLogs`).
	 */
	async startEvidence(): Promise<string> {
		const running = await this.#d.running().catch(() => false);
		const crashes = await this.#e.crashes(400).catch(() => '');
		const lines = crashes.split('\n').filter((line) => /FATAL EXCEPTION|Fatal signal|>>> \S+ <<<|Abort message|Process: /.test(line));
		// The browser's own first (its package in the line), else whichever app's came first.
		const crash = lines.find((line) => line.includes(this.#d.pkg())) ?? lines[0];
		const names = this.#d.session() ? shownNames(await this.#d.tree().catch(() => [] as UiNode[])) : [];
		const kept = await this.keepScreen('start').catch(() => '');
		await this.saveLogs('start').catch(() => '');
		return (
			`; ${running ? 'it runs' : 'it is not running'}${crash ? `; it crashed: ${crash.trim().slice(0, 200)}` : ''}` +
			`${this.#d.session() ? `; it shows: ${names.length ? names.join(' | ') : 'nothing'}` : ''}${kept}`
		);
	}

	/**
	 * Keeps the screen in the configuration's results, for a failure the names on screen do not
	 * explain: its accessibility tree as Appium dumps it (every window's, with ids, classes and what
	 * each says of itself, such as whether it scrolls), as `<label>-<n>-screen.xml`, and a screenshot,
	 * as `<label>-<n>-screen.png`. The first five of a label only: a failure that repeats on every
	 * scenario (no page view, 212 times in a configuration) is told by its first. What to add to the
	 * error: where they are, or nothing.
	 */
	async keepScreen(label: string): Promise<string> {
		const results = this.#setup.results;
		const count = (this.#keptOf.get(label) ?? 0) + 1;
		if (!results || count > 5) return '';
		this.#keptOf.set(label, count);
		const name = `${label}-${++this.#kept}-screen`;
		const [xml, png] = [
			await this.#d.native((s) => s.getPageSource()).catch(() => ''),
			await this.#e.screenshot().catch(() => undefined)
		];
		if (!xml && !png) return '';
		await mkdir(results, { recursive: true });
		if (xml) await writeFile(join(results, `${name}.xml`), xml);
		if (png) await writeFile(join(results, `${name}.png`), png);
		return `; the screen is kept as ${[xml && `${name}.xml`, png && `${name}.png`].filter(Boolean).join(' and ')}`;
	}

	/**
	 * For chromedriver failing on a socket, read the moment it gave up: the engine the socket names
	 * (`/json/version`) and the targets it lists (`/json/list`; chromedriver attaches only to a
	 * `page`), both kept whole in the results as `devtools-<n>.json`, and told in short.
	 */
	async socketEvidence(socket: string): Promise<string> {
		const read = (path: string) => this.#e.devtools(socket, path).catch((error: unknown) => ({ error: firstLine(error) }));
		const version = (await read('/json/version')) as Record<string, unknown>;
		const list = await read('/json/list');
		let kept = '';
		const results = this.#setup.results;
		if (results) {
			const name = `devtools-${++this.#kept}.json`;
			await mkdir(results, { recursive: true });
			await writeFile(join(results, name), JSON.stringify({ socket, version, list }, null, 2));
			kept = `, kept as ${name}`;
		}
		const engine = [version.Browser, version['User-Agent']].filter((v) => typeof v === 'string').join('; ');
		return `; @${socket} names ${engine || JSON.stringify(version)} and lists ${targetsText(list)}${kept}`;
	}

	/**
	 * The DevTools sockets on the device and what each answers on `/json/list` (forwarded here), for
	 * the error of a browser Appium offers no web context for: Appium drops a socket whose list is
	 * empty or does not answer (`ensureWebviewsHavePages`), and lists only `<name>_devtools_remote`.
	 */
	async devtoolsReport(): Promise<string> {
		const sockets = devtoolsSockets(await this.#e.expr('cat /proc/net/unix').catch(() => ''));
		if (!sockets.length) return '; no DevTools socket is listening on the device';
		const seen: string[] = [];
		for (const socket of sockets) {
			try {
				const list = (await this.#e.devtools(socket, '/json/list')) as unknown[];
				seen.push(`@${socket}: ${list.length} targets`);
			} catch (error) {
				seen.push(`@${socket}: ${firstLine(error)}`);
			}
		}
		return `; DevTools sockets on the device: ${seen.join(', ')}`;
	}

	/**
	 * What a session that did not start leaves to read: the Appium server's log (its last 400 lines, which
	 * hold the session's attempt) and the device's log since the attempt began, kept as
	 * session-<n>-appium.log and session-<n>-logcat.log in the results. Returned: the files' names, for the
	 * failure's message (CI run 51774613083: "Appium Settings app is not running after 30000ms", and
	 * nothing more to go by). Never throws.
	 */
	async keepSessionLogs(since: string): Promise<string> {
		const results = this.#setup.results;
		if (!results) return '';
		const n = ++this.#sessionFailures;
		const appium = await readFile(APPIUM_LOG, 'utf8').then(
			(log) => log.split('\n').slice(-400).join('\n'),
			(error: unknown) => `Appium's log unread: ${messageOf(error)}`
		);
		// Since the attempt began: a refusal at the start of Appium's 30 s wait is the cause, its end only the
		// failure, and a fresh emulator logs too much in between for a count of lines to reach back.
		const logcat = await this.#e
			.exec(['logcat', '-d', '-v', 'time', ...(since ? ['-T', since] : ['-t', '10000'])], 60_000)
			.catch((error: unknown) => `logcat unread: ${messageOf(error)}`);
		try {
			await mkdir(results, { recursive: true });
			await writeFile(join(results, `session-${n}-appium.log`), appium);
			await writeFile(join(results, `session-${n}-logcat.log`), logcat);
			return ` (kept: session-${n}-appium.log, session-${n}-logcat.log)`;
		} catch (error) {
			return ` (its logs not kept: ${messageOf(error)})`;
		}
	}

	/**
	 * Whether Android's whole system started again since the last look (system_server's process changed),
	 * never silent: said in the job's log and as a note of the scenario that follows (resetNotes). API
	 * 37.0's images did so every 20 s with gesture navigation, and every scenario then failed as a lost
	 * browser (provision.ts, THREE_BUTTONS_ONLY_API). Read as the device starts and before each scenario;
	 * never throws.
	 */
	async systemRestarted(): Promise<void> {
		const now = (await this.#e.sh(['pidof', 'system_server']).catch(() => '')).trim();
		if (!now) return;
		if (this.systemServer && now !== this.systemServer) {
			const line = `Android's system started again before this scenario (system_server ${this.systemServer} became ${now})`;
			console.log(`::warning title=System restarted::${this.info.browser} on ${this.info.system}: ${line}`);
			this.#notes.resetNotes.push(line);
		}
		this.systemServer = now;
	}

	/** crash.log and processes.log (what Android killed and why), kept for every failure. */
	async saveLogs(label: string): Promise<string> {
		const e = this.#setup.emulator;
		const [crashes, processes] = [await e.crashes(400), await e.processes()];
		const n = ++this.#deaths;
		if (this.#setup.results) {
			await mkdir(this.#setup.results, { recursive: true });
			await writeFile(join(this.#setup.results, `${label}-${n}-crash.log`), crashes);
			await writeFile(join(this.#setup.results, `${label}-${n}-processes.log`), processes);
			// The driver's own last words: chromedriver's log goes to Appium's.
			const appium = await readFile(APPIUM_LOG, 'utf8').catch((error: unknown) => `Appium's log unread: ${messageOf(error)}`);
			await writeFile(join(this.#setup.results, `${label}-${n}-appium.log`), appium.split('\n').slice(-400).join('\n'));
		} else
			console.log(
				`::warning title=Logs lost::No results folder for ${label}-${n}-crash.log and processes.log: pass \`results\` to launch (or set MYBICOCCA_RESULTS)\n${crashes.slice(-4000)}\n${processes.slice(-4000)}`
			);
		return processes.split('\n').slice(-20).join('\n') || crashes.split('\n').slice(-20).join('\n');
	}

	/**
	 * What lay around a control no press could reach, for the failure's message, so that one run tells a
	 * hiding keyboard, a bar, another window or a layer apart: the on-screen keyboard, the browser's bars
	 * and the page's view on the screen (screen pixels), the windows besides the page, the visual
	 * viewport (CSS pixels) and the page's open layer. Each part that cannot be read says so; it never
	 * fails the step itself.
	 */
	async around(): Promise<string> {
		const read = async <T>(what: () => Promise<T>, text: (value: T) => string) =>
			what().then(text, (error: unknown) => `unread (${firstLine(error)})`);
		const parts = [
			`keyboard ${await read(() => this.#e.keyboardShown(), (up) => (up ? 'up' : 'down'))}`,
			`bars ${await read(() => this.#d.measureBars(), (b) => `top ${b.top}, bottom ${b.bottom}`)}`,
			`page view ${await read(
				async () => pageView(await this.#d.tree(), this.#d.pkg()),
				(v) => (v ? `${v.left},${v.top} to ${v.right},${v.bottom}` : 'none')
			)}`,
			`windows ${await read(() => this.#d.windows(), (w) => w.join(', ') || 'none')}`,
			`visual ${await read(
				() => this.#d.call('viewport', [], { again: true }),
				(v) => `${Math.round(v.visual.width)}x${Math.round(v.visual.height)} at ${Math.round(v.visual.offsetLeft)},${Math.round(v.visual.offsetTop)} scale ${v.visual.scale.toFixed(2)}, scrolled ${Math.round(v.scrollY)}`
			)}`,
			`layer ${await read(
				async () => [await this.#d.call('layer', [], { again: true }), await this.#d.call('depth', [], { again: true })] as const,
				([kind, depth]) => `${kind ?? 'none'} (depth ${depth})`
			)}`
		];
		return ` [${parts.join('; ')}]`;
	}
}
