// Safari, Firefox for iOS and the in-app test apps on one iOS simulator, through one XCUITest session.
// Pages are reached through Appium's web context: `call` runs `window.__ci[name](...)` with WebDriver
// execute there. Presses, typing and swipes are native, in points, through XCUITest; a press is
// proven by the marker pixels the page paints, found in a simctl screenshot (devices/native.ts),
// looked for first where the calibration predicts the control.
//
// Leases: every scenario drives its own IosDevice view of the one session, with its own Token. Every
// command a view sends checks its token first: the driver's, simctl's, and the host's on the
// simulator's files (plists, databases, web clips), closing, films and liveness checks included. An
// abandoned scenario stops at its next command: it cannot switch the context, end the next
// scenario's film or session, press Home, or touch the page the next scenario uses.
//
// What is set is proven: settings are read back in the page, bar positions are read back from the
// browser's plist and measured on the screen, window modes are measured, typed text is read back.
// Anything not as asked for throws.
//
// The only scripts sent to the page are fixed strings that reach `window.__ci` and read the document's
// state (address, readyState, viewport, media queries, the focused field's value): no function source.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { remote } from 'webdriverio';
import type { Screen } from '../../config/schema.ts';
import type { Viewport } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import type { Site } from '../../site/contract.ts';
import { hooks } from '../../suite/context.ts';
import { DeviceDied, Unsupported, type CallOptions, type Device, type DeviceInfo, type Point, type Settings, type WindowMode } from '../device.ts';
import { findMarkers, markersGone, type Markers } from '../native.ts';
import { Appium } from './appium.ts';
import { WEBVIEW_TIMEOUT, bundleOf, capabilities, launchArguments, openUrl } from './capabilities.ts';
import { encodeArgs, needsTurn, runFfmpeg, videoSize } from './film.ts';
import {
	crop,
	estimate,
	learn,
	mappingKey,
	nativeBars,
	nativeElements,
	orient,
	pngSize,
	predict,
	same,
	toPoints,
	viewportBox,
	type Mapping
} from './geometry.ts';
import { Abandoned, Token, guarded } from './lease.ts';
import { PAGE_BUTTONS, POPUPS, PageError, WINDOWS, buttons, died, lostContext, pickContext, pickOpened, type WebContext } from './popups.ts';
import {
	cameraDenied,
	cameraIsDenied,
	clearSafariTabs,
	collectCrashes,
	provisioned,
	readDefault,
	reboot,
	removeWebClips,
	unwriteBars,
	writeBars,
	type Provisioned
} from './provision.ts';
import { retry, simctl, until, xcrun } from './shell.ts';
import * as ui from './ui.ts';
import {
	SAFARI,
	barEdge,
	barsPlan,
	contentSize,
	defaultsEqual,
	describeScreen,
	isTablet,
	parseVersion,
	windowFits,
	windowModes,
	type IosTarget
} from './versions.ts';

export interface LaunchOptions {
	/** The site: its blank page is where the browser starts and every scenario begins. */
	site: Pick<Site, 'url'>;
	/** This configuration's results folder: the Appium log, crash evidence. */
	results: string;
	/** What provisioning made; read from the environment src/cli/run.ts sets when absent. */
	provisioned?: Provisioned;
}

/** Which web view a device drives: the browser's page, or an installed web app's. */
type Chooser = (context: WebContext) => boolean;

const NATIVE = 'NATIVE_APP';
/** Safari's own Page Zoom. */
const ZOOM_DEFAULT = 100;
/** How much taller Safari's separate tab bar is than its compact one on iPad, at least (points). */
const SEPARATE_TAB_ROW = 20;

/** Reaches `window.__ci` and starts a call; an answer that is a promise is kept for polling. */
const START = `var id = arguments[0], name = arguments[1], args = arguments[2];
if (!window.__ci || typeof window.__ci[name] !== 'function') return { missing: true };
var calls = window.__ciCalls || (window.__ciCalls = {});
var call = calls[id] = { done: false };
var answer;
try { answer = window.__ci[name].apply(window.__ci, args); }
catch (e) { delete calls[id]; return { done: true, error: String(e && e.stack || e) }; }
if (answer && typeof answer.then === 'function') {
  answer.then(function (v) { call.done = true; call.value = v === undefined ? null : v; },
    function (e) { call.done = true; call.error = String(e && e.stack || e); });
  return { pending: true };
}
delete calls[id];
return { done: true, value: answer === undefined ? null : answer };`;
/** Reads a pending call; a document that unloaded no longer has it. */
const POLL = `var calls = window.__ciCalls, call = calls && calls[arguments[0]];
if (!call) return { gone: true };
if (!call.done) return { pending: true };
delete calls[arguments[0]];
return call;`;
/** The document: its address, a token of its own (a new document has a new one), its state. */
const DOC = `if (!window.__ciDoc) window.__ciDoc = Math.random().toString(36).slice(2);
return { url: location.href, token: window.__ciDoc, ready: document.readyState };`;
const VIEWPORT = `var v = window.visualViewport;
return { innerWidth: innerWidth, innerHeight: innerHeight, devicePixelRatio: devicePixelRatio,
  visual: v ? { offsetLeft: v.offsetLeft, offsetTop: v.offsetTop, width: v.width, height: v.height, scale: v.scale }
    : { offsetLeft: 0, offsetTop: 0, width: innerWidth, height: innerHeight, scale: 1 },
  scrollX: scrollX, scrollY: scrollY };`;
/** What the page sees of the settings, to prove them. */
const SEES = `return { dark: matchMedia('(prefers-color-scheme: dark)').matches,
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone };`;
const FOCUSED_VALUE = `var e = document.activeElement; return e && 'value' in e ? String(e.value) : null;`;
const USER_AGENT = 'return navigator.userAgent';

/** Whether a user agent is Safari's desktop one (it says Macintosh, and neither iPhone nor iPad). */
export function desktopAgent(agent: string) {
	return /Macintosh/.test(agent) && !/iPhone|iPad/.test(agent);
}

/** Whether a viewport width is the one Page Zoom should give, within rounding. */
export function zoomed(width: number, expected: number) {
	return Math.abs(width - expected) <= Math.max(2, expected * 0.01);
}

type Answer = { missing?: true; pending?: true; gone?: true; done?: true; value?: unknown; error?: string };
type Doc = { url: string; token: string; ready: string };
type Sees = { dark: boolean; reducedMotion: boolean; timeZone: string };

/** What a scenario can change, kept so that `reset` puts back only what changed. */
interface State {
	colorScheme: 'light' | 'dark';
	textScale: number;
	reducedMotion: boolean;
	/** Undefined: the simulator's own. */
	timeZone?: string;
	/** Safari's Page Zoom and desktop site are per site: the origin they were set for. */
	zoom: { percent: number; origin?: string };
	desktopSite: { on: boolean; origin?: string };
	orientation: 'portrait' | 'landscape';
	window: WindowMode;
	bars?: 'top' | 'bottom' | 'compact';
}

interface Film {
	child: ChildProcess;
	raw: string;
	out: string;
	landscape: boolean;
}

