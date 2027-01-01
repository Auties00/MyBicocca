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
// What is set is proven: settings are read back in the page (settings.ts), bar positions are read
// back from the browser's plist and measured on the screen (bars.ts), window modes are measured
// (windows.ts), typed text is read back. Anything not as asked for throws. The page gets only the
// fixed scripts of scripts.ts; films are film.ts's.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { timed, wait as delay, writeTiming } from './timing.ts';
import { remote } from 'webdriverio';
import { IOS_DRAWS_MAP } from '../../config/ios.ts';
import { keepsKeyboardMark } from '../../config/ios.ts';
import type { Screen } from '../../config/schema.ts';
import type { ScenarioEvent } from '../../contracts/outcome.ts';
import { machineWork } from '../../core/errors.ts';
import { messageOf } from '../../errors.ts';
import { PLACE_MARK, TARGET, type Band, type Rect, type Viewport } from '../../page/contract.ts';
import type { Inspected } from '../../page/inspect.ts';
import type { PageApi } from '../../page/index.ts';
import type { Site } from '../../site/contract.ts';
import {
	Abandoned,
	DeviceDied,
	DeviceFault,
	describeControl,
	NotPressable,
	PressCovered,
	type CallOptions,
	type Device,
	type DeviceInfo,
	type Point,
	type WindowMode
} from '../device.ts';
import { armClick, pressedAgain, pressEnded, pressError, type NoClick, type PressMissed } from '../clicked.ts';
import { explanations, type Explanation } from './pressAgain.ts';
import { FirstTapArm, lostClick, lostFirstTap } from './firstTap.ts';
import { holdsStill, LIFT_EDGE, standing, viewText } from '../native.ts';
import { allOneColour } from '../picture/oneColour.ts';
import { explainMarkers, findMarkers, markerBlobs, markersGone, marksStayed, type Markers } from '../picture/markers.ts';
import { cut } from '../picture/picture.ts';
import { Frame } from './frame.ts';
import { Appium } from './appium.ts';
import { fold, place, prepareBars } from './bars.ts';
import { WEBVIEW_TIMEOUT, bundleOf, capabilities, launchArguments, openUrl, wdaPort } from './capabilities.ts';
import { filmStart, filmStop, type Film } from './film.ts';
import { firefoxOwn, NotListed, openFirstPage, withoutHash } from './firefoxOpen.ts';
import { readLoadOff } from './loadOff.ts';
import { inFront, whileListed } from './inspectorWatch.ts';
import { fingerLost, MOST_LOST, touchLog } from './lostFinger.ts';
import {
	aboveFormBar,
	estimate,
	formBar,
	learn,
	mappingKey,
	marksPlace,
	nativeBars,
	nativeControls,
	nativeElements,
	predict,
	same,
	screenBand,
	toPoints,
	viewportBox,
	type Mapping
} from './geometry.ts';
import { Token, guarded } from './lease.ts';
import { askStill, STILL_ASK_MS, touchBounded, wdaProcesses } from './touchBound.ts';
import { Timeout, within } from '../../time.ts';
import { ownLines, saidAbout, takeOwn } from './ownScripts.ts';
import { CAMERA_REFUSED, CLOSERS, COVERS, PAGE_BUTTONS, POPUPS, PageError, buttons, died, lostContext, pickContext, starting, TAB_GONE_MS, tabMissing, type WebContext } from './popups.ts';
import {
	cameraDenied,
	cameraIsDenied,
	clearFirefoxTabs,
	clearSafariTabs,
	collectCrashes,
	collectWdaFailure,
	gpuCrashSince,
	provisioned,
	reboot,
	type Provisioned
} from './provision.ts';
import { BLUR, DOC, FIELD_COVER, FOCUSED_VALUE, inOpened, KEEP_OPENED, LANDSCAPE, MARKED_FOCUSED, POLL, SEES, START, TYPING_ROOM, VIEWPORT, type Answer, type Doc, type Sees, type TypingRoom } from './scripts.ts';
import { change, hostZone, restore } from './settings.ts';
import { SheetKeys } from './sheetKeys.ts';
import { beforeBrowser, retry, run, simctl, until, xcrun } from './shell.ts';
import * as ui from './ui.ts';
import {
	APPS,
	LISTED_WITHIN,
	SAFARI,
	answersWithin,
	describeScreen,
	isTablet,
	parseVersion,
	safariStarts,
	startUntilListed,
	windowModes,
	type IosTarget
} from './versions.ts';
import { closeTabs, installWebApp, openedTab, resize, setWindow, severalApps } from './windows.ts';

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

/** The least of a control that must show above Safari's form bar to be pressed there (px): WCAG 2.2's target size. */
const PRESSABLE = 24;
/** How long a newly listed page may take to be chosen, on the way back to our own (Appium gives its target 30 s). */
const FOLLOW_MS = 60_000;

const NATIVE = 'NATIVE_APP';
/** A host command or gesture slower than this is logged, with its time. */
const SLOW_MS = 5000;
/** Pictures taken anew, at most, of a screen all one colour before the placing marks are drawn over it. */
const BLANK_LOOKS = 5;
/** How long several pages without an address are taken for a browser that is only starting (popups.ts). */
const NAMELESS_MS = 10000;
/** How often a command looks for a crash of the GPU stand-in while it waits. */
const GPU_POLL_MS = 10000;
/** Commands that run while the crash is known and its evidence collected: not cut short by it. */
const GPU_UNWATCHED = new Set(['restart', 'close', 'crashes', 'alive']);
/** How long the menu of the minimized keyboard's bar may take to open: 2 s on a slow Mac (CI run 52676678460). */
const BAR_MENU = 5000;
/** The keyboard did not go down when it was put away. */
class KeysStayed extends Error {
	override name = 'KeysStayed';
}

/**
 * How long a script in the page may take, in ms. The page's functions answer at once or are asked again, and the
 * slowest answer in CI run 52878852159 took 34 s; the ones that hung took 540, 732 and 818 s, up to the scenario's end.
 */
export const SCRIPT_LIMIT = 120_000;
/** How long a tab the page opened is left alone after a press in it, which may close it (`press`). */
const TAB_CLOSES_MS = 1500;

/** Safari's own Page Zoom. */
const ZOOM_DEFAULT = 100;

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

/**
 * Page-to-screen mappings, per viewport (`mappingKey`: the orientation and the viewport's size, so a
 * page zoom or a window of another size has a key of its own). `calibrated` holds the keys Appium's
 * calibration measured; any other mapping set under a key (a first estimate, or one the markers taught)
 * takes the key out of it. Everything that moves the page on the screen (bars placed, page zoom or
 * desktop site, a window mode or size, a turn, a new session) clears them all; folding the bars drops
 * only what is not calibrated, as the next scenario starts on the blank page with the bars out again.
 * A mapping only tells the markers where to look first: what is pressed is where they are found.
 */
export class Mappings extends Map<string, Mapping> {
	readonly calibrated = new Set<string>();
	override set(key: string, mapping: Mapping, calibrated = false) {
		if (calibrated) this.calibrated?.add(key);
		else this.calibrated?.delete(key);
		return super.set(key, mapping);
	}
	override delete(key: string) {
		this.calibrated.delete(key);
		return super.delete(key);
	}
	override clear() {
		this.calibrated.clear();
		super.clear();
	}
	/** Drops every mapping that is not Appium's own calibration (after the bars fold). */
	dropGuesses() {
		for (const key of [...this.keys()]) if (!this.calibrated.has(key)) super.delete(key);
	}
}

/** The simulator, the session and what every view of the device shares. */
export class Core {
	browser!: WebdriverIO.Browser;
	context?: string;
	/** The chooser the current web context was picked for. */
	owner?: Chooser;
	/** The address last opened: which page is the browser's when several are listed. */
	expected?: string;
	scale?: number;
	statusBar = 0;
	readonly mappings = new Mappings();
	/** The screen in points by orientation (`screenPoints`): its size changes with nothing else. */
	readonly screens = new Map<string, { width: number; height: number }>();
	/** The browser's own pages, whatever tab. */
	page!: Chooser;
	/** The web views there before the last press or navigation: what `opened` compares with. */
	before?: Set<string>;
	/** Nothing of the browser's own was over the page as the last scenario ended (`windows`). */
	clear = false;
	/** The form of Add to Home Screen may still be open: the next `reset` starts the browser again (windows.ts `installWebApp`). */
	formLeft = false;
	/** The web views listed when the suite last chose its web context, or last saw it kept. */
	listed = new Set<string>();
	/** Tabs the page opened and `opened` followed: not the browser's main page. */
	readonly extra = new Set<string>();
	/** Whether a window the page opened may be open without the inspector listing it (`openedTab`). */
	unseenTab = false;
	state: State;
	film?: Film;
	installed?: IosDevice;
	installs = 0;
	restarts = 0;
	shots = 0;
	/** Since when crash evidence belongs to this browser. */
	since = new Date();
	/**
	 * The time zone the page saw at launch, before any scenario set one: what `reset` puts back. It
	 * is the host's (the runner's, usually UTC), not HOME_TIME_ZONE: setting that at launch would
	 * cost a browser restart per configuration (the Mac's own zone, settings.ts `hostZone`).
	 */
	pageTimeZone?: string;
	/** The host Mac's time zone before the suite set one (settings.ts `hostZone`): what is put back. */
	hostZone?: string;
	/** Whether a keyboard was seen since the browser was started (`openUnmarked`). */
	keyboardSeen = false;
	/** How many times what showed instead of the on-screen keyboard was kept (`keysUp`). */
	keyboardEvidence = 0;
	/** How many times what showed while no page reached the web inspector was kept (`toWeb`). */
	inspectorEvidence = 0;
	/**
	 * Whether the next press may be Safari's lost tap (`firstTapLost`): armed by the first move to compact,
	 * used up by the press after it, lost or not. The simulator's, whatever view presses: kept when Safari
	 * starts again; a reboot gives none back.
	 */
	readonly firstTap: FirstTapArm;
	/** How many presses were made again because the simulator lost their finger (`fingerLost`): the simulator's, for the whole job. */
	lostFingers = 0;
	/**
	 * How often Safari was started afresh for a keyboard (`openWithoutMark`). The simulator loses a lift more often in
	 * the scenarios after one: 11 in some 50 on iPhones with iOS 26.0, an empty tap first or not (1 Jan 2027). So each
	 * allows one more press made again; the simulator's own log has to say so of every one all the same.
	 */
	afresh = 0;
	/** How many presses were made again because Safari gave no click after the mouse's events (`lostClick`), for the whole job. */
	lostClicks = 0;
	readonly touchLog = (from: number) => touchLog(this.sim.udid, from);
	/** The keyboard by the page's word, in Safari's in-app sheet alone (`pageHasKeys`): every lease's, as the page is. */
	readonly sheetKeys?: SheetKeys;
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
		this.firstTap = new FirstTapArm(target, `iOS ${sim.version}`, screen.bars);
		if (target.browser === 'sfsafariviewcontroller') this.sheetKeys = new SheetKeys();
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
		const started = new Date();
		try {
			this.browser = await remote({
				hostname: '127.0.0.1',
				port: this.appium.port,
				path: '/',
				capabilities: capabilities(this.target, { udid: this.sim.udid, version: this.sim.version, wda: this.sim.wda, blank: this.blank }) as WebdriverIO.Capabilities,
				connectionRetryCount: 0,
				connectionRetryTimeout: 20 * 60000,
				logLevel: 'warn'
			});
		} catch (error) {
			// A session that WDA never answered (xcodebuild's failure, or the client giving up on it first).
			if (/WebDriverAgent|xcodebuild|UND_ERR_SOCKET/.test(messageOf(error)))
				await collectWdaFailure(this.sim.udid, this.sim.wda, this.results, started).catch((e: unknown) =>
					console.log(`The evidence of WDA's failure was not collected: ${messageOf(e)}`)
				);
			throw error;
		}
		await this.browser.setTimeouts(0, 120000, 30000);
	}
}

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
		if (target.browser === 'firefox') await device.openFirefox();
		await device.reset();
		core.pageTimeZone = (await device.sees()).timeZone;
		await device.prepare();
	} catch (error) {
		await device.close().catch(() => {});
		throw error;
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
	// Firefox's own pages (its translations engine, its home) are never the test's (firefoxOpen.ts).
	if (target.browser === 'firefox') return (c) => (!c.bundleId || c.bundleId === bundleOf(target)) && !firefoxOwn(c.url);
	return (c) => !c.bundleId || c.bundleId === bundleOf(target);
}

