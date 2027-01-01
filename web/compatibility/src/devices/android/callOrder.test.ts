// What the device asks of adb, of its session and of the page, in order, and what it says meanwhile, for everything a
// scenario may do with it: kept in fixtures/calls, so that code moved from one file to another is seen to do the same.
// After a change that is meant to ask otherwise: WRITE_CALLS=1 node --test src/devices/android/callOrder.test.ts, and
// look at the difference.
import './fixtures/standInAppium.ts';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, before, beforeEach, test, type TestContext } from 'node:test';
import { PNG } from 'pngjs';
import { CheckedTarget, type Screen } from '../../config/schema.ts';
import { MARKERS } from '../../page/contract.ts';
import type { Site } from '../../site/contract.ts';
import { HOME_TIME_ZONE, type Device } from '../device.ts';
import type { AndroidTarget } from './browsers.ts';
import { FakeAndroid, FakeAppium, fakeSite, shortPauses } from './fixtures/fakeEmulator.ts';
import { stopMarkers } from './markers.ts';
import { turn } from './posture.ts';
import { FILL } from './windowDraws.ts';

const SCREEN: Screen = { text: 1, dark: false, turned: false, navigation: 'threebutton' };
const target = (fields: object) =>
	CheckedTarget.parse({ kind: 'android', runner: 'ubuntu-24.04', id: 'android-test', api: '35', family: 'phone', image: 'playstore', device: 'pixel_5', screens: [SCREEN], ...fields }) as AndroidTarget;
const captured = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

let appium: FakeAppium;
let results: string;
let port = 0;
let launch: typeof import('./launch.ts').launch;
let pauses: () => void;

before(async () => {
	delete process.env.ANDROID_HOME;
	delete process.env.ANDROID_SDK_ROOT;
	const first = new FakeAppium();
	port = await first.listen();
	await first.close();
	process.env.APPIUM_PORT = String(port);
	({ launch } = await import('./launch.ts'));
	pauses = shortPauses();
	// What a process compares once, as a screen leaves its first turn (posture.ts), is done before any record: each is then
	// the same alone and after the others.
	const said = console.log;
	console.log = () => {};
	const turned = { rotation: async () => 1, sh: async () => 'Physical size: 400x800', setting: async () => {}, screenshot: async () => PNG.sync.write(new PNG({ width: 800, height: 400 })) };
	await turn({ e: turned as never, physical: { width: 400, height: 800 }, sleep: async () => {} }, true);
	console.log = said;
});
after(async () => {
	pauses();
	await stopMarkers();
});
beforeEach(async () => {
	results = await mkdtemp(join(tmpdir(), 'calls-'));
	appium = new FakeAppium();
	await appium.listen(port);
});
afterEach(async () => {
	await appium.close();
	await rm(results, { recursive: true, force: true });
});

/** Firefox's menu and settings as far as the suite goes into them: the rows of each screen, and where a tap on one leads. */
const MENUS: Record<string, readonly (readonly [row: string, leads: string])[]> = {
	menu: [['Impostazioni', 'settings'], ['Avanti', 'forward'], ['Ricarica', 'reload']],
	settings: [['Personalizza', 'customize'], ['Accessibilità', 'accessibility']],
	customize: [['In alto', 'top'], ['In basso', 'bottom']],
	accessibility: [['Ridimensiona automaticamente i caratteri', 'automatic']]
};

/** A browser with one page, and the phone around it, as far as the device looks: what it is asked changes it. */
class World {
	readonly journal: string[] = [];
	readonly android: FakeAndroid;
	readonly pkg: string;
	url = 'http://127.0.0.1:4002/__ci/blank';
	document = 1000;
	handles = ['tab-1'];
	dark = false;
	zone: string = HOME_TIME_ZONE;
	rotation = 0;
	desktop = false;
	value = '';
	painted = false;
	colour: string | null = null;
	/** Another screen than the browser's own, as Appium reads it, until something on it is tapped. */
	over: string | undefined;
	/** Those that come after it. */
	readonly next: string[] = [];
	/** Marks that something lies over, and how many presses have their click elsewhere. */
	covered = false;
	elsewhere = 0;
	/** A screen that draws nothing, until the emulator boots again. */
	black = false;
	/** The tabs the browser has after the next change of its text size. */
	rebuilt: string[] | undefined;
	/** What the WebView app's view was built for: it builds another for another text size or the dark mode. */
	#built = '';
	/** The mode of the browser's window. */
	mode = 'fullscreen';
	/** Firefox: the documents the probe sees. */
	readonly documents: { id: string; url: string; connectedAt: number }[] = [];
	generation = 0;