/** The simulator, the session and what every view of the device shares. */
class Core {
	browser!: WebdriverIO.Browser;
	context?: string;
	/** The chooser the current web context was picked for. */
	owner?: Chooser;
	/** The address last opened: which page is the browser's when several are listed. */
	expected?: string;
	scale?: number;
	statusBar = 0;
	readonly mappings = new Map<string, Mapping>();
	/** The browser's own pages, whatever tab. */
	page!: Chooser;
	/** The web views there before the last press or navigation: what `opened` compares with. */
	before?: Set<string>;
	/** Tabs the page opened and `opened` followed: not the browser's main page. */
	readonly extra = new Set<string>();
	state: State;
	film?: Film;
	installed?: IosDevice;
	installs = 0;
	restarts = 0;
	shots = 0;
	/** Since when crash evidence belongs to this browser. */
	since = new Date();
	/** The time zone the page saw at launch, before any scenario set one: what `reset` puts back. */
	pageTimeZone?: string;
	readonly appium: Appium;
	readonly target: IosTarget;
	readonly screen: Screen;
	readonly sim: Provisioned;
	readonly blank: string;
	readonly results: string;

	constructor(target: IosTarget, screen: Screen, sim: Provisioned, blank: string, results: string) {
		this.target = target;
		this.screen = screen;
		this.sim = sim;
		this.blank = blank;
		this.results = results;
		this.appium = new Appium(join(results, 'appium.log'));
		this.state = this.baseline();
	}

	baseline(): State {
		return {
			colorScheme: this.screen.dark ? 'dark' : 'light',
			textScale: this.screen.text,
			reducedMotion: false,
			zoom: { percent: ZOOM_DEFAULT },
			// Safari on iPad asks for the desktop site unless told otherwise.
			desktopSite: { on: isTablet(this.target) },
			orientation: this.screen.turned ? 'landscape' : 'portrait',
			window: 'full',
			bars: this.screen.bars
		};
	}

	get configured(): IosTarget {
		return { ...this.target, screen: this.screen };
	}

	get bundle() {
		return bundleOf(this.target);
	}

	async session() {
		await this.appium.start();
		this.context = undefined;
		this.owner = undefined;
		this.mappings.clear();
		this.browser = await remote({
			hostname: '127.0.0.1',
			port: this.appium.port,
			path: '/',
			capabilities: capabilities(this.target, { udid: this.sim.udid, version: this.sim.version, wda: this.sim.wda, blank: this.blank }) as WebdriverIO.Capabilities,
			connectionRetryCount: 0,
			connectionRetryTimeout: 20 * 60000,
			logLevel: 'warn'
		});
		await this.browser.setTimeouts(0, 120000, 30000);
	}
}

let crashHook = false;

export async function launch(target: IosTarget, screen: Screen, options: LaunchOptions): Promise<Device> {
	const sim = options.provisioned ?? provisioned();
	await mkdir(options.results, { recursive: true });
	const core = new Core(target, screen, sim, options.site.url('demo', '__ci/blank'), options.results);
	const info = await describe(core);
	core.page = browserPage(target);
	// The main page is the browser's page that is not a tab the page opened.
	const device = new IosDevice(core, info, (c) => core.page(c) && !core.extra.has(c.id), new Token(), core.bundle);
	try {
		await core.session();
		await show(core);
		await device.reset();
		core.pageTimeZone = (await device.sees()).timeZone;
		await device.prepare();
	} catch (error) {
		await device.close().catch(() => {});
		throw error;
	}
	if (!crashHook) {
		crashHook = true;
		// What Safari, WebKit and the GPU stand-in left, after every failed scenario.
		const before = hooks.failed;
		hooks.failed = async (name, error, c) => {
			await before(name, error, c);
			await collectCrashes(sim.udid, join(c.results, 'crashes', name.replace(/[^\w.-]+/g, '_')), core.since).catch(() => {});
			core.since = new Date();
		};
	}
	return device;
}

/** Firefox starts on its own home, which is no page: it is given the blank page to open. */
async function show(core: Core, sim: ReturnType<typeof simctl> = simctl(core.sim.udid)) {
	if (core.target.browser === 'firefox') await sim.openUrl(openUrl(core.target, core.blank));
}

/** The browser's own page: Safari's, or the app's web view (Safari's view service for SFSafariViewController). */
function browserPage(target: IosTarget): Chooser {
	if (target.browser === 'safari') return (c) => !c.bundleId || c.bundleId === SAFARI;
	if (target.browser === 'sfsafariviewcontroller') return (c) => c.bundleId !== SAFARI;
	return (c) => !c.bundleId || c.bundleId === bundleOf(target);
}

async function describe(core: Core): Promise<DeviceInfo> {
	const { target, sim } = core;
	const app = (await simctl(sim.udid).appInfo(core.bundle)) as unknown as Record<string, unknown>;
	const version = String(app.CFBundleShortVersionString ?? app.CFBundleVersion ?? sim.version);
	return {
		platform: 'ios',
		browser: target.browser,
		browserVersion: version,
		...(target.browser === 'safari' ? {} : { basedOn: `WebKit (iOS ${sim.version})` }),
		system: `iOS ${sim.version}`,
		device: target.device,
		screen: describeScreen(target, core.screen),
		touch: true
	};
}

class IosDevice implements Device {
	readonly info: DeviceInfo;
	readonly orientation: NonNullable<Device['orientation']>;
	readonly keyboard: NonNullable<Device['keyboard']>;
	readonly bars: NonNullable<Device['bars']>;
	readonly popups: NonNullable<Device['popups']>;
	readonly film: NonNullable<Device['film']>;
	readonly apply: NonNullable<Device['apply']>;
	readonly windowing?: Device['windowing'];
	readonly window?: Device['window'];
	readonly install?: Device['install'];
	readonly opened: NonNullable<Device['opened']>;
	private calls = 0;
	private readonly core: Core;
	private readonly chooser: Chooser;
	private readonly token: Token;
	/** The app whose death is DeviceDied: the browser; undefined for an installed web app. */
	private readonly app?: string;
	private readonly onClose?: () => Promise<void>;
	/** The driver as this view's lease sees it. */
	private readonly driver: WebdriverIO.Browser;
	private readonly native: ui.Native;

	constructor(core: Core, info: DeviceInfo, chooser: Chooser, token: Token, app?: string, onClose?: () => Promise<void>) {
		this.core = core;
		this.info = info;
		this.chooser = chooser;
		this.token = token;
		this.app = app;
		this.onClose = onClose;
		this.driver = guarded(() => core.browser, token);
		const driver = this.driver;
		this.native = {
			get browser() {
				return driver;
			},
			bundle: core.bundle,
			native: () => this.toNative(),
			window: async () => (await this.screenPoints()).screen
		};
		this.orientation = {
			get: () => this.guard('orientation', () => this.readOrientation()),
			set: (to) => this.guard('orientation', () => this.turn(to))
		};
		this.keyboard = {
			shown: () => this.guard('keyboard', () => this.keyboardShown()),
			hide: () => this.guard('keyboard', () => this.hideKeyboard())
		};
		const movable = core.target.browser === 'safari' || core.target.browser === 'firefox';
		this.bars = {
			measure: () => this.guard('bars', async () => this.inPixels((await this.screenPoints()).bars)),
			fold: () => this.guard('bars', () => this.fold()),
			...(movable ? { place: (where: 'top' | 'bottom' | 'compact') => this.guard('bars', () => this.place(where)) } : {})
		};
		this.popups = {
			answer: () => this.guard('popups', () => this.answer()),
			windows: () => this.guard('popups', () => this.windows())
		};
		this.film = {
			start: (file) => this.guard('film', () => this.filmStart(file)),
			stop: () => this.guard('film', () => this.filmStop())
		};
		this.apply = (settings) => this.guard('apply', () => this.change(settings));
		const major = parseVersion(core.sim.version).major;
		if (isTablet(core.target)) {
			const modes = windowModes(core.sim.version, core.target.device);
			this.windowing = { modes, set: (mode) => this.guard('windowing', () => this.setWindow(mode)) };
			if (major >= 26)
				this.window = {
					resize: (width, height, ratio) => this.guard('window', () => this.resize(width, height, ratio)),
					// Not documented: a size iPadOS will not give fails `resize`, which measures what it got.
					min: { width: 320, height: 320 },
					emulated: false
				};
		}
		this.opened = () => this.guard('opened', () => this.openedTab());
		if (core.target.browser === 'safari' && major >= 26 && !onClose) this.install = (url) => this.guard('install', () => this.installWebApp(url));
	}