async function describe(core: Core): Promise<DeviceInfo> {
	const { target, sim } = core;
	const app = (await beforeBrowser(() => simctl(sim.udid).appInfo(core.bundle))) as unknown as Record<string, unknown>;
	const version = String(app.CFBundleShortVersionString ?? app.CFBundleVersion ?? sim.version);
	return {
		platform: 'ios',
		browser: target.browser,
		browserVersion: version,
		...(target.browser === 'safari' ? {} : { basedOn: `WebKit (iOS ${sim.version})` }),
		system: `iOS ${sim.version}`,
		device: target.device,
		screen: describeScreen(target, core.screen, !IOS_DRAWS_MAP),
		touch: true
	};
}

export class IosDevice implements Device {
	/** The document whose screen stayed one colour through a whole wait before the placing marks (pagePlace). */
	private stayedBlank?: string;
	readonly info: DeviceInfo;
	readonly orientation: NonNullable<Device['orientation']>;
	readonly keyboard: NonNullable<Device['keyboard']>;
	readonly bars: NonNullable<Device['bars']>;
	readonly popups: NonNullable<Device['popups']>;
	readonly film?: NonNullable<Device['film']>;
	readonly apply: NonNullable<Device['apply']>;
	readonly windowing?: Device['windowing'];
	readonly window?: Device['window'];
	readonly install?: Device['install'];
	readonly leaveVideo?: Device['leaveVideo'];
	readonly surroundings: NonNullable<Device['surroundings']>;
	readonly opened: NonNullable<Device['opened']>;
	readonly collectCrashes: NonNullable<Device['collectCrashes']>;
	readonly ownErrors: Device['ownErrors'];
	readonly openUnmarked: Device['openUnmarked'];
	/** What the device did of its own during the scenario, for its report (Device.actionNotes). */
	private readonly acted: string[] = [];
	/** Of these, what the report counts (Device.events). */
	private readonly happened: ScenarioEvent[] = [];
	private calls = 0;
	readonly core: Core;
	/** The web view this device drives, where it is a tab the page opened (windows.ts): a tab may close itself. */
	tab?: string;
	private tabGoneSince?: number;
	private readonly chooser: Chooser;
	readonly token: Token;
	/** The app whose death is DeviceDied: the browser; undefined for an installed web app. */
	readonly app?: string;
	private readonly onClose?: () => Promise<void>;
	/** The driver as this view's lease sees it. */
	readonly driver: WebdriverIO.Browser;
	readonly native: ui.Native;
	/** Whether this is the tab the page opened, read from the page that opened it (`throughOpener`). */
	private readonly through: boolean;