	/** The screens of its own open over the page, the last in front; where its bar is; whether its text follows the system's. */
	readonly menus: string[] = [];
	bar: 'top' | 'bottom' = 'top';
	automatic = false;
	/** How many px of the page lie under that bar, as the page tells its height, until a finger has moved the bar. */
	under = 0;
	/** Whether the system's tree leaves the browser's window out. */
	unlisted = false;
	/** Android's preview of what was copied, until it is put away. */
	preview = false;

	constructor(pkg: string, version: string, api = 35) {
		this.pkg = pkg;
		this.android = new FakeAndroid(api);
		this.android.packages.set(pkg, { version, running: false });
		this.android.journal = this.journal;
		this.android.answer = (line) => this.#shell(line);
		this.android.picture = () => this.#picture();
		appium.journal = this.journal;
		appium.answer = (request, body) => this.#session(request, body);
		appium.box = { x: 100, y: 350, width: 200, height: 100 };
		appium.page = Object.fromEntries(
			['seek', 'unseen', 'target', 'paint', 'erase', 'aimed', 'pressArm', 'pressSeen', 'written', 'url', 'asksDesktop', 'appearance', 'viewport', 'layer', 'depth', 'historyMoves', 'lastGesture', 'onePlace', 'onePlaceStill', 'repaintOver', 'liftFromBottom', 'scrollPlace'].map((name) => [
				name,
				() => this.page(name, [])
			])
		);
	}

