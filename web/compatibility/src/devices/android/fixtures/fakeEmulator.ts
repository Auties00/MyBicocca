// An emulator and an Appium server for the tests, both on this side of what the device talks to: adb's
// answers as appium-adb gives them, and WebDriver over HTTP. The device's own code runs whole over them
// (launch.ts, provision.ts, device.ts, adb.ts), so a start, a teardown and a failure at any step can be
// looked at without an image to boot.
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import timers from 'node:timers/promises';
import { syncBuiltinESMExports } from 'node:module';
import type { ADB } from 'appium-adb';
import { PNG } from 'pngjs';
import type { Site } from '../../../site/contract.ts';
import { HOME_TIME_ZONE } from '../../device.ts';
import { Emulator } from '../adb.ts';
import { FILL } from '../windowDraws.ts';

/** The screen as the window check wants it after a start: full of its colour. */
function filledScreen(): Buffer {
	const png = new PNG({ width: 1080, height: 2340 });
	png.data.fill(Buffer.from(`${FILL.slice(1)}ff`, 'hex'));
	return PNG.sync.write(png);
}
let screen: Buffer | undefined;

interface Installed {
	version: string;
	running: boolean;
}

/** The device behind adb: what it has installed, and what it answers. Every command is kept in `commands`. */
export class FakeAndroid {
	readonly commands: string[] = [];
	/** Every call to adb, in order with the other fakes' where a test gives them one list (callOrder.test.ts). */
	journal?: string[];
	/** What a test wants a shell command answered with, before anything below. */
	answer?: (line: string) => string | undefined;
	/** What a forwarded DevTools socket answers, by path; nothing listens where it is not given. */
	devtools?: (path: string) => unknown;
	/** Whether the on-screen keyboard is up. */
	keyboardUp = false;
	readonly packages = new Map<string, Installed>();
	/** System UI's process at each look, the last one from then on. */
	systemUi = ['1234'];
	/** The WebView `dumpsys webviewupdate` names in use. */
	webview = '';
	/** What `adb install` answers. */
	installAnswer = 'Success\n';
	/** Commands that fail, by a pattern of their words. */
	readonly failing: RegExp[] = [];
	readonly #settings = new Map<string, string>([['global device_provisioned', '1']]);
	readonly #overlays = new Map<string, boolean>([
		['com.android.internal.systemui.navbar.threebutton', true],
		['com.android.internal.systemui.navbar.gestural', false]
	]);
	readonly api: number;
	/** What a screenshot shows; full of the window check's colour until a test says otherwise. */
	picture: () => Buffer = () => Buffer.from((screen ??= filledScreen()));
	/** What a key does beyond being kept, by its code. */
	readonly keys = new Map<string, () => void>();

	constructor(api: number) {
		this.api = api;
	}

	/** As the suite connects to it. */
	emulator(): Emulator {
		const adb = {
			executable: { path: 'no-adb-in-the-tests' },
			getApiLevel: async () => this.api,
			waitForEmulatorReady: async () => {},
			waitForDevice: async () => {},
			shell: async (command: string | string[]) => this.#shell(typeof command === 'string' ? command.split(' ') : command),
			adbExec: async (args: string[]) => this.#adb(args),
			setSetting: async (namespace: string, key: string, value: string | number) => void (this.#say(`settings put ${namespace} ${key} ${value}`), this.#settings.set(`${namespace} ${key}`, String(value))),
			getSetting: async (namespace: string, key: string) => (this.#say(`settings get ${namespace} ${key}`), this.#settings.get(`${namespace} ${key}`) ?? 'null'),
			execEmuConsoleCommand: async (args: string[]) => (this.#say(`emu ${args.join(' ')}`), 'OK'),
			keyevent: async (code: number) => this.#shell(['input', 'keyevent', String(code)]),
			inputText: async (text: string) => this.#say(`input text ${text}`),
			isSoftKeyboardPresent: async () => (this.#say('keyboard?'), { isKeyboardShown: this.keyboardUp, canCloseKeyboard: this.keyboardUp }),
			reversePort: async (port: number) => this.#say(`reverse ${port}`),
			forwardAbstractPort: async (port: number, socket: string) => {
				this.#say(`forward ${port} ${socket}`);
				this.commands.push(`forward ${port} ${socket}`);
				if (!this.devtools) return;
				// What is asked there is answered once, and the port is free again.
				const server = createServer((request, response) => {
					this.#say(`devtools ${request.url}`);
					response.writeHead(200, { connection: 'close' }).end(JSON.stringify(this.devtools!(request.url!)));
					server.close();
				});
				await new Promise<void>((done) => server.listen(port, '127.0.0.1', done));
			},
			removePortForward: async (port: number) => void (this.#say(`forward --remove ${port}`), this.commands.push(`forward --remove ${port}`)),
			push: async (_from: string, to: string) => void this.commands.push(`push ${to}`)
		};
		// Its own picture goes through a program (adb), not through `adb` here.
		return Object.assign(new Emulator(adb as unknown as ADB, 'emulator-5554'), { screenshot: async () => (this.#say('screenshot'), this.picture()) });
	}

	/** How often a command the pattern names was run. */
	ran(pattern: RegExp): number {
		return this.commands.filter((command) => pattern.test(command)).length;
	}

	#say(line: string) {
		this.journal?.push(`adb      ${line}`);
	}

	#keep(args: string[]): string {
		const line = args.join(' ');
		this.#say(line);
		this.commands.push(line);
		if (this.failing.some((pattern) => pattern.test(line))) throw Error(`Command '${line}' exited with code 1`);
		return line;
	}

	#adb(args: string[]): string {
		this.#keep(args);
		return args[0]!.startsWith('install') ? this.installAnswer : '';
	}

	#shell(args: string[]): string {
		const line = this.#keep(args);
		const given = this.answer?.(line);
		if (given !== undefined) return given;
		const [program, ...rest] = args;
		if (line.startsWith('input keyevent')) this.keys.get(rest[1]!)?.();
		if (program === 'getprop')
			return `${{ 'sys.boot_completed': '1', 'persist.sys.locale': 'it-IT', 'persist.sys.timezone': HOME_TIME_ZONE, 'ro.product.cpu.abilist': 'x86_64,x86' }[rest[0]!] ?? ''}\n`;
		if (program === 'pidof') {
			if (rest[0] === 'com.android.systemui') return this.systemUi.length > 1 ? this.systemUi.shift()! : this.systemUi[0]!;
			if (rest[0] === 'system_server') return '512';
			return this.packages.get(rest[0]!)?.running ? '4321' : '';
		}
		if (line === 'wm size') return 'Physical size: 1080x2340\n';
		if (line === 'cat /proc/loadavg') return '0.50 0.40 0.30 1/900 4321\n';
		if (line.startsWith('cmd overlay list')) return `android\n${[...this.#overlays].map(([name, on]) => `[${on ? 'x' : ' '}] ${name}`).join('\n')}\n`;
		if (line === 'dumpsys display')
			return 'Logical Displays: size=1\n  Display 0:\n    mDisplayId=0\n    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0", real 1080 x 2340, rotation 0, state ON}\n    mOverrideDisplayInfo=null\n';
		if (line === 'dumpsys webviewupdate') return `Current WebView package (name, version): (com.google.android.webview, ${this.webview})\n`;
		if (line.startsWith('pm path')) return rest[1] === 'android' || this.packages.has(rest[1]!) ? `package:/data/app/${rest[1]}/base.apk\n` : '';
		if (line.startsWith('dumpsys package')) return `    versionName=${this.packages.get(rest[1]!)?.version ?? ''}\n`;
		if (line.startsWith('am force-stop')) this.#run(rest[1]!, false);
		// The last package named is the browser's: in `-n package/activity`, or after `-p`.
		if (line.startsWith('am start') && !line.includes('category.HOME')) this.#run([...this.packages.keys()].find((pkg) => line.includes(`${pkg}/`) || line.endsWith(`-p ${pkg}`)), true);
		return '';
	}

	#run(pkg: string | undefined, running: boolean) {
		const found = pkg && this.packages.get(pkg);
		if (found) found.running = running;
	}
}

/** What the page answers its functions with, by name (window.__ci): a value, or what gives one at each call. */
type Page = Record<string, unknown>;

/** Appium's server, with one browser's web context: every request kept as `METHOD /path`, the session left out. */
export class FakeAppium {
	readonly requests: string[] = [];
	/** Every request with its body, as `FakeAndroid.journal`. */
	journal?: string[];
	/** What a test wants a request answered with, before anything below: by `METHOD /path` and its body. */
	answer?: (request: string, body: string) => unknown;
	/** The sessions started and not yet ended. */
	readonly open = new Set<string>();
	/** The accessibility trees `getPageSource` gives, one after another, the last one from then on. */
	sources = ['<hierarchy rotation="0"></hierarchy>'];
	/** Requests refused, by a pattern of `METHOD /path body`. */
	readonly failing: RegExp[] = [];
	contexts = ['NATIVE_APP', 'CHROMIUM'];
	agent = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36';
	page: Page = { asksDesktop: false };
	box = { x: 0, y: 0, width: 0, height: 0 };
	/** The document the page is on: when it began, and its address. */
	document = '1000 http://127.0.0.1:4002/__ci/blank';
	/** Called as a session starts, before the suite hears of it. */
	onSession?: () => void;
	readonly #server: Server;
	#started = 0;

	constructor() {
		this.#server = createServer((request, response) => {
			let body = '';
			request.on('data', (chunk) => (body += chunk));
			request.on('end', () => {
				const [status, value] = this.#answer(request.method!, request.url!, body);
				// A page's answer may be a promise: the command is under way until then.
				void Promise.resolve(value).then((answer) => response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ value: answer })));
			});
		});
	}

	/** Listens on the port the suite looks for Appium on (`APPIUM_PORT`, read as drivers.ts loads), else on any. */
	async listen(port = 0): Promise<number> {
		await new Promise<void>((done, fail) => this.#server.once('error', fail).listen(port, '127.0.0.1', done));
		return (this.#server.address() as AddressInfo).port;
	}

	async close(): Promise<void> {
		this.#server.closeAllConnections();
		await new Promise((done) => this.#server.close(done));
	}

	#answer(method: string, url: string, body: string): [status: number, value: unknown] {
		if (url === '/status') return [200, { ready: true }];
		const path = url.replace(/^\/session\/[^/]+/, '') || '/';
		const request = `${method} ${url === '/session' ? url : path}`;
		this.requests.push(request);
		this.journal?.push(`session  ${request} ${body}`);
		if (this.failing.some((pattern) => pattern.test(`${method} ${url === '/session' ? url : path} ${body}`)))
			return [500, { error: 'unknown error', message: 'refused by the test', stacktrace: '' }];
		if (url === '/session') {
			const sessionId = `session-${++this.#started}`;
			this.open.add(sessionId);
			this.onSession?.();
			return [200, { sessionId, capabilities: { platformName: 'Android', 'appium:automationName': 'UiAutomator2' } }];
		}
		if (method === 'DELETE' && path === '/') {
			this.open.delete(url.split('/')[2]!);
			return [200, null];
		}
		const given = this.answer?.(request, body);
		if (given !== undefined) return [200, given];
		if (path === '/contexts') return [200, this.contexts];
		if (path === '/source') return [200, this.sources.length > 1 ? this.sources.shift() : this.sources[0]];
		if (path === '/element') return [200, { 'element-6066-11e4-a52e-4f735466cecf': 'element-1' }];
		if (path === '/window') return [200, 'tab-1'];
		if (path === '/window/handles') return [200, ['tab-1']];
		if (path === '/execute/sync') return [200, this.#script(JSON.parse(body) as { script: string; args: unknown[] })];
		return [200, null];
	}

	#script({ script, args }: { script: string; args: unknown[] }): unknown {
		if (script.includes('performance.timeOrigin')) return `${this.document} ready`;
		if (script.includes('navigator.userAgent')) return this.agent;
		// Appium's own, in its web context: where the marked control is on the screen.
		if (script === 'mobile: viewportElementRect') return this.box;
		const answer = script.includes('__ci') ? this.page[args[0] as string] : null;
		if (typeof answer === 'function') return (answer as () => unknown)() ?? null;
		if (answer !== undefined) return answer;
		return null;
	}
}

/** The site as far as a start needs it. */
export function fakeSite(more: Partial<Site> = {}): Site {
	return { prod: 4001, demo: 4002, url: (_build: string, route: string) => `http://127.0.0.1:4002/${route}`, ...more } as unknown as Site;
}

/**
 * Every pause of the device's own (`node:timers/promises`) cut to a hundredth, so that a start's four looks 3 s apart
 * take a tenth of a second; its deadlines, on the clock, stay as long as they are. Returns what puts them back.
 */
export function shortPauses(): () => void {
	const real = timers.setTimeout;
	timers.setTimeout = ((ms?: number, value?: unknown, options?: object) => real((ms ?? 0) / 100, value, options)) as typeof real;
	syncBuiltinESMExports();
	return () => {
		timers.setTimeout = real;
		syncBuiltinESMExports();
	};
}