	constructor(core: Core, info: DeviceInfo, chooser: Chooser, token: Token, app?: string, onClose?: () => Promise<void>, through = false) {
		this.through = through;
		this.core = core;
		this.info = info;
		this.chooser = chooser;
		this.token = token;
		this.app = app;
		this.onClose = onClose;
		// Each touch given up after a minute without an answer, the simulator's own screenshot then telling
		// whether the simulator stood still (touchBound.ts); kept in the results as the last one asked for.
		const stillShot = () => run('xcrun', ['simctl', 'io', core.sim.udid, 'screenshot', join(core.results, 'still-check.png')], { timeout: STILL_ASK_MS + 5000 });
		this.driver = touchBounded(guarded(() => core.browser, token), () => askStill(stillShot));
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
			hide: () => this.guard('keyboard', () => this.hideKeyboard()),
			...(isTablet(core.target) && {
				raise: () => this.guard('keyboard', () => this.raiseKeys()),
				minimized: () => this.guard('keyboard', () => this.keyboardMinimized())
			})
		};
		if (keepsKeyboardMark(core.target)) this.openUnmarked = (url) => this.guard('open unmarked', () => this.openWithoutMark(url));
		if (core.target.family === 'phone') this.leaveVideo = () => this.guard('leave the video', () => ui.leaveVideo(this.native));
		const movable = core.target.browser === 'safari' || core.target.browser === 'firefox';
		this.bars = {
			measure: () => this.guard('bars', async () => this.inPixels((await this.screenPoints()).bars)),
			fold: (check?: boolean) => this.guard('bars', () => fold(this, check)),
			...(movable
				? {
						place: (where: 'top' | 'bottom' | 'compact') =>
							this.guard('bars', async () => {
								const was = core.state.bars ?? core.baseline().bars;
								await place(this, where);
								core.firstTap.placed(was, where);
							})
					}
				: {})
		};
		this.surroundings = () =>
			this.guard('surroundings', async () => {
				const { bars, controls } = await this.screenPoints();
				return { height: bars.top + bars.bottom, controls };
			});
		this.popups = {
			answer: () => this.guard('popups', () => this.answer()),
			windows: () => this.guard('popups', () => this.windows()),
			// Safari has the camera refused beforehand (`prepare`); for its in-app sheet and for Firefox nothing is written.
			...((core.target.browser === 'sfsafariviewcontroller' || core.target.browser === 'firefox') && { refuseCamera: () => this.guard('popups', () => this.refuseCamera()) })
		};
		// No film on iOS 27: recording the screen is load a hosted Mac on the xcode-27 image does not have
		// to spare (loadOff.ts). The pictures at a failure stay.
		if (parseVersion(core.sim.version).major < 27)
			this.film = {
				start: (file) => this.guard('film', () => timed('film', () => filmStart(this, file))),
				stop: () => this.guard('film', () => timed('film', () => filmStop(this)))
			};
		this.apply = (settings) => this.guard('apply', () => change(this, settings));
		const major = parseVersion(core.sim.version).major;
		if (isTablet(core.target)) {
			const modes = windowModes(core.sim.version, core.target.device);
			this.windowing = { modes, set: (mode) => this.guard('windowing', () => setWindow(this, mode)) };
			if (major >= 26)
				this.window = {
					resize: (width, height, ratio) => this.guard('window', () => resize(this, width, height, ratio)),
					// What is asked for: where the system stops is measured, and logged (windowSize.ts).
					min: { width: 320, height: 320 },
					emulated: false
				};
		}
		this.opened = (expect) => this.guard('opened', () => openedTab(this, expect));
		// What Safari, WebKit and the GPU stand-in left since the last collection.
		this.collectCrashes = (dir) =>
			this.guard('crashes', async () => {
				try {
					await collectCrashes(core.sim.udid, dir, core.since, token);
				} finally {
					core.since = new Date();
				}
			});
		// The browser's console since it was last asked. A line the web inspector has not passed on yet is waited for.
		this.ownErrors = (errors) =>
			this.guard('ownErrors', async () => {
				const logs = this.driver as unknown as { getLogs(type: string): Promise<{ message?: unknown; timestamp?: unknown }[]> };
				const entries = await logs.getLogs('safariConsole');
				const lines = ownLines(entries, major);
				const names = takeOwn(errors, lines);
				if (!names.every(Boolean)) {
					await delay(1000);
					const later = await logs.getLogs('safariConsole');
					entries.push(...later);
					lines.push(...ownLines(later, major));
					// Only those still without a name: a line already taken is gone from the list.
					errors.forEach((error, i) => (names[i] ??= takeOwn([error], lines, errors)[0]));
				}
				return names.map((own, i) => (own ? { own } : { said: saidAbout(errors[i]!, entries) }));
			});
		if (core.target.browser === 'safari' && major >= 26 && !onClose) this.install = (url) => this.guard('install', () => installWebApp(this, url));
	}

	/** Another view of the same session, with its own lease. */
	private view(token: Token) {
		const view = new IosDevice(this.core, this.info, this.chooser, token, this.app, this.onClose, this.through);
		view.tab = this.tab;
		return view;
	}

	/**
	 * A device for another web view of the same session (a tab the page opened, an installed web
	 * app), under this view's lease.
	 */
	sibling(info: DeviceInfo, chooser: Chooser, app: string | undefined, onClose: () => Promise<void>) {
		return new IosDevice(this.core, info, chooser, this.token, app, onClose);
	}

	/**
	 * A device for the tab the page opened, where the web inspector does not list it: its scripts run in
	 * the window the page got for it (`KEEP_OPENED`), from the page's own context. Marks, taps and keys
	 * are the screen's, as for any page, and the screen shows the tab.
	 */
	throughOpener(onClose: () => Promise<void>) {
		return new IosDevice(this.core, { ...this.info }, this.chooser, this.token, this.app, onClose, true);
	}

	/**
	 * Safari on iOS 17 never lists a tab its page opens while it runs (rented Mac, 25 Dec 2026, 17.5: every
	 * sign-in on iPhone and iPad; not after 60 s, nor over a second connection, the tab on the screen).
	 */
	get losesTabs() {
		return this.core.target.browser === 'safari' && parseVersion(this.core.sim.version).major === 17;
	}

	// ---- Commands, contexts and death -----------------------------------------------------------

	/** Checks the lease; errors that say the browser or driver is gone become DeviceDied. */
	private async guard<T>(what: string, work: () => Promise<T>): Promise<T> {
		this.token.check(what);
		const watch = GPU_UNWATCHED.has(what) ? undefined : this.gpuWatch(what);
		try {
			return await machineWork(() => (watch ? Promise.race([work(), watch.crashed]) : work()));
		} catch (error) {
			if (error instanceof DeviceDied || error instanceof Abandoned || !died(error)) throw error;
			throw new DeviceDied(`${what}: ${messageOf(error)}`, { cause: error });
		} finally {
			watch?.stop();
		}
	}

	/**
	 * Rejects with DeviceDied once the simulator's GPU stand-in or WebKit's GPU process left a crash
	 * report since the browser's evidence was last collected: the command waiting on the page then
	 * ends within seconds, and the browser is restarted, where it waited for the scenario's 15 minutes.
	 */
	private gpuWatch(what: string) {
		const over = new AbortController();
		const { signal } = over;
		const crashed = (async (): Promise<never> => {
			for (;;) {
				// Beside the work it watches: not one of the suite's waits.
				await sleep(GPU_POLL_MS, undefined, { signal });
				const report = await gpuCrashSince(this.core.since);
				if (report && !signal.aborted) throw new DeviceDied(`${what}: the simulator's GPU stand-in crashed (${report}): the page cannot draw or answer`);
			}
		})();
		crashed.catch(() => {});
		return { crashed, stop: () => over.abort() };
	}

	/** simctl for this simulator, after the lease is checked. */
	sim() {
		this.token.check('simctl');
		return simctl(this.core.sim.udid);
	}

	private async toNative() {
		if (this.core.context === NATIVE) return;
		await this.driver.switchAppiumContext(NATIVE);
		this.core.context = NATIVE;
	}

	/** What Appium lists; the web view in use is chosen again where reading the list left it (`severalApps`). */
	async contexts(): Promise<WebContext[]> {
		const answer = (await whileListed(() => this.driver.getAppiumContexts(), {
			app: this.app,
			look: () => {
				this.token.check('the app in front');
				return inFront(wdaPort());
			},
			behind: async (other) => {
				const line = `The web inspector gives no list of pages, and ${other} is in front of ${this.app}: it is brought back`;
				console.log(line);
				this.acted.push(line);
				await this.sim().launchApp(this.app!);
			}
		})) as unknown as (string | WebContext)[];
		const listed = answer.map((c) => (typeof c === 'string' ? { id: c } : c));
		const { context } = this.core;
		if (context && context !== NATIVE && severalApps(listed) && listed.some((c) => c.id === context)) await this.choose(context, listed);
		return listed;
	}

	/** Chooses a web view. Appium takes the one it was told last for chosen, so it is sent out of it first. */
	private async choose(id: string, listed: WebContext[]) {
		if (severalApps(listed)) await this.driver.switchAppiumContext(NATIVE);
		await this.driver.switchAppiumContext(id);
	}

	/**
	 * Switches to this device's web view, waiting for the inspector to list it (cold starts take
	 * minutes). A browser that is not running, or a page that never comes back, is DeviceDied. A tab the
	 * page opened that is listed no more while its opener is has closed, which is said within a second: the
	 * sign-in's closes itself, on iOS 15.5 before the press in it was asked for its click, and was waited for
	 * for ten minutes with Safari taken for dead (rented Mac, 26 Dec 2026, an iPhone and an iPad).
	 */
	/** `quiet`: a page not listed in time throws `NotListed`, with no evidence kept (the caller keeps its own). */
	async toWeb(timeout = WEBVIEW_TIMEOUT, quiet = false): Promise<void> {
		const { core } = this;
		if (core.context && core.context !== NATIVE && core.owner === this.chooser) return this.keepPage(core.context, timeout);
		const end = Date.now() + timeout;
		let gone: number | undefined, nameless: number | undefined;
		for (;;) {
			const listed = (await this.contexts()).filter((c) => c.id.startsWith('WEBVIEW'));
			const own = listed.filter((c) => this.chooser(c));
			this.tabGoneSince = tabMissing(listed, this.tab, this.tabGoneSince, Date.now());
			if (this.tabGoneSince !== undefined && Date.now() - this.tabGoneSince >= TAB_GONE_MS) throw Error(`The tab's window closed: the web inspector lists ${this.tab} no more`);
			if (starting(own)) {
				if (nameless === undefined) console.log(`The web inspector lists ${own.length} pages without an address (${own.map((c) => c.id).join(', ')}): the browser is taken for only starting, for up to ${NAMELESS_MS / 1000} s`);
				nameless ??= Date.now();
			} else {
				if (nameless !== undefined) console.log(`After ${Date.now() - nameless} ms the web inspector lists ${own.map((c) => `${c.id} at ${c.url}`).join(', ') || 'no page'}`);
				nameless = undefined;
			}
			// Still nameless after that, they are what they say: several blank pages, told by pickContext.
			const waiting = nameless !== undefined && Date.now() - nameless < NAMELESS_MS;
			const chosen = waiting ? undefined : pickContext(own, core.expected);
			if (chosen) {
				await this.choose(chosen.id, listed);
				core.context = chosen.id;
				core.owner = this.chooser;
				core.listed = new Set(listed.map((c) => c.id));
				return;
			}
			if (this.app) {
				// 1: not running (XCUIApplicationState).
				const state = Number(await this.driver.execute('mobile: queryAppState', { bundleId: this.app }));
				gone = state === 1 ? (gone ?? Date.now()) : undefined;
				if (gone && Date.now() - gone > 10000) throw new DeviceDied(`${this.app} is not running`);
			}
			if (Date.now() > end) {
				if (quiet) throw new NotListed(`The page did not appear in the web inspector within ${Math.round(timeout / 1000)} s`);
				const kept = await this.inspectorEvidence().catch((e: unknown) => `its evidence was not kept: ${messageOf(e)}`);
				const message = `The page did not appear in the web inspector within ${Math.round(timeout / 1000)} s (cold starts took up to 369 s on iOS 27.2); ${kept}`;
				if (this.app) throw new DeviceDied(`${message}: the browser is treated as dead`);
				throw Error(message);
			}
			await delay(1000);
		}
	}

	/** Whether the web inspector lists a page of this browser within `timeout` ms. */
	private listed(timeout: number): Promise<boolean> {
		return answersWithin(timeout, async () => {
			this.token.check('the page in the web inspector');
			return (await this.contexts()).some((c) => c.id.startsWith('WEBVIEW') && this.chooser(c));
		});
	}

	/**
	 * Appium follows a page the web inspector newly lists on its own, under the name of the context in
	 * use and without being asked (CI runs 51295858416 and 51320866412, iOS 15.5: the sign-in window's
	 * page answered for the page that opened it, so the suite took the window for the page itself, and
	 * reading back what was typed there in the page's own context found nothing). A web view listed since
	 * the suite chose its context puts that context back, and the log says so. The new page itself
	 * stays listed: `opened`, and the checks that no window opened, still find it.
	 *
	 * The new page is chosen first, which waits until Appium is done following it. Put back before that, the page
	 * was lost: Appium keeps one page it waits for (`_pendingTargetNotification`, appium-remote-debugger 19.1.47),
	 * took the new page's target for this one's, and dropped this page's own when that did not answer; every
	 * question after ended in "No targets could be matched", for eleven flows (CI run 52694629231, iOS 27.2; the
	 * page itself lived on). Out of any web view first: Appium takes the one it follows for chosen already.
	 */
	private async keepPage(context: string, timeout: number): Promise<void> {
		const { core } = this;
		const ids = (await this.contexts()).filter((c) => c.id.startsWith('WEBVIEW')).map((c) => c.id);
		const added = ids.filter((id) => !core.listed.has(id));
		core.listed = new Set(ids);
		// The app that showed the page has ended while another's are listed (Safari's, behind a Home Screen web
		// app): Appium answers from those under the old page's name, so the page is looked for again.
		const process = (id: string) => id.split('.')[0];
		if (ids.length && !ids.some((id) => process(id) === process(context))) {
			console.log(`The web inspector lists ${ids.join(', ')} and no page of ${process(context)} any more: ${context} is looked for again`);
			core.context = undefined;
			return this.toWeb(timeout);
		}
		if (!added.length || !ids.includes(context)) return;
		console.log(`The web inspector lists ${added.join(', ')} since ${context} was chosen: Appium may have followed it, ${context} is chosen again`);
		// It follows the last one of the same app.
		const followed = added.filter((id) => process(id) === process(context)).at(-1);
		if (followed) {
			await this.driver.switchAppiumContext(NATIVE);
			// Closed again meanwhile, it has nothing to wait for; and one that never answers must not hold the page.
			await within(() => this.driver.switchAppiumContext(followed), FOLLOW_MS, `choosing ${followed}`).catch((error: unknown) => {
				if (died(error)) throw error;
				console.log(`${followed} could not be chosen (${messageOf(error)})`);
			});
		}
		await this.driver.switchAppiumContext(context);
	}

	/**
	 * What the simulator logged of the browser's process, the web inspector's daemon and WebKit's own
	 * processes while the page did not show, and the screen: kept as `inspector-<n>.log` and `.png`.
	 * The test apps log their web view's life (apps/WKWebView/main.swift). Returns where.
	 */
	private async inspectorEvidence() {
		const { core } = this;
		const n = ++core.inspectorEvidence;
		// Firefox for iOS runs as Client (its Xcode target), Safari as MobileSafari.
		const process = core.target.browser === 'wkwebview' || core.target.browser === 'sfsafariviewcontroller' ? APPS[core.target.browser].name : core.target.browser === 'firefox' ? 'Client' : 'MobileSafari';
		const predicate = `process == "${process}" OR process == "webinspectord" OR process BEGINSWITH "com.apple.WebKit" OR eventMessage CONTAINS "ci.compat"`;
		const log = await xcrun(['simctl', 'spawn', core.sim.udid, 'log', 'show', '--last', '15m', '--style', 'compact', '--predicate', predicate], {
			timeout: 180000
		}).catch((e: unknown) => `log show: ${messageOf(e)}`);
		const file = join(core.results, `inspector-${n}.log`);
		// The test apps' own account of their web view (apps/WKWebView/main.swift).
		const own = await this.sim()
			.getAppContainer(core.bundle, 'data')
			.then((dir) => readFile(join(String(dir).trim(), 'Library/Caches/ci.log'), 'utf8'))
			.catch((e: unknown) => `no ci.log: ${messageOf(e)}`);
		await writeFile(file, `${own}\n\n${log.split('\n').slice(-4000).join('\n')}`);
		await writeFile(join(core.results, `inspector-${n}.png`), await (await this.frame()).png()).catch(() => {});
		return `the simulator's log and the screen are in ${file}`;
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

	/** A script that has no answer in `SCRIPT_LIMIT` is not run again: the driver, which takes one command at a time, still waits for it. */
	script<T>(source: string, rerun: boolean, ...args: unknown[]): Promise<T> {
		return this.scriptWithin(SCRIPT_LIMIT, source, rerun, ...args);
	}

	private scriptWithin<T>(limit: number, source: string, rerun: boolean, ...args: unknown[]): Promise<T> {
		const run = this.through ? inOpened(source) : source;
		// The page's own functions are called by an id and their name.
		const what = typeof args[1] === 'string' ? `"${args[1]}"` : 'a script';
		return this.inWeb(
			() =>
				within(() => this.driver.execute(run, ...args) as Promise<T>, limit, what).catch((error: unknown) => {
					if (!(error instanceof Timeout)) throw error;
					throw new DeviceDied(`The page gave no answer to ${what} in ${limit / 1000} s: the page, its browser or the web inspector stands still`, { cause: error });
				}),
			rerun
		);
	}

	doc() {
		return this.script<Doc>(DOC, true);
	}

	viewport() {
		return this.script<Viewport>(VIEWPORT, true);
	}

	async ready(timeout = 60000) {
		await until('the document to be interactive', timeout, async () => /interactive|complete/.test((await this.doc()).ready), 250);
	}

	// ---- The page ---------------------------------------------------------------------------------

	/** Navigates, then waits for the next document: a new one, or the same one at a new address. */
	private async navigate(what: string, act: () => Promise<void>, to?: string) {
		// The driver would take the page that opened it there instead.
		if (this.through) throw Error(`${what}: the web inspector does not list this tab, and the driver has no hold of it`);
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
					// One the caller gives longer than any script has may take that long.
					answer = await this.scriptWithin<Answer>(Math.max(SCRIPT_LIMIT, timeout), START, !!options.again, id, name, args);
					while (answer.pending) {
						if (Date.now() > end) throw late();
						await delay(100);
						answer = await this.scriptWithin<Answer>(Math.max(SCRIPT_LIMIT, timeout), POLL, true, id);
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
				if (name === 'inspect') return (await this.onScreen(args[0] as string | undefined, answer.value as Inspected)) as never;
				return answer.value as never;
			}
		});
	}

	/**
	 * On iOS 15, a control the page places outside its visible part by Safari's offset alone
	 * (`offsetAlone`) is looked for on the screen as it is, the keyboard left where it is: marks the
	 * screen shows are the visible part's, whatever Safari says, and the page's word is then put
	 * right, as the log says. A control the screen does not show stays outside.
	 */
	private async onScreen(selector: string | undefined, found: Inspected): Promise<Inspected> {
		if (!selector || parseVersion(this.core.sim.version).major > 15 || !offsetAlone(found)) return found;
		if (!(await this.drawnNow({ css: selector }))) return found;
		console.log(`${selector}: outside the visible part only by Safari's offset (${found.top} px), and drawn on the screen: in view`);
		return { ...found, violation: undefined };
	}

	/**
	 * Whether the control's marks show on the screen as it is now: marked in place, not through `seek`,
	 * which scrolls a control it finds out of reach (by the same wrong offset), and no keyboard put away.
	 */
	private async drawnNow(what: { css: string }) {
		const marked = await this.script<boolean>(
			`for (const e of document.querySelectorAll('[${TARGET}]')) e.removeAttribute('${TARGET}');
const e = document.querySelector(arguments[0]);
if (!e) return false;
e.setAttribute('${TARGET}', '');
return true;`,
			false,
			what.css
		);
		if (!marked) return false;
		await this.call('paint', [true]);
		try {
			for (let look = 0; look < 3; look++) {
				if (look) await delay(300);
				const picture = await (await this.frame()).picture();
				if ('found' in (await timed('markers', () => findMarkers(picture)))) return true;
			}
			return false;
		} finally {
			if (!this.token.abandoned) await this.call('erase', []);
		}
	}

	// ---- The screen -------------------------------------------------------------------------------

	/** A screenshot, upright. */
	private frame() {
		return timed('screenshots', () => this.screenshotNow());
	}

	private async screenshotNow() {
		const { core } = this;
		const file = join(core.results, `.simulator-${++core.shots}.png`);
		try {
			// A busy simulator refuses a picture now and then.
			const asked = Date.now();
			const taken = await timed('simctl', () =>
				retry(3, 1500, () => {
					this.token.check('screenshot');
					return xcrun(['simctl', 'io', core.sim.udid, 'screenshot', '--type=png', file], { timeout: 60000 });
				})
			).then(
				() => undefined,
				async (error: unknown) => {
					// simctl alone stood still for 3 minutes on iPads with iPadOS 26.5, in three jobs of CI run 53017330283:
					// the driver is asked for the picture then.
					if (!/timed out/.test(messageOf(error))) throw error;
					console.log(`simctl gave no picture of the simulator in ${Math.round((Date.now() - asked) / 1000)} s: the driver was asked for it`);
					return Buffer.from(await this.driver.takeScreenshot(), 'base64');
				}
			);
			// Where a page's minutes go (iOS 27.2: 126 s for one page, CI run 51255977538).
			if (Date.now() - asked > SLOW_MS) console.log(`A screenshot of the simulator took ${Date.now() - asked} ms`);
			const raw = taken ?? (await readFile(file));
			return new Frame(raw, core.state.orientation === 'landscape', await this.pixelScale());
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
	async screenPoints() {
		const frame = await this.frame();
		const screen = { width: frame.size.width / frame.scale, height: frame.size.height / frame.scale };
		await this.toNative();
		const tree = nativeElements(await this.driver.getPageSource());
		const bars = nativeBars(tree, screen, this.core.statusBar);
		const controls = nativeControls(tree);
		const webView = tree.webViews.sort((a, b) => b.width * b.height - a.width * a.height)[0];
		this.core.screens.set(this.core.state.orientation, screen);
		return { frame, screen, bars, controls, webView };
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
		const key = this.mappingKey(await this.viewport());
		// Measured for this shape already, and nothing since moved the page on the screen (`Mappings`):
		// it took 1.5 s a scenario on iOS 15.5 and 14 s on 18.6 (CI run 51320866412).
		if (this.core.mappings.calibrated.has(key)) return;
		const mapping = await this.inWeb(() => this.driver.execute('mobile: calibrateWebToRealCoordinatesTranslation') as Promise<Mapping>, false);
		this.core.mappings.set(key, mapping, true);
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
	private async mark(what: { css: string; text?: string }): Promise<{ at: Point; scale: number; reach: number }> {
		const name = describeControl(what);
		let again = false,
			lifted = false;
		for (let attempt = 1; attempt <= 3; attempt++) {
			const sought = await this.call('seek', [what]);
			if (sought !== 'found') {
				// Which of several, and what keeps each from a press: a menu open but invisible, one covered.
				const why = sought === 'missing' ? await this.call('unseen', [what]).catch(() => '') : '';
				throw new NotPressable(`${name}: ${why ? `not pressable: ${why}` : sought === 'missing' ? 'not found' : sought}`, sought, why);
			}
			const before = await this.call('target', []);
			if (!before) throw Error(`${name}: nothing marked`);
			// A field under the on-screen keyboard can neither be seen nor scrolled to while the keys take the
			// rest of the window (a phone turned): a person puts the keyboard away first, then presses it.
			// Not on iOS 15, whose page places its visible part wrong while the keys are up: there the
			// screen says (no mark shows, below), else a field in sight lost its keys (CI run 51497325102,
			// iOS 15.5: the PIN dialog's keyboard put away by the press meant to scroll the dialog).
			if (attempt < 3 && parseVersion(this.core.sim.version).major > 15 && underKeyboard(before) && (await this.keyboardShown())) {
				await this.hideKeyboard();
				continue;
			}
			const map = await this.mapping(before.viewport);
			const looked = await this.look(before, map).catch(async (error: unknown) => {
				// The page drew the control anew after it was marked, before the marks were painted: sought
				// afresh, as where its place changed (the installed app just opened, rented Mac, iPadOS 26.5,
				// 26 Dec 2026). With the control still marked it is the error it was.
				if (await this.call('target', [])) throw error;
				console.log(`${name}: gone from the page once it was marked (${messageOf(error)}); sought afresh`);
				return undefined;
			});
			if (!looked) continue;
			let { result, scale } = looked;
			// Half the control's height on the screen: its marks lie no farther from the middle.
			const reach = (before.rect.height / 2) * (looked.across / before.viewport.visual.width);
			// iOS 15 cuts the marks to a part of the window its page places wrong while the keys are up:
			// the screen says which part shows, and the control is marked in that part (a search result
			// half under the keys, CI run 51320866412, iOS 15.5). Covered there, it is still covered.
			if (('missing' in result || 'covered' in result) && parseVersion(this.core.sim.version).major === 15 && (await this.keyboardShown())) {
				const band = await this.bandOnScreen();
				if (band) {
					console.log(`${name}: the screen shows the page from ${band[0].toFixed(1)} to ${band[1].toFixed(1)} px down, not where Safari 15 says: marked there`);
					({ result, scale } = await this.look(before, map, band));
				} else console.log(`${name}: no mark of it showed with the keys up: the part of the window that shows is not known`);
			}
			// Safari 27 now and then leaves its form bar in the part of the page it says is visible, and the bar
			// lies over the foot of a control: a person presses what shows above it. Marked there, all three
			// marks must still show on the screen: under anything else, or with less of it free than a target must
			// have (WCAG 2.2, 24 px), it is covered as before.
			let barOver = false;
			if ('covered' in result) {
				const band = await this.bandAboveFormBar();
				const free = band ? Math.min(band[1], before.rect.y + before.rect.height) - Math.max(band[0], before.rect.y) : 0;
				if (band && free >= PRESSABLE) {
					const above = await this.look(before, map, band);
					if ('found' in above.result) {
						({ result, scale } = above);
						barOver = true;
						const { rect } = before;
						const line = `form bar over the page: Safari on ${this.info.system} left its bar over the keys in the page's visible part (window ${viewText(before.viewport)}), and it lies over the control from ${Math.round(band[1] - rect.y)} of its ${Math.round(rect.height)} px down: ${name} pressed above it`;
						console.log(line);
						this.acted.push(line);
					}
				}
			}
			const after = await this.call('target', []);
			if (!after || !same(before.rect, after.rect)) continue;
			if ('found' in result) {
				// Marked above the bar, the middle mark is not the control's middle, which `learn` takes it for.
				if (map && !barOver) this.core.mappings.set(this.mappingKey(before.viewport), learn(result.found, before.rect, before.viewport, map, scale));
				// The marks prove what is drawn, not who takes the tap: the page's own word on the point to
				// be pressed, next to them (page `aimed`, as on Android).
				const elsewhere = await this.call('aimed', []);
				if (elsewhere) throw new PressCovered(`${name}: the page says a press where it is marked meets ${elsewhere}, not the control`, elsewhere);
				return { at: result.found, scale, reach };
			}
			// No mark shows while the keys are up: they cover it, whatever the page says it shows (iOS
			// 17.5 turned, the page's visible part not shrunk by them: 14 fields in CI run 51154186076).
			// A person puts the keyboard away, then looks again.
			if (attempt < 3 && 'missing' in result && (await this.keyboardShown())) {
				await this.hideKeyboard();
				continue;
			}
			// At the foot of the screen, under an iPad's home indicator, which no page knows of: a person
			// scrolls it up where the page or a box around it has room, and looks again, as on Android under
			// the gesture handle. Where nothing can scroll it still fails.
			if (attempt < 3 && !lifted && 'covered' in result) {
				const by = await this.call('liftFromBottom', [LIFT_EDGE]).catch(() => 0);
				if (by > 0) {
					lifted = true;
					console.log(`${name}: partly covered at the screen's foot; lifted ${Math.round(by)} px and looked at again`);
					await delay(400);
					continue;
				}
			}
			// One of the browser's own sheets came over the page during the scenario: Safari asks to save
			// the password after a sign-in on iOS 18.6 and 26.0 whatever provisioning set (the AutoFill
			// switch off as well: rented Mac, 24 Dec 2026), and it hid every control after it. Declined as
			// a person would, named in the log, and looked again; one that is not known still fails here.
			if (attempt < 3 && ('missing' in result || 'covered' in result)) {
				const answered = await this.answer();
				if (answered.length) {
					console.log(`${name}: ${answered.join(', ')} came over the page; declined, and looked again`);
					continue;
				}
			}
			// Covered in a page that was still changing: sought once more, once it and the window hold still,
			// as Android does for a covered one. The coffee page took the place of its sign-in form with the keyboard still
			// leaving: "50 €" was marked before the app's tab bar was back, and stood half under it from then
			// on (rented Mac, iOS 15.5, 25 Dec 2026). `seek` scrolls it clear, as a person would; one that is
			// covered there too fails.
			if (attempt < 3 && !again && 'covered' in result && (await holdsStill(() => this.call('target', []), delay))) {
				again = true;
				console.log(`${name}: ${explainMarkers(result)} (${standing(before)}, window ${viewText(before.viewport)}); it holds still now, and is sought afresh`);
				continue;
			}
			throw Error(`${name}: ${explainMarkers(result)} (${standing(before)}, window ${viewText(before.viewport)}; then ${standing(after)}, window ${viewText(after.viewport)})`);
		}
		throw Error(`${name} kept moving while it was looked for`);
	}

	/** Paints the marked control's marks (in `band`, where given) and looks for them on the screen. */
	private async look(before: { rect: Rect; viewport: Viewport }, map: Mapping | undefined, band?: Band): Promise<{ result: Markers; scale: number; across: number }> {
		await this.call('paint', band ? [band] : []);
		let result: Markers = { missing: true, screen: { width: 0, height: 0 } };
		let scale = 1;
		let across = 0;
		try {
			// Screenshots can lag the renderer by a few frames, after a turn above all.
			for (let look = 0; look < 5 && 'missing' in result; look++) {
				if (look) await delay(300);
				const frame = await this.frame();
				scale = frame.scale;
				across = frame.size.width;
				const picture = await frame.picture();
				result = await timed('markers', () => findMarkers(picture, map && predict(before.rect, before.viewport, map, scale)));
			}
		} finally {
			if (!this.token.abandoned) await this.call('erase', []);
		}
		return { result, scale, across };
	}

	/**
	 * The part of the window the screen shows, in the page's CSS pixels (geometry `screenBand`): the
	 * marked control's marks drawn over all of it tie the page to the screen; the browser's top bars and
	 * the keys (and the page's own height, right on iOS 15) bound it. Undefined when no mark showed.
	 */
	private async bandOnScreen(): Promise<Band | undefined> {
		const downs = await this.call('paint', [true]);
		let marks: ReturnType<typeof markerBlobs>;
		try {
			const picture = await (await this.frame()).picture();
			marks = await timed('markers', () => markerBlobs(picture));
		} finally {
			if (!this.token.abandoned) await this.call('erase', []);
		}
		const viewport = await this.viewport();
		const { frame, screen, bars, webView } = await this.screenPoints();
		const keys = (await ui.keysTop(this.native)) ?? screen.height;
		// With the keys up iOS 15 lists no web view (CI run 51497325102, iOS 15.5): Safari's page then
		// spans the screen's width below its top bars, as `estimate` takes it.
		const pixelsPerCss = ((webView?.width ?? screen.width) * frame.scale) / viewport.visual.width;
		const top = Math.max(bars.top, webView?.y ?? 0) * frame.scale;
		const bottom = Math.min(top + viewport.visual.height * pixelsPerCss, keys * frame.scale, (screen.height - bars.bottom) * frame.scale);
		return screenBand(marks, downs, { top, bottom }, pixelsPerCss);
	}

	locate(what: { css: string; text?: string }) {
		return this.guard('locate', async () => (await this.mark(what)).at);
	}

	/**
	 * The part of the page above Safari's form bar, where Safari 27 on an iPhone left that bar in the part it says
	 * is visible (geometry `aboveFormBar`): only that state, told by the browser's own tree and the marks on the
	 * screen; undefined in any other, and where no keys or no such bar show.
	 */
	private async bandAboveFormBar(): Promise<Band | undefined> {
		const { target, sim } = this.core;
		if (target.browser !== 'safari' || isTablet(target) || parseVersion(sim.version).major < 27) return undefined;
		const keys = await ui.keysTop(this.native);
		if (keys === undefined) return undefined;
		const tree = nativeElements(await this.driver.getPageSource());
		const bar = formBar(tree);
		if (!bar) return undefined;
		const downs = await this.call('paint', [true]);
		let frame: Awaited<ReturnType<typeof this.frame>>;
		try {
			frame = await this.frame();
		} finally {
			if (!this.token.abandoned) await this.call('erase', []);
		}
		const picture = await frame.picture();
		const marks = await timed('markers', () => markerBlobs(picture));
		const { visual } = await this.viewport();
		// Upright or turned, Safari's page on an iPhone is as wide as its web view, the largest one listed.
		const wide = Math.max(0, ...tree.webViews.map((view) => view.width)) || frame.size.width / frame.scale;
		return aboveFormBar(marks, downs, { bar, keys }, visual, frame.scale, (wide * frame.scale) / visual.width);
	}

	/** Said with the start: on iOS 27, that it is not filmed, and what was taken off the machine (loadOff.ts). */
	startNotes() {
		return [
			...(this.film ? [] : ['No film on iOS 27: recording the screen is load a hosted Mac of the xcode-27 image cannot spare; the pictures at a failure stay']),
			...readLoadOff(this.core.target.id)
		];
	}

	actionNotes() {
		return this.acted.splice(0);
	}

	events() {
		return this.happened.splice(0);
	}

	press(what: { css: string; text?: string }) {
		return this.guard('press', async () => {
			// The first tap after the bar first went to compact (`armsFirstTap`): used up by this press.
			const firstTap = this.core.firstTap.take();
			// A press Safari gave no click after the mouse's events (`lostClick`), to be made once more.
			let lost: { missed: PressMissed; armed: string | null } | undefined;
			let near: { at: Point; radius: number };
			for (let attempt = 0; ; attempt++) {
				// A control gone by the second tap may be gone through the first: said so, and not waited for.
				const { at, scale, reach } = attempt ? await pressedAgain(`${describeControl(what)}: a first tap was made`, () => this.mark(what)) : await this.mark(what);
				near = { at, radius: reach };
				await this.snapshot();
				// Before the arm: nothing runs between the arm and the tap.
				if (this.losesTabs && !this.through) await this.script(KEEP_OPENED, true);
				const p = toPoints(at, scale);
				// Safari's bars as they stand before the tap: Safari may take the tap to bring them back (`taken`).
				const shown = (await this.viewport()).visual.height;
				this.core.sheetKeys?.beforeTap(await this.script<TypingRoom>(TYPING_ROOM, true));
				// Not known counts as had: the focus then proves nothing of this press (`focusedAllTheSame`).
				const had = await this.script<boolean>(MARKED_FOCUSED, true).catch(() => true);
				// Marking again takes seconds: the first press's click may have come meanwhile, and the arm would
				// forget it. Asked once more right before it; only then is the second press made, counted and said.
				if (lost) {
					// Unreadable: red. No record (null) is a new document, which only the first press's click can have opened.
					const late = await this.call('pressSeen', [], { timeout: 5000 }).catch(() => undefined);
					if (late === undefined || (late && (late.away || late.cancelled))) throw pressError(lost.missed);
					if (late === null || late.click || late.doc !== lost.armed) {
						const line = `${lost.missed.why}: its click came as the control was marked again: no second press made`;
						console.log(line);
						this.acted.push(line);
						break;
					}
					this.core.lostClicks++;
					const line = `${lost.missed.why}: Safari gave the mouse's events before the finger's lift, then no click, and nothing of the page changed since: pressed once more (${this.core.lostClicks} of at most ${MOST_LOST} in this job)`;
					console.log(line);
					this.acted.push(line);
					this.happened.push({ event: 'pressed-again', why: 'lost-click' });
					lost = undefined;
				}
				const armed = await armClick(this);
				const tapped = Date.now();
				await this.driver.execute('mobile: tap', { x: p.x, y: p.y });
				// A tab the page opened may close by the press (the university's sign-in window, done or given up). Asked in
				// that very moment, Appium waited for the closed page's answer for good, and every command after it too
				// (Firefox on iOS 26.5 and the in-app sheet on 15.5, CI run 53017330283): nothing at all is asked for a
				// while. One that closes later than that can still meet it.
				if (this.tab !== undefined) await delay(TAB_CLOSES_MS);
				// Ended by its click (devices/clicked.ts): nothing may scroll before it. A click that reached
				// something else is no press made: once more, marked anew, and said with the scenario.
				const ended = await pressEnded(this, what, armed, {
					away: async () => {
						// A question that fails says nothing moved: the press then ends as it would have.
						const now = await this.viewport().then(
							(v) => v.visual.height,
							() => shown
						);
						return Math.abs(now - shown) > 4
							? `the page's visible height changed (${Math.round(shown)} px, then ${Math.round(now)}): Safari's bars or the keyboard`
							: undefined;
					}
				});
				if (ended.kind === 'pressed') {
					if (ended.note) console.log(`${describeControl(what)}: ${ended.note}`);
					break;
				}
				const say = (line: string, again?: Extract<ScenarioEvent, { event: 'pressed-again' }>['why']) => {
					console.log(line);
					this.acted.push(line);
					if (again) this.happened.push({ event: 'pressed-again', why: again });
				};
				const why = await this.explained(ended, explanations(ended, { attempt, firstTap, armed, hadFocus: had }), armed, tapped);
				if (why === undefined) throw pressError(ended);
				if (why === 'moved') {
					say(`${ended.why}: pressed once more, marked anew`, 'moved');
					await delay(1000);
				} else if (why === 'taken') {
					say(`${ended.why}: pressed once more where the control now stands`, 'moved');
					await delay(500);
				} else if (why === 'firstTap')
					// Safari 26's own loss of the first tap after its bar first went to compact (`lostFirstTap`): once more.
					say(`${describeControl(what)}: Safari on ${this.info.system} gave no click to the first tap after its bar first went to compact in this simulator (finger down and up on ${ended.kind === 'noClick' ? ended.down : null}): tapped once more`, 'lost-click');
				else if (why === 'lostFinger')
					say(`${ended.why}: the simulator lost the finger's lift by its own log, pressed once more (${this.core.lostFingers} of at most ${MOST_LOST + this.core.afresh} in this job)`, 'lost-finger');
				else if (why === 'lostClick') lost = { missed: ended, armed };
				else {
					this.core.lostClicks++;
					say(`${ended.why}: Safari's engine gave the mouse's events before the finger's lift, then no click, but the field has the focus: pressed (${this.core.lostClicks} of at most ${MOST_LOST} in this job)`);
					break;
				}
			}
			await delay(300);
			// The markers were erased before the press: none may be left on the screen after it.
			const picture = await (await this.frame()).picture();
			if (await timed('markers', () => marksStayed(picture, near))) throw Error(`Marker pixels are still on the screen after pressing ${what.css}`);
		});
	}

	fill(what: { css: string }, text: string) {
		return this.guard('fill', async () => {
			await this.press(what);
			await this.keysUp(what.css);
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
			// What the page has is what counts, once it has it: on a slow machine the last five of six letters
			// came after the driver had said it was done, and "O" was read for "Orario" (CI run 51976516744,
			// iOS 26.5); on an iPad with iOS 18.6 the last 25 of 26 letters took more than 4 seconds. Only what
			// is still missing its end is waited for: a letter lost, doubled or out of place fails at once.
			const typed = Date.now();
			let value: string | null, first: string | null | undefined;
			do {
				await delay(500);
				value = await this.script<string | null>(FOCUSED_VALUE, true);
				first ??= value;
				// Until its next letter comes, a space at the end of a rich text is one that does not break.
			} while (value !== text && value !== null && text.startsWith(value.replace(/\u00a0$/, ' ')) && Date.now() - typed < 10_000);
			if (value !== text) throw Error(`${what.css} holds ${JSON.stringify(value)} after typing ${JSON.stringify(text)}`);
			if (first !== text) {
				const ms = Date.now() - typed;
				this.acted.push(`late word: ${what.css} held ${JSON.stringify(first)} at first, all of ${JSON.stringify(text)} ${ms} ms after it was typed`);
				this.happened.push({ event: 'late-word', ms });
			}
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
			if (of === 'screen') return (await this.frame()).png();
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
			return cut(await frame.picture(), box, size);
		});
	}

	/**
	 * A screen picture and where the page is in it (Device.pagePlace): the picture first, then the marks the
	 * page draws, looked for in the simulator's screenshots and taken away again. In that order, as drawing
	 * the marks makes the browser paint anew: a page that stays blank until something does would be pictured
	 * cured. Safari 26's page runs under its bars, so neither the bars nor the web view say where it starts
	 * (wave 4, run 52150353281: a picture's lines judged 53 to 55 pt above their text).
	 */
	pagePlace() {
		return this.guard('screenshot', async () => {
			const viewport = await this.viewport();
			let { frame, bars } = await this.screenPoints();
			// A page still to be drawn is waited for before the marks: once they are drawn, nobody can say whether it
			// would have drawn itself (the first page after Safari starts, iPadOS 18.6, CI run 52745074293). Pictures
			// alone while waiting, the bars read again after; and once only for a document that stayed one colour
			// through a whole wait (one so by design, or one only the marks bring out): its later looks go on at once.
			// The document by its token and its address: a page reloaded is another, and so is one the app moved to.
			const blank = async (shot: Frame) => allOneColour(await shot.picture(), bars.top * frame.scale, frame.size.height - bars.bottom * frame.scale);
			const { url, token } = await this.doc();
			const shown = `${token} ${url}`;
			let waited = 0;
			if (this.stayedBlank !== shown) {
				let shot = frame;
				while (waited < BLANK_LOOKS && (await blank(shot))) {
					waited++;
					await delay(300);
					shot = await this.frame();
				}
				if (waited) ({ frame, bars } = await this.screenPoints());
				this.stayedBlank = waited === BLANK_LOOKS && (await blank(frame)) ? shown : undefined;
			}
			const at = await this.call('placeMarks', []);
			let found: ReturnType<typeof marksPlace>;
			try {
				// Screenshots can lag the renderer by a few frames.
				for (let look = 0; look < 5 && !found; look++) {
					if (look) await delay(300);
					const picture = await (await this.frame()).picture();
					found = marksPlace(await timed('markers', () => markerBlobs(picture)), at);
				}
			} finally {
				if (!this.token.abandoned) await this.call('erase', []);
			}
			// The marks of a look before, still on a screen that lags the page: they would count as text drawn.
			const stale = marksPlace(markerBlobs(await frame.picture()), at);
			if (!found || stale) return { png: await frame.png(), waited };
			const { left, top, scale } = found;
			const place = {
				left,
				top,
				scale,
				shownTop: Math.max(top, bars.top * frame.scale),
				shownBottom: Math.min(top + viewport.visual.height * scale, frame.size.height - bars.bottom * frame.scale)
			};
			// No mark left where one showed, as the screen can lag the page: the next picture would count it as drawn.
			const marks = at.map((p) => ({ at: { x: left + p.x * scale, y: top + p.y * scale }, radius: 2 * PLACE_MARK * scale }));
			for (let look = 0; look < 5; look++) {
				if (look) await delay(300);
				const picture = await (await this.frame()).picture();
				if (marks.every((near) => markersGone(picture, near))) return { png: await frame.png(), waited, place };
			}
			throw Error('the placing marks stayed on the screen after they were erased');
		});
	}

	// ---- Turning, keyboard, bars, popups ---------------------------------------------------------

	private async readOrientation(): Promise<'portrait' | 'landscape'> {
		return /LANDSCAPE/i.test(await this.driver.getOrientation()) ? 'landscape' : 'portrait';
	}

	/** Also for the windows (windows.ts), whose touches need an upright screen. */
	async turn(to: 'portrait' | 'landscape') {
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
			// Half of a screen on its side is higher than wide: such a window says nothing of the turn.
			if (core.state.window !== 'full') return true;
			return (await this.script<boolean>(LANDSCAPE, true)) === (to === 'landscape');
		});
		await delay(500);
	}

	async keyboardShown(): Promise<boolean> {
		return (await this.driverSeesKeys()) || this.pageHasKeys();
	}

	/**
	 * Whether the iPad's keyboard is minimized to its shortcut bar over the page's foot, a field in use: 69 of 777 px
	 * on iPadOS 18.6, where the page was then moved up in its window and what is fixed with it (CI run 52878852159).
	 */
	private async keyboardMinimized(): Promise<boolean> {
		if (await this.keyboardShown()) return false;
		const { typing, missing } = await this.script<{ typing: boolean; missing: number }>(FIELD_COVER, true);
		return typing && missing > 4;
	}

	/** `open`, in Safari started anew where a keyboard was seen in it (`keepsKeyboardMark`). An installed app has its own. */
	private async openWithoutMark(url: string) {
		if (!this.core.keyboardSeen || this.app !== this.core.bundle) return this.navigate(`opening ${url}`, () => this.driver.navigateTo(url), url);
		const line = 'Safari was started afresh first: on iOS 26.0 a keyboard opened earlier leaves part of its window missing until it ends';
		console.log(line);
		this.acted.push(line);
		await this.reopenNow(url);
		this.core.afresh++;
	}

	private async driverSeesKeys(): Promise<boolean> {
		const seen = await this.driver.isKeyboardShown();
		// Here, not in `keyboardShown`: a fill waits for the keys by this alone (`keysUp`).
		if (seen) this.core.keyboardSeen = true;
		if (seen) this.core.sheetKeys?.driverSees();
		return seen;
	}

	/** The word of the page in Safari's in-app sheet, asked where the driver has said no (sheetKeys.ts), and said in the report. */
	private async pageHasKeys(): Promise<boolean> {
		const { sheetKeys } = this.core;
		if (!sheetKeys) return false;
		const room = await this.script<TypingRoom>(TYPING_ROOM, true).catch((error: unknown) => {
			if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
			// A page that cannot answer leaves the driver's word as it was.
			return undefined;
		});
		if (!room) return false;
		const { up, said } = sheetKeys.shown(room);
		if (said) {
			console.log(`${this.info.device}: ${said}`);
			this.acted.push(said);
		}
		return up;
	}

	/**
	 * Waits for the on-screen keyboard after a field was pressed. An iPad that shows its keyboard
	 * minimized, as the shortcut bar at the bottom (CI, iPadOS 15.5: every field after the first time
	 * the keyboard was put away), gets its keys back the way a person brings them up: the bar's
	 * keyboard button. A sheet of the system in the keyboard's place (iOS 26.5's "Never Forget a
	 * Password Again") is declined and the field pressed again, as a person would. Without the keys, what is on the screen
	 * and the simulator's keyboard settings are kept in the results, and the fill fails: nothing is
	 * typed around the on-screen keyboard. The time counts from the last press that should bring the keys:
	 * the field's, its second one after a sheet was declined, the bar's. On iOS 27.2 declining and pressing
	 * again took all of the first press's 20 s, and the keys, there 3 s later, were never looked for (CI run
	 * 52672200497).
	 */
	private async keysUp(css: string) {
		const tablet = isTablet(this.core.target);
		let pressed = Date.now();
		// What was pressed for the minimized keyboard, step by step, also where a step failed.
		const steps: string[] = [];
		let raised: string | undefined;
		let answered: string[] | undefined;
		try {
			await until('the software keyboard', 20000, async () => {
				if (await this.driverSeesKeys()) return true;
				if (!answered && Date.now() - pressed > 2000) {
					answered = await this.answer();
					if (answered.length) {
						// Declined, it leaves the field with the page's focus and no keys (rented Mac, iOS 26.5:
						// none in 18 s): a person presses the field again.
						console.log(`${this.info.device} showed no keys: ${answered.join(', ')} stood in their place; ${css} pressed again`);
						await this.press({ css });
						pressed = Date.now();
						return 'pressed';
					}
				}
				if (tablet && !raised && Date.now() - pressed > 3000) {
					raised = await this.raiseKeys(steps);
					if (raised) return 'pressed';
				}
				// Last, once nothing of the system's own stands in the keys' place: that may leave the page less room too.
				return !!answered && this.pageHasKeys();
			});
		} catch (error) {
			if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
			const kept = await this.keyboardEvidence(css).catch((e: unknown) => `its evidence was not kept: ${messageOf(e)}`);
			const after = answered?.length ? `, after ${answered.join(', ')} was declined and the field pressed again` : '';
			throw Error(`${messageOf(error)}${after}${steps.length ? ` (for the minimized keyboard: ${steps.join(', then ')})` : ''}; ${kept}`, { cause: error });
		}
		if (raised) console.log(`${this.info.device} showed its keyboard minimized to the shortcut bar: ${raised} brought the keys up`);
	}

	/**
	 * The minimized keyboard brought back as a person does: the shortcut bar's "Keyboard" button opens
	 * a menu (Keyboard Settings…, Minimize, Show Keyboard: CI run 51154186076, iPadOS 15.5), whose
	 * "Show Keyboard" brings the keys. The button's press may do nothing: on iPadOS 26.0 the driver tapped
	 * its middle, and the film and the tree 12 s later show no menu (CI run 52676678460). It is then
	 * pressed once more, as a person would, and said in the report. So may the menu's press: there the driver
	 * tapped "Show Keyboard" with the menu 2 s old, and the menu stood on for 40 s, without keys (film of CI run
	 * 52752408751); once more, only while the menu still shows it and no keys do. Returns what was done, step by
	 * step, or nothing where there is no such bar; `steps` holds it also where a step failed.
	 */
	private async raiseKeys(steps: string[] = []): Promise<string | undefined> {
		const shown = async () => (await ui.displayed(this.native, ui.labelled(['Show Keyboard'])))[0];
		let show = await shown();
		for (const again of show ? [] : [false, true]) {
			const bar = await this.barsKeyboard();
			if (!bar) break;
			if (again) {
				const line = `${this.info.device}: ${bar.label} of the minimized keyboard's bar opened no menu, pressed once more`;
				console.log(line);
				this.acted.push(line);
				this.happened.push({ event: 'pressed-again', why: 'menu' });
			}
			await this.driver.elementClick(bar.id);
			steps.push(bar.label);
			for (const end = Date.now() + BAR_MENU; !show && Date.now() < end; ) {
				await delay(300);
				// A bar whose button brings the keys itself.
				if (await this.driverSeesKeys()) return steps.join(', then ');
				show = await shown();
			}
			if (show) break;
			steps.push(`no menu in ${BAR_MENU / 1000} s`);
		}
		for (const again of show ? [false, true] : []) {
			if (again) {
				const line = `${this.info.device}: "Show Keyboard" of the minimized keyboard's menu did nothing in ${BAR_MENU / 1000} s, the menu still there: pressed once more`;
				console.log(line);
				this.acted.push(line);
				this.happened.push({ event: 'pressed-again', why: 'menu' });
			}
			await this.driver.elementClick(show!);
			steps.push('"Show Keyboard"');
			if (again) break;
			for (const end = Date.now() + BAR_MENU; show && Date.now() < end; ) {
				await delay(300);
				if (await this.driverSeesKeys()) return steps.join(', then ');
				show = await shown();
			}
			// Gone with its press: the keys are on their way, and are waited for.
			if (!show) break;
		}
		return steps.length ? steps.join(', then ') : undefined;
	}

	/** The minimized keyboard's own button, in the bar at the bottom of the screen; none of the page's. */
	private async barsKeyboard(): Promise<{ id: string; label: string } | undefined> {
		const page = new Set(await ui.find(this.native, '-ios class chain', PAGE_BUTTONS));
		const { height } = await this.native.window();
		for (const id of await ui.displayed(this.native, 'type == "XCUIElementTypeButton" AND (label CONTAINS[c] "keyboard" OR name CONTAINS[c] "keyboard")')) {
			if (page.has(id)) continue;
			const { y } = (await this.driver.getElementRect(id)) as { y: number };
			if (y >= height / 2) return { id, label: `"${(await ui.labelOf(this.native, id)) || 'its keyboard button'}"` };
		}
		return undefined;
	}

	/**
	 * What shows where the keyboard should be, kept as `keyboard-<n>.json` and the screen's
	 * accessibility tree beside it: the focused field, every keyboard element and the buttons along the
	 * bottom of the screen with their frames, and the simulator's keyboard settings. Returns where.
	 */
	private async keyboardEvidence(css: string) {
		const { core } = this;
		const n = ++core.keyboardEvidence;
		await this.toNative();
		const frames = async (predicate: string) => {
			const found: { type: string; label: string; rect: unknown }[] = [];
			for (const id of await ui.displayed(this.native, predicate))
				found.push({
					type: String(await this.driver.getElementAttribute(id, 'type')),
					label: await ui.labelOf(this.native, id),
					rect: await this.driver.getElementRect(id)
				});
			return found;
		};
		const { height } = await this.native.window();
		const bottom = (await frames('type IN {"XCUIElementTypeButton", "XCUIElementTypeKey"}')).filter(
			(e) => (e.rect as { y: number }).y > height * 0.7
		);
		const prefs: Record<string, string> = {};
		for (const domain of ['com.apple.keyboard.preferences', 'com.apple.Preferences', 'com.apple.Accessibility'])
			prefs[domain] = await this.sim()
				.spawnProcess(['defaults', 'read', domain])
				.then((r) => r.stdout, (e: unknown) => `unread: ${messageOf(e)}`);
		const file = join(core.results, `keyboard-${n}.json`);
		await writeFile(
			file,
			JSON.stringify(
				{
					field: css,
					at: new Date().toISOString(),
					focused: await frames('hasKeyboardFocus == true'),
					keyboards: await frames('type == "XCUIElementTypeKeyboard"'),
					bottom: bottom.slice(0, 40),
					prefs
				},
				null,
				'\t'
			)
		);
		await writeFile(join(core.results, `keyboard-${n}.xml`), await this.driver.getPageSource());
		return `what showed instead is in ${file}`;
	}

	async hideKeyboard() {
		if (!(await this.keyboardShown())) {
			if (!isTablet(this.core.target) || !(await this.keyboardMinimized())) return;
			await this.script(BLUR, false);
			// Its bar slides out: what still covers the page then is for the page's own checks to tell.
			for (const end = Date.now() + BAR_MENU; Date.now() < end && (await this.script<{ missing: number }>(FIELD_COVER, true)).missing > 4; ) await delay(200);
			return;
		}
		// The iPad's own key that puts the keyboard away, which XCUITest's dismissal presses, left
		// iPadOS 15.5 showing only the shortcut bar for every field after it (CI: the keys came up for the
		// first focused field, WDA pressed the keyboard's last key, and no field brought them up again):
		// on an iPad the field is left instead, as a tap beside it would leave it.
		if (isTablet(this.core.target)) await this.script(BLUR, false);
		// Keys the page alone knows of are left to the last way below: with nothing seen of them, a "Done" on
		// the screen may be the in-app sheet's own, which closes the page.
		if (await this.driverSeesKeys()) await this.driver.hideKeyboard().catch(() => {});
		// Safari's form bar above the keys on iPhone.
		if (await this.driverSeesKeys()) {
			const [done] = await ui.displayed(this.native, ui.labelled(['Done']));
			if (done) await this.driver.elementClick(done);
		}
		// The number pad has no key that puts it away, and Safari 15 with its tab bar at the bottom shows
		// no form bar with Done over it (CI, iOS 15.5, the PIN field): the field is left, as a tap beside
		// it would leave it.
		if (await this.keyboardShown()) await this.script(BLUR, false);
		await until('the keyboard to go down', 20000, async () => !(await this.keyboardShown())).catch(async (error: unknown) => {
			// The browser's lease or session is gone: that is told as it is.
			if (error instanceof Abandoned || error instanceof DeviceDied || died(error)) throw error;
			throw new KeysStayed(`${messageOf(error)}; ${await this.focus()}`, { cause: error });
		});
	}

	/** What the system says has the keyboard's focus, in words. */
	private async focus(): Promise<string> {
		const [field] = await ui.find(this.native, '-ios predicate string', 'hasKeyboardFocus == true').catch(() => []);
		const label = field && (await ui.labelOf(this.native, field).catch(() => ''));
		return field ? `the focus is on "${label}"` : 'the system names no field with the focus';
	}

	/**
	 * Before a scenario. Keys that do not go down are not the page's: from Safari's start an empty tab stood over the
	 * page, its address field with the focus, and each of the job's 430 scenarios failed on it (iPadOS 26.0, CI run
	 * 52878852159). The browser is started again, which this scenario does not hide: it fails, the next one has the page.
	 * A page whose own field has the focus still took it back itself: that may be the app's fault, and is left unmarked.
	 */
	private async keysAway() {
		const { core } = this;
		try {
			await this.hideKeyboard();
		} catch (error) {
			if (!(error instanceof KeysStayed)) throw error;
			const pages = (await this.script<TypingRoom>(TYPING_ROOM, true).catch(() => undefined))?.typing;
			console.log(`${error.message}: the browser is started again`);
			await this.reopenNow(core.blank);
			if (await this.keyboardShown()) throw new DeviceDied(`${error.message}, nor with the browser started again`, { cause: error });
			const told = `${error.message}: the browser was started again for the next scenario`;
			throw pages ? new KeysStayed(`a field of the page kept the focus: ${told}`, { cause: error }) : new DeviceFault(told, { cause: error });
		}
	}

	/** At launch: the page is what the screen shows, and not behind a tab or a sheet of the browser's own. */
	private async inSight() {
		const { core } = this;
		const over = await this.covers();
		const keys = await this.keyboardShown();
		if (!over.length && !keys) return;
		console.log(`As the browser started, ${over.join('; ') || `the keyboard was up, ${await this.focus()}`}: it is started again`);
		await this.reopenNow(core.blank);
	}

	/** At launch: the configuration's bar position exists here and took effect. */
	async prepare() {
		const { core } = this;
		if (core.target.browser === 'safari') await this.inSight();
		if (core.target.browser === 'safari' && !(await cameraIsDenied(core.sim.udid, this.token))) {
			// Its database exists now that Safari loaded the blank page; written with Safari stopped.
			await this.sim().terminateApp(SAFARI);
			await cameraDenied(core.sim.udid, true, this.token);
			await this.reopenNow(core.blank);
		}
		await prepareBars(this);
	}

	private async answer(): Promise<string[]> {
		const answered: string[] = [];
		const page = new Set(await ui.find(this.native, '-ios class chain', PAGE_BUTTONS));
		for (const popup of POPUPS) {
			if (!(await ui.displayed(this.native, popup.find)).length) continue;
			if (popup.keyboardDown && (await this.driverSeesKeys())) continue;
			const decline =
				(await ui.displayed(this.native, buttons(popup))).find((id) => !page.has(id)) ??
				(popup.below ? await ui.fromBelow(this.native, buttons(popup), page) : undefined);
			if (!decline) continue;
			await this.driver.elementClick(decline);
			answered.push(popup.name);
			await delay(800);
		}
		return answered;
	}

	/** Declines Safari's camera question, where it stands over the page; whether it did. */
	private async refuseCamera(): Promise<boolean> {
		const [decline] = await ui.find(this.native, '-ios class chain', CAMERA_REFUSED);
		if (!decline) return false;
		await this.driver.elementClick(decline);
		await delay(800);
		return true;
	}

	private async windows(): Promise<string[]> {
		const names = await this.covers();
		// Seen clear as the scenario ended: the next reset need not look again.
		this.core.clear = !names.length;
		return names;
	}

	/**
	 * What of Safari's or the system's own covers the page: an alert or a sheet, a popover or menu (the
	 * region that closes it), or something modal that leaves the web view taking no touch. iPadOS 15's
	 * "Settings for 127.0.0.1" sheet, opened by a press meant for the page menu's button, was none of
	 * the first and covered Safari for every later scenario (CI run 51320866412). With the keyboard up
	 * the web view's middle may be under the keys: then only alerts, sheets and popovers count.
	 */
	private async covers(): Promise<string[]> {
		const names: string[] = [];
		for (const id of await ui.displayed(this.native, COVERS)) {
			// Gone between being found and being read: it covers nothing.
			const label = await ui.labelOf(this.native, id).catch((error: unknown) => ui.gone(error) || undefined);
			if (label !== undefined) names.push(label || 'an untitled alert, sheet or menu');
		}
		if (names.length || (await this.keyboardShown())) return names;
		const [view] = await ui.find(this.native, '-ios class chain', '**/XCUIElementTypeWebView');
		if (!view || String(await this.driver.getElementAttribute(view, 'hittable')) !== 'false') return names;
		const [bar] = await ui.displayed(this.native, 'type == "XCUIElementTypeNavigationBar"');
		const title = bar ? await ui.labelOf(this.native, bar) : '';
		return [`${title || 'something'} over the page, which takes no touch`];
	}

	/**
	 * Closes what covers the page, as a person would (its Done, Cancel or Close, or a touch outside a
	 * menu), else by starting the browser again; says what it was. Nothing of the page's own is pressed.
	 */
	private async uncover(): Promise<string[]> {
		const found = await this.covers();
		if (!found.length) return found;
		const page = new Set(await ui.find(this.native, '-ios class chain', PAGE_BUTTONS));
		for (let attempt = 0; attempt < 2; attempt++) {
			const closer = (await ui.displayed(this.native, ui.labelled(CLOSERS))).find((id) => !page.has(id));
			const id = closer ?? (await ui.displayed(this.native, 'name == "PopoverDismissRegion"'))[0];
			if (!id) break;
			await this.driver.elementClick(id);
			await delay(800);
			if (!(await this.covers()).length) return found;
		}
		await this.reopenNow(this.core.blank);
		return found;
	}

	// ---- Settings ---------------------------------------------------------------------------------

	async sees() {
		return this.script<Sees>(SEES, true);
	}

	// ---- Windows of the iPad ---------------------------------------------------------------------

	// ---- Tabs the page opens ----------------------------------------------------------------------

	/** The web views there now: what a tab opened by the next action is told apart from. */
	private async snapshot() {
		this.core.before = new Set((await this.contexts()).map((c) => c.id));
	}

	// ---- Installed web app (iOS 26 and later) ----------------------------------------------------

	// ---- Lifecycle --------------------------------------------------------------------------------

	reset() {
		return this.guard('reset', async () => {
			const { core } = this;
			// What the scenario before took, by kind of work (timing.ts).
			await writeTiming(core.results);
			// A scenario that ended in failure may have left something of the browser's own over the page:
			// closed first, so that one mistake costs one scenario, not every later one.
			const left = core.formLeft || core.clear ? [] : await this.uncover();
			core.clear = false;
			if (core.formLeft) {
				console.log('The form of Add to Home Screen was left: the browser starts again');
				await this.reopenNow(core.blank);
				core.formLeft = false;
			}
			if (left.length) console.log(`Over the page as the scenario began, closed: ${left.join('; ')}`);
			if (core.installed && core.installed !== this) await core.installed.close();
			if (this.windowing && core.state.window !== 'full') await setWindow(this, 'full');
			await restore(this);
			const turned = core.screen.turned ? 'landscape' : 'portrait';
			if ((await this.readOrientation()) !== turned || core.state.orientation !== turned) await this.turn(turned);
			await this.keysAway();
			await closeTabs(this);
			if (keepsKeyboardMark(core.target)) await this.openWithoutMark(core.blank);
			else await this.open(core.blank);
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
			// Nothing before the reboot waits on a simulator that stands still: each step has a time of its
			// own, and what it took is said (a restart after a touch that hung took longer than 1200 s,
			// ios-27.2-phone-2-part3 in CI run 51976516744).
			const took: string[] = [];
			const step = async (what: string, ms: number, work: () => Promise<unknown>) => {
				const begun = Date.now();
				await within(work, ms, what).catch((error: Error) => {
					if (error instanceof Abandoned) throw error;
					took.push(`${what} given up (${messageOf(error)})`);
				});
				took.push(`${what} ${((Date.now() - begun) / 1000).toFixed(1)} s`);
			};
			await step('crash evidence', 150_000, () => collectCrashes(core.sim.udid, join(core.results, `restart-${++core.restarts}`), core.since, this.token));
			core.since = new Date();
			await step('film', 90_000, () => filmStop(this));
			await step('session', 15_000, () => this.driver.deleteSession());
			this.token.check('restart');
			// A server whose old session still holds it refuses the next ("Maximum occupation time is
			// exceeded in queue 1", CI run 51154186076, after a map page hung WebDriverAgent on iOS 18.6):
			// the next session starts on a server of its own.
			await core.appium.stop();
			// Its WebDriverAgent outlives it, still in the touch it was given: ended, not waited for.
			const wda = wdaProcesses(await run('ps', ['-axo', 'pid=,command=']).catch(() => ''), core.sim.udid);
			for (const pid of wda) {
				try {
					process.kill(pid, 'SIGKILL');
				} catch {
					// Ended meanwhile.
				}
			}
			took.push(wda.length ? `WebDriverAgent ended (${wda.length} processes)` : 'no WebDriverAgent left');
			console.log(`Restart: ${took.join(', ')}`);
			core.installed = undefined;
			core.scale = undefined;
			core.keyboardSeen = false;
			await reboot(core.sim.udid, core.configured, this.token);
			if (core.target.browser === 'firefox') await clearFirefoxTabs(core.sim.udid, this.token);
			// What a reboot keeps (Safari's per-site settings, accessibility defaults, the windowing
			// settings of iPadOS 26 and of Stage Manager) stays known, so that `reset` puts it back; the rest is the configuration's.
			const before = core.state;
			core.state = {
				...core.baseline(),
				reducedMotion: before.reducedMotion,
				zoom: before.zoom,
				desktopSite: before.desktopSite,
				window: parseVersion(core.sim.version).major >= 26 || before.window === 'stage-manager' ? before.window : 'full'
			};
			await core.session();
			// It boots upright. `reset` puts the window back before it turns the device, and took the picture of an
			// upright iPad for one on its side: "1032x1376 on a 1376x1032 screen: not full", and every scenario
			// after it was not run (iPadOS 26.5, 26 Dec 2026).
			core.state.orientation = await this.readOrientation();
			await show(core, this.sim());
			if (core.target.browser === 'firefox') await this.openFirefox();
			await this.reset();
			await this.prepare();
		});
	}

	reopen(url: string) {
		return this.guard('reopen', () => this.reopenNow(url));
	}

	/** The first of these explanations that holds for a press without its click. */
	private async explained(missed: PressMissed, ask: Explanation[], armed: string | null, tapped: number): Promise<Explanation | undefined> {
		const noClick = missed.kind === 'noClick' ? missed : undefined;
		const holds = (explanation: Explanation) => {
			switch (explanation) {
				case 'moved':
				case 'taken':
					return true;
				case 'lostFinger':
					return this.fingerLost(armed, tapped);
				case 'firstTap':
					return !!noClick && this.firstTapLost(noClick);
				case 'lostClick':
					return !!noClick && this.clickLost(noClick, armed);
				case 'focused':
					return !!noClick && this.focusedAllTheSame(noClick);
			}
		};
		for (const explanation of ask) {
			if (await holds(explanation)) return explanation;
		}
		return undefined;
	}

	/**
	 * Whether the simulator lost the finger of the press made at `tapped` (`fingerLost`), and it may be made
	 * again: not past the job's count, not where its log cannot be read, and not where the page has had the
	 * lift or a click after all, asked last.
	 */
	private async fingerLost(armed: string | null, tapped: number): Promise<boolean> {
		if (this.core.lostFingers >= MOST_LOST + this.core.afresh) return false;
		const until = Date.now();
		const log = await this.core.touchLog(tapped).catch((error: unknown) => {
			console.log(`The simulator's touch log could not be read: ${messageOf(error)}`);
			return '';
		});
		if (!fingerLost(log, tapped, until)) return false;
		const seen = await this.call('pressSeen', [], { timeout: 5000 }).catch(() => null);
		if (!seen || seen.doc !== armed || !seen.cancelled || seen.up || seen.click) return false;
		this.core.lostFingers++;
		return true;
	}

	/**
	 * Whether a press with no click is Safari's loss of it after the mouse's events (`lostClick`), and it may be made
	 * again: not past the job's count, and only by the page's record read now; one that cannot be read gives none.
	 * Counted only once the second press is made (`press`), after a last look for a late click.
	 */
	private async clickLost(missed: NoClick, armed: string | null): Promise<boolean> {
		if (!missed.mouseBeforeUp || this.core.lostClicks >= MOST_LOST) return false;
		const again = await this.call('pressSeen', [], { timeout: 5000 }).catch(() => null);
		return lostClick(missed, armed, again);
	}

	/**
	 * Whether a press with the same sign (`clickLost`) did what a press on a field is for: the field has the
	 * focus, which it had not before. The keyboard that came with it has changed the page since, so it is not made again (Firefox on
	 * iOS 27.2, the password after the e-mail address, CI run 52878852159).
	 */
	private async focusedAllTheSame(missed: NoClick): Promise<boolean> {
		if (!missed.mouseBeforeUp || this.core.lostClicks >= MOST_LOST) return false;
		if (missed.onControl !== true || !missed.down || missed.down !== missed.up) return false;
		return this.script<boolean>(MARKED_FOCUSED, true).catch(() => false);
	}

	/** Whether an armed tap with no click is Safari 26's lost first tap (`lostFirstTap`), with the keyboard read now. */
	private async firstTapLost(missed: NoClick): Promise<boolean> {
		const keyboardUp = await this.keyboardShown().catch(() => true);
		return lostFirstTap(missed, { system: this.info.system, keyboardUp });
	}

	/** The browser ended and started fresh at the address: Safari and Firefox with no tab restored. */
	async reopenNow(url: string) {
		const { core } = this;
		const bundle = core.bundle;
		const end = async () => {
			await this.sim().terminateApp(bundle).catch(() => {});
			await delay(1500);
			core.context = undefined;
			core.expected = url;
			core.mappings.clear();
			core.keyboardSeen = false;
		};
		if (core.target.browser === 'safari') {
			const starts = await startUntilListed(
				safariStarts(core.sim.version),
				async (n) => {
					await end();
					// Started again, it brings back the one tab the first start opened (versions.ts `safariStarts`).
					if (n > 1) {
						await this.sim().launchApp(bundle);
						return;
					}
					await clearSafariTabs(core.sim.udid, this.token);
					await this.sim().openUrl(url);
				},
				() => this.listed(LISTED_WITHIN)
			);
			if (starts > 1) console.log(`Safari listed no page in the web inspector for ${LISTED_WITHIN / 1000} s after it was started: started again (start ${starts})`);
		} else {
			await end();
			if (core.target.browser === 'firefox') await clearFirefoxTabs(core.sim.udid, this.token);
			// The apps start again with their launch arguments; Firefox then opens the address. A time zone
			// set (the Mac's own, settings.ts `hostZone`) is given in their own environment too: one set in
			// the simulator alone left the page of an app started by XCTest in UTC (CI run 51320866412,
			// WKWebView on iOS 15.5).
			const environment = core.state.timeZone ? { TZ: core.state.timeZone } : undefined;
			await this.driver.execute('mobile: launchApp', { bundleId: bundle, arguments: launchArguments(core.target, url), ...(environment && { environment }) });
			if (core.target.browser === 'firefox') await this.sim().openUrl(openUrl(core.target, url));
		}
		await this.toWeb();
		await this.ready();
	}

	/**
	 * Firefox's first page, the blank one: waited for, and asked for again where Firefox does not open it
	 * (firefoxOpen.ts). Its address must be the one asked for. Evidence: the whole screen, SpringBoard's and
	 * Firefox's trees, and at the end the simulator's log.
	 */
	async openFirefox() {
		const { core } = this;
		core.expected = core.blank;
		let kept = 0;
		await openFirstPage({
			look: async (ms) => {
				try {
					await this.toWeb(ms, true);
				} catch (error) {
					if (error instanceof NotListed) return false;
					throw error;
				}
				const at = (await this.contexts()).find((c) => c.id === core.context)?.url;
				if (at && withoutHash(at) === withoutHash(core.blank)) return true;
				core.context = undefined;
				throw Error(`Firefox's page is at ${at ?? 'no address'}, not at ${core.blank}`);
			},
			askAgain: () => ui.firefoxAskAgain(this.native, core.blank),
			promptShown: () => ui.openInShown(this.native),
			acceptPrompt: () => ui.acceptOpenIn(this.native),
			keep: async (label) => {
				const n = ++kept;
				const base = join(core.results, `firefox-open-${n}-${label}`);
				const lines: string[] = [];
				await xcrun(['simctl', 'io', core.sim.udid, 'screenshot', '--type=png', `${base}-screen.png`], { timeout: 60000 })
					.then(() => lines.push(`${base}-screen.png`))
					.catch((e: unknown) => lines.push(`no picture (${messageOf(e)})`));
				for (const app of ['com.apple.springboard', 'auto'] as const) {
					const file = `${base}-${app === 'auto' ? 'firefox' : 'springboard'}.xml`;
					await this.native.native();
					await core.browser
						.updateSettings({ defaultActiveApplication: app })
						.then(() => core.browser.getPageSource())
						.then((xml) => writeFile(file, xml))
						.then(() => lines.push(file))
						.catch((e: unknown) => lines.push(`no tree of ${app} (${messageOf(e)})`));
				}
				if (label === 'end') lines.push(await this.inspectorEvidence().catch((e: unknown) => `no simulator log (${messageOf(e)})`));
				return `kept: ${lines.join(', ')}`;
			},
			now: () => Date.now(),
			sleep: (ms) => delay(ms),
			log: (line) => console.log(line)
		});
	}

	async close() {
		this.token.check('close');
		if (this.onClose) return this.onClose();
		const { core } = this;
		await timed('film', () => filmStop(this)).catch((error: Error) => {
			if (error instanceof Abandoned) throw error;
			console.warn(`The last film was not finished: ${error.message}`);
		});
		// The Mac's own time zone, which the last scenario may have changed, as it was.
		if (core.state.timeZone !== undefined)
			await hostZone(this, undefined).catch((error: Error) => console.warn(`The Mac's time zone was not put back: ${error.message}`));
		await writeTiming(core.results);
		await Promise.race([this.driver.deleteSession().catch(() => {}), sleep(30000)]);
		this.token.check('close');
		await core.appium.stop();
	}

	// ---- Films ------------------------------------------------------------------------------------

}

