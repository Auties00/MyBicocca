// The simulator, Appium's session on it and what every view of a device shares; which page is the browser's.
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import { remote } from 'webdriverio';
import { IOS_DRAWS_MAP } from '../../config/ios.ts';
import type { Screen } from '../../config/schema.ts';
import { messageOf } from '../../errors.ts';
import type { DeviceInfo, WindowMode } from '../device.ts';
import { FirstTapArm } from './firstTap.ts';
import { Appium } from './appium.ts';
import { bundleOf, capabilities, openUrl } from './capabilities.ts';
import { firefoxOwn } from './firefoxOpen.ts';
import { touchLog } from './lostFinger.ts';
import type { Mapping } from './geometry.ts';
import type { WebContext } from './popups.ts';
import { collectWdaFailure, type Provisioned } from './provision.ts';
import { SheetKeys } from './sheetKeys.ts';
import { beforeBrowser, simctl } from './shell.ts';
import { SAFARI, describeScreen, isTablet, type IosTarget } from './versions.ts';

/** A film being recorded: simctl's raw file, and the film it becomes. */
export interface Film {
	child: ChildProcess;
	raw: string;
	out: string;
	landscape: boolean;
}

/** Which web view a device drives: the browser's page, or an installed web app's. */
export type Chooser = (context: WebContext) => boolean;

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
	/** The iPad's windows were left for the next scenario (windows.ts `windowsBetween`): the whole screen comes back before anything but a window's size. */
	windowsKept = false;
	/** Whether the iPad's windows were read since the scenario began and since the browser last started. */
	windowsRead = false;
	/** How often the iPad went from full screen to windows or back (iPadOS 26 and later), for the whole job. */
	windowChanges = 0;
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
	/** The installed web app that is open. */
	installed?: { close(): Promise<void> };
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

/** Firefox starts on its own home, which is no page: it is given the blank page to open. */
export async function show(core: Core, sim: ReturnType<typeof simctl> = simctl(core.sim.udid)) {
	if (core.target.browser === 'firefox') await sim.openUrl(openUrl(core.target, core.blank));
}

/** The browser's own page: Safari's, or the app's web view (Safari's view service for SFSafariViewController). */
export function browserPage(target: IosTarget): Chooser {
	if (target.browser === 'safari') return (c) => !c.bundleId || c.bundleId === SAFARI;
	if (target.browser === 'sfsafariviewcontroller') return (c) => c.bundleId !== SAFARI;
	// Firefox's own pages (its translations engine, its home) are never the test's (firefoxOpen.ts).
	if (target.browser === 'firefox') return (c) => (!c.bundleId || c.bundleId === bundleOf(target)) && !firefoxOwn(c.url);
	return (c) => !c.bundleId || c.bundleId === bundleOf(target);
}

export async function describe(core: Core): Promise<DeviceInfo> {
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