	/** The last a setting was put to. */
	#put(key: string): string | undefined {
		return this.journal.findLast((line) => line.startsWith(`adb      settings put `) && line.split(' ').at(-2) === key)?.split(' ').at(-1);
	}

	goes(url: string) {
		this.url = url;
		this.document += 1000;
		this.documents.splice(0, this.documents.length, { id: `document-${++this.generation}`, url, connectedAt: Date.now() });
	}

	page(name: string, args: readonly unknown[]): unknown {
		switch (name) {
			case 'seek':
				return 'found';
			case 'unseen':
				return '';
			case 'target':
				return { rect: appium.box, viewport: this.page('viewport', []) };
			case 'paint':
				return void (this.painted = true);
			case 'erase':
				return void (this.painted = false);
			case 'pressArm':
				return 'document';
			case 'pressSeen':
				return { doc: 'document', down: 'button', downOnControl: true, up: 'button', cancelled: false, click: 'button', away: this.elsewhere-- > 0 ? 'p' : null, stillFor: this.elsewhere >= 0 ? 6 : 900, movedAfter: null, twoPlaces: null, prevented: false, held: 0, mouseBeforeUp: false };
			case 'written':
				return this.value;
			case 'url':
				return this.url;
			case 'go':
				return void this.goes(String(args[0]));
			case 'asksDesktop':
				return this.desktop;
			case 'appearance':
				return { dark: this.dark, reducedMotion: this.#put('animator_duration_scale') === '0' };
			case 'viewport':
				return { innerWidth: 400, innerHeight: 680 - this.under, devicePixelRatio: 1, visual: { offsetLeft: 0, offsetTop: 0, width: 400, height: 680 - this.under, scale: 1 }, scrollX: 0, scrollY: 0 };
			case 'fillWindow':
				return void (this.colour = (args[0] as string | null | undefined) ?? null);
			case 'historyMoves':
				return { outside: 0, own: 0 };
			case 'depth':
			case 'liftFromBottom':
				return 0;
			default:
				return null;
		}
	}

	#picture(): Buffer {
		const [width, height] = this.rotation % 2 ? [800, 400] : [400, 800];
		const png = new PNG({ width, height });
		if (this.black && this.journal.lastIndexOf('adb      reboot') < this.journal.lastIndexOf('== restart that takes a boot')) return PNG.sync.write(Object.assign(png, { data: png.data.fill(Buffer.from([0, 0, 0, 255])) }));
		// The window check's colour while the page is asked to show it.
		png.data.fill(this.colour === null ? Buffer.from([245, 245, 245, 255]) : Buffer.from(`${FILL.slice(1)}ff`, 'hex'));
		if (this.painted)
			for (const [i, hex] of MARKERS.entries()) {
				if (this.covered && i === 2) continue;
				for (let y = 331 + i * 60; y < 349 + i * 60; y++) for (let x = 185; x < 215; x++) png.data.set([...Buffer.from(hex.slice(1), 'hex'), 255], 4 * (y * width + x));
			}
		return PNG.sync.write(png);
	}

	#shell(line: string): string | undefined {
		if (line.startsWith('input tap')) {
			this.over = this.next.shift();
			this.#tapped(line.split(' ').slice(2).map(Number));
			this.android.keyboardUp = this.value !== '';
		}
		if (line.includes('CLOSE_SYSTEM_DIALOGS')) this.preview = false;
		if (line === 'dumpsys window windows') return this.preview ? '  Window #3 Window{5d u0 ClipboardOverlay}:\n' : '';
		if (line === 'dumpsys activity service SystemUIService WMShell help') return '  splitscreen\n  desktopmode\n';
		const window = /--windowingMode 5|moveToSideStage|moveToDesktop/.exec(line)?.[0];
		if (window) this.mode = window === 'moveToSideStage' ? 'multi-window' : 'freeform';
		else if (/^am start .*-d /.test(line)) this.mode = 'fullscreen';
		if (line.startsWith('cmd package resolve-activity')) return `priority=0\n${this.pkg}/.Main\n`;
		if (line.startsWith('input swipe')) this.under = 0;
		if (line === 'input keyevent 4') {
			if (this.android.keyboardUp) this.android.keyboardUp = false;
			else if (this.menus.length) this.menus.pop();
			else this.goes('http://127.0.0.1:4002/before');
		}
		const night = /^cmd uimode night ?(yes|no)?$/.exec(line);
		if (night) {
			if (night[1]) this.dark = night[1] === 'yes';
			return `Night mode: ${this.dark ? 'yes' : 'no'}\n`;
		}
		const zone = /^cmd alarm set-timezone (\S+)$/.exec(line);
		if (zone) this.zone = zone[1];
		if (line === 'getprop persist.sys.timezone') return `${this.zone}\n`;
		if (line === 'dumpsys activity activities')
			return `  topResumedActivity=ActivityRecord{1f u0 ${this.pkg}/.Main t9}\n  * Task{2a #9 type=standard A=10101:${this.pkg} mode=${this.mode}}\n`;
		if (line === 'dumpsys display') {
			this.rotation = Number(this.#put('user_rotation') ?? 0);
			return `Logical Displays: size=1\n  Display 0:\n    mDisplayId=0\n    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0", real 1080 x 2340, rotation ${this.rotation}, state ON}\n    mOverrideDisplayInfo=null\n`;
		}
		// An address sent to the browser opens it.
		const opened = /^am start .*-d (\S+)/.exec(line)?.[1];
		if (opened) this.goes(opened);
		return undefined;
	}

	/** A tap on Firefox's menu button, or on a row of the screen in front. */
	#tapped([x, y]: number[]) {
		const front = this.menus.at(-1);
		if (!front) {
			if (this.pkg === 'org.mozilla.firefox' && x > 340 && (this.bar === 'top' ? y < 80 : y > 700)) this.menus.push('menu');
			return;
		}
		const leads = MENUS[front][Math.floor((y - 100) / 60)]?.[1];
		if (leads === 'top' || leads === 'bottom') this.bar = leads;
		else if (leads === 'automatic') this.automatic = !this.automatic;
		else if (leads === 'forward' || leads === 'reload') {
			this.menus.length = 0;
			this.goes(this.url);
		} else if (leads) this.menus.splice(front === 'menu' ? 0 : this.menus.length, front === 'menu' ? 1 : 0, leads);
	}

	#session(request: string, body: string): unknown {
		const given = (body ? JSON.parse(body) : {}) as { url?: string; script?: unknown; args?: [string, unknown[]] };
		if (request === 'POST /execute/sync' && given.args?.[0] === 'fillWindow') this.page('fillWindow', given.args[1]);
		appium.document = `${this.document} ${this.url}`;
		if (given.script === 'mobile: setClipboard') this.preview = true;
		if (given.script === 'mobile: listWindows') return [{ packageName: this.pkg, rect: { left: 0, top: 0, right: 400, bottom: 800 } }, { packageName: 'com.example.over', rect: { left: 0, top: 0, right: 50, bottom: 50 } }];
		if (String(given.script).startsWith('function t(n)')) return 'The text of its page';
		switch (request) {
			case 'GET /source':
				return this.over ?? this.tree();
			case 'POST /elements':
				return [];
			case 'GET /window/handles':
				if (this.rebuilt && this.#put('font_scale') !== '1') [this.handles, this.rebuilt] = [this.rebuilt, undefined];
				if (this.pkg === 'it.mybicocca.compat') {
					const look = `${this.dark} ${this.#put('font_scale')}`;
					if (this.#built && look !== this.#built) this.handles = [`view for ${look}`];
					this.#built = look;
				}
				return this.handles;
			case 'DELETE /window':
				this.handles = this.handles.slice(0, -1);
				return this.handles;
			case 'GET /url':
				return this.url;
			case 'POST /url':
				return void this.goes(given.url!);
			case 'POST /back':
			case 'POST /forward':
			case 'POST /refresh':
				return void this.goes(this.url);
			case 'GET /screenshot':
				return this.#picture().toString('base64');
			default:
				return undefined;
		}
	}

	/** The browser's window: its bar at the top, the page under it. */
	tree(): string {
		if (this.unlisted) return '<hierarchy rotation="0"><android.widget.FrameLayout package="com.android.systemui" class="android.widget.FrameLayout" resource-id="" text="" bounds="[0,0][400,24]"/></hierarchy>';
		const front = this.menus.at(-1);
		const node = (cls: string, id: string, bounds: string, text = '', inside = '') => `<${cls} package="${this.pkg}" class="${cls}" resource-id="${id && `${this.pkg}:id/${id}`}" text="${text}" bounds="${bounds}"${cls.endsWith('Switch') ? ` checked="${this.automatic}"` : ''}>${inside}</${cls}>`;
		const tree = (...nodes: string[]) => `<?xml version="1.0"?><hierarchy rotation="0">${node('android.widget.FrameLayout', '', '[0,0][400,800]', '', nodes.join(''))}</hierarchy>`;
		if (front)
			return tree(
				...MENUS[front].slice(0, front === 'menu' && this.rotation % 2 ? 1 : undefined).map(([row, leads], i) =>
					node('android.widget.TextView', '', `[0,${100 + i * 60}][300,${160 + i * 60}]`, row) + (leads === 'automatic' ? node('android.widget.Switch', '', `[300,${100 + i * 60}][400,${160 + i * 60}]`) : '')
				)
			);
		if (this.pkg === 'org.mozilla.firefox') {
			const [bar, view] = this.bar === 'top' ? ['[0,24][400,80]', '[0,80][400,760]'] : ['[0,704][400,760]', '[0,24][400,704]'];
			return tree(node('android.view.ViewGroup', 'mozac_browser_toolbar', bar, '127.0.0.1:4002') + node('android.widget.ImageButton', 'mozac_browser_toolbar_menu', bar.replace('[0,', '[350,'), 'Altre opzioni'), node('android.view.View', 'engineView', view));
		}
		const page = node('android.webkit.WebView', '', '[0,80][400,760]', 'MyBicocca');
		return tree(node('android.widget.EditText', 'url_bar', '[0,24][400,80]', '127.0.0.1:4002'), page);
	}
}