/**
 * Whether a control's middle is outside the part of the window that shows, which the on-screen
 * keyboard shrinks (the visual viewport): above it or below it.
 */
export function underKeyboard(target: { rect: { y: number; height: number }; viewport: Viewport }) {
	const middle = target.rect.y + target.rect.height / 2;
	const { offsetTop, height } = target.viewport.visual;
	return middle < offsetTop || middle > offsetTop + height;
}

/**
 * iOS 15's Safari gives the visible part a wrong offset while the keyboard is up: 133.5 and 203 px
 * down the page, where the screen showed the PIN field whole above the keys, the height right to the
 * half pixel (CI run 51320866412, iOS 15.5: "keyboard covering part of the page", "turning while
 * typing"). Whether a control the page places outside its visible part is outside by that offset
 * alone: inside, were the offset 0, with the width and height the page gives.
 */
export function offsetAlone(found: Pick<Inspected, 'violation' | 'left' | 'top' | 'width' | 'height' | 'rect'>) {
	if (found.violation !== 'Control outside visible viewport' || !found.rect || !(found.top > 1)) return false;
	const [left, top, right, bottom] = found.rect;
	return top >= -1 && bottom <= found.height + 1 && left >= found.left - 1 && right <= found.left + found.width + 1;
}

/** For the unit tests of leases: the device's classes, built around a stand-in driver. */
export const internals = { Core, IosDevice };