	/** Another view of the same session, with its own lease. */
	private view(token: Token) {
		return new IosDevice(this.core, this.info, this.chooser, token, this.app, this.onClose);
	}

	// ---- Commands, contexts and death -----------------------------------------------------------

	/** Checks the lease; errors that say the browser or driver is gone become DeviceDied. */
	private async guard<T>(what: string, work: () => Promise<T>): Promise<T> {
		this.token.check(what);
		try {
			return await work();
		} catch (error) {
			if (error instanceof DeviceDied || error instanceof Abandoned || !died(error)) throw error;
			throw new DeviceDied(`${what}: ${(error as Error).message}`, { cause: error });
		}
	}

	/** simctl for this simulator, after the lease is checked. */
	private sim() {
		this.token.check('simctl');
		return simctl(this.core.sim.udid);
	}

	private async toNative() {
		if (this.core.context === NATIVE) return;
		await this.driver.switchAppiumContext(NATIVE);
		this.core.context = NATIVE;
	}

	private async contexts(): Promise<WebContext[]> {
		const listed = (await this.driver.getAppiumContexts()) as unknown as (string | WebContext)[];
		return listed.map((c) => (typeof c === 'string' ? { id: c } : c));
	}

	/**
	 * Switches to this device's web view, waiting for the inspector to list it (cold starts take
	 * minutes). A browser that is not running, or a page that never comes back, is DeviceDied.
	 */
	private async toWeb(timeout = WEBVIEW_TIMEOUT) {
		const { core } = this;
		if (core.context && core.context !== NATIVE && core.owner === this.chooser) return;
		const end = Date.now() + timeout;
		let gone: number | undefined;
		for (;;) {
			const chosen = pickContext(
				(await this.contexts()).filter((c) => c.id.startsWith('WEBVIEW') && this.chooser(c)),
				core.expected
			);
			if (chosen) {
				await this.driver.switchAppiumContext(chosen.id);
				core.context = chosen.id;
				core.owner = this.chooser;
				return;
			}
			if (this.app) {
				// 1: not running (XCUIApplicationState).
				const state = Number(await this.driver.execute('mobile: queryAppState', { bundleId: this.app }));
				gone = state === 1 ? (gone ?? Date.now()) : undefined;
				if (gone && Date.now() - gone > 10000) throw new DeviceDied(`${this.app} is not running`);
			}
			if (Date.now() > end) {
				const message = `The page did not appear in the web inspector within ${Math.round(timeout / 1000)} s (cold starts took up to 369 s on iOS 27.2)`;
				if (this.app) throw new DeviceDied(`${message}: the browser is treated as dead`);
				throw Error(message);
			}
			await delay(1000);
		}
	}

	/** Checks that the web context in use is still listed before work that must not run twice. */
	private async fresh() {
		const { core } = this;
		if (!(await this.contexts()).some((c) => c.id === core.context)) {
			core.context = undefined;
			await this.toWeb();
		}
	}

	/**
	 * Runs in the web context. Work that only reads (`rerun`) is run again in the page found anew when
	 * the old one went away; other work runs once, in a context checked just before.
	 */
	private async inWeb<T>(work: () => Promise<T>, rerun: boolean): Promise<T> {
		await this.toWeb();
		if (!rerun) await this.fresh();
		try {
			return await work();
		} catch (error) {
			if (!rerun || !lostContext(error)) throw error;
			this.core.context = undefined;
			await this.toWeb();
			return work();
		}
	}

	private script<T>(source: string, rerun: boolean, ...args: unknown[]): Promise<T> {
		return this.inWeb(() => this.driver.execute(source, ...args) as Promise<T>, rerun);
	}

	private doc() {
		return this.script<Doc>(DOC, true);
	}

	private viewport() {
		return this.script<Viewport>(VIEWPORT, true);
	}

	private async ready(timeout = 60000) {
		await until('the document to be interactive', timeout, async () => /interactive|complete/.test((await this.doc()).ready), 250);
	}

	// ---- The page ---------------------------------------------------------------------------------

	/** Navigates, then waits for the next document: a new one, or the same one at a new address. */
	private async navigate(what: string, act: () => Promise<void>, to?: string) {
		await this.snapshot();
		const before = await this.doc();
		if (to) this.core.expected = to;
		await this.inWeb(act, false);
		let now = before;
		await until(
			`a new document after ${what}`,
			60000,
			async () => {
				now = await this.doc();
				return (now.token !== before.token || now.url !== before.url) && /interactive|complete/.test(now.ready);
			},
			200
		);
		this.core.expected = now.url;
	}

	open(url: string) {
		return this.guard('open', async () => {
			await this.navigate(`opening ${url}`, () => this.driver.navigateTo(url), url);
		});
	}

	back() {
		return this.guard('back', () => this.navigate('going back', () => this.driver.back()));
	}

	forward() {
		return this.guard('forward', () => this.navigate('going forward', () => this.driver.forward()));
	}

	reload() {
		return this.guard('reload', () => this.navigate('reloading', () => this.driver.refresh()));
	}

	call<K extends keyof PageApi>(name: K, args: Parameters<PageApi[K]>, options: CallOptions = {}): Promise<Awaited<ReturnType<PageApi[K]>>> {
		return this.guard(`call ${String(name)}`, async () => {
			const timeout = options.timeout ?? 30000;
			const end = Date.now() + timeout;
			const late = () => Error(`${String(name)} did not answer within ${Math.round(timeout / 1000)} s`);
			for (;;) {
				const id = `c${++this.calls}`;
				let answer: Answer;
				try {
					answer = await this.script<Answer>(START, !!options.again, id, name, args);
					while (answer.pending) {
						if (Date.now() > end) throw late();
						await delay(100);
						answer = await this.script<Answer>(POLL, true, id);
					}
				} catch (error) {
					// A navigation can take the script's document away mid-command: asked again only when allowed.
					if (!options.again || error instanceof Abandoned || error instanceof DeviceDied || died(error) || Date.now() > end) throw error;
					await delay(250);
					continue;
				}
				if (answer.missing || answer.gone) {
					if (answer.gone && !options.again) throw Error(`The document unloaded during ${String(name)}`);
					// No bundle yet: the next document is still loading.
					if (Date.now() > end) throw answer.missing ? Error(`The page has no window.__ci.${String(name)}`) : late();
					await delay(250);
					continue;
				}
				if (answer.error !== undefined) throw new PageError(`${String(name)} threw in the page: ${answer.error}`);
				return answer.value as never;
			}
		});
	}