/** One after another what a scenario may do, each under a heading of its own; what fails is part of the record. */
async function record(t: TestContext, world: World, steps: Steps, options: { which: AndroidTarget; screen?: Screen; site?: Site; fails?: true }) {
	const { journal } = world;
	for (const kind of ['log', 'warn'] as const) t.mock.method(console, kind, (line: unknown) => void journal.push(`says     ${String(line)}`));
	journal.push('== start');
	const starting = launch(options.which, options.screen ?? SCREEN, { site: options.site ?? fakeSite(), results, cache: results, emulator: world.android.emulator() });
	if (options.fails) {
		journal.push(`gives    fails: ${await starting.then(() => 'nothing', (error: unknown) => (error as Error).message)}`);
		return journal;
	}
	const device = await starting;
	journal.push(`gives    ${JSON.stringify(device.info)}`);
	for (const [name, step] of Object.entries(steps)) {
		journal.push(`== ${name}`);
		const given = await step(device as Full).catch((error: unknown) => `fails: ${(error as Error).message}`);
		if (given !== undefined) journal.push(`gives    ${Buffer.isBuffer(given) ? `${given.readUInt32BE(16)}x${given.readUInt32BE(20)}` : typeof given === 'string' ? given : JSON.stringify(given)}`);
		for (const [what, notes] of [['notes', device.actionNotes?.()], ['events', device.events?.()], ['reset', device.resetNotes?.()]] as const)
			if (notes?.length) journal.push(`${what.padEnd(8)} ${JSON.stringify(notes)}`);
	}
	journal.push('== close');
	await device.close();
	return journal;
}