	// ---- The screen -------------------------------------------------------------------------------

	/** The upright screenshot, its pixels per point and its size. */
	private async frame() {
		const { core } = this;
		const file = join(core.results, `.simulator-${++core.shots}.png`);
		try {
			// A busy simulator refuses a picture now and then.
			await retry(3, 1500, () => {
				this.token.check('screenshot');
				return xcrun(['simctl', 'io', core.sim.udid, 'screenshot', '--type=png', file], { timeout: 60000 });
			});
			const png = await orient(await readFile(file), core.state.orientation === 'landscape');
			return { png, size: pngSize(png), scale: await this.pixelScale() };
		} finally {
			await rm(file, { force: true });
		}
	}

	private async pixelScale() {
		const { core } = this;
		if (!core.scale) {
			const info = (await this.driver.execute('mobile: deviceScreenInfo')) as { scale?: number; statusBarSize?: { height?: number } };
			if (!info?.scale) throw Error('XCUITest gave no screen scale');
			core.scale = info.scale;
			core.statusBar = info.statusBarSize?.height ?? 0;
		}
		return core.scale;
	}

	/** The screen in points, the bars over the page and the web views, from the accessibility tree. */
	private async screenPoints() {
		const frame = await this.frame();
		const screen = { width: frame.size.width / frame.scale, height: frame.size.height / frame.scale };
		await this.toNative();
		const xml = await this.driver.getPageSource();
		const { webViews } = nativeElements(xml);
		const bars = nativeBars(xml, screen, this.core.statusBar);
		const webView = webViews.sort((a, b) => b.width * b.height - a.width * a.height)[0];
		return { frame, screen, bars, webView };
	}

	private inPixels(bars: { top: number; bottom: number }) {
		const scale = this.core.scale ?? 1;
		return { top: Math.round(bars.top * scale), bottom: Math.round(bars.bottom * scale) };
	}

	private mappingKey(viewport: Viewport) {
		return mappingKey(viewport, this.core.state.orientation === 'landscape');
	}

	/**
	 * Appium's calibration taps an overlay twice: run on the blank page only, where nothing can be
	 * pressed. Kept per viewport; presses correct it.
	 */
	private async calibrate() {
		if ((await this.doc()).url !== this.core.blank) throw Error('Calibration runs on the blank page only');
		const mapping = await this.inWeb(() => this.driver.execute('mobile: calibrateWebToRealCoordinatesTranslation') as Promise<Mapping>, false);
		this.core.mappings.set(this.mappingKey(await this.viewport()), mapping);
	}

	/** The mapping known for this viewport, or a first estimate from the web view and the bars. */
	private async mapping(viewport: Viewport): Promise<Mapping | undefined> {
		const key = this.mappingKey(viewport);
		const known = this.core.mappings.get(key);
		if (known) return known;
		const { webView, bars } = await this.screenPoints();
		if (!webView) return undefined;
		const guess = estimate(webView, bars.top, viewport);
		this.core.mappings.set(key, guess);
		return guess;
	}

	// ---- Native input ----------------------------------------------------------------------------

	/** Finds the control, paints its markers and finds them on the screen. The markers decide. */
	private async mark(what: { css: string; text?: string }): Promise<{ at: Point; scale: number }> {
		const name = what.text ? `${what.css} "${what.text}"` : what.css;
		for (let attempt = 1; attempt <= 3; attempt++) {
			const sought = await this.call('seek', [what]);
			if (sought !== 'found') throw Error(`${name}: ${sought === 'missing' ? 'not found' : 'disabled'}`);
			const before = await this.call('target', []);
			if (!before) throw Error(`${name}: nothing marked`);
			const map = await this.mapping(before.viewport);
			await this.call('paint', []);
			let result: Markers = { missing: true, screen: { width: 0, height: 0 } };
			let scale = 1;
			try {
				// Screenshots can lag the renderer by a few frames, after a turn above all.
				for (let look = 0; look < 5 && 'missing' in result; look++) {
					if (look) await delay(300);
					const frame = await this.frame();
					scale = frame.scale;
					result = findMarkers(frame.png, map && predict(before.rect, before.viewport, map, scale));
				}
			} finally {
				if (!this.token.abandoned) await this.call('erase', []);
			}
			const after = await this.call('target', []);
			if (!after || !same(before.rect, after.rect)) continue;
			if ('found' in result) {
				if (map) this.core.mappings.set(this.mappingKey(before.viewport), learn(result.found, before.rect, before.viewport, map, scale));
				return { at: result.found, scale };
			}
			throw Error(`${name}: ${explain(result)}`);
		}
		throw Error(`${name} kept moving while it was looked for`);
	}

	locate(what: { css: string; text?: string }) {
		return this.guard('locate', async () => (await this.mark(what)).at);
	}

	press(what: { css: string; text?: string }) {
		return this.guard('press', async () => {
			const { at, scale } = await this.mark(what);
			await this.snapshot();
			const p = toPoints(at, scale);
			await this.driver.execute('mobile: tap', { x: p.x, y: p.y });
			await delay(300);
			// The markers were erased before the press: none may be left over the screen after it.
			if (!markersGone((await this.frame()).png)) throw Error(`Marker pixels are still on the screen after pressing ${what.css}`);
		});
	}

	fill(what: { css: string }, text: string) {
		return this.guard('fill', async () => {
			await this.press(what);
			await until('the software keyboard', 20000, () => this.keyboardShown());
			// The field the keyboard types into; Safari on iPadOS 27 marks none, and the keys then go to
			// whatever has the focus, as a keyboard's would.
			const [field] = await ui.find(this.native, '-ios predicate string', 'hasKeyboardFocus == true');
			if (field) {
				await this.driver.elementClear(field);
				await this.driver.elementSendKeys(field, text);
			} else {
				this.token.check('keys');
				const answer = await fetch(`${this.core.appium.url}/session/${this.driver.sessionId}/keys`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ value: [...text] })
				});
				if (!answer.ok) throw Error(`No key reached ${what.css}: ${await answer.text()}`);
			}
			await delay(500);
			// What the page has is what counts.
			const value = await this.script<string | null>(FOCUSED_VALUE, true);
			if (value !== text) throw Error(`${what.css} holds ${JSON.stringify(value)} after typing ${JSON.stringify(text)}`);
		});
	}

	swipe(from: Point, to: Point, ms = 300) {
		return this.guard('swipe', async () => {
			const scale = await this.pixelScale();
			await ui.flick(this.native, toPoints(from, scale), toPoints(to, scale), ms);
			this.core.mappings.clear();
			await delay(800);
		});
	}

	screenshot(of: 'viewport' | 'screen') {
		return this.guard('screenshot', async () => {
			if (of === 'screen') return (await this.frame()).png;
			const viewport = await this.viewport();
			const { frame, bars, webView } = await this.screenPoints();
			if (!webView) throw Error('No web view on the screen');
			const { box, pixelsPerCss } = viewportBox(webView, bars, viewport, frame.scale, frame.size);
			// At the page's own device pixel ratio, Page Zoom or not.
			const ratio = viewport.devicePixelRatio;
			const size =
				Math.abs(pixelsPerCss - ratio) > 0.01 * ratio
					? { width: Math.round(viewport.visual.width * ratio), height: Math.round(viewport.visual.height * ratio) }
					: undefined;
			return crop(frame.png, box, size);
		});
	}

	// ---- Turning, keyboard, bars, popups ---------------------------------------------------------

	private async readOrientation(): Promise<'portrait' | 'landscape'> {
		return /LANDSCAPE/i.test(await this.driver.getOrientation()) ? 'landscape' : 'portrait';
	}

	private async turn(to: 'portrait' | 'landscape') {
		const { core } = this;
		core.state.orientation = to;
		core.mappings.clear();
		try {
			await this.driver.setOrientation(to === 'landscape' ? 'LANDSCAPE' : 'PORTRAIT');
		} catch (error) {
			// WDA can report a failed turn before UIKit updates; the screen and the page decide below.
			if (!/Unable To Rotate Device/i.test(String(error))) throw error;
		}
		await until(`the device to turn ${to}`, 30000, async () => {
			if ((await this.readOrientation()) !== to) return false;
			const v = await this.viewport();
			return v.innerWidth > v.innerHeight === (to === 'landscape');
		});
		await delay(500);
	}

	private keyboardShown() {
		return this.driver.isKeyboardShown();
	}

	private async hideKeyboard() {
		if (!(await this.keyboardShown())) return;
		await this.driver.hideKeyboard().catch(() => {});
		// Safari's form bar above the keys on iPhone.
		if (await this.keyboardShown()) {
			const [done] = await ui.displayed(this.native, ui.labelled(['Done']));
			if (done) await this.driver.elementClick(done);
		}
		await until('the keyboard to go down', 20000, async () => !(await this.keyboardShown()));
	}

	private async fold() {
		const { bars: before, screen } = await this.screenPoints();
		const x = screen.width / 2;
		await ui.flick(this.native, { x, y: screen.height * 0.67 }, { x, y: screen.height * 0.32 }, 250);
		this.core.mappings.clear();
		await delay(1200);
		const after = (await this.screenPoints()).bars;
		return after.top + after.bottom < before.top + before.bottom - 4;
	}

	/**
	 * Moves the bar: written where the browser reads it, the browser started again (on the blank page,
	 * where the bar is proven), then the page it was on opened again.
	 */
	private async place(where: 'top' | 'bottom' | 'compact') {
		const { core } = this;
		const url = (await this.doc()).url;
		const before = core.state.bars;
		const plan = barsPlan(core.target, core.sim.version, where);
		if ('unsupported' in plan) throw new Unsupported(plan.unsupported);
		// On iPad the bar is at the top either way: the separate tab bar is a row taller than the
		// compact one, measured on the blank page with each.
		const compare = this.ipadSafari() && before !== undefined && before !== where;
		let measured = 0;
		if (compare) {
			await this.reopenNow(core.blank);
			measured = (await this.screenPoints()).bars.top;
		}
		core.state.bars = where;
		const written = await writeBars(core.sim.udid, core.configured, where, this.token);
		if ('unsupported' in written) throw new Unsupported(written.unsupported);
		await this.reopenNow(core.blank);
		const top = await this.proveBars(where, written);
		if (compare) this.proveTabRow(where === 'top' ? top - measured : measured - top, where);
		if (url !== core.blank) await this.open(url);
	}

	private ipadSafari() {
		return this.core.target.browser === 'safari' && isTablet(this.core.target);
	}

	private proveTabRow(taller: number, where: string) {
		if (taller < SEPARATE_TAB_ROW)
			throw Error(`Safari on iPad did not change its tab bar to ${where} (the top bars changed by ${Math.round(taller)} points): EnableStandaloneTabBar is not read`);
	}

	/**
	 * Proves a bar position after the browser started again: the browser kept the values (Safari
	 * removes PreferredCapsuleLayoutStyle values it does not accept, at launch), and the address bar
	 * is at the edge asked for. Returns the top bars' height (points).
	 */
	private async proveBars(where: 'top' | 'bottom' | 'compact', written: { plist: string; values: Record<string, number | boolean | string> }) {
		const { core } = this;
		for (const [key, value] of Object.entries(written.values)) {
			const read = await readDefault(core.sim.udid, written.plist, key, this.token);
			if (!defaultsEqual(read, value)) throw Error(`${core.target.browser} did not keep ${key} = ${value} at launch (it reads ${read ?? 'nothing'})`);
		}
		const { bars } = await this.screenPoints();
		if (!this.ipadSafari()) {
			const edge = barEdge(where);
			const onEdge = edge === 'top' ? bars.top > bars.bottom : bars.bottom > bars.top;
			if (!onEdge) throw Error(`The address bar is not at the ${edge} (${where}): bars ${Math.round(bars.top)} points above, ${Math.round(bars.bottom)} below`);
		}
		return bars.top;
	}

	/** At launch: the configuration's bar position exists here and took effect. */
	async prepare() {
		const { core } = this;
		if (core.target.browser === 'safari' && !(await cameraIsDenied(core.sim.udid, this.token))) {
			// Its database exists now that Safari loaded the blank page; written with Safari stopped.
			await this.sim().terminateApp(SAFARI);
			await cameraDenied(core.sim.udid, true, this.token);
			await this.reopenNow(core.blank);
		}
		const where = core.screen.bars;
		if (!where) return;
		const plan = barsPlan(core.target, core.sim.version, where);
		if ('unsupported' in plan) throw Error(`The configuration's bar position: ${plan.unsupported}`);
		const written = await writeBars(core.sim.udid, core.configured, where, this.token);
		if ('unsupported' in written) throw Error(written.unsupported);
		await this.reopenNow(core.blank);
		const top = await this.proveBars(where, written);
		if (this.ipadSafari()) {
			// Proven against the other layout: Safari started with each in turn.
			const other = where === 'top' ? 'compact' : 'top';
			const switched = await writeBars(core.sim.udid, core.configured, other, this.token);
			if ('unsupported' in switched) throw Error(switched.unsupported);
			await this.reopenNow(core.blank);
			const otherTop = await this.proveBars(other, switched);
			await writeBars(core.sim.udid, core.configured, where, this.token);
			await this.reopenNow(core.blank);
			this.proveTabRow(where === 'top' ? top - otherTop : otherTop - top, where);
		}
	}

	private async answer(): Promise<string[]> {
		const answered: string[] = [];
		const page = new Set(await ui.find(this.native, '-ios class chain', PAGE_BUTTONS));
		for (const popup of POPUPS) {
			if (!(await ui.displayed(this.native, popup.find)).length) continue;
			if (popup.keyboardDown && (await this.keyboardShown())) continue;
			const decline = (await ui.displayed(this.native, buttons(popup))).find((id) => !page.has(id));
			if (!decline) continue;
			await this.driver.elementClick(decline);
			answered.push(popup.name);
			await delay(800);
		}
		return answered;
	}

	private async windows(): Promise<string[]> {
		const names: string[] = [];
		for (const id of await ui.displayed(this.native, WINDOWS)) names.push((await ui.labelOf(this.native, id)) || 'An untitled alert or sheet');
		return names;
	}

	// ---- Settings ---------------------------------------------------------------------------------

	async sees() {
		return this.script<Sees>(SEES, true);
	}

	/**
	 * Applies settings, recording each before it is tried (a failure half way leaves `reset` knowing
	 * what to put back), then proves what the page can see.
	 */
	private async change(settings: Partial<Settings>) {
		const { core } = this;
		const safari = core.target.browser === 'safari';
		let relaunch = false;
		if (settings.forcedColors) throw new Unsupported('iOS has no forced colours');
		// Desktop browsers' font settings: phones have none (text size is textScale).
		if (settings.fontSize !== undefined && settings.fontSize !== 16) throw new Unsupported(`iOS browsers have no default font size setting (asked for ${settings.fontSize})`);
		if (settings.minimumFontSize !== undefined && settings.minimumFontSize !== 0)
			throw new Unsupported(`iOS browsers have no minimum font size setting (asked for ${settings.minimumFontSize})`);
		if (settings.pointer === 'fine') throw new Unsupported('The simulator has no fine pointer to give the page');
		if (settings.colorScheme && settings.colorScheme !== core.state.colorScheme) {
			core.state.colorScheme = settings.colorScheme;
			await this.sim().setAppearance(settings.colorScheme);
		}
		if (settings.textScale !== undefined && settings.textScale !== core.state.textScale) {
			const changed = contentSize(settings.textScale) !== contentSize(core.state.textScale);
			core.state.textScale = settings.textScale;
			if (changed) {
				await this.sim().setContentSize(contentSize(settings.textScale));
				await delay(1000);
			}
		}
		if (settings.reducedMotion !== undefined && settings.reducedMotion !== core.state.reducedMotion) {
			core.state.reducedMotion = settings.reducedMotion;
			await this.sim().spawnProcess(['defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-int', settings.reducedMotion ? '1' : '0']);
			relaunch = true;
		}
		if (settings.timeZone !== undefined && settings.timeZone !== core.state.timeZone) {
			core.state.timeZone = settings.timeZone;
			// Read by the browser's processes when they start.
			await this.sim().spawnProcess(['launchctl', 'setenv', 'TZ', settings.timeZone]);
			relaunch = true;
		}
		if (relaunch) await this.reopenNow((await this.doc()).url);
		await this.proveSettings(settings);
		if (settings.zoom !== undefined && settings.zoom !== core.state.zoom.percent) {
			if (!safari) throw new Unsupported(`${core.target.browser} on iOS has no page zoom this suite can set`);
			const width = (await this.viewport()).innerWidth;
			core.state.zoom = { percent: settings.zoom, origin: new URL((await this.doc()).url).origin };
			const from = await ui.zoom(this.native, settings.zoom);
			core.mappings.clear();
			await this.ready();
			await this.proveZoom(width, from, settings.zoom);
		}
		if (settings.desktopSite !== undefined && settings.desktopSite !== core.state.desktopSite.on) {
			if (!safari) throw new Unsupported(`${core.target.browser} on iOS has no desktop site this suite can ask for`);
			core.state.desktopSite = { on: settings.desktopSite, origin: new URL((await this.doc()).url).origin };
			await ui.desktopSite(this.native, settings.desktopSite);
			core.mappings.clear();
			await this.ready();
			await this.proveDesktopSite(settings.desktopSite);
		}
	}

	/** Page Zoom proven in the page: its viewport is as many CSS pixels narrower as the zoom is larger. */
	private async proveZoom(before: number, from: number, to: number) {
		const expected = (before * from) / to;
		let width = 0;
		try {
			await until(`the page at ${to}% Page Zoom`, 10000, async () => {
				width = (await this.viewport()).innerWidth;
				return zoomed(width, expected);
			});
		} catch (error) {
			if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
			throw Error(`Page Zoom ${to}%: the page is ${width} CSS pixels wide, not about ${Math.round(expected)}`);
		}
	}

	/** The desktop or mobile site proven in the page: Safari asks for the desktop site as a Mac. */
	private async proveDesktopSite(desktop: boolean) {
		let agent = '';
		try {
			await until(`the ${desktop ? 'desktop' : 'mobile'} site`, 15000, async () => {
				agent = await this.script<string>(USER_AGENT, true);
				return desktopAgent(agent) === desktop;
			});
		} catch (error) {
			if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
			throw Error(`Asked for the ${desktop ? 'desktop' : 'mobile'} site, the page says it runs in ${agent}`);
		}
	}

	/** What the page sees must be what was set: theme, motion, time zone. */
	private async proveSettings(settings: Partial<Settings>) {
		const wanted = settings.colorScheme !== undefined || settings.reducedMotion !== undefined || settings.timeZone !== undefined;
		if (!wanted) return;
		let seen: Sees | undefined;
		try {
			await until('the page to see the settings', 10000, async () => {
				seen = await this.sees();
				return (
					(settings.colorScheme === undefined || seen.dark === (settings.colorScheme === 'dark')) &&
					(settings.reducedMotion === undefined || seen.reducedMotion === settings.reducedMotion) &&
					(settings.timeZone === undefined || seen.timeZone === settings.timeZone)
				);
			});
		} catch (error) {
			if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
			throw Error(`The page does not see the settings applied: ${JSON.stringify(settings)}; it sees ${JSON.stringify(seen)}`);
		}
	}

	/** Puts back what a scenario changed: per-site settings on their site, the rest anywhere. */
	private async restore() {
		const { core } = this;
		const base = core.baseline();
		const state = core.state;
		if (state.timeZone !== undefined) {
			await this.sim().spawnProcess(['launchctl', 'unsetenv', 'TZ']);
			state.timeZone = undefined;
			await this.reopenNow(core.blank);
			// Back to what the page saw at launch.
			if (core.pageTimeZone) await this.proveSettings({ timeZone: core.pageTimeZone });
		}
		if (state.bars !== base.bars) {
			if (base.bars) await this.place(base.bars);
			else if (state.bars) {
				// The configuration names no position: the browser keeps its own layout.
				const moved = state.bars;
				state.bars = undefined;
				if (await unwriteBars(core.sim.udid, core.configured, moved, this.token)) await this.reopenNow(core.blank);
			}
		}
		for (const [key, origin] of [
			['zoom', state.zoom.percent !== base.zoom.percent ? state.zoom.origin : undefined],
			['desktopSite', state.desktopSite.on !== base.desktopSite.on ? state.desktopSite.origin : undefined]
		] as const) {
			if (!origin) continue;
			await this.open(`${origin}/__ci/blank`);
			// The menu reads its own state: asked for the baseline, it moves there from wherever it is.
			if (key === 'zoom') {
				const width = (await this.viewport()).innerWidth;
				const from = await ui.zoom(this.native, base.zoom.percent);
				await this.ready();
				await this.proveZoom(width, from, base.zoom.percent);
				state.zoom = { percent: base.zoom.percent };
			} else {
				await ui.desktopSite(this.native, base.desktopSite.on);
				await this.ready();
				await this.proveDesktopSite(base.desktopSite.on);
				state.desktopSite = { on: base.desktopSite.on };
			}
		}
		await this.change({ colorScheme: base.colorScheme, textScale: base.textScale, reducedMotion: base.reducedMotion });
	}

	// ---- Windows of the iPad ---------------------------------------------------------------------

	private async setWindow(mode: WindowMode) {
		const { core } = this;
		const modes = windowModes(core.sim.version, core.target.device);
		if (!modes.includes(mode)) throw new Unsupported(`iPadOS ${core.sim.version} has no ${mode} this suite can drive`);
		const from = core.state.window;
		if (mode === from) return;
		core.state.window = mode;
		core.mappings.clear();
		if (parseVersion(core.sim.version).major >= 26) {
			const option = { full: 'Full Screen Apps', 'ipados-windows': 'Windowed Apps', 'stage-manager': 'Stage Manager' }[mode as 'full'];
			await ui.settings(this.native, 'Multitasking & Gestures', option).catch((error: Error) => {
				// Listed by model in versions.ts, proven here: a wrong list fails the run, naming the iPad.
				if (mode === 'stage-manager' && /is not on the screen/.test(error.message))
					throw ui.noStageManager(core.target.device, core.sim.version, 'Settings (Multitasking & Gestures)');
				throw error;
			});
		} else {
			if (from === 'stage-manager') await ui.stageManager(this.native, false, core.target.device, core.sim.version);
			// Out of Split View or Slide Over first: the menu offers each mode from full screen.
			else if (from !== 'full') await ui.multitask(this.native, 'full');
			if (mode === 'stage-manager') await ui.stageManager(this.native, true, core.target.device, core.sim.version);
			else if (mode !== 'full') await ui.multitask(this.native, mode as 'split-half');
		}
		await delay(1000);
		const own = await ui.appWindow(this.native);
		const { screen } = await this.screenPoints();
		if (!windowFits(mode, own, screen))
			throw Error(`The browser's window is ${Math.round(own.width)}x${Math.round(own.height)} on a ${Math.round(screen.width)}x${Math.round(screen.height)} screen: not ${mode}`);
		core.context = undefined;
		await this.toWeb();
	}

	/** iPadOS 26 windows: the corner dragged until the page's viewport has the size asked for. */
	private async resize(width: number, height: number, ratio?: number) {
		const { core } = this;
		if (core.state.window !== 'ipados-windows') throw Error('Only a browser in an iPadOS window can be resized: set the windowing to ipados-windows first');
		let viewport = await this.viewport();
		if (ratio !== undefined && ratio !== viewport.devicePixelRatio) throw Error(`A real window keeps the screen's device pixel ratio (${viewport.devicePixelRatio}), not ${ratio}`);
		for (let attempt = 0; attempt < 4 && (Math.abs(viewport.innerWidth - width) > 1 || Math.abs(viewport.innerHeight - height) > 1); attempt++) {
			const { webView } = await this.screenPoints();
			const pointsPerCss = webView ? webView.width / viewport.visual.width : 1;
			await ui.resizeWindow(this.native, (width - viewport.innerWidth) * pointsPerCss, (height - viewport.innerHeight) * pointsPerCss);
			core.mappings.clear();
			core.context = undefined;
			viewport = await this.viewport();
		}
		if (Math.abs(viewport.innerWidth - width) > 1 || Math.abs(viewport.innerHeight - height) > 1)
			throw Error(`iPadOS gave the window a ${viewport.innerWidth}x${viewport.innerHeight} viewport, not ${width}x${height}`);
	}

	// ---- Tabs the page opens ----------------------------------------------------------------------

	/** The web views there now: what a tab opened by the next action is told apart from. */
	private async snapshot() {
		this.core.before = new Set((await this.contexts()).map((c) => c.id));
	}

	/**
	 * The tab the last press or navigation opened: the browser's page that was not there before it
	 * (by its address when several are new), once its document is interactive. Same lease; closed by
	 * `reset`; it is in front, so native input reaches it.
	 */
	private async openedTab(): Promise<Device> {
		const { core } = this;
		if (core.target.browser === 'wkwebview')
			throw Error(
				'The WKWebView test app loads window.open into its one web view (apps/WKWebView/main.swift): no second window opens, and the page that opened it is gone'
			);
		const before = core.before;
		if (!before) throw Error('No press or navigation came before: nothing can have opened a tab');
		let chosen: WebContext | undefined;
		let handedOver = false;
		try {
			await until('the page the last action opened', 30000, async () => {
				const fresh = (await this.contexts()).filter((c) => c.id.startsWith('WEBVIEW') && !before.has(c.id));
				// SFSafariViewController has no tabs: a window it hands to Safari is Safari's page.
				handedOver = core.target.browser === 'sfsafariviewcontroller' && fresh.some((c) => c.bundleId === SAFARI);
				chosen = pickOpened(fresh.filter(core.page));
				return !!chosen;
			});
		} catch (error) {
			if (error instanceof Abandoned || error instanceof DeviceDied || !/Timed out/.test(String(error))) throw error;
			if (handedOver) throw Error('SFSafariViewController handed the new window to Safari: the app has no second window, and the page lost its opener');
			throw Error(
				`No new page in the web inspector 30 s after the last action (${core.target.browser}): the window did not open, opened in the same view, or is not inspectable`
			);
		}
		const id = chosen!.id;
		core.extra.add(id);
		const tab: IosDevice = new IosDevice(core, { ...this.info }, (c) => c.id === id, this.token, this.app, async () => {
			// A window the page opened may close itself; its opener's page is found again.
			await tab.script('window.close(); return true', false).catch((error: Error) => {
				if (error instanceof Abandoned) throw error;
			});
			core.extra.delete(id);
			core.context = undefined;
		});
		core.context = undefined;
		core.expected = chosen!.url;
		await tab.toWeb(60000);
		await tab.ready();
		return tab;
	}

	/** Between scenarios: tabs the page opened are closed, by starting the browser again on one page. */
	private async closeTabs() {
		const { core } = this;
		const pages = (await this.contexts()).filter((c) => c.id.startsWith('WEBVIEW') && core.page(c) && (!c.url || /^https?:/.test(c.url)));
		if (pages.length > 1 || core.extra.size) await this.reopenNow(core.blank);
		core.extra.clear();
	}

	// ---- Installed web app (iOS 26 and later) ----------------------------------------------------

	private async installWebApp(url: string): Promise<Device> {
		const { core } = this;
		if (core.installed) await core.installed.close();
		// Icons of earlier installs go; SpringBoard forgets them when it starts again.
		if (await removeWebClips(core.sim.udid, this.token)) {
			await this.sim().spawnProcess(['launchctl', 'stop', 'com.apple.SpringBoard']);
			await delay(5000);
			await this.driver.execute('mobile: activateApp', { bundleId: SAFARI });
			core.context = undefined;
		}
		await this.open(url);
		// A name of its own, so its icon is the one opened whatever else is on the Home Screen.
		const name = `CI app ${++core.installs}`;
		await ui.addToHomeScreen(this.native, name);
		const app: IosDevice = new IosDevice(
			core,
			{ ...this.info, screen: `${this.info.screen}, Home Screen web app` },
			(c) => !!c.bundleId && c.bundleId !== SAFARI,
			this.token,
			undefined,
			async () => {
				core.installed = undefined;
				await this.driver.execute('mobile: pressButton', { name: 'home' });
				await this.driver.execute('mobile: activateApp', { bundleId: SAFARI });
				core.context = undefined;
				core.mappings.clear();
			}
		);
		core.installed = app;
		core.context = undefined;
		core.expected = url;
		await app.toWeb(120000);
		await app.ready();
		return app;
	}

	// ---- Lifecycle --------------------------------------------------------------------------------

	reset() {
		return this.guard('reset', async () => {
			const { core } = this;
			if (core.installed && core.installed !== this) await core.installed.close();
			if (this.windowing && core.state.window !== 'full') await this.setWindow('full');
			await this.restore();
			const turned = core.screen.turned ? 'landscape' : 'portrait';
			if ((await this.readOrientation()) !== turned || core.state.orientation !== turned) await this.turn(turned);
			await this.hideKeyboard();
			await this.closeTabs();
			await this.open(core.blank);
			// Without it presses start from an estimate; the markers still decide.
			await this.calibrate().catch((error: Error) => {
				if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
				console.warn(`No calibration: ${error.message}`);
			});
		});
	}

	lease() {
		const token = new Token('lease');
		return Object.assign(this.view(token), { abandon: () => token.abandon() });
	}

	/** Quickly, through a lease of its own, abandoned when the answer is late: nothing keeps running. */
	async alive() {
		this.token.check('alive');
		const token = new Token('liveness check');
		const probe = this.view(token);
		let timer: NodeJS.Timeout | undefined;
		try {
			return await Promise.race([
				probe.script<number>('return 1', true).then(
					(one) => one === 1,
					() => false
				),
				new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), 15000)))
			]);
		} finally {
			clearTimeout(timer);
			token.abandon();
		}
	}

	/**
	 * A dead browser comes back on the blank page: the evidence of its death is kept, the simulator is
	 * rebooted (its graphics may have gone with the browser) and configured again as provisioning left
	 * it, and a new session starts.
	 */
	restart() {
		return this.guard('restart', async () => {
			const { core } = this;
			await collectCrashes(core.sim.udid, join(core.results, `restart-${++core.restarts}`), core.since, this.token).catch((error: Error) => {
				if (error instanceof Abandoned) throw error;
			});
			core.since = new Date();
			await this.filmStop().catch((error: Error) => {
				if (error instanceof Abandoned) throw error;
			});
			await Promise.race([this.driver.deleteSession().catch(() => {}), delay(15000)]);
			this.token.check('restart');
			core.installed = undefined;
			core.scale = undefined;
			await reboot(core.sim.udid, core.configured, this.token);
			// What a reboot keeps (Safari's per-site settings, accessibility defaults, iPadOS 26's
			// windowing setting) stays known, so that `reset` puts it back; the rest is the configuration's.
			const before = core.state;
			core.state = {
				...core.baseline(),
				reducedMotion: before.reducedMotion,
				zoom: before.zoom,
				desktopSite: before.desktopSite,
				window: parseVersion(core.sim.version).major >= 26 ? before.window : 'full'
			};
			await core.session();
			await show(core, this.sim());
			await this.reset();
			await this.prepare();
		});
	}

	reopen(url: string) {
		return this.guard('reopen', () => this.reopenNow(url));
	}

	/** The browser ended and started fresh at the address: Safari with no tab restored. */
	private async reopenNow(url: string) {
		const { core } = this;
		const bundle = core.bundle;
		await this.sim().terminateApp(bundle).catch(() => {});
		await delay(1500);
		core.context = undefined;
		core.expected = url;
		core.mappings.clear();
		if (core.target.browser === 'safari') {
			await clearSafariTabs(core.sim.udid, this.token);
			await this.sim().openUrl(url);
		} else {
			// The apps start again with their launch arguments; Firefox then opens the address.
			await this.driver.execute('mobile: launchApp', { bundleId: bundle, arguments: launchArguments(core.target, url) });
			if (core.target.browser === 'firefox') await this.sim().openUrl(openUrl(core.target, url));
		}
		await this.toWeb();
		await this.ready();
	}

	async close() {
		this.token.check('close');
		if (this.onClose) return this.onClose();
		const { core } = this;
		await this.filmStop().catch((error: Error) => {
			if (error instanceof Abandoned) throw error;
			console.warn(`The last film was not finished: ${error.message}`);
		});
		await Promise.race([this.driver.deleteSession().catch(() => {}), delay(30000)]);
		this.token.check('close');
		await core.appium.stop();
	}

	// ---- Films ------------------------------------------------------------------------------------

	private async filmStart(file: string) {
		const { core } = this;
		await this.filmStop();
		const raw = `${file}.raw.mp4`;
		this.token.check('film');
		const child = spawn('xcrun', ['simctl', 'io', core.sim.udid, 'recordVideo', '--codec=h264', '--force', raw], { stdio: ['ignore', 'pipe', 'pipe'] });
		const film: Film = { child, raw, out: file, landscape: core.state.orientation === 'landscape' };
		core.film = film;
		const kill = () => child.kill('SIGKILL');
		process.once('exit', kill);
		child.once('exit', () => process.off('exit', kill));
		let said = '';
		await new Promise<void>((resolve, reject) => {
			// simctl says when it records; one that says nothing is given ten seconds.
			const timer = setTimeout(resolve, 10000);
			const hear = (chunk: Buffer) => {
				said = (said + chunk.toString()).slice(-4000);
				if (/Recording started/i.test(said)) {
					clearTimeout(timer);
					resolve();
				}
			};
			child.stdout?.on('data', hear);
			child.stderr?.on('data', hear);
			child.once('error', (error) => {
				clearTimeout(timer);
				if (core.film === film) core.film = undefined;
				reject(error);
			});
			child.once('exit', (code) => {
				clearTimeout(timer);
				if (core.film === film) core.film = undefined;
				reject(Error(`simctl stopped recording at once (${code}): ${said.slice(-500)}`));
			});
		});
	}

	/** Ends the recording and makes the film small and upright; a raw film is kept if that fails. */
	private async filmStop() {
		this.token.check('film');
		const film = this.core.film;
		this.core.film = undefined;
		if (!film) return;
		const { child } = film;
		if (child.exitCode === null && child.signalCode === null) {
			// simctl finishes the file on an interrupt.
			child.kill('SIGINT');
			await Promise.race([new Promise((done) => child.once('exit', done)), delay(20000)]);
			if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
		}
		try {
			const size = videoSize(await runFfmpeg(['-hide_banner', '-i', film.raw], 60000, true));
			await runFfmpeg(encodeArgs(film.raw, film.out, needsTurn(size, film.landscape)));
			await rm(film.raw, { force: true });
		} catch (error) {
			await rename(film.raw, film.out).catch(() => {});
			throw Error(`The film was kept as simctl recorded it: ${(error as Error).message}`);
		}
	}
}

function explain(result: Markers) {
	if ('missing' in result) return `no marker pixels on the ${result.screen.width}x${result.screen.height} screen (keyboard, bars or a sheet over it?)`;
	if ('covered' in result) return `partly covered: ${result.seen} of the marker colours seen`;
	if ('ambiguous' in result) return `${result.count} copies of the control on the screen`;
	return 'found';
}


/** For the unit tests of leases: the device's classes, built around a stand-in driver. */
export const internals = { Core, IosDevice };