/** The record without what another run, or another machine, has otherwise: times, ports, folders. */
const settled = (journal: readonly string[]) =>
	journal
		.map((line) =>
			line
				.replaceAll('\\\\', '/')
				.replaceAll('\\', '/')
				.replaceAll(results.replaceAll('\\', '/'), 'RESULTS')
				.replaceAll(`127.0.0.1:${port}`, 'APPIUM')
				.replace(/"script":\d+/, '"script":N')
				.replace(/\{"script":"var c = window\.__ci;.*?","args":(.*)\}$/, 'the page: $1')
				.replace(/\{"script":"return performance\.timeOrigin.*$/, 'which document')
				.replace(/\{"script":"function t\(n\).*$/, "the text of the browser's page")
				.replace(/\bforward (--remove )?\d+/, 'forward $1N')
				.replace(/\b\d+(\.\d+)? (ms|s)\b/g, 'N $2')
		)
		.join('\n') + '\n';

async function kept(name: string, journal: readonly string[]) {
	const file = new URL(`./fixtures/calls/${name}.txt`, import.meta.url);
	const now = settled(journal);
	if (process.env.WRITE_CALLS) {
		await mkdir(new URL('.', file), { recursive: true });
		return writeFileSync(file, now);
	}
	assert.ok(existsSync(file), `${name} is not recorded yet`);
	assert.equal(now, readFileSync(file, 'utf8').replaceAll('\r\n', '\n'));
}

const BUTTON = { css: 'button', text: 'Accedi' };

/** A device as a scenario has it that has asked what there is: every part may be called. */
type Full = { [K in keyof Device]-?: NonNullable<Device[K]> };
type Steps = Record<string, (device: Full) => Promise<unknown>>;

/** What every browser is taken through. */
const COMMON = (world: World): Steps => ({
	open: (d) => d.open('http://127.0.0.1:4002/login'),
	call: (d) => d.call('url', []),
	locate: (d) => d.locate(BUTTON),
	press: (d) => d.press(BUTTON),
	'a press whose click goes elsewhere': async (d) => {
		world.elsewhere = 1;
		await d.press(BUTTON);
	},
	'a button something lies over': async (d) => {
		world.covered = true;
		await d.press(BUTTON).finally(() => (world.covered = false));
	},
	fill: async (d) => {
		world.value = 'Ciao, però';
		await d.fill({ css: 'input' }, 'Ciao, però');
	},
	'keyboard shown': (d) => d.keyboard.shown(),
	'keyboard away': async (d) => {
		await d.keyboard.hide();
		world.value = '';
	},
	'key Enter': (d) => d.key('Enter'),
	'key Shift+Tab': (d) => d.key('Shift+Tab'),
	'key a': (d) => d.key('a'),
	'a key there is none of': (d) => d.key('F13'),
	swipe: (d) => d.swipe({ x: 200, y: 600 }, { x: 200, y: 200 }),
	back: (d) => d.back(),
	forward: (d) => d.forward(),
	reload: (d) => d.reload(),
	'picture of the page': (d) => d.screenshot('viewport'),
	'picture of the screen': (d) => d.screenshot('screen'),
	'bars measured': (d) => d.bars.measure(),
	'bars folded': (d) => d.bars.fold(),
	'texts on the screen': (d) => d.screenTexts(),
	'state of the system': (d) => d.systemState(),
	'windows besides the page': (d) => d.popups.windows(),
	'a dialog of the system answered': async (d) => {
		world.over = captured('android-34-settings-stopped.xml');
		return d.popups.answer();
	},
	'on its side': (d) => d.orientation.set('landscape'),
	'which way up': (d) => d.orientation.get(),
	dark: (d) => d.apply({ colorScheme: 'dark' }),
	'no animations': (d) => d.apply({ reducedMotion: true }),
	'another time zone': (d) => d.apply({ timeZone: 'America/New_York' }),
	'larger text': (d) => d.apply({ textScale: 1.3 }),
	'what Android cannot set': (d) => d.apply({ forcedColors: true }),
	reset: (d) => d.reset(),
	'whether it lives': (d) => d.alive(),
	reopen: (d) => d.reopen('http://127.0.0.1:4002/home'),
	'reset after that': (d) => d.reset(),
	'the first swipe since': (d) => d.swipe({ x: 200, y: 600 }, { x: 200, y: 200 }),
	'restart of a dead browser': (d) => d.restart(),
	'restart that takes a boot': async (d) => {
		world.black = true;
		await d.restart();
	},
	'a session that does not start': async (d) => {
		appium.failing.push(/^POST \/session /);
		await d.reopen('http://127.0.0.1:4002/').finally(() => appium.failing.pop());
	},
	'restart after it': (d) => d.restart()
});

test('Chrome, through Appium', async (t) => {
	const world = new World('com.android.chrome', '159.0.8154.112');
	const steps = {
		...COMMON(world),
		'a tab opened by the page': async (d: Full) => {
			world.handles = ['tab-1', 'tab-2'];
			const tab = await d.opened();
			return tab.call('url', []);
		},
		'reset with that tab open': (d: Full) => d.reset(),
		'larger text, and its tab built again': async (d: Full) => {
			world.rebuilt = ['tab-9'];
			await d.apply({ textScale: 1.3 });
			return d.call('url', []);
		},
		film: async (d: Full) => {
			await d.film.start(join(results, 'film.mp4'));
			await d.reopen('http://127.0.0.1:4002/');
			await d.film.stop();
		},
		"Android's hint over a full screen": async (d: Full) => {
			const row = (text: string, top: number) => `<android.widget.TextView package="android" class="android.widget.TextView" text="${text}" clickable="true" bounds="[0,${top}][400,${top + 60}]"/>`;
			world.over = `<hierarchy rotation="0">${row('Visualizzazione a schermo intero', 100)}${row('Ho capito', 200)}</hierarchy>`;
			return [await d.fullScreenHint(0, false), await d.fullScreenHint(0), (await d.fullScreenHint(0)) ?? 'no hint'];
		},
		'a page of its own': (d: Full) => d.inspect('chrome://version'),
		'a page of its own that is none': (d: Full) => d.inspect('http://127.0.0.1:4002/')
	};
	await kept('chrome', await record(t, world, steps, { which: target({ browser: 'chrome', chrome: 'pinned' }) }));
});

/** The probe as Firefox's page is reached by it: its documents are the world's. */
function probeOf(world: World): Site['probe'] {
	return {
		get generation() {
			return world.generation;
		},
		get newest() {
			return world.documents.at(-1)?.id;
		},
		documents: () => [...world.documents],
		next: async (after: number, timeout: number) => {
			world.journal.push(`page     another document?`);
			for (const end = Date.now() + Math.min(timeout, 50); world.generation <= after; await new Promise((then) => setTimeout(then, 5))) if (Date.now() > end) throw Error('no other document');
		},
		call: async (name: string, args: unknown[], _timeout: number, id: string) => {
			world.journal.push(`page     ${JSON.stringify([name, args])}${id === world.documents[0]?.id ? '' : ` in ${id}`}`);
			return world.page(name, args);
		}
	} as unknown as Site['probe'];
}

test('Firefox, through the probe', async (t) => {
	const world = new World('org.mozilla.firefox', '162.0.1');
	const steps: Steps = {
		...COMMON(world),
		'its bar at the foot': (d) => d.bars.place!('bottom'),
		'pressed with the bar there': (d) => d.press(BUTTON),
		'reset with the bar there': (d) => d.reset(),
		'a tab opened by the page': async (d) => {
			await d.press(BUTTON);
			world.documents.push({ id: 'opened', url: 'http://127.0.0.1:4002/opened', connectedAt: Date.now() });
			world.generation++;
			const tab = await d.opened();
			return tab.call('url', []);
		},
		'tabs closed': (d) => d.closeOpened(),
		'a tab opened by what the page does itself': async (d) => {
			// Connected after the last press, long before the page's own click: not the tab that one opens.
			world.documents.push({ id: 'before', url: 'http://127.0.0.1:4002/before', connectedAt: Date.now() });
			await new Promise((then) => setTimeout(then, 1300));
			await d.call('click', ['a']);
			world.documents.push({ id: 'after', url: 'http://127.0.0.1:4002/after', connectedAt: Date.now() });
			world.generation++;
			const tab = await d.opened();
			return tab.call('url', []);
		},
		'on its side once more': (d) => d.orientation.set('landscape'),
		'a menu that only an upright phone shows whole': (d) => d.forward()
	};
	await kept('firefox', await record(t, world, steps, { which: target({ browser: 'firefox', browserVersion: '162', image: 'google_apis' }), site: fakeSite({ probe: probeOf(world) }) }));
});

test("an older Firefox whose bar lies over the page", async (t) => {
	const world = new World('org.mozilla.firefox', '128.0.3');
	const { press, reset } = COMMON(world);
	const under: Steps[string] = async () => void (world.under = 56);
	const steps: Steps = {
		'no animations': (d) => d.apply({ reducedMotion: true }),
		'its bar over the page': under,
		press,
		'and again': under,
		'the page between two scenarios': (d) => d.open('http://127.0.0.1:4002/__ci/blank'),
		reset,
		'its bar moved to the foot': (d) => d.bars.place!('bottom'),
		'no animations with it there': (d) => d.apply({ reducedMotion: true }),
		'the page between two scenarios, the bar at the foot': (d) => d.open('http://127.0.0.1:4002/__ci/blank'),
		'the bars measured there': (d) => d.bars.measure(),
		'the bars folded, the browser in front and in no tree': async (d) => {
			world.unlisted = true;
			await d.bars.fold().finally(() => (world.unlisted = false));
		}
	};
	const screen: Screen = { ...SCREEN, bars: 'top' };
	await kept('firefox-128', await record(t, world, steps, { which: target({ browser: 'firefox', browserVersion: '128', image: 'google_apis', screens: [screen] }), screen, site: fakeSite({ probe: probeOf(world) }) }));
});

test('the WebView of an app', async (t) => {
	const world = new World('it.mybicocca.compat', '1.0');
	world.android.packages.set('com.google.android.webview', { version: '158.0.8127.92', running: false });
	appium.contexts = ['NATIVE_APP', 'WEBVIEW_it.mybicocca.compat'];
	const { fill, dark, reset, reopen } = COMMON(world);
	const motion = COMMON(world)['no animations'];
	const steps: Steps = { fill, dark, 'no animations': motion, 'picture of the page': (d) => d.screenshot('viewport'), reset, reopen, 'a tab it cannot open': (d) => d.opened() };
	await kept('webview', await record(t, world, steps, { which: target({ browser: 'webview', browserVersion: '158', image: 'google_apis' }) }));
});

test('a Custom Tab of Chrome', async (t) => {
	const world = new World('com.android.chrome', '159.0.8154.112');
	const { open, press, reset, reopen } = COMMON(world);
	await kept('customtab', await record(t, world, { open, press, reset, reopen }, { which: target({ browser: 'customtabs', host: 'chrome' }) }));
});

test('a foldable: posture and windows', async (t) => {
	const world = new World('com.android.chrome', '159.0.8154.112');
	const e = world.android;
	const unfolded: Screen = { ...SCREEN, posture: 'open' };
	let state = 'OPENED';
	const shell = e.answer!;
	e.answer = (line) => (line === 'cmd device_state state' ? state : shell(line));
	const steps: Steps = {
		closed: async (d) => {
			state = 'CLOSED';
			await d.posture.set('closed');
		},
		open: async (d) => {
			state = 'OPENED';
			await d.posture.set('open');
		},
		'a split screen': (d) => d.windowing.set('split-half'),
		'the whole screen': (d) => d.windowing.set('full'),
		'a free window': (d) => d.windowing.set('freeform'),
		reset: (d) => d.reset(),
		'a desktop window': (d) => d.windowing.set('desktop-windowing'),
		'reset after it': (d) => d.reset(),
		'no animations in a free window': async (d) => {
			await d.apply({ reducedMotion: true });
			await d.windowing.set('freeform');
		},
		'a boot in the middle of that': async (d) => {
			world.journal.push('== restart that takes a boot');
			world.black = true;
			await d.restart();
		},
		'the whole screen, which it has again': (d) => d.windowing.set('full'),
		'no animations, which are on again': (d) => d.apply({ reducedMotion: true })
	};
	await kept('foldable', await record(t, world, steps, { which: target({ browser: 'chrome', chrome: 'pinned', family: 'foldable', device: 'pixel_fold', screens: [unfolded] }), screen: unfolded }));
});

test("the image's Chrome 69, which no driver reaches", async (t) => {
	const world = new World('com.android.chrome', '69.0.3497.100', 28);
	const steps: Steps = { open: (d) => d.open('http://127.0.0.1:4002/'), 'a page call': (d) => d.call('url', []), 'texts on the screen': (d) => d.screenTexts(), reset: (d) => d.reset(), 'whether it lives': (d) => d.alive() };
	await kept('image-chrome', await record(t, world, steps, { which: target({ browser: 'chrome', chrome: 'image', api: '28' }) }));
});

test("Opera: its welcome gone past, and a socket that names no Chromium", async (t) => {
	const world = new World('com.opera.browser', '105.1.5290.92006');
	world.over = captured('opera-105-welcome-terms.xml');
	world.next.push(captured('opera-105-welcome-consent.xml'), captured('opera-105-welcome-collection.xml'), captured('opera-105-welcome-collection-deselected.xml'), captured('opera-105-welcome-setup.xml'));
	const shell = world.android.answer!;
	world.android.answer = (line) => (line === 'cat /proc/net/unix' ? '0000: 00000002 00000000 00010000 0001 01 1 @com.opera.browser.devtools\n' : shell(line));
	// Its DevTools socket, where the device forwards it to: a page once its welcome is over.
	world.android.devtools = (path) => (path === '/json/list' ? (world.over === undefined ? [{ type: 'page', id: 'A' }] : []) : { Browser: 'Opera' });
	await kept('opera', await record(t, world, {}, { which: target({ browser: 'opera' }), fails: true }));
});

test("Opera on a socket Appium lists: its page and its tabs told by that socket", async (t) => {
	const world = new World('com.opera.browser', '105.1.5290.92006');
	const shell = world.android.answer!;
	world.android.answer = (line) => (line === 'cat /proc/net/unix' ? '0000: 00000002 00000000 00010000 0001 01 1 @com.opera.browser_devtools_remote\n' : shell(line));
	// Its tabs have numbers there; what goes by a handle of the driver's is in no tab.
	world.android.devtools = () => [{ type: 'page', id: '7' }, { type: 'page', id: 'own-page' }];
	appium.contexts = ['NATIVE_APP', 'WEBVIEW_com.opera.browser'];
	const { open, press, reset, reopen } = COMMON(world);
	const steps: Steps = {
		open,
		press,
		'a tab beside a page in no tab': async (d) => {
			world.handles = ['tab-1', 'own-page', 'tab-2'];
			const tab = await d.opened();
			return tab.call('url', []);
		},
		reset,
		reopen
	};
	await kept('opera-listed', await record(t, world, steps, { which: target({ browser: 'opera' }) }));
});
