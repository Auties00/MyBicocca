// One Android browser (or in-app view) on one emulator, as the suite's Device.
//
// Per browser:
// - Chrome, Opera, the WebView test app, Custom Tabs hosted by Chrome: the page through
//   chromedriver in the UiAutomator2 session's web context; native presses predicted with
//   `mobile: viewportElementRect`. A browser whose DevTools socket Appium does not list (Opera's
//   `com.opera.browser.devtools`) gets chromedriver in a session of its own on that socket, and its
//   presses are predicted as geckodriver's are.
// - Firefox (and Custom Tabs it hosts): the in-page probe, the browser started through adb and
//   navigated by the page's own `go`; presses predicted from the page's own rectangle and the page
//   view's place in the accessibility tree. With MYBICOCCA_DRIVERS naming it, Firefox goes through
//   geckodriver instead.
// Every press is a native tap (adb input), proven by the marker pixels (devices/native.ts, searched
// in a worker thread). Every step checks the scenario's lease (lease.ts), so work of a scenario that
// timed out stops at its next step.
import { execFile, type ChildProcess } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { remote } from 'webdriverio';
import type { Screen } from '../../config/schema.ts';
import { IMAGE_CHROME, androidTextMax, chrome138, noSystemDark } from '../../config/android.ts';
import { madeUpCamera } from '../../config/camera.ts';
import type { Rect, Viewport } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import type { Site } from '../../site/contract.ts';
import { Timeout, within } from '../../time.ts';
import {
	DeviceDied,
	DeviceFault,
	HOME_TIME_ZONE,
	Unsupported,
	describeControl,
	type CallOptions,
	type Device,
	type DeviceInfo,
	type Point,
	type Settings,
	type WindowMode
} from '../device.ts';
import { armClick, clicked, ClickedElsewhere, pressedAgain } from '../clicked.ts';
import { geckodriverFor } from '../geckodriver.ts';
import { pickOpened, type NewTab } from '../opened.ts';
import { explainMarkers, holdsStill, leftItsPlace, LIFT_EDGE, notDrawnYet, panFor, redrawPartlySeen, resizedMeanwhile, standing, stillAfterKeyboard, untilDrawn, viewMoved, viewText, wentWithPage, type Markers, type Placed } from '../native.ts';
import type { Emulator } from './adb.ts';
import { APPS, FIREFOX_EXTRAS, TEST_APP, toStop, type AndroidTarget, type BrowserApp, type Driving } from './browsers.ts';
import {
	appiumCapabilities,
	appiumListsSocket,
	chromedriverCapabilities,
	chromiumMilestone,
	devtoolsSockets,
	geckoCapabilities,
	pickContext,
	socketFrom,
	targetsText,
	type SessionPlan
} from './capabilities.ts';
import { APPIUM, APPIUM_LOG, chromedriverDir, ensureAppium, lockedChromedriver, pinnedChromedriver, startChromedriver, startGeckodriver, stopAppium } from './drivers.ts';
import { freePort } from '../../net.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { checkLease, guarded, lease, sameLease } from './lease.ts';
import { AppiumFilm } from './films.ts';
import { chromeTheme, chromeZoom, chromeZoomFor, closeOffer, desktopSite, firefoxAutomaticFonts, menu, placeBars, systemDarkTheme, throughSettings, type BrowserUi } from './browserUi.ts';
import { apiLevel, chromedriverPinFor, pinnedGeckodriver } from './pins.ts';
import { cropOff, drawingOff, filledOff, findMarkersOff, markersGoneOff, stopMarkers } from './markers.ts';
import { BEHIND_MS, marksOff, seekMarkers } from './samePicture.ts';
import { PREVIEW_FROM, PREVIEW_STAYS, putPreviewAway } from './clipboardPreview.ts';
import { valueWritten } from './written.ts';
import { DRAWS_WITHIN_MS, drawsOrStartsAgain, FILL, FILLS, losesFreeWindow, windowDraws } from './windowDraws.ts';
import { contextBack } from './contextBack.ts';
import { firefoxOnGpu } from './drawing.ts';
import { holdsKeyboard, keyboardComes, losesKeyboard, MOST_LOST } from './heldKeyboard.ts';
import { addressOf, afterRebuild, Claims, classify, contextGone, historyMovesOf, isDead, openedDocument, pageGone, ProbeChannel, traversed, WebDriverChannel, type PageChannel } from './page.ts';
import { display, fold, orientation, turn, type Hinged } from './posture.ts';
import { Covered, fingerScroll, Moved, OutsideView, provenAfterScroll, type Scrolled } from './fingerScroll.ts';
import { swipeOnceMore } from './firstSwipe.ts';
import { keptScheme, schemeSeen } from './keptScheme.ts';
import { setTimeZone } from './provision.ts';
import { prepare, unsupported, type Physical } from './screen.ts';
import { addressBar, barPosition, answerable, controls, fullScreenHint, edgesShown, keptPageView, middle, notResponding, otherWindows, ownDialog, pageView, parseHierarchy, sheets, shownNames, SUGGESTIONS_ID, tabsOpen, taskOf, welcomeStep, resumedPackage, bringForward, repeatedDialog, type Bounds, type UiNode, type WindowInfo } from './ui.ts';
import { firstLine, messageOf } from '../../errors.ts';
import { closeTabs, inNoTab, numbersTabs, TabStuck } from './closeTabs.ts';
import { backByFinger, barBetweenPages, barOverLayer, barOverPage, barOverStill, LAST_FIREFOX, scrolledOff, scrolledSaid, withBarOver } from './barOverPage.ts';

/** What the page reports of the settings it sees (prefers-color-scheme, reduced motion…). */
type Appearance = Awaited<ReturnType<PageApi['appearance']>>;

const KEYCODES: Record<string, number> = {
	Enter: 66,
	Backspace: 67,
	Tab: 61,
	Escape: 111,
	ArrowUp: 19,
	ArrowDown: 20,
	ArrowLeft: 21,
	ArrowRight: 22,
	' ': 62,
	Home: 122,
	End: 123,
	Delete: 112
};
const BACK = 4;
const PASTE = 279;
/** KEYCODE_V and META_CTRL_ON | META_CTRL_LEFT_ON: Ctrl+V. */
const KEY_V = 50;
const META_CTRL = 0x1000 | 0x2000;
/** KEYCODE_TAB and META_SHIFT_ON | META_SHIFT_LEFT_ON: Shift+Tab. */
const KEY_TAB = 61;
const META_SHIFT = 0x1 | 0x40;
const MOVE_END = 123;
/** The guest's 1-minute load average below which a browser is started (`#start`): settled enough to answer. */
const GUEST_SETTLED = 8;
/** A finger's way up the page to fold the bars, in parts of its height (`#foldBars`). */
const SWIPED = [0.7, 0.35] as const;
/**
 * How long that finger takes; the second and third of one scroll take twice and three times as long
 * (`#fingerScroll`): on a slow emulator the page went 115 px under one and the toolbar stayed out, three times
 * running (Firefox 162 on Android 9, CI run 53017330283).
 */
const SWIPE_MS = 450;
/**
 * The most, in CSS px, Firefox takes a page back at its end for its toolbar: 41 to 75 in 176 of them (runs 53044480963
 * to 53051495981); with a tablet's row of tabs 107 and 122 (CI run 53129632384).
 */
const TOOLBAR_MOST = { phone: 80, foldable: 80, tablet: 130 } as const;
/** A finger's way down the page, in parts of its height: what the page scrolls back before the next swipe on (`#fingerScroll`). */
const DRAWN_BACK = [0.4, 0.6] as const;
const DEL = 67;

/**
 * The tab the current call drives, for a device `opened` returned: its window handle (WebDriver) or
 * its probe channel, bound to its document. None for the device's own tab.
 */
const tabs = new AsyncLocalStorage<{ handle?: string; channel?: PageChannel }>();

/**
 * Why the WebView test app has no `opened`: its WebView does not enable multiple windows (as most
 * apps' do not), so `window.open` loads the address in the same view and the opener is gone.
 */
const ONE_WINDOW =
	'The WebView test app cannot open a second window: multiple windows are not enabled in its WebView, so window.open loads the address in the same view and the opener is gone';

/** What the device was started with: the matrix's target, one screen configuration, the site. */
interface AndroidSetup {
	target: AndroidTarget;
	screen: Screen;
	site: Site;
	emulator: Emulator;
	driving: Driving;
	/** Natural display size, before `wm size`. */
	physical: Physical;
	info: DeviceInfo;
	modes: readonly WindowMode[];
	/** The Appium server this process started, if it had to. */
	appium?: ChildProcess;
	/** Where crash and process logs go when the browser fails or dies (the configuration's results). */
	results?: string;
	/** Where pinned drivers are kept between runs (MYBICOCCA_CACHE). */
	cache: string;
}

export class AndroidDevice implements Device {
	readonly info: DeviceInfo;
	readonly key: Device['key'];
	readonly orientation: NonNullable<Device['orientation']>;
	readonly posture: Device['posture'];
	readonly keyboard: NonNullable<Device['keyboard']>;
	readonly bars: NonNullable<Device['bars']>;
	readonly popups: NonNullable<Device['popups']>;
	readonly inspect: Device['inspect'];
	readonly screenTexts: Device['screenTexts'];
	readonly startNotes: Device['startNotes'];
	readonly resetNotes: Device['resetNotes'];
	readonly actionNotes: Device['actionNotes'];
	readonly systemState: Device['systemState'];
	/** What the last start needed besides opening the address, for the report (`startNotes`). */
	#startNotes: string[] = [];
	readonly windowing: Device['windowing'];
	readonly film: NonNullable<Device['film']>;
	readonly opened: NonNullable<Device['opened']>;
	readonly replaceTab?: Device['replaceTab'];

	readonly #setup: AndroidSetup;
	/** The emulator, each of its commands checking the scenario's lease before and after. */
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	#socket?: string;
	#session?: WebdriverIO.Browser;
	/**
	 * The page's WebDriver session outside Appium, with its driver process: geckodriver's for Firefox,
	 * chromedriver's for a socket Appium does not list. None: the page is in Appium's web context.
	 */
	#own?: { browser: WebdriverIO.Browser; process: ChildProcess; name: 'geckodriver' | 'chromedriver' };
	#page?: PageChannel;
	#webContext: string | null = null;
	#inWeb = false;
	/** Session commands, one at a time; each epoch (one session) has its own queue. */
	#queue: Promise<unknown> = Promise.resolve();
	#epoch = 0;
	readonly #film: AppiumFilm;
	/** The browser's own UI, as browserUi.ts drives it. */
	readonly #ui: BrowserUi;
	/** Turning and folding, as posture.ts does them. */
	readonly #hinge: Hinged;
	#deaths = 0;
	/** When the clipboard was last filled (Date.now()), as long as Android's preview of it may still be up (`#previewAway`). */
	#copied: number | undefined;
	/** Which image and emulator ran, for the start's notes (`#readImage`). */
	#imageLine?: string;
	/** Sessions that did not start, for their logs' file names. */
	#sessionFailures = 0;
	/** system_server's process as last read (`#systemRestarted`). */
	#systemServer?: string;
	/** What the last reset found (Device.resetNotes). */
	#resetNotes: string[] = [];
	/** What the device did of its own during the scenario (Device.actionNotes). */
	#actionNotes: string[] = [];
	/** Firefox's bar over the page with a layer open, as the press being made found it (barOffPage): said with its failure. */
	#barOverLayer: string | undefined;
	/** When `#hideKeyboard` last saw the keyboard gone (Date.now()). */
	#keyboardGone = 0;
	/** How often Firefox lost the keyboard between two fields and a second tap brought it (`losesKeyboard`). */
	#lostKeyboards = 0;
	/** Whether the press under way had its marks drawn again (`redrawPartlySeen`), and how many presses did so far. */
	#redrawn = false;
	/** Whether the press under way has put the keyboard away for its control (`#prove`): once only. */
	#keyboardAway = false;
	#redraws = 0;
	/** Whether the press under way has already moved a zoomed page to show its control (`#panTo`). */
	#panned = false;
	/** How often such a set was also painted over (`repaintOver`), the browser having left them unpainted. */
	#paintedOver = 0;
	/** Whether Android's dark mode was read since the last change that failed, or since a reboot (`apply`). */
	#schemeRead = false;
	/** Screens kept so far (`#keepScreen`), numbering their files; and how many of each label. */
	#kept = 0;
	#keptOf = new Map<string, number>();
	/** What the device is set to now, so a reset only changes what a scenario changed. */
	#state: Settings;
	/**
	 * Whether the browser asks for the desktop site on its own, as its first page found (`boot`): Firefox
	 * 152 does on a tablet's and an unfolded foldable's screen (android-36-tablet-firefox-1, CI runs
	 * 51860219095 and 51889561023: "X11; Linux x86_64" before any switch). That is what a student gets,
	 * so it is the target's default, which every reset puts back. Read on the screen as configured: a
	 * closed foldable's browser asks as a phone's does. False where no page can be asked (driving
	 * 'native', the API 28 image's Chrome 69), which no scenario switches.
	 */
	#desktopDefault = false;
	#turned: boolean;
	/** Whether a search for marks ended on a screen that showed one picture all along (`#prove`): looked into at the next reset. */
	#stoodStill = false;
	/** The window showed no colour after a new start either, which was said: not looked at again until the next boot, or until the screen shows a page's marks. */
	#standsStill = false;
	#posture?: 'closed' | 'half' | 'open';
	#placed?: 'top' | 'bottom' | 'compact';
	/** Whether the browser was started before. */
	#startedOnce = false;
	/** Whether Firefox was started again since its settings were visited: its bar does not fold then (browserUi.ts `throughSettings`). */
	#barFixed = false;
	/** How often that visit failed since the start. */
	#barVisits = 0;
	/** Where the screen showed the bar, for a target that does not name it (`#bar`). */
	#barSeen?: 'top' | 'bottom';
	/** Whether the bar was last found folded away over a page with nothing to scroll it back by (`#barBack`). */
	#barStays = false;
	#window: WindowMode = 'full';
	/** The browser is being started in a free window (`#setWindow`). */
	#free = false;
	/** WebDriver: the tab this device drives, the tab the driver is on now, the tabs there at start. */
	#mainHandle?: string;
	#currentHandle?: string;
	#startHandles = new Set<string>();
	/** Every tab known not to be a new one: those at start and those `opened` already returned. */
	#known = new Set<string>();
	/** Pages the browser keeps in no tab that were named in the log (`#tabsOf`). */
	readonly #noTabs = new Set<string>();
	/** Whether this browser's own list gave its tab a number, read as the driver took it (`#tabsOf`). */
	#numbered = false;
	/** The probe: the documents bound to this browser's devices (this one's, and its opened tabs'). */
	readonly #claims = new Claims();
	/** When the last action that may open a tab began (a press, a key, a navigation). */
	#actionAt = 0;
	/** Whether Firefox's automatic font sizing was checked to be on. */
	#automaticFonts = false;
	/** The pinned chromedriver the sessions use, once unpacked (pins.ts `chromedriverPinFor`). */
	#chromedriver?: { executable: string; disableBuildCheck: boolean };

	constructor(setup: AndroidSetup) {
		this.#setup = setup;
		this.#e = guarded(setup.emulator);
		this.#app =
			setup.target.browser === 'webview'
				? undefined
				: APPS[setup.target.browser === 'customtabs' ? (setup.target.host ?? 'chrome') : setup.target.browser];
		this.info = setup.info;
		this.#ui = {
			browser: setup.info.browser,
			pkg: this.#pkg(),
			e: this.#e,
			native: (work) => this.#native(work),
			mobile: (name, args) => this.#mobile(name, args),
			tree: () => this.#tree(),
			sleep: (ms) => this.#sleep(ms),
			keep: (label) => this.#keepScreen(label),
			closeOffer: async () => !!(await this.#closeOffer(await this.#tree(), true)),
			barBack: () => this.#barBack(),
			turned: () => this.#turned,
			upright: (work) => this.#upright(work)
		};
		this.#hinge = { e: this.#e, physical: setup.physical, sleep: (ms) => this.#sleep(ms) };
		this.#film = new AppiumFilm((work) => {
			const session = this.#session;
			return this.#exclusive(async () => {
				if (!session) throw new DeviceDied('The Appium session is gone');
				return work(session);
			});
		});
		this.#state = this.#defaults();
		this.#turned = setup.screen.turned;
		this.#posture = setup.screen.posture;
		this.#placed = setup.screen.bars;

		this.key = async (key: string) => {
			this.#actionAt = Date.now();
			const code = KEYCODES[key];
			if (key === 'Shift+Tab') await this.#mobile('pressKey', { keycode: KEY_TAB, metastate: META_SHIFT });
			else if (code) await this.#e.keyevent(code);
			else if ([...key].length === 1) await this.#typeText(key);
			else throw Error(`No such key on Android: ${key}`);
		};
		this.orientation = {
			get: () => orientation(this.#hinge),
			set: (to) => this.#turn(to === 'landscape')
		};
		this.posture = setup.target.family === 'foldable' ? { set: (to) => this.#fold(to) } : undefined;
		this.keyboard = { shown: () => this.#e.keyboardShown(), hide: () => this.#hideKeyboard() };
		// Chrome and Firefox move their bar in their settings. Custom Tabs and in-app views have their
		// own bars, which do not move.
		const movable = ['chrome', 'firefox'].includes(this.#app?.name ?? '') && setup.target.browser !== 'customtabs';
		this.bars = {
			measure: () => this.#measureBars(),
			fold: () => this.#foldBars(),
			...(movable && { place: (where: 'top' | 'bottom' | 'compact') => this.#placeBars(where) })
		};
		this.popups = { answer: async () => [...this.#offersClosed.splice(0), ...(await this.#answer())], windows: () => this.#windows() };
		this.inspect = setup.driving === 'chromedriver' && this.#app ? (url: string) => this.#inspect(url) : undefined;
		this.startNotes = () => [...(this.#imageLine ? [this.#imageLine] : []), ...this.#startNotes];
		this.resetNotes = () => [...this.#resetNotes];
		this.actionNotes = () => this.#actionNotes.splice(0);
		// Whether the browser was still in front when a scenario failed, and what moved it if not
		// (android-34-phone-firefox-3, CI run 51320866412: its menus read only the system's bars).
		this.systemState = async () => {
			const resumed = resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => ''));
			const windows = await this.#mobile<WindowInfo[]>('listWindows', { skipScreenshots: true })
				.then((list) => list.map((w) => w.packageName ?? 'unknown'))
				.catch((error: unknown) => [`not listed: ${firstLine(error)}`]);
			const logged = await this.#e.exec(['logcat', '-d', '-b', 'events', '-t', '300'], 30_000).catch(() => '');
			// boot_progress_start: Android's whole system started again (API 37.0 did, every 20 s, with gestures).
			const events = logged
				.split('\n')
				.filter((l) => /am_(anr|crash|kill|proc_died|proc_start)|wm_(set_resumed|finish|on_paused|on_stop)_?\w*|boot_progress_start/.test(l))
				.slice(-8)
				.map((l) => l.trim().slice(0, 200));
			return { browser: this.#pkg(), resumed, windows, events };
		};
		this.screenTexts = async () => {
			const nodes = await this.#tree();
			// Edges strictly inside the page's view: Chrome clips a box to the view, so a text cut there
			// ends exactly at its edge. An old Chrome may give a page's text as its description only.
			const view = pageView(nodes, this.#pkg());
			return nodes
				.map((n) => ({ n, text: (n.text || n.desc).trim() }))
				.filter(({ text }) => text)
				.map(({ n, text }) => {
					const edges = edgesShown(n.bounds, view);
					return { text, inPage: n.inPage, topShown: edges.top, bottomShown: edges.bottom, box: n.bounds };
				});
		};
		this.windowing = setup.modes.length > 1 ? { modes: setup.modes, set: (mode) => this.#setWindow(mode) } : undefined;
		this.film = { start: (file) => this.#film.start(file), stop: () => this.#film.stop() };
		this.opened = (expect) => this.#opened(expect);
		// geckodriver gives each start of Firefox a profile of its own, so `reopen` would lose the site's
		// storage and workers there.
		if (setup.driving === 'geckodriver') this.replaceTab = (url) => this.#replaceTab(url);
	}

	#defaults(): Settings {
		return {
			colorScheme: this.#setup.screen.dark ? 'dark' : 'light',
			reducedMotion: false,
			forcedColors: false,
			timeZone: HOME_TIME_ZONE,
			textScale: this.#setup.screen.text,
			zoom: 100,
			pointer: 'coarse',
			desktopSite: this.#desktopDefault,
			fontSize: 16,
			minimumFontSize: 0
		};
	}

	async #sleep(ms: number) {
		await delay(ms);
		checkLease('Waiting');
	}

	// ----- Sessions -------------------------------------------------------------------------------

	/**
	 * Runs session work one at a time, so a context switch never meets another command. Work queued
	 * for an earlier session, or by an abandoned scenario, does not run. Work still running after
	 * `limit` frees the queue and counts as a wedged driver.
	 */
	#exclusive<T>(work: () => Promise<T>, limit = 120_000): Promise<T> {
		const epoch = this.#epoch;
		const run = this.#queue.then(async () => {
			checkLease('A session command');
			if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
			try {
				return await within(work, limit, 'The driver');
			} catch (error) {
				if (error instanceof Timeout) throw new DeviceDied(error.message, { cause: error });
				throw error;
			}
		});
		this.#queue = run.catch(() => {});
		return run.then((value) => {
			checkLease('A session command');
			return value;
		});
	}

	#web = <T>(work: (browser: WebdriverIO.Browser) => Promise<T>, limit?: number): Promise<T> => {
		const own = this.#own;
		const session = this.#session;
		const epoch = this.#epoch;
		const want = tabs.getStore()?.handle ?? this.#mainHandle;
		return this.#exclusive(async () => {
			let browser: WebdriverIO.Browser;
			if (own) browser = own.browser;
			else {
				if (!session) throw new DeviceDied('The Appium session is gone');
				if (!this.#webContext) throw new DeviceDied('The browser has no page to drive');
				if (!this.#inWeb) {
					const context = this.#webContext;
					const away = await contextBack({
						change: () => session.switchAppiumContext(context),
						gone: contextGone,
						running: () => this.#running(),
						sleep: (ms) => this.#sleep(ms)
					}).catch((error: unknown) => {
						throw this.#lost(error, true);
					});
					if (away !== undefined) {
						const line = `Appium listed no page for ${this.info.browser}, which was running, for ${away} ms`;
						console.log(`::notice title=Page not listed::${this.info.system}: ${line}`);
						this.#actionNotes.push(line);
					}
					// A switch that finishes after the session was replaced says nothing about the new one.
					if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
					this.#inWeb = true;
				}
				browser = session;
			}
			// A lost page is a dead browser: the scenario fails on it, and the browser is restarted.
			const ownTab = !want || want === this.#mainHandle;
			try {
				// The tab this call is for: switching brings it to the front, where native input reaches it.
				if (want && want !== this.#currentHandle) {
					await browser.switchToWindow(want);
					if (epoch === this.#epoch) this.#currentHandle = want;
				}
				return await work(browser);
			} catch (error) {
				throw this.#lost(error, ownTab);
			}
		}, limit);
	};

	/** A WebDriver error as DeviceDied when it means the device's page is gone (page.ts `pageGone`). */
	#lost(error: unknown, ownTab: boolean): unknown {
		const why = pageGone(error, ownTab);
		return why ? new DeviceDied(`${this.info.browser}: ${why}`, { cause: error }) : error;
	}

	#native<T>(work: (session: WebdriverIO.Browser) => Promise<T>, limit?: number): Promise<T> {
		const session = this.#session;
		const epoch = this.#epoch;
		return this.#exclusive(async () => {
			if (!session) throw new DeviceDied('The Appium session is gone');
			if (this.#inWeb) {
				await session.switchAppiumContext('NATIVE_APP');
				if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
				this.#inWeb = false;
			}
			return work(session);
		}, limit).catch((error) => {
			throw classify(error, 'The UiAutomator2 session');
		});
	}

	/** `mobile:` commands, which UiAutomator2 runs in either context. */
	#mobile<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
		const session = this.#session;
		return this.#exclusive(async () => {
			if (!session) throw new DeviceDied('The Appium session is gone');
			return session.execute(`mobile: ${name}`, args) as Promise<T>;
		}).catch((error) => {
			throw classify(error, `mobile: ${name}`);
		});
	}

	#plan(): SessionPlan {
		return {
			serial: this.#setup.emulator.serial,
			// A page driven outside Appium leaves the UiAutomator2 session native only.
			driving: this.#setup.driving === 'geckodriver' || this.#own ? 'probe' : this.#setup.driving,
			app: this.#setup.target.browser === 'webview' ? undefined : this.#app,
			socket: this.#socket,
			chromedriverDir: chromedriverDir(this.#setup.cache),
			chromedriver: this.#chromedriver
		};
	}

	#pkg(): string {
		return this.#app?.package ?? TEST_APP.package;
	}

	/** The intent that shows an address (`#shows`), in a window of its own size when `#free` says so. */
	#intent(url: string, fresh: boolean): string[] {
		const [am, start, ...rest] = this.#shows(url, fresh);
		return this.#free ? [am!, start!, '--windowingMode', '5', ...rest] : [am!, start!, ...rest];
	}

	/** In the browser, the Custom Tab, or the WebView. */
	#shows(url: string, fresh: boolean): string[] {
		const target = this.#setup.target;
		if (target.browser === 'webview') return ['am', 'start', '-W', ...(fresh ? ['-S'] : []), '-n', TEST_APP.webview, '-d', url];
		if (target.browser === 'customtabs')
			return ['am', 'start', '-W', '--activity-clear-task', '-n', TEST_APP.customTabs, '-d', url, '--es', 'host', this.#app!.package];
		const app = this.#app!;
		const start = ['am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', url];
		if (app.engine === 'gecko') return [...start, ...FIREFOX_EXTRAS, '-p', app.package];
		// Chromium reuses the tab an app id opened, instead of a new tab per address.
		const reuse = ['--es', 'com.android.browser.application_id', app.package];
		return app.name === 'opera' ? [...start, ...reuse, '-p', app.package] : [...start, ...reuse, '-n', `${app.package}/${app.activity}`];
	}

	async #running(): Promise<boolean> {
		return (await this.#e.pidof(this.#pkg())) !== '';
	}

	/**
	 * Starts the browser on the blank page, then turns, folds and places the bar as the screen
	 * configuration says. Called once by `launch`.
	 */
	async boot(): Promise<void> {
		this.#imageLine ??= await this.#readImage();
		await this.#systemRestarted();
		// Folded first (`#start`): the browser's first tab asks for the site as the configured screen has it.
		await this.#start(this.#blank(), true);
		await this.#configure();
		if (this.#setup.driving !== 'native') {
			this.#desktopDefault = await this.call('asksDesktop', [], { again: true });
			this.#state.desktopSite = this.#desktopDefault;
		}
	}

	#blank() {
		return this.#setup.site.url('demo', '__ci/blank');
	}

	/**
	 * Which image and which emulator ran, as one line for the start's notes: the image's build fingerprint
	 * and the emulator's version (`emulator -version` from ANDROID_HOME). sdkmanager installs the newest
	 * image revision each run, and API 37.0's changed between 23 and 25 December with nothing in the
	 * reports to say so. A part that cannot be read says so; never throws.
	 */
	async #readImage(): Promise<string> {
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

	/** The posture the screen configuration says, before the browser starts (`#start` at boot, after a reboot). */
	async #foldAsConfigured() {
		if (this.posture) await this.#fold(this.#setup.screen.posture ?? 'open');
	}

	/** Orientation, posture and bar position as the screen configuration says. */
	async #configure() {
		const { screen } = this.#setup;
		// The posture was set before the browser started (`#foldAsConfigured`), and so before the turn, as
		// reset() does: a fold turned and then closed shows its outer panel at the inner one's rotation,
		// which stands it upright on a turned configuration.
		this.#standsStill = false;
		const turns = (await orientation(this.#hinge)) !== (screen.turned ? 'landscape' : 'portrait');
		if (turns) await this.#turn(screen.turned);
		const stood = await this.#drawsAgain(turns ? 'after the turn that follows its start' : 'after its start');
		if (stood) this.#startNotes.push(stood);
		if (screen.bars && this.bars.place) await this.#placeBars(screen.bars);
		// Firefox's automatic font sizing, as the configuration's text size needs it.
		if (this.#app?.name === 'firefox') await this.#textSize(screen.text);
	}

	/** The browser's user agent, where a WebDriver session reaches the page. */
	async userAgent(): Promise<string | undefined> {
		if (!(this.#page instanceof WebDriverChannel)) return undefined;
		return (await this.#web((b) => b.execute('return navigator.userAgent'))) as string;
	}

	/**
	 * Firefox started again restores the tabs it had, and opens the address in a new tab beside them:
	 * each restart and reopen added one (13 tabs on the API 28 emulator after one run, CI run
	 * 51100995406's android-34 restarts too), and the tabs restored behind the page are ones the probe
	 * cannot see (a tab in the background drops its socket). Its saved tabs (android-components'
	 * session file in its data, which only root can reach: the Google APIs images Firefox runs on give
	 * it) are deleted while it is stopped, so it starts with the address's tab alone, as a first start
	 * does. Its profile (storage, service workers, settings) stays.
	 */
	async #forgetTabs(): Promise<void> {
		if (this.#app?.engine !== 'gecko') return;
		const file = `/data/data/${this.#app.package}/files/mozilla_components_session_storage_gecko.json`;
		await this.#e.sh(['am', 'force-stop', this.#app.package]);
		const answer = await this.#e.sh(['su', '0', 'rm', '-f', file]).catch((error: unknown) => {
			if (isDead(error)) throw error;
			return messageOf(error);
		});
		if (answer.trim()) console.warn(`Firefox's saved tabs were not deleted, so it restores them beside the page: ${answer.trim()}`);
	}

	/**
	 * Starts the browser at an address and connects the page channel to it. `fold`: first folded as the
	 * screen configuration says, once the guest answers and has settled (`fold` gives up after 15 s), at
	 * the first start and after a reboot only, never under a scenario's posture.
	 */
	async #start(url: string, fold = false): Promise<void> {
		this.#barFixed = this.#startedOnce;
		this.#startedOnce = true;
		this.#barVisits = 0;
		const { driving, site } = this.#setup;
		// A browser started (first, again, reopened) has made no swipe yet: every swipe, the device's own
		// on the bars or an offer included, goes through the emulator's count (firstSwipe.ts).
		this.#e.swipes = 0;
		await this.#forgetTabs();
		this.#startNotes = [];
		// The home screen drawn first (`am start -W` returns once it is): a launcher still starting when
		// the browser is opened came to the front over it (CI run 51320866412, three Firefox jobs). Only
		// with the browser not running (every caller stops it first), never under a scenario's page.
		if (!(await this.#running())) {
			// The activity manager answering first: just past `sys.boot_completed` an API 34 emulator under
			// load still said "Can't find service: activity", and nothing it was asked then held.
			let ready = false;
			for (let end = Date.now() + 60_000; !ready && Date.now() < end; ) {
				ready = !/can't find service/i.test(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch((error: unknown) => messageOf(error)));
				if (!ready) await this.#sleep(2000);
			}
			if (!ready) this.#startNotes.push('The activity manager did not answer within 60 s of the start: the browser was started anyway');
			// The guest settled: at a load average of 25 after a boot beside other work, Firefox reached its
			// page but the probe did not answer from it within 90 s. Waited for, bounded, and said.
			const load = async () => Number.parseFloat((await this.#e.sh(['cat', '/proc/loadavg'], 15_000).catch(() => '0')).split(' ')[0]) || 0;
			let busy = await load();
			for (let end = Date.now() + 180_000; busy >= GUEST_SETTLED && Date.now() < end; busy = await load()) await this.#sleep(5000);
			if (busy >= GUEST_SETTLED) this.#startNotes.push(`The emulator stayed busy (load average ${busy}) for 3 minutes before the start: the browser was started anyway`);
			await this.#e.sh(['am', 'start', '-W', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.HOME'], 60_000).catch((error: unknown) => {
				if (isDead(error)) throw error;
				this.#startNotes.push(`The home screen was not drawn within 60 s (${firstLine(error)}): the browser was started anyway`);
			});
		}
		// After the waits above where the browser was not running: the guest answers and has settled.
		if (fold) await this.#foldAsConfigured();
		if (driving === 'geckodriver') {
			// geckodriver starts Firefox itself, with the prefs in its config file.
			const major = Number.parseInt(this.info.browserVersion, 10);
			const version = geckodriverFor(major);
			if (!pinnedGeckodriver(version)) throw Error(`geckodriver ${version} is not pinned for Android (pins.ts GECKODRIVER)`);
			const driver = await startGeckodriver(version, this.#setup.cache);
			try {
				const browser = await remote({
					hostname: '127.0.0.1',
					port: driver.port,
					path: '/',
					capabilities: geckoCapabilities({
						serial: this.#setup.emulator.serial,
						package: this.#pkg(),
						major,
						camera: madeUpCamera(this.#setup.target),
						onGpu: firefoxOnGpu(this.#setup.target)
					}) as WebdriverIO.Capabilities,
					connectionRetryCount: 0,
					connectionRetryTimeout: 300_000,
					logLevel: 'warn'
				});
				this.#own = { browser, process: driver.process, name: 'geckodriver' };
			} catch (error) {
				driver.process.kill();
				throw new DeviceDied(`geckodriver could not start Firefox: ${messageOf(error)}`, { cause: error });
			}
			await this.#newSession();
			const channel = new WebDriverChannel(this.#web);
			this.#page = channel;
			await this.#web((b) => b.url(url));
			await channel.ready();
			await this.#adoptWindows();
			return;
		}
		if (driving === 'native') {
			// A browser the app turns away (the API 28 image's Chrome 69): started, and only its screen read.
			const declared = IMAGE_CHROME[this.#setup.target.api];
			if (this.info.browserVersion !== declared)
				throw new DeviceDied(
					`The image's Chrome is ${this.info.browserVersion}, not the ${declared} config/android.ts IMAGE_CHROME declares for API ${this.#setup.target.api}`
				);
			// The session first, and the screen's tree read once, then the browser: Chrome 69 gives its page to the
			// accessibility tree for certain only if UiAutomation was connected when it started. Started before it, every page
			// of that start stayed out of the tree, though the screen showed it (CI run 51907077991: all ten openings
			// of the first start, the twenty of two later starts there within 3 s).
			await this.#newSession();
			// One reading that works is what connects it: a cold server's first may fail, and is waited through,
			// 30 s at most; a browser or emulator that died ends the start.
			let read: string | undefined = 'not tried';
			for (const end = Date.now() + 30_000; read !== undefined && Date.now() < end; ) {
				read = await this.#tree().then(
					() => undefined,
					(error: unknown) => {
						if (isDead(error)) throw error;
						return messageOf(error);
					}
				);
				if (read !== undefined) await this.#sleep(1000);
			}
			if (read) this.#startNotes.push(`The screen's tree could not be read before Chrome started (${read}): started anyway`);
			await this.#e.sh(this.#intent(url, true), 120_000);
			return;
		}
		if (driving === 'probe') {
			if (!site.probe) throw Error('The probe was not served: start the site with `probe: true` for this browser');
			const generation = site.probe.generation;
			await this.#e.sh(this.#intent(url, true), 120_000);
			await this.#newSession();
			this.#claims.keepOnly(undefined);
			const channel = new ProbeChannel(site.probe, () => this.#running(), this.#claims);
			this.#page = channel;
			await this.#firstDocument(site.probe, generation, url);
			// This device's own document: the newest, which the start just loaded.
			if (!channel.resolve()) throw new DeviceDied(`${this.info.browser}'s page is not connected to the probe`);
			return;
		}
		await this.#e.sh(this.#intent(url, true), 120_000);
		if (this.#app && this.#app.socket !== 'chrome_devtools_remote') {
			// Opera (no socket in the table): the DevTools socket the browser opened, found while it runs
			// (socketFrom), whatever it is named: Opera's own name is not one Appium lists (below).
			// Waited for on every start: a browser started again (restart, reopen) opens it anew, and
			// chromedriver asked before it listens fails. Once found, that name is the one waited for.
			const found = this.#socket;
			let socket: string | undefined;
			for (let i = 0; i < 40 && !socket; i++) {
				const unix = await this.#e.expr('cat /proc/net/unix');
				if (found) socket = unix.includes(`@${found}`) ? found : undefined;
				else socket = socketFrom(unix, [this.#app.package]);
				if (!socket) await this.#sleep(500);
			}
			if (!socket)
				throw new DeviceDied(
					`${this.#app.label} opened no DevTools socket${found ? ` (@${found} before)` : ''}${await this.#devtoolsReport()}${await this.#startEvidence()}`
				);
			this.#socket = socket;
		}
		if (this.#app && this.#socket && !appiumListsSocket(this.#socket)) {
			// Appium neither lists nor switches to a socket not named `<name>_devtools_remote` (Opera's
			// `com.opera.browser.devtools`, CI run 50856409011): chromedriver attaches to it by name in a
			// session of its own, as geckodriver does for Firefox, and the UiAutomator2 session stays for
			// native input, the film and the accessibility tree. That session comes first: what is in
			// front of the page until it has one (Opera's welcome) is gone past on the screen.
			await this.#newSession();
			await this.#pageOnSocket(this.#socket, url);
			await this.#ownChromedriver(this.#app, this.#socket);
			const channel = new WebDriverChannel(this.#web);
			this.#page = channel;
			if (this.#setup.target.browser === 'customtabs') await this.#focusTab(url);
			await this.#adoptWindows();
			await channel.ready();
			return;
		}
		await this.#newSession();
		const plan = this.#plan();
		const end = Date.now() + 90_000;
		for (;;) {
			const contexts = (await this.#native((s) => s.getAppiumContexts())).map((c) => (typeof c === 'string' ? c : c.id));
			this.#webContext = pickContext(contexts, plan);
			if (this.#webContext) break;
			if (Date.now() > end)
				throw new DeviceDied(`No web context for ${this.info.browser}: ${contexts.join(', ')}${await this.#devtoolsReport()}${await this.#startEvidence()}`);
			await this.#sleep(1000);
		}
		const channel = new WebDriverChannel(this.#web);
		this.#page = channel;
		if (this.#setup.target.browser === 'customtabs') await this.#focusTab(url);
		await this.#adoptWindows();
		await channel.ready();
	}

	/**
	 * Waits up to 90 s for the browser's first document to reach the probe, looking every 5 s: a
	 * question over the page (a first run's welcome or terms, a permission, a system dialog) answered
	 * as `#answer` does, then the address sent again (a browser past its welcome shows its own start
	 * page, not the one it was opened on); a browser no longer running started again. One that never
	 * gets there fails naming what it answered and what the screen showed, which is kept in the results
	 * (`#keepScreen`) with the crash and process logs.
	 */
	async #firstDocument(probe: NonNullable<Site['probe']>, generation: number, url: string): Promise<void> {
		const end = Date.now() + 90_000;
		const done: string[] = [];
		// What was in front at each round the browser ran unanswered, and how often it was brought forward.
		const looks: (string | null)[] = [];
		let forward = 0;
		while (Date.now() < end) {
			const wait = Math.min(5000, Math.max(250, end - Date.now()));
			if (await probe.next(generation, wait).then(() => true, () => false)) {
				// Started, but not cleanly: a crash or a dialog on the way is reported, never masked.
				if (done.length) {
					const kept = await this.#keepScreen('start').catch(() => '');
					const why = await this.#saveLogs('start').catch(() => '');
					console.log(
						`::warning title=Browser start::${this.info.browser} on ${this.info.system} reached its first page only after: ${done.join(', ')}${kept}. ${why.split('\n').slice(-3).join(' | ')}`
					);
				}
				return;
			}
			if (Date.now() >= end) break;
			const answered = await this.#answer().catch((error: unknown) => {
				if (isDead(error)) throw error;
				return [] as string[];
			});
			const running = await this.#running();
			const stuck = repeatedDialog([...done, ...answered]);
			if (stuck)
				throw new DeviceDied(`${this.info.browser} did not start: the system kept answering "${stuck}" (waited on three times)${await this.#startEvidence()}`);
			if (!answered.length && running) {
				// Running behind another app (the launcher, as a person would see it): brought forward as a
				// person does, opening it again, at most twice and only after two looks agree; said with
				// what was in front and what the system logged just before.
				looks.push(resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => '')));
				// Said once: on a version whose dumpsys this does not read, the browser is never brought forward.
				if (looks.length === 2 && looks.every((look) => look === null))
					this.#startNotes.push(`What is in front could not be read from dumpsys on ${this.info.system}: the browser is not brought forward`);
				if (!bringForward(looks, this.#pkg(), forward)) continue;
				forward++;
				const logged = await this.#e.exec(['logcat', '-d', '-b', 'events', '-t', '200'], 30_000).catch(() => '');
				const why = logged.split('\n').filter((l) => /am_(anr|crash|kill|proc_died|proc_start)|wm_(set_resumed|finish)_activity/.test(l)).slice(-4).map((l) => l.trim().slice(0, 160));
				const note = `${this.info.browser} ran behind ${looks.at(-1)}: brought forward (${forward} of 2)${why.length ? `; the system logged before: ${why.join(' | ')}` : ''}`;
				this.#startNotes.push(note);
				done.push(note);
				looks.length = 0;
				await this.#e.sh(this.#intent(url, false), 30_000).catch((error: unknown) => {
					if (isDead(error)) throw error;
				});
				continue;
			}
			done.push(...answered, ...(running ? [] : ['started again, no longer running']));
			this.#startNotes.push(...answered, ...(running ? [] : ['started again, no longer running']));
			// `am start -W` waits for the activity to draw, which a browser stuck starting never does:
			// the wait goes on, the probe tells.
			await this.#e.sh(this.#intent(url, false), 30_000).catch((error: unknown) => {
				if (isDead(error)) throw error;
			});
		}
		throw new DeviceDied(
			`${this.info.browser} opened no page that the probe could reach in 90 s` +
				`${done.length ? `; done meanwhile: ${done.join(', ')}` : ''}${await this.#startEvidence()}`
		);
	}

	/**
	 * For the error of a browser that did not start: whether it runs, its first crash (a Java
	 * exception's or a native signal's line), what the screen shows, and the screen, crash.log and
	 * processes.log kept in the results (`#keepScreen`, `#saveLogs`).
	 */
	async #startEvidence(): Promise<string> {
		const running = await this.#running().catch(() => false);
		const crashes = await this.#e.crashes(400).catch(() => '');
		const lines = crashes.split('\n').filter((line) => /FATAL EXCEPTION|Fatal signal|>>> \S+ <<<|Abort message|Process: /.test(line));
		// The browser's own first (its package in the line), else whichever app's came first.
		const crash = lines.find((line) => line.includes(this.#pkg())) ?? lines[0];
		const names = this.#session ? shownNames(await this.#tree().catch(() => [] as UiNode[])) : [];
		const kept = await this.#keepScreen('start').catch(() => '');
		await this.#saveLogs('start').catch(() => '');
		return (
			`; ${running ? 'it runs' : 'it is not running'}${crash ? `; it crashed: ${crash.trim().slice(0, 200)}` : ''}` +
			`${this.#session ? `; it shows: ${names.length ? names.join(' | ') : 'nothing'}` : ''}${kept}`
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
	async #keepScreen(label: string): Promise<string> {
		const results = this.#setup.results;
		const count = (this.#keptOf.get(label) ?? 0) + 1;
		if (!results || count > 5) return '';
		this.#keptOf.set(label, count);
		const name = `${label}-${++this.#kept}-screen`;
		const [xml, png] = [
			await this.#native((s) => s.getPageSource()).catch(() => ''),
			await this.#e.screenshot().catch(() => undefined)
		];
		if (!xml && !png) return '';
		await mkdir(results, { recursive: true });
		if (xml) await writeFile(join(results, `${name}.xml`), xml);
		if (png) await writeFile(join(results, `${name}.png`), png);
		return `; the screen is kept as ${[xml && `${name}.xml`, png && `${name}.png`].filter(Boolean).join(' and ')}`;
	}

	/**
	 * chromedriver's own session on a DevTools socket Appium does not list, attached to the browser the
	 * intent started. Its driver: the target's pinned one (pins.ts `chromedriverPinFor`), else the one
	 * releases.lock.json pins for the Chromium milestone the socket itself names (`/json/version`).
	 * Its log goes to the configuration's results, as Appium's chromedriver log goes to Appium's.
	 */
	async #ownChromedriver(app: BrowserApp, socket: string): Promise<void> {
		const pin = chromedriverPinFor(this.#setup.target);
		let driver: { executable: string; disableBuildCheck: boolean } | undefined = pin && {
			executable: await pinnedChromedriver(pin, this.#setup.cache),
			disableBuildCheck: pin.disableBuildCheck
		};
		if (!driver) {
			const version = (await this.#e.devtools(socket, '/json/version').catch((error: unknown) => {
				throw new DeviceDied(`${app.label}'s DevTools socket @${socket} does not answer: ${messageOf(error)}`, { cause: error });
			})) as Record<string, unknown>;
			const milestone = chromiumMilestone(version);
			if (!milestone) throw new DeviceDied(`${app.label}'s DevTools socket @${socket} names no Chromium version: ${JSON.stringify(version)}`);
			driver = { executable: await lockedChromedriver(milestone, this.#setup.cache), disableBuildCheck: false };
		}
		const results = this.#setup.results;
		if (results) await mkdir(results, { recursive: true });
		const server = await startChromedriver(driver.executable, driver.disableBuildCheck, ...(results ? [join(results, 'chromedriver.log')] : []));
		try {
			const browser = await remote({
				hostname: '127.0.0.1',
				port: server.port,
				path: '/',
				capabilities: chromedriverCapabilities({ serial: this.#setup.emulator.serial, app, socket }) as WebdriverIO.Capabilities,
				connectionRetryCount: 0,
				connectionRetryTimeout: 300_000,
				logLevel: 'warn'
			});
			this.#own = { browser, process: server.process, name: 'chromedriver' };
		} catch (error) {
			server.process.kill();
			throw new DeviceDied(
				`chromedriver could not attach to ${app.label} on @${socket}: ${messageOf(error)}${await this.#socketEvidence(socket)}${await this.#startEvidence()}`,
				{ cause: error }
			);
		}
	}

	/**
	 * Waits for a page on a DevTools socket chromedriver attaches to by itself, which it gives up on
	 * after 60 s without one ("unable to discover open pages"), looking every 2 s: a browser's first-run
	 * welcome gone past declining what it offers (`welcomeStep`: Opera's opens no tab until it is), any
	 * other question over the page answered as `#answer` does, then the address sent again; a browser
	 * no longer running started again. What was done is said, never silent; one that never shows a
	 * page fails with what the socket and the screen showed.
	 * - The wait follows progress: 90 s without a new step (the probe's first-document wait,
	 *   `#firstDocument`), at most `STEPS` steps. Opera 105's welcome took nine steps on a loaded
	 *   emulator (System UI's "isn't responding" closed, "Next" four times, its data consent, "Start
	 *   browsing"), 11 to 15 s a round with the screen's dump (Opera30 under WSL): about two minutes,
	 *   over any fixed 90 s. A page ends the wait at once: the time is spent only where the start
	 *   would otherwise fail, and chromedriver's own 60 s come after.
	 */
	async #pageOnSocket(socket: string, url: string): Promise<void> {
		/** The most steps a start may take: twice the nine of Opera's longest welcome seen. */
		const STEPS = 18;
		let end = Date.now() + 90_000;
		const done: string[] = [];
		const pkg = this.#pkg();
		// Rounds with nothing to answer since the last answer: the address goes again after two of
		// them (a browser past its welcome may open it by itself: Opera 105 does).
		let quiet = 0;
		for (;;) {
			const list = await this.#e.devtools(socket, '/json/list').catch(() => []);
			if (Array.isArray(list) && list.some((t) => (t as { type?: unknown }).type === 'page')) break;
			if (Date.now() > end || done.length > STEPS)
				throw new DeviceDied(
					`${this.info.browser} showed no page on @${socket}${done.length > STEPS ? ` after ${done.length} steps` : ' in 90 s since its last step'}${done.length ? `; done meanwhile: ${done.join(', ')}` : ''}${await this.#socketEvidence(socket)}${await this.#startEvidence()}`
				);
			// The system's "isn't responding" dialog first (`#answer`): Opera's welcome under it is still in
			// the tree, and a tap meant for it lands on the dialog's dimmed backdrop.
			const nodes = await this.#tree().catch(() => [] as UiNode[]);
			const stuck = notResponding(nodes, [this.info.browser, this.#app?.label ?? '']);
			const step = stuck ? null : welcomeStep(nodes, pkg);
			const answered = step
				? [`${this.info.browser}'s welcome: "${step.label}"`]
				: await this.#answer().catch((error: unknown) => {
						if (isDead(error)) throw error;
						return [] as string[];
					});
			if (step) {
				const at = middle(step.node.bounds);
				await this.#e.tap(at.x, at.y);
			}
			const running = await this.#running();
			done.push(...answered, ...(running ? [] : ['started again, no longer running']));
			if (answered.length || !running) end = Date.now() + 90_000;
			quiet = answered.length ? 0 : quiet + 1;
			if (!running || (done.length && quiet === 2))
				await this.#e.sh(this.#intent(url, false), 30_000).catch((error: unknown) => {
					if (isDead(error)) throw error;
				});
			await this.#sleep(2000);
		}
		if (done.length) {
			const kept = await this.#keepScreen('start').catch(() => '');
			console.log(`::warning title=Browser start::${this.info.browser} on ${this.info.system} showed its page only after: ${done.join(', ')}${kept}`);
		}
	}

	/**
	 * For chromedriver failing on a socket, read the moment it gave up: the engine the socket names
	 * (`/json/version`) and the targets it lists (`/json/list`; chromedriver attaches only to a
	 * `page`), both kept whole in the results as `devtools-<n>.json`, and told in short.
	 */
	async #socketEvidence(socket: string): Promise<string> {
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
	async #devtoolsReport(): Promise<string> {
		const sockets = devtoolsSockets(await this.#e.expr('cat /proc/net/unix').catch(() => ''));
		if (!sockets.length) return '; no DevTools socket is listening on the device';
		const seen: string[] = [];
		for (const socket of sockets) {
			const port = await freePort();
			try {
				await this.#e.forward(port, socket);
				const list = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(10_000) })).json()) as unknown[];
				seen.push(`@${socket}: ${list.length} targets`);
			} catch (error) {
				seen.push(`@${socket}: ${firstLine(error)}`);
			} finally {
				await this.#e.unforward(port);
			}
		}
		return `; DevTools sockets on the device: ${seen.join(', ')}`;
	}

	/** The tab the driver is on is this device's own; every tab there now is not a new one. */
	async #adoptWindows() {
		const [handle, all] = await this.#web(async (b) => [await b.getWindowHandle(), await b.getWindowHandles()] as const);
		this.#mainHandle = this.#currentHandle = handle;
		this.#startHandles = new Set(all);
		this.#known = new Set(all);
		this.#numbered = numbersTabs(await this.#pages(), handle);
		if (this.#app?.engine === 'chromium') console.log(`${this.info.browser}'s own list ${this.#numbered ? 'numbers its tabs: a page of its own in no tab is told from them' : 'gives its tabs no numbers: every page counts as a tab'}`);
	}

	/** What the browser's DevTools socket lists on `/json/list`; undefined where it could not be read. */
	async #pages(): Promise<unknown> {
		// Chrome's socket has a name of its own (browsers.ts); only another browser's is looked for (`#socket`).
		const socket = this.#socket ?? this.#app?.socket;
		for (let attempt = 1; socket && attempt <= 3; attempt++) {
			const list = await this.#e.devtools(socket, '/json/list').catch(() => undefined);
			if (list !== undefined) return list;
			await this.#sleep(1000);
		}
		return undefined;
	}

	/**
	 * The tab the last action opened, as a device of its own once its document is interactive: the
	 * tab that was not there before, found by comparing the tabs then and now. Its calls run in that
	 * tab (brought to the front, so native input reaches it) under the same lease.
	 * - WebDriver (chromedriver, geckodriver; Custom Tabs hosted by Chrome, whose new tab opens
	 *   in the host browser): window handles.
	 * - The probe: the document that connected after the action and that no device holds; the new
	 *   device is bound to it, and this one keeps its own, so both stay drivable while the tab is open
	 *   and after it closes.
	 * - The WebView test app: it cannot open a second window (ONE_WINDOW).
	 */
	/** WebDriver's tabs with their addresses. */
	async #addresses(handles: string[]): Promise<NewTab[]> {
		const found: NewTab[] = [];
		for (const id of handles)
			found.push({ id, url: await tabs.run({ handle: id }, () => this.#web((b) => b.getUrl())).catch(() => undefined) });
		return found;
	}

	/**
	 * Those of the driver's handles that are tabs, without the pages the browser keeps for itself (`inNoTab`).
	 * Asked each time there is one, and never remembered: such a page may become a tab later.
	 */
	async #tabsOf(handles: string[], main = this.#mainHandle): Promise<string[]> {
		if (!handles.length || !main) return handles;
		const own = inNoTab(await this.#pages(), main, handles, this.#numbered);
		for (const handle of own)
			if (!this.#noTabs.has(handle)) {
				this.#noTabs.add(handle);
				console.log(`${this.info.browser} keeps a page of its own that is in no tab (${handle}): left alone`);
			}
		return handles.filter((h) => !own.includes(h));
	}

	async #opened(expect?: RegExp): Promise<Device> {
		if (this.#setup.target.browser === 'webview') throw Error(ONE_WINDOW);
		const page = this.#channel();
		const end = Date.now() + 30_000;
		if (page instanceof WebDriverChannel) {
			let chosen: NewTab | undefined;
			for (;;) {
				const all = await this.#web((b) => b.getWindowHandles());
				const fresh = await this.#tabsOf(all.filter((h) => !this.#known.has(h)));
				// Several new tabs are told apart by their addresses, against the path the step expects.
				chosen = fresh.length > 1 ? pickOpened(await this.#addresses(fresh), expect) : fresh.length ? { id: fresh[0] } : undefined;
				if (chosen) break;
				if (Date.now() > end)
					throw Error(fresh.length ? `${fresh.length} new tabs opened in ${this.info.browser}, none with an address` : `No new tab opened in ${this.info.browser} (${all.length} tabs, none new)`);
				await this.#sleep(300);
			}
			const handle = chosen.id;
			this.#known.add(handle);
			await tabs.run({ handle }, () => page.ready());
			return sameLease(this as Device, (work) => tabs.run({ handle }, work));
		}
		// The probe: the document that connected after the action and that no device holds (the opener
		// keeps its own), bound to a device of its own; the opener stays drivable all along.
		if (!(page instanceof ProbeChannel)) throw Error(`${this.info.browser} has no way to reach a second tab`);
		const since = this.#actionAt;
		let doc: string | undefined;
		for (;;) {
			page.resolve();
			doc = openedDocument(page.probe.documents(), this.#claims, since);
			if (doc) break;
			if (Date.now() > end) throw Error(`No new tab's document connected in ${this.info.browser}`);
			await this.#sleep(300);
		}
		const child = new ProbeChannel(page.probe, () => this.#running(), this.#claims, doc);
		await child.call('url', [], { again: true, timeout: 30_000 });
		return sameLease(this as Device, (work) => tabs.run({ channel: child }, work));
	}

	/**
	 * Closes the tabs the scenario opened (between scenarios), back on this device's own. A tab that
	 * does not close holds a renderer that stopped answering ("failed to close window in 20 seconds",
	 * "Timed out receiving message from renderer"): the browser is taken for dead, once, and restarted,
	 * rather than every later reset waiting 20 s on it again (CI run 50965071702: 526 resets on
	 * android-32-phone-chrome, from a scenario on, each 20 s longer).
	 */
	async closeOpened(): Promise<void> {
		const page = this.#page;
		if (page instanceof WebDriverChannel && this.#mainHandle) {
			const main = this.#mainHandle;
			const extra = await this.#tabsOf((await this.#web((b) => b.getWindowHandles())).filter((h) => !this.#startHandles.has(h)));
			// What the driver says when one would not close tells a tab closed under it (Chrome building its
			// tab again after a setting) from one that stays (closeTabs.ts).
			const notes = await closeTabs(
				{
					handles: () => this.#web((b) => b.getWindowHandles()),
					close: (handle) => tabs.run({ handle }, () => this.#web((b) => b.closeWindow())),
					address: (handle) => tabs.run({ handle }, () => this.#web((b) => b.getUrl())),
					noTab: async (handle) => (await this.#tabsOf([handle])).length === 0,
					sleep: (ms) => this.#sleep(ms)
				},
				extra,
				isDead
			).catch((error: unknown) => {
				if (!(error instanceof TabStuck)) throw error;
				throw new DeviceDied(
					`A tab the last scenario opened does not close: ${error.message} (the device's tab ${main}, opened by the scenario ${extra.join(', ')})`,
					{ cause: error }
				);
			});
			for (const note of notes) {
				console.warn(note);
				this.#resetNotes.push(note);
			}
			this.#currentHandle = undefined;
			await tabs.run({ handle: main }, () => this.#web((b) => b.getWindowHandle()));
			this.#known = new Set(this.#startHandles);
			return;
		}
		if (page instanceof ProbeChannel) {
			// The newest tab is in front: back closes a tab opened with no history of its own.
			const own = page.resolve();
			for (let i = 0; i < 5 && page.probe.documents().some((d) => d.id !== own); i++) {
				await this.#e.keyevent(BACK);
				await this.#sleep(700);
			}
			const left = page.probe.documents().filter((d) => d.id !== page.resolve());
			if (left.length) console.warn(`${left.length} tabs opened by the scenario stayed open: ${left.map((d) => d.url).join(', ')}`);
			const count = tabsOpen(await this.#tree(), this.#pkg());
			if (count !== null && count > 1) console.warn(`${this.info.browser} has ${count} tabs open after the scenario (${page.describe()})`);
			this.#claims.keepOnly(page.doc);
	}
	}

	/** A new UiAutomator2 session, for a new epoch: commands queued for the old one never run. */
	async #newSession(): Promise<void> {
		if (this.#session) return;
		const pin = this.#setup.driving === 'chromedriver' ? chromedriverPinFor(this.#setup.target) : undefined;
		if (pin && !this.#chromedriver) this.#chromedriver = { executable: await pinnedChromedriver(pin, this.#setup.cache), disableBuildCheck: pin.disableBuildCheck };
		// The device's clock as the attempt begins, for its log of the attempt (`logcat -T`).
		const since = (await this.#e.sh(['date', '+%m-%d %H:%M:%S.000']).catch(() => '')).trim();
		const session = await remote({
			hostname: APPIUM.host,
			port: APPIUM.port,
			path: '/',
			capabilities: appiumCapabilities(this.#plan()) as WebdriverIO.Capabilities,
			connectionRetryCount: 0,
			connectionRetryTimeout: 300_000,
			logLevel: 'warn'
		}).catch(async (error: Error) => {
			const kept = await this.#keepSessionLogs(since);
			throw new DeviceDied(`The UiAutomator2 session did not start: ${error.message}${kept}`, { cause: error });
		});
		checkLease('Starting the session');
		this.#session = session;
		this.#inWeb = false;
	}

	/** Chromedriver sees every tab of the host browser: the Custom Tab is the one with the address. */
	async #focusTab(url: string) {
		const end = Date.now() + 30_000;
		for (;;) {
			const found = await this.#web(async (b) => {
				for (const handle of await b.getWindowHandles()) {
					await b.switchToWindow(handle);
					if ((await b.getUrl()).startsWith(url.split('#')[0])) return true;
				}
				return false;
			});
			if (found) return;
			if (Date.now() > end) throw Error(`No tab of ${this.#app!.label} shows ${url}`);
			await this.#sleep(500);
		}
	}

	/**
	 * Ends the sessions. The epoch moves on first, so commands still queued for the old session fail
	 * instead of reaching the new one, and the new session starts with a queue of its own.
	 */
	async #teardown(): Promise<void> {
		this.#epoch++;
		this.#queue = Promise.resolve();
		const own = this.#own;
		const session = this.#session;
		this.#own = undefined;
		this.#session = undefined;
		this.#webContext = null;
		this.#inWeb = false;
		this.#mainHandle = this.#currentHandle = undefined;
		this.#page = undefined;
		if (own) {
			await within(() => own.browser.deleteSession(), 30_000, `Ending ${own.name}`).catch(() => {});
			own.process.kill('SIGKILL');
		}
		if (session) await within(() => session.deleteSession(), 30_000, 'Ending the Appium session').catch(() => {});
	}

	/** The page channel of the tab the call is for: an opened tab's, or this device's own. */
	#channel(): PageChannel {
		const tab = tabs.getStore()?.channel;
		if (tab) return tab;
		// An error, not a skip: the first page call added to this path must not pass its check in silence.
		if (this.#setup.driving === 'native')
			throw Error(`${this.info.browser} ${this.info.browserVersion} is older than the app supports: no driver or probe reaches its page, only its screen is read`);
		if (!this.#page) throw new DeviceDied('The browser is not running');
		return this.#page;
	}

	// ----- Pages ----------------------------------------------------------------------------------

	async open(url: string): Promise<void> {
		const between = new URL(url).pathname === '/__ci/blank';
		// Left with the bar folded at the foot, the next page is drawn a bar's height low, and nothing tells it there.
		const folded = between && (await this.#barFoldedAtFoot());
		await this.#goTo(url);
		if (!between || !(folded || (await this.#barCanLie()))) return;
		let first = folded;
		const said = await barBetweenPages({
			foot: folded,
			over: async () => {
				if (!folded) return this.#barOver();
				const over = first || (await this.#barFoldedAtFoot()) ? await this.#barHeight() : undefined;
				first = false;
				return over;
			},
			tall: () => this.#goTo(new URL('/__ci/plain', url).href),
			scroll: () => this.#barMoved(),
			blank: () => this.#goTo(url)
		});
		if (!said) return;
		console.log(`::notice title=Address bar over the page::${this.info.browser}: ${said}`);
		this.#actionNotes.push(said);
	}

	async #goTo(url: string): Promise<void> {
		this.#actionAt = Date.now();
		// No page to ask: the address goes by intent, as a link from another app does.
		if (this.#setup.driving === 'native') {
			await this.#e.sh(this.#intent(url, false), 60_000);
			return;
		}
		const page = this.#channel();
		if (page instanceof WebDriverChannel) {
			// A person who types another address takes the focus out of the page's field first. Without that Opera 105
			// gave the next pages no key for minutes, though they had the focus (android-30-phone-opera-2, CI run
			// 53017330283: 15 scenarios; run 53057527966: 2 jobs of 2 without this, 0 of 2 with it).
			if (this.#app?.name === 'opera') await page.call('blur', [], { timeout: 3000 }).catch(() => {});
			await this.#web((b) => b.url(url)).catch((error) => {
				throw classify(error, `Opening ${url}`);
			});
			await page.ready();
			return;
		}
		// The probe: the page goes there itself (`go`), in its own tab. Only with no document to ask
		// (a crashed tab) does an intent bring the address, which a browser may open in another tab.
		const before = await page.document();
		const connected = await page.call('url', [], { timeout: 5000 }).then(
			() => true,
			() => false
		);
		if (connected) await page.call('go', [url], { timeout: 10_000 }).catch(() => {});
		else if (!tabs.getStore()) await this.#e.sh(this.#intent(url, false), 120_000);
		else throw Error(`Opening ${url}: the opened tab's document is gone`);
		await page.next(before, 60_000).catch(async (error: Error) => {
			if (!(await this.#running())) throw new DeviceDied(`The browser stopped while opening ${url}`);
			// The suite's own blank page needs neither the app nor the network: a tab that does not
			// leave for it is wedged, and stays so (Firefox 115 after the map: 204 scenarios of 60 s
			// each, to the job's timeout, in CI run 50965071702). The browser is restarted instead.
			if (new URL(url).pathname === '/__ci/blank') {
				// The browser's processes as they are now: a renderer that stays busy holds the tab.
				const top = await this.#e.sh(['top', '-b', '-n', '1', '-o', 'PID,%CPU,S,ARGS']).catch(() => '');
				const own = top.split('\n').filter((line) => line.includes(this.#pkg())).map((line) => line.trim().replace(/\s+/g, ' '));
				// Whether the document the tab left still runs: Firefox's location of a window it has not torn
				// down reads its tab's new address (the onboarding after the sign-in flow, Firefox 162 on the API
				// 28 emulator: the sign-in page still answered, at the blank page's address, 800 s after it
				// connected, and the blank page never connected).
				const answers = await page.call('url', [], { timeout: 5000 }).then(
					(at) => `the document before still answers, at ${String(at)}`,
					(why: unknown) => `the document before does not answer (${firstLine(why)})`
				);
				throw new DeviceDied(
					`The tab does not leave for the blank page: ${error.message}; ${answers}; its processes: ${own.join(' | ') || 'none'}${await this.#keepScreen('wedged')}`
				);
			}
			throw Error(`Opening ${url}: ${error.message}`);
		});
		const at = (await page.call('url', [], { again: true, timeout: 30_000 })) as string;
		if (new URL(at).pathname !== new URL(url).pathname) throw Error(`Opening ${url} reached ${at}`);
		checkLease('Opening');
	}

	async back(): Promise<void> {
		// With the keyboard up, back only puts the keyboard away.
		if (await this.#e.keyboardShown()) await this.#hideKeyboard();
		const page = this.#channel();
		const before = await page.document();
		const from = await addressOf(page);
		const movesBefore = (await historyMovesOf(page))?.outside;
		await this.#e.keyevent(BACK);
		const how = await traversed(page, before, from, 'Back', { movesBefore });
		// For a student, a Back that seems to do nothing: said wherever it happens.
		if (how === 'same-address')
			console.log(`Back changed neither the document nor the address (${from}): another entry of it, or the app undid it`);
		checkLease('Going back');
	}

	async backKey(): Promise<void> {
		await this.#e.keyevent(BACK);
		checkLease('Pressing Back');
	}

	async fullScreenHint(wait = 3000, answer = true): Promise<string | undefined> {
		const until = Date.now() + wait;
		for (;;) {
			const hint = fullScreenHint(await this.#tree());
			checkLease('Looking for the full-screen hint');
			if (hint && !answer) return `${hint.node.pkg}: "${hint.title}", with "${(hint.node.text || hint.node.desc).trim()}"`;
			if (hint) {
				const at = middle(hint.node.bounds);
				await this.#e.tap(at.x, at.y);
				await this.#sleep(900);
				return `${hint.node.pkg}: "${(hint.node.text || hint.node.desc).trim()}" to "${hint.title}"`;
			}
			if (Date.now() >= until) return undefined;
			await this.#sleep(500);
		}
	}

	async forward(): Promise<void> {
		const page = this.#channel();
		if (page instanceof WebDriverChannel) {
			await this.#web((b) => b.forward());
			await page.ready();
			return;
		}
		const before = await page.document();
		const from = await addressOf(page);
		const movesBefore = (await historyMovesOf(page))?.outside;
		await menu(this.#ui, '(?i)^(forward|avanti)$');
		const how = await traversed(page, before, from, 'Forward', { movesBefore });
		if (how === 'same-address')
			console.log(`Forward changed neither the document nor the address (${from}): another entry of it, or the app undid it`);
		checkLease('Going forward');
	}

	async reload(): Promise<void> {
		const page = this.#channel();
		if (page instanceof WebDriverChannel) {
			await this.#web((b) => b.refresh());
			await page.ready();
			return;
		}
		const before = await page.document();
		this.#barStays = false;
		await menu(this.#ui, '(?i)^(reload|refresh|ricarica|aggiorna)$').catch(async (error: unknown) => {
			// Folded away over a page that has nothing to scroll without it, the bar has no way back (/services/coffeecapp on
			// android-33-tablet-firefox-2, CI run 53111288408): the page loads itself again, as that button would.
			if (!this.#barStays || isDead(error)) throw error;
			const line = 'the menu was out of reach, its bar folded away over a page with nothing to scroll: loaded again by the page itself';
			console.log(`${this.info.browser}: ${line}`);
			this.#actionNotes.push(line);
			await page.call('loadAgain', [], { timeout: 10_000 }).catch(() => {});
		});
		await page.next(before, 30_000);
		checkLease('Reloading');
	}

	async call<K extends keyof PageApi>(name: K, args: Parameters<PageApi[K]>, options?: CallOptions): Promise<Awaited<ReturnType<PageApi[K]>>> {
		checkLease(`Calling ${String(name)}`);
		// What the page does itself may open a tab too.
		if (name === 'click' || name === 'go') this.#actionAt = Date.now();
		const value = (await this.#channel().call(name, args, options)) as Awaited<ReturnType<PageApi[K]>>;
		checkLease(`Calling ${String(name)}`);
		return value;
	}

	// ----- Native input ---------------------------------------------------------------------------

	/** Where the marked control should be on screen, and how far from it to look first. */
	async #predict(what: string, rect: Rect, viewport: Viewport): Promise<{ at: Point; radius: number }> {
		const page = this.#channel();
		const scale = viewport.devicePixelRatio * viewport.visual.scale;
		const radius = Math.max(48, (Math.max(rect.width, rect.height) * scale) / 2 + 32);
		// `mobile: viewportElementRect` is Appium's, in its web context: a page driven outside Appium
		// (geckodriver, chromedriver of its own) is placed by the page view, as Appium's own fallback does.
		if (page instanceof WebDriverChannel && !this.#own) {
			try {
				const box = await this.#web(async (b) => {
					const element = await b.findElement('css selector', '[data-ci-target]');
					const id = Object.values(element)[0];
					return (await b.execute('mobile: viewportElementRect', { elementId: id })) as Rect;
				});
				return { at: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, radius };
			} catch (error) {
				// Chromedriver browsers always have it: a failure is the step's, not a reason to guess.
				if (isDead(error)) throw classify(error, 'Predicting the press');
				const message = firstLine(error);
				if (/unknown (command|method)|not (yet )?implemented|unsupported|not a known command/i.test(message))
					throw Error(`${what}: mobile: viewportElementRect is missing from this Appium driver (${message}): install uiautomator2 10.8 or later`);
				throw new OutsideView(`${what}: mobile: viewportElementRect failed (${message}): the control is outside the page's view`, { cause: error });
			}
		}
		const view = pageView(await this.#tree(), this.#pkg());
		if (!view) console.warn(`${what}: no page view on screen; searching the whole screen`);
		const origin = view ?? { left: 0, top: 0 };
		return {
			at: {
				x: origin.left + (rect.x + rect.width / 2 - viewport.visual.offsetLeft) * scale,
				y: origin.top + (rect.y + rect.height / 2 - viewport.visual.offsetTop) * scale
			},
			radius
		};
	}

	/** Android's preview of what the suite copied, put away before the next look at the page (clipboardPreview.ts). */
	async #previewAway(): Promise<void> {
		if (this.#copied === undefined || apiLevel(this.#setup.target.api) < PREVIEW_FROM) return;
		const over = Date.now() - this.#copied > PREVIEW_STAYS;
		const ms = await putPreviewAway((args) => this.#e.sh(args), (time) => this.#sleep(time));
		// None yet, and it may still come on a slow machine: looked for again before the next press.
		if (ms !== undefined || over) this.#copied = undefined;
		if (ms !== undefined) console.log(`Android's preview of what was copied put away in ${ms} ms`);
	}

	/**
	 * Moves a zoomed page with a finger until the marked control shows (`panFor`), as a person does; once a press.
	 * Said each time. Whether it was moved.
	 */
	async #panTo(name: string, at: Placed): Promise<boolean> {
		if (this.#app?.engine !== 'gecko' || this.#panned) return false;
		const pan = panFor(at);
		const from = pan && !(await this.#e.keyboardShown()) && (await this.call('panFrom', []));
		const view = from && pageView(await this.#tree(), this.#pkg());
		if (!pan || !from || !view) return false;
		this.#panned = true;
		const { devicePixelRatio, visual } = at.viewport;
		const scale = devicePixelRatio * visual.scale;
		const [x, y] = [view.left + from.x * scale, view.top + from.y * scale];
		const inside = (value: number, low: number, high: number) => Math.min(high - 10, Math.max(low + 10, value));
		// The first few px of a finger's way only start the move: gone further, the page stops at its edge.
		const way = (px: number) => (px ? -(px + Math.sign(px) * 24) * scale : 0);
		await this.#e.swipe(x, y, inside(x + way(pan.x), view.left, view.right), inside(y + way(pan.y), view.top, view.bottom), 700);
		await this.#sleep(900);
		const line = `${name}: a pan away in the zoomed page (${Math.round(visual.width)} of ${at.viewport.innerWidth} px shown); moved with a finger by ${Math.round(pan.x)},${Math.round(pan.y)}`;
		console.log(`::notice title=Zoomed page moved::${this.info.browser}: ${line}`);
		this.#actionNotes.push(line);
		return true;
	}

	/** Seeks the control, paints its markers, finds them, erases them: where to press. */
	async #prove(what: { css: string; text?: string }, retried = false, lifted = false, resized = false): Promise<Point> {
		const name = describeControl(what);
		if (this.#app?.engine === 'gecko') {
			const two = await this.call('onePlace', []);
			if (two) {
				const line = `${name}: Firefox drew the page at ${two.pageTop} px and told it of ${two.scrollY} px; put together, as a touch does`;
				console.log(`::notice title=Page at two places::${this.info.browser}: ${line}`);
				this.#actionNotes.push(line);
				await this.call('onePlaceStill', []);
			}
		}
		const look = async () => {
			const sought = await this.call('seek', [what]);
			// What keeps each match from a press (no box, hidden, inert…), when the selector matches.
			const why = sought === 'missing' ? await this.call('unseen', [what]).catch(() => '') : '';
			return { sought, why };
		};
		let { sought, why } = await look();
		// Open and not drawn yet: a person waits for the dialog to show. Said with its time, never silent.
		if (notDrawnYet(why)) {
			const first = why;
			const { last, ms } = await untilDrawn({ sought, why }, look, (time) => this.#sleep(time));
			({ sought, why } = last);
			const still = notDrawnYet(why);
			console.log(`::warning title=Unseen dialog::${this.info.browser}: ${name}: ${first}; ${still ? 'still so' : `then ${sought}`} ${ms} ms after the first look`);
			if (still) why += `, still so after ${ms} ms`;
		}
		if (sought !== 'found') throw Error(`${name}: ${sought}${why ? ` (${why})` : ''}`);
		// Scrolled to the page's end by the look, and corrected by Firefox: judged where it then stands.
		let thrownBack = false;
		if (this.#app?.engine === 'gecko') {
			const went = await this.call('onePlaceStill', []);
			if (went) {
				const line = went.still
					? `${name}: the page went from ${went.from} to ${went.to} px after the scroll to it, in ${went.ms} ms`
					: `${name}: Firefox still had the page at two places after the scroll to it, told of ${went.to} px`;
				// Up by a toolbar at most is Firefox's own; anything else may be the app's, and is told in the report.
				const back = went.from - went.to;
				const own = went.still && back >= 0 && back <= TOOLBAR_MOST[this.#setup.target.family];
				thrownBack = own && back > 4;
				if (own) console.log(line);
				else {
					console.log(`::warning title=Page moved at its end::${this.info.browser}: ${line}`);
					this.#actionNotes.push(line);
				}
			}
		}
		const before = await this.call('target', []);
		if (!before) throw Error(`${name}: nothing is marked`);
		if (await this.#panTo(name, before)) return this.#prove(what, retried, lifted, resized);
		let near: { at: Point; radius: number };
		try {
			near = await this.#predict(name, before.rect, before.viewport);
		} catch (error) {
			// Sought in view, and out of it a moment later: a sheet still below the screen as it opens, a page
			// drawn late after its scroll (Custom Tabs on Android 10 and 17, CI run 52878852159). Sought once more
			// where it holds still, as below, and said; one that stays outside fails.
			if (retried || !(error instanceof OutsideView) || !(await this.#stillAgain())) throw error;
			const line = `${name}: outside the page's view at the first look; looked for again once it held still`;
			console.log(line);
			this.#actionNotes.push(line);
			return this.#prove(what, true, lifted, resized);
		}
		let markers: Markers = { missing: true, screen: { width: 0, height: 0 } };
		/** How long the screen showed one picture with no mark in it, where the search stopped on it. */
		let frozen: number | undefined;
		// An emulator's screenshot can lag the renderer by frames, longer after a turn, and by seconds
		// on a page just drawn: a picture that is the last one again is no try, nor one without the line
		// drawn with the marks (`seekMarkers`). Said, with the time.
		const late = (what: string, ms: number) => {
			if (ms < 2000) return;
			const line = `${name}: ${what} ${(ms / 1000).toFixed(1)} s after the marks were ${what.includes('erased') ? 'erased' : 'drawn'}`;
			console.log(`::notice title=Screen behind the page::${this.info.browser}: ${line}`);
			this.#actionNotes.push(line);
		};
		// `over`: with a box of the suite's own laid over the control for two frames once the marks are up
		// (`repaintOver`), so that a browser that did not paint them there paints that place anew.
		const search = async (fresh: boolean, over = false) => {
			await this.call('paint', [false, fresh, true]);
			try {
				if (over) await this.call('repaintOver', []);
				const seen = await seekMarkers({
					shot: () => this.#e.screenshot(),
					find: (png) => findMarkersOff(png, near),
					pause: (ms) => this.#sleep(ms),
					now: () => Date.now(),
					checked: () => checkLease('Looking for the markers')
				});
				if (seen.behind) late('the screen still showed the page as it was', seen.behind);
				return seen;
			} finally {
				await this.call('erase', []).catch((error) => {
					if (isDead(error)) throw error;
				});
			}
		};
		({ markers, frozen } = await search(false));
		// Part of a set seen, or a screenshot without a mark that never changed, the keyboard down: drawn again
		// in a layer of its own and looked at once more, once a press, where the control stood still
		// (`redrawPartlySeen`). Said and counted, so that a device that needs it often shows.
		if (('covered' in markers || frozen !== undefined) && !this.#redrawn && !(await this.#e.keyboardShown())) {
			const redraw = async () => {
				this.#redrawn = true;
				this.#redraws++;
				const fresh = await search(true);
				if (!('covered' in fresh.markers) || this.#app?.engine !== 'gecko') return fresh;
				// Still part of a set: Firefox did not paint that place at all, the upper two marks over a sign-in
				// field in full view while the lowest showed, at every look and in the films (Android 12L, 720x1280,
				// CI runs 51976516744, 52122564327, 52150353281). Painted over, as erased marks it leaves are
				// (`repaintOver`), and looked for once more; only a whole set is taken, and a real cover stays.
				// Not each time is enough (a menu on Android 12L, CI run 52916731956): three at most.
				let over = fresh;
				for (let times = 0; times < 3 && 'covered' in over.markers; times++) {
					this.#paintedOver++;
					over = await search(true, true);
				}
				const paintedOver = { layer: explainMarkers(fresh.markers), then: explainMarkers(over.markers) };
				return { ...('found' in over.markers ? over : fresh), paintedOver };
			};
			const again = await redrawPartlySeen(markers, before, { target: () => this.call('target', []), redraw }, frozen);
			if (again) {
				// Only a whole set is taken: with none at all in the second picture, the looks below that a set
				// seen in part has (lifted, held still) would be lost.
				if (again.seen && 'found' in again.seen.markers) ({ markers, frozen } = again.seen);
				// Where the box was laid over too, the note says what the layer alone showed, or what still did not.
				const over = again.seen && 'paintedOver' in again.seen ? again.seen.paintedOver : undefined;
				const times = `painted over (${this.#paintedOver} on this device)`;
				const note = !over
					? again.note
					: again.seen && 'found' in again.seen.markers
						? again.note.replace(/: a whole set$/, `: ${over.layer}; ${times}: a whole set`)
						: `${again.note}; ${times}: ${over.then}`;
				const line = `${name}: ${note} (marks drawn again for ${this.#redraws} press${this.#redraws === 1 ? '' : 'es'} on this device)`;
				console.log(`::notice title=Marks drawn again::${this.info.browser}: ${line}`);
				this.#actionNotes.push(line);
			}
		}
		if (!('found' in markers)) {
			// Under the keyboard, a person puts the keyboard away and looks again, once the control stands still:
			// a page can lay itself out again after the keyboard, later than its window grows (the app lock's
			// PIN dialog, its "Avanti" 84 px lower, Firefox on Android 10, probe run 52002289858). Said with
			// the times, after the keyboard went: when the control last moved, and when it stood still.
			if (!retried && !this.#keyboardAway && (await this.#e.keyboardShown())) {
				this.#keyboardAway = true;
				await this.#hideKeyboard();
				const start = Date.now();
				const settled = await stillAfterKeyboard(() => this.call('target', []), (ms) => this.#sleep(ms));
				const after = (ms: number) => `${Math.round(start - this.#keyboardGone + ms)} ms after the keyboard went`;
				const line =
					`${name}: the keyboard put away; ` +
					(settled.moved === undefined ? 'the control did not move, ' : `the control moved last ${after(settled.moved)}, `) +
					(settled.still ? `still ${after(settled.ms)}` : `not still ${after(settled.ms)}`);
				console.log(line);
				this.#actionNotes.push(line);
				// The looks after this one stay open to it, as they are to a press that had no keyboard to put away: a
				// dialog lays itself out for the whole window late on a slow emulator. The sign-in's password stood still
				// for 1 s, was proven 31 px too high, and had no second look left (Firefox through ANGLE on the tablets of
				// Android 12 and 12L, CI runs 53037942519 and 53080337889).
				return this.#prove(what, false, lifted, resized);
			}
			// A pan away by now: Firefox moves a zoomed page to what `seek` scrolled to up to 2 s later, here to
			// another button, with this one's marks already up (an unfolded foldable, CI run 52932965744).
			const since = await this.call('target', []);
			if (since && (await this.#panTo(name, since))) return this.#prove(what, retried, lifted, resized);
			// At the foot of an edge-to-edge page, under Android's gesture handle: a person scrolls it up where
			// the page or a box around it has room, and looks again. Where nothing can scroll it still fails.
			// A look of its own (`lifted`): the second looks below stay open after it, Firefox's question at the
			// screen's foot above all, answered by `#answer`.
			if (!lifted && 'covered' in markers) {
				const by = await this.call('liftFromBottom', [LIFT_EDGE]).catch(() => 0);
				if (by > 0) {
					console.log(`${name}: partly covered at the screen's foot; lifted ${Math.round(by)} px and looked at again`);
					await this.#sleep(400);
					return this.#prove(what, retried, true, resized);
				}
			}
			// Caught while it still moved (a sheet sliding in, a smooth scroll): looked at once more, once
			// it holds still (`#stillAgain`).
			if (!retried && 'covered' in markers && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			// A question of the browser's over the page (Firefox asking whether the site may keep its data,
			// when the app asks for persistent storage): a person answers it, then looks again. Said, never
			// silent.
			if (!retried) {
				const answered = await this.#answer();
				if (answered.length) {
					console.log(`::warning title=Browser question::${this.info.browser} asked over the page before a press: ${answered.join('; ')}`);
					return this.#prove(what, true, lifted, resized);
				}
			}
			// Gone from where it was sought: a list took the place of its shorter placeholder and pushed the
			// button under it out of the window (the onboarding's e-learning courses, the text at 130 %,
			// API 37.0, CI run 51781608218). Sought once more where it holds still; one still in its place
			// is hidden.
			const now = await this.call('target', []);
			if (!retried && leftItsPlace(before.rect, now?.rect) && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			// A page thrown back under a control (`#proven`) can leave it half under the toolbar: some of its
			// marks show, and the page says a moment later that it stands elsewhere.
			const still = frozen === undefined ? '' : `; the screen showed the same picture for ${Math.round(frozen / 1000)} s while the marks were up`;
			if (frozen !== undefined) this.#stoodStill = true;
			const how = `${name}: ${explainMarkers(markers)}${now ? ` (${standing(before)}, then ${standing(now)})` : ''}${still}${await this.#around()}`;
			if (now && wentWithPage(before, now)) throw new Moved(how);
			// Thrown back by a tablet's toolbar with its row of tabs (122 px), a row lies wholly under the app's own bar: the
			// quiz's last answer and a booking's button (android-29-tablet-firefox-1, CI run 53129632384). A finger's scroll
			// folds the toolbar there as where it is covered in part.
			throw 'covered' in markers || ('missing' in markers && thrownBack) ? new Covered(how) : Error(how);
		}
		const found = markers.found;
		// A screen that has shown the page's marks draws.
		this.#standsStill = false;
		// Gone where the set was, with a margin: a copy of the control elsewhere says nothing.
		const where = { at: found, radius: near.radius + 48 };
		const off = await marksOff({
			gone: async () => markersGoneOff(await this.#e.screenshot(), where),
			over: async () => void (this.#app?.engine === 'gecko' && (await this.call('repaintOver', []))),
			pause: (ms) => this.#sleep(ms),
			now: () => Date.now()
		});
		if (off === null) throw Error(`${name}: the markers stayed on screen after they were erased, ${BEHIND_MS / 1000} s`);
		late('the erased markers went off the screen', off);
		const after = await this.call('target', []);
		// The page view itself can move on the screen with the control's box unchanged (Firefox's toolbar
		// sliding away or back after a scroll): the visual viewport says so.
		if (after && viewMoved(before.viewport, after.viewport)) {
			if (!retried && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			throw new Moved(`${name}: the page moved on the screen before the press (${viewText(before.viewport)} to ${viewText(after.viewport)})${await this.#around()}`);
		}
		if (!after || Math.abs(after.rect.x - before.rect.x) > 1 || Math.abs(after.rect.y - before.rect.y) > 1) {
			// Still settling (Firefox 162 most of all: 72 such failures on Android 10 in CI run
			// 50965071702): proven again, once, after it held still; one that keeps moving fails.
			if (!retried && after && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			const message = `${name}: the control moved before the press`;
			if (!after) throw Error(`${message}: it is gone`);
			const how = `${message} (${standing(before)} to ${standing(after)})`;
			throw wentWithPage(before, after) ? new Moved(how) : Error(how);
		}
		// Back where it stood, and maybe elsewhere as the screen showed the marks. A second look of its own (`resized`),
		// as the keyboard can come by itself after any other one; never pressed where it may have been.
		if (resizedMeanwhile(before, after)) {
			const line = `${name}: the window changed its size while the marks were looked for, and was back`;
			if (resized || !(await this.#stillAgain())) throw Error(`${line}; ${resized ? 'so it did at the second look' : 'it did not hold still after that'}`);
			console.log(`${line}; looked for again`);
			this.#actionNotes.push(`${line}; looked for again`);
			return this.#prove(what, retried, lifted, true);
		}
		// The marks prove what is drawn, not who takes the tap: the page's own word on the point to be
		// pressed, next to them (a floating bar can let marks drawn above it show while it takes the tap).
		const elsewhere = await this.call('aimed', []);
		if (elsewhere) throw Error(`${name}: the page says a press where it is marked meets ${elsewhere}, not the control`);
		return found;
	}

	/**
	 * Waits until the marked control's box is the same in two looks (`holdsStill`). Whether it held
	 * still: only then is it proven once more (`#prove`, from the start: seek,
	 * the three markers in one column, gone, the box unchanged), and pressed once, where that second
	 * proof found it. A control that never holds still fails as it was, and a set of markers seen only
	 * in part is never taken for the control. A press is made twice only where its first click reached
	 * something else while the page still moved (`press`, devices/clicked.ts `ClickedElsewhere`).
	 */
	#stillAgain(): Promise<boolean> {
		return holdsStill(
			() => this.call('target', []),
			(ms) => this.#sleep(ms)
		);
	}

	/** Where to press; in Firefox at a page's end, once more after a finger's scroll (fingerScroll.ts). */
	async #proven(what: { css: string; text?: string }): Promise<Point> {
		this.#keyboardAway = false;
		this.#redrawn = false;
		await this.#previewAway();
		this.#panned = false;
		// Each press's own: what an earlier one found cannot speak for it.
		this.#barOverLayer = await this.#barOffPage(describeControl(what));
		return provenAfterScroll({
			prove: () => this.#prove(what),
			engine: this.#app?.engine,
			keyboardShown: () => this.#e.keyboardShown(),
			layer: () => this.call('layer', [], { again: true }),
			scroll: () => this.#fingerScroll(),
			warn: (line) => console.log(`::warning title=Finger's scroll::${this.info.browser}: ${line}`),
			note: (line) => console.log(line)
		}).catch((error: unknown) => {
			throw withBarOver(error, this.#barOverLayer);
		});
	}

	/** How much of the page's view on the screen the page shows itself in (Firefox's toolbar at the foot lies over the rest); undefined with no view there. */
	async #shownPart(): Promise<number | undefined> {
		const view = pageView(await this.#tree(), this.#pkg());
		const { devicePixelRatio, visual } = await this.call('viewport', [], { again: true });
		return view ? Math.min(1, (visual.height * devicePixelRatio * visual.scale) / (view.bottom - view.top)) : undefined;
	}

	#fingerScroll(): Promise<Scrolled> {
		let swipes = 0;
		return fingerScroll({
			height: async () => {
				const { innerHeight, visual } = await this.call('viewport', [], { again: true });
				return Math.max(innerHeight, visual.height);
			},
			room: async () => {
				const nodes = await this.#tree();
				const [view, bar] = [pageView(nodes, this.#pkg()), addressBar(nodes, this.#pkg())?.bounds];
				if (!view || !bar) return undefined;
				const { visual } = await this.call('viewport', [], { again: true });
				return ((bar.bottom - bar.top) * visual.width) / (view.right - view.left);
			},
			// On the page: over the calendar's hours a finger scrolls those, to their end first (a foldable, 336 px high).
			swipe: async () => {
				const from = (await this.call('pageGrip', [SWIPED[0]], { again: true })) ?? SWIPED[0];
				const part = (await this.#shownPart()) ?? 1;
				return this.#foldBars([from * part, (from - SWIPED[0] + SWIPED[1]) * part], SWIPE_MS * ++swipes);
			},
			back: async () => {
				const { scrollY, visual } = await this.call('viewport', [], { again: true });
				if (scrollY > visual.height * (DRAWN_BACK[1] - DRAWN_BACK[0])) await this.#foldBars(DRAWN_BACK);
				// Near the top a finger drawn down has Firefox load the page again: put there, where a student begins.
				else await this.call('scrollPlace', [0]);
			}
		});
	}

	/**
	 * Firefox up to 132 with its address bar at the top and Android's animations off can leave a page under its bar
	 * after the bar came back (barOverPage.ts): a student ends that with a scroll that moves the bar, and so does the
	 * suite, before a press, only where the sign is there. Said in the log and the report each time, with whether
	 * the scroll ended it; the press is proven afterwards as ever.
	 */
	async #barOffPage(name: string): Promise<string | undefined> {
		if (!(await this.#barCanLie())) return undefined;
		const over = await this.#barOver();
		if (over === undefined) return undefined;
		// Not with a layer open: the swipe could drag a short sheet shut, which the flow did not ask for. Said, and
		// the press goes on as it is.
		const layer = await this.call('layer', [], { again: true }).catch(() => 'layer that could not be read');
		if (layer) {
			const line = `${name}: Firefox's address bar lay ${over} px over the page (Firefox up to 132, bar on top, animations off); not scrolled, a ${layer} being open`;
			console.log(`::notice title=Address bar over the page::${this.info.browser}: ${line}`);
			this.#actionNotes.push(line);
			return barOverLayer(over, layer);
		}
		const did = await scrolledOff(() => this.#barOver(), () => this.#barMoved(), 2);
		const line = `${name}: Firefox's address bar lay ${over} px over the page (Firefox up to 132, bar on top, animations off); ${scrolledSaid(did)}`;
		console.log(`::notice title=Address bar over the page::${this.info.browser}: ${line}`);
		this.#actionNotes.push(line);
		return did.still === undefined ? undefined : barOverStill(did.still);
	}

	/**
	 * Where the bar is: as the target names it, or as the screen showed it. No target names it on a tablet, and there
	 * the same Firefox 128 had it at the top in one job and at the foot in another (android-33-tablet-firefox-2, CI
	 * runs 53017330283 and 53111288408). Undefined until it was seen.
	 */
	async #bar(): Promise<'top' | 'bottom' | 'compact' | undefined> {
		if (this.#placed || this.#barSeen) return this.#placed ?? this.#barSeen;
		const bar = addressBar(await this.#tree(), this.#pkg())?.bounds;
		if (bar) this.#barSeen = barPosition(bar, (await display(this.#e)).height);
		return this.#barSeen;
	}

	/** Firefox's bar, folded away over the page, brought back by a finger (browserUi.ts `openMenu`). Whether a finger tried. */
	async #barBack(): Promise<boolean> {
		this.#barStays = false;
		if (this.#app?.engine !== 'gecko' || (await this.#e.keyboardShown())) return false;
		const nodes = await this.#tree();
		if (!pageView(nodes, this.#pkg()) || addressBar(nodes, this.#pkg())) return false;
		const page = this.#channel();
		const before = page instanceof WebDriverChannel ? undefined : await page.document();
		let silent = false;
		const did = await backByFinger({
			up: () => this.#barSwipe(0.7, 0.45, 700),
			scrolled: async () => (await this.call('viewport', [], { again: true })).scrollY,
			down: () => this.#barSwipe(0.45, 0.7, 900)
		}).catch((error: unknown) => {
			if (isDead(error)) throw error;
			silent = true;
			return false;
		});
		const now = addressBar(await this.#tree(), this.#pkg());
		const said = did ? `a finger's scroll ${now ? 'brought it back' : 'did not bring it back'}` : `not brought back, since the page ${silent ? 'did not say where it stands' : 'has nothing to scroll'}`;
		console.log(`${this.info.browser}'s bar was folded away as its menu was looked for; ${said}`);
		this.#barStays = !did && !silent;
		if (before !== undefined && !(page instanceof WebDriverChannel) && (await page.document()) !== before) throw Error("The finger's scroll for the browser's bar loaded the page again, which nothing asked for");
		return did;
	}

	/** The cheap conditions: the page view is read from the screen's tree only where the bar can lie over the page. */
	async #barCanLie(placed: 'top' | 'bottom' = 'top'): Promise<boolean> {
		return !!this.#state.reducedMotion && this.#app?.engine === 'gecko' && Number.parseInt(this.info.browserVersion, 10) <= LAST_FIREFOX && (await this.#bar()) === placed;
	}

	/** Whether the bar at the foot is folded away, by the page's own height: it has all of the view then (barOverPage.ts). */
	async #barFoldedAtFoot(): Promise<boolean> {
		if (!(await this.#barCanLie('bottom')) || (await this.#e.keyboardShown())) return false;
		return ((await this.#shownPart().catch(() => undefined)) ?? 0) > 0.98;
	}

	/** The address bar's height on the screen, for what is said of it. */
	async #barHeight(): Promise<number> {
		const bar = addressBar(await this.#tree(), this.#pkg())?.bounds;
		return bar ? bar.bottom - bar.top : 0;
	}

	async #barLies(): Promise<number | undefined> {
		const nodes = await this.#tree();
		const view = pageView(nodes, this.#pkg());
		const { visual } = await this.call('viewport', [], { again: true });
		const bar = addressBar(nodes, this.#pkg())?.bounds;
		return view ? barOverPage({ engine: this.#app?.engine, version: this.info.browserVersion, placed: await this.#bar(), view, bar, visual }) : undefined;
	}

	/** How far the bar lies over the page, no keyboard up; undefined where it does not. */
	async #barOver(): Promise<number | undefined> {
		if (await this.#e.keyboardShown()) return undefined;
		const first = await this.#barLies().catch(() => undefined);
		if (first === undefined) return undefined;
		// Looked at twice: a page the keyboard has just left, or a bar still folding, says its new height a moment later.
		await this.#sleep(700);
		const over = await this.#barLies().catch(() => undefined);
		return over === undefined || Math.abs(over - first) > 4 ? undefined : over;
	}

	/** Down the page and back: the bar folds away and comes again, as under a student's finger. */
	async #barMoved(): Promise<void> {
		await this.#barSwipe(0.7, 0.45, 700);
		await this.#barSwipe(0.45, 0.7, 900);
	}

	/** A finger over the page, from and to in parts of its view's height, and a wait after it. */
	async #barSwipe(from: number, to: number, wait: number): Promise<void> {
		const view = pageView(await this.#tree(), this.#pkg());
		if (!view) return;
		const x = (view.left + view.right) / 2;
		const height = view.bottom - view.top;
		await this.#e.swipe(x, view.top + height * from, x, view.top + height * to, 450);
		await this.#sleep(wait);
	}

	locate(what: { css: string; text?: string }): Promise<Point> {
		return this.#proven(what);
	}

	async press(what: { css: string; text?: string }, again = false): Promise<void> {
		const at = await this.#proven(what);
		const sign = this.#barOverLayer;
		const armed = await armClick(this);
		this.#actionAt = Date.now();
		await this.#e.tap(at.x, at.y);
		// Ended by its click (devices/clicked.ts): nothing may scroll before it. A click that reached something
		// else is no press made: once more when the page holds still, and said with the scenario. Where Firefox's
		// bar lay over the page, a layer open, the failure says so (barOverLayer).
		const note = await clicked(this, what, armed).catch(async (error: unknown) => {
			if (again || !(error instanceof ClickedElsewhere) || !(await this.#stillAgain())) throw withBarOver(error, sign);
			const line = `${error.message}: pressed once more when the page held still`;
			console.log(line);
			this.#actionNotes.push(line);
			await pressedAgain(error.message, () => this.press(what, true));
			return undefined;
		});
		if (note) console.log(`${describeControl(what)}: ${note}`);
	}

	/**
	 * Types text: printable ASCII a key at a time through `input text`; anything else (accents,
	 * Italian names) through the clipboard and a paste, which `input text` cannot carry. Firefox
	 * pastes on Ctrl+V, as a hardware keyboard sends it: GeckoView 115 ignored KEYCODE_PASTE ("Università"
	 * typed, "Universit" held, in each of CI run 50965071702's three prototype starts).
	 * A field's whole value (`whole`) goes to Firefox in one paste, ASCII too: typed a key at a time, a
	 * busy GeckoView put keys where its keyboard connection last saw the caret, not where it was, and
	 * the field held "m.rossi9@campus.u9nimib.it", ".rossi99@campus.unimib.itm" or "prov-cia" (Firefox
	 * 136 on the API 34 emulator, both attempts, in 3 of 5 sign-ins).
	 */
	async #typeText(text: string, whole = false) {
		if (whole && this.#app?.engine === 'gecko') return this.#paste(text);
		for (const run of text.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) ?? []) {
			if (/^[\x20-\x7e]+$/.test(run)) await this.#e.type(run);
			else await this.#paste(run);
		}
	}

	async #paste(text: string) {
		await this.#mobile('setClipboard', { content: Buffer.from(text).toString('base64'), contentType: 'plaintext' });
		this.#copied = Date.now();
		if (this.#app?.engine === 'gecko') await this.#mobile('pressKey', { keycode: KEY_V, metastate: META_CTRL });
		else await this.#e.keyevent(PASTE);
		await this.#sleep(200);
	}

	async fill(what: { css: string }, text: string): Promise<void> {
		const { browser, api } = this.#setup.target;
		// Up before the tap, and not put away by the suite itself in this press (`#hideKeyboard`): Firefox lost it.
		const loses = losesKeyboard(browser, apiLevel(api)) && this.#lostKeyboards < MOST_LOST && (await this.#e.keyboardShown());
		const from = Date.now();
		await this.press(what);
		const lost = loses && this.#keyboardGone < from;
		if ((globalThis as any).plantLoss) {
			await this.#sleep(1500);
			if (await this.#e.keyboardShown()) await this.#e.keyevent(BACK);
			await this.#sleep(1000);
			console.log(`PROBE taken down: up ${await this.#e.keyboardShown()}`);
		}
		const again = await keyboardComes(
			{
				shown: () => this.#e.keyboardShown(),
				held: async () => (lost || holdsKeyboard(browser, apiLevel(api))) && (await this.call('inSignIn', [what.css], { again: true })),
				tapAgain: () => this.press(what),
				sleep: (ms) => this.#sleep(ms),
				none: () => Error(`${describeControl(what)}: no keyboard came up for the field`)
			},
			20_000
		);
		if (again) {
			const line = `${describeControl(what)}: ${lost ? 'Firefox lost the keyboard at the tap from one field of a sign-in form to the other' : 'the WebView held the keyboard back at the first tap in a sign-in form'}; a second one brought it${lost ? ` (${++this.#lostKeyboards} of at most ${MOST_LOST} on this device)` : ''}`;
			console.log(line);
			this.#actionNotes.push(line);
		}
		// The keyboard's own animation, after which letters reach the field.
		await this.#sleep(400);
		// A slow emulator now and then loses a letter: the field is read back, as a person looks at it.
		for (let attempt = 1; ; attempt++) {
			await this.#typeText(text, true);
			await this.#sleep(500);
			const value = await valueWritten(() => this.call('written', [what.css], { again: true }), text, (ms) => this.#sleep(ms));
			if (value === text) return this.#previewAway();
			if (value === null) throw Error(`${describeControl(what)}: the field is gone after typing`);
			if (attempt === 2) throw Error(`${describeControl(what)}: typed "${text}", the field holds "${value}"`);
			console.warn(`${describeControl(what)}: typed "${text}", the field holds "${value}"; typing it again`);
			await this.#e.keyevent(MOVE_END);
			for (let i = 0; i < [...value].length; i++) await this.#e.keyevent(DEL);
		}
	}

	async swipe(from: Point, to: Point, ms = 300): Promise<void> {
		this.#actionAt = Date.now();
		// The first swipe of a fresh Chrome may be cancelled by Chrome itself (firstSwipe.ts; CI runs
		// 51863140669 and 51865018948): made once more from the same start, said in the log and the report.
		await swipeOnceMore({
			first: this.#e.swipes === 0,
			browser: this.info.browser,
			swipe: async () => {
				this.#actionAt = Date.now();
				await this.#e.swipe(from.x, from.y, to.x, to.y, ms);
			},
			gesture: async () => {
				await delay(150);
				return this.call('lastGesture', [], { again: true, timeout: 5000 }).catch(() => null);
			},
			note: (line) => {
				console.log(`::warning title=First swipe::${this.info.browser} on ${this.info.system}: ${line}`);
				this.#actionNotes.push(line);
			}
		});
	}

	async screenshot(of: 'viewport' | 'screen'): Promise<Buffer> {
		if (of === 'screen') return this.#e.screenshot();
		const page = this.#channel();
		// The WebView lays the page out anew while its driver takes the picture, by halves: names 8 px above their
		// place, ticks beside their circle, on a screen that showed all of it right (Android 12L, WebView 158, the
		// colours' cards, run 53015408308). So there the screen's own picture is taken, as a person sees it.
		if (page instanceof WebDriverChannel && this.#setup.target.browser !== 'webview') return Buffer.from(await this.#web((b) => b.takeScreenshot()), 'base64');
		const view = pageView(await this.#tree(), this.#pkg());
		if (!view) throw Error('No page view on screen to take the viewport from');
		return cropOff(await this.#e.screenshot(), view);
	}

	// ----- Settings -------------------------------------------------------------------------------

	readonly apply = async (settings: Partial<Settings>): Promise<void> => {
		const missing = unsupported(settings);
		if (missing.length) throw new Unsupported(`Android cannot set ${missing.join(', ')}`);
		const e = this.#e;
		const s = this.#state;
		// What Android says the mode is, read once and again after a change that failed: a screen set up dark
		// (screen.ts, `cmd uimode night yes`) is light where the shell may not change it, and a failed
		// change leaves it unknown; either way the next change is made, not skipped as already there.
		if (settings.colorScheme && !this.#schemeRead) {
			const said = /Night mode: (yes|no)\b/.exec(await e.sh(['cmd', 'uimode', 'night']).catch(() => ''));
			if (said) s.colorScheme = said[1] === 'yes' ? 'dark' : 'light';
			// Unread (no answer, or one such as "Night mode: auto"): the change is made and read back.
			this.#schemeRead = !!said;
		}
		if (settings.colorScheme && (!this.#schemeRead || settings.colorScheme !== s.colorScheme)) {
			const wanted = settings.colorScheme === 'dark';
			this.#schemeRead = false;
			// Android 10's shell may not change the mode (browserUi.ts `systemDarkTheme`): its switch in the
			// display settings is pressed, as a person does; elsewhere the command.
			if (apiLevel(this.#setup.target.api) === 29) {
				const at: string = await this.call('url', [], { again: true });
				await systemDarkTheme(this.#ui, wanted);
				await this.#browserInFront(at, `the dark theme's switch was pressed for ${settings.colorScheme}`);
			} else await e.sh(['cmd', 'uimode', 'night', wanted ? 'yes' : 'no']);
			// Read back from Android: a dark scenario never runs on a light screen unnoticed.
			const night = (await e.sh(['cmd', 'uimode', 'night'])).trim();
			if (!new RegExp(`Night mode: ${wanted ? 'yes' : 'no'}\\b`).test(night))
				throw new DeviceFault(`Android did not take ${settings.colorScheme} mode: "${night}" on API ${this.#setup.target.api}`);
			console.log(`Android took ${settings.colorScheme} mode on API ${this.#setup.target.api}: "${night}"`);
			// Before the mode counts as set: after a tap that failed the next scenario sets it again.
			if (noSystemDark(this.#setup.target)) {
				await chromeTheme(this.#ui, wanted);
				console.log(`Chrome's own theme set ${settings.colorScheme}: on Android 9 it leaves the system's out of the page`);
			}
			s.colorScheme = settings.colorScheme;
			this.#schemeRead = true;
			// The WebView app builds its activity, and so its view, again for dark mode (its manifest).
			await this.#followRebuiltTab('dark mode changed', this.#setup.target.browser === 'webview');
			// Firefox may keep the old mode, its own bar too (keptScheme.ts): only then it is started again.
			const missed = await schemeSeen({
				sees: () => this.#sees((a) => a.dark === wanted),
				kept: async () => this.#app?.name === 'firefox' && keptScheme(await e.sh(['dumpsys', 'activity', 'top'], 30_000).catch(() => ''), this.#pkg(), wanted),
				startAgain: async () => this.reopen(await this.call('url', [], { again: true })),
				note: (line) => {
					console.log(`::notice title=Colour scheme kept::${this.info.browser} on ${this.info.system}: ${line}`);
					this.#actionNotes.push(line);
				}
			});
			if (missed) throw unseen('prefers-color-scheme', missed);
		}
		if (settings.reducedMotion !== undefined && settings.reducedMotion !== s.reducedMotion) {
			// Android's "remove animations": browsers report prefers-reduced-motion from it.
			await e.setting('global', 'animator_duration_scale', settings.reducedMotion ? 0 : 1);
			s.reducedMotion = settings.reducedMotion;
			// The WebView reads it only as it starts, unlike dark mode and the font size, which build its
			// view again: started anew on the same page, it sees it (android-32-phone-webview-1, CI run
			// 51774613083: "The page did not see the new prefers-reduced-motion", 8 scenarios).
			if (this.#setup.target.browser === 'webview') {
				const at: string = await this.call('url', [], { again: true });
				console.log(`The WebView starts anew for the new animation setting, on ${new URL(at).pathname}`);
				await this.reopen(at);
			}
			await this.#reaches('prefers-reduced-motion', (a) => a.reducedMotion === settings.reducedMotion);
		}
		if (settings.timeZone && settings.timeZone !== s.timeZone) {
			await setTimeZone(e, settings.timeZone);
			s.timeZone = settings.timeZone;
		}
		if (settings.textScale !== undefined && settings.textScale !== s.textScale) {
			// Unknown until it is done: after a tap that failed the next scenario sets it again.
			s.textScale = NaN;
			await this.#textSize(settings.textScale);
			s.textScale = settings.textScale;
			await this.#followRebuiltTab('the font size changed', this.#setup.target.browser === 'webview');
		}
		// Asked of the page, not of the state kept: a browser started again opens a new tab, and Firefox's
		// switch is the tab's own, so the new one asks for the site as the browser does by default. Where no
		// page can be asked (driving 'native'), the state kept: nothing there switches it.
		if (settings.desktopSite !== undefined) {
			const now = this.#setup.driving === 'native' ? s.desktopSite : await this.call('asksDesktop', [], { again: true });
			const asked = now !== settings.desktopSite;
			if (asked) await desktopSite(this.#ui, this.#channel(), settings.desktopSite);
			s.desktopSite = settings.desktopSite;
			// Opera says at once, in a dialog over the page, that it will remember the choice ("Opera ricorderà la tua scelta").
			// Only a press answered it: every page swiped before one had no view (CI run 53017330283, android-30-phone-opera-2).
			if (asked && this.#app?.name === 'opera') for (const answer of await this.#answer()) this.#actionNotes.push(answer);
		}
	};

	/**
	 * Text size, as each browser takes it:
	 * - Chrome and the WebView scale text by the system font size (their own text scaling follows it
	 *   unless changed in their settings, which provisioning never does): the system's `font_scale` is
	 *   their text size.
	 * - Opera's own buttons and sheets follow it, its pages do not (suite/areas/text.ts `OPERA_KEEPS`).
	 * - Firefox follows it while "Automatic font sizing" is on (its default), checked once in its
	 *   accessibility settings and turned on if off.
	 * - Chrome 138 leaves it out of a page that sets `text-size-adjust`, and does not know the page's
	 *   `text-scale` yet: its readers enlarge the page with Chrome's own zoom, and so does this.
	 */
	async #textSize(scale: number): Promise<void> {
		// A size the image refuses is not asked for: the scenario that needs it is skipped, saying why.
		const max = androidTextMax(this.#setup.target);
		if (max !== undefined && scale > max + 1e-9)
			throw new Unsupported(`Android ${this.#setup.target.api === '30' ? '11' : this.#setup.target.api}'s Play Store image takes text up to ${Math.round(max * 100)}%, not ${Math.round(scale * 100)}%`);
		if (chrome138(this.#setup.target)) {
			const zoom = chromeZoomFor(scale / this.#setup.screen.text);
			await chromeZoom(this.#ui, zoom);
			console.log(`Chrome's own zoom at ${zoom}%: this one leaves the system's text size out of the page`);
			return;
		}
		await this.#e.setting('system', 'font_scale', scale);
		await this.#sleep(1000);
		const app = this.#app?.name;
		if (app === 'firefox' && !this.#automaticFonts) {
			await firefoxAutomaticFonts(this.#ui);
			this.#automaticFonts = true;
		}
	}

	/** Waits until the page sees a system setting (the browser passes it on a moment later). */
	async #reaches(what: string, test: (appearance: Appearance) => boolean, when = '') {
		const missed = await this.#sees(test);
		if (missed) throw unseen(when ? `${what} ${when}` : what, missed);
	}

	/** Nothing once the page sees what `test` asks, within 10 s; else what it saw last. A page that fails to answer throws. */
	async #sees(test: (appearance: Appearance) => boolean): Promise<Appearance | undefined> {
		const end = Date.now() + 10_000;
		for (;;) {
			const seen = await this.call('appearance', [], { again: true, timeout: 10_000 });
			if (test(seen)) return undefined;
			if (Date.now() > end) return seen;
			await this.#sleep(500);
		}
	}

	async reset(): Promise<void> {
		this.#resetNotes = [];
		await this.#systemRestarted();
		// The logs of a failure then hold only this scenario.
		await this.#e.clearLogs();
		await this.#leaveAddressBar();
		if (await this.#e.keyboardShown()) await this.#hideKeyboard();
		if (this.#window !== 'full') await this.#setWindow('full');
		await this.closeOpened();
		// The blank page first: it carries the page bundle, which the settings are checked through.
		await this.open(this.#blank());
		await this.apply(this.#defaults());
		if (this.posture && this.#posture !== (this.#setup.screen.posture ?? 'open')) await this.#fold(this.#setup.screen.posture ?? 'open');
		// The screen's own position, not the one last asked for: a scenario that turned it otherwise, or
		// Android turning it by itself, left the next scenarios upright on a turned configuration
		// (android-29-phone-chrome-3, CI run 51320866412: every axe CoffeecApp layer, upright, failed).
		// After the posture: a foldable that a scenario left half folded is turned as it is configured.
		const wanted = this.#setup.screen.turned ? 'landscape' : 'portrait';
		const now = await orientation(this.#hinge);
		if (now !== wanted || this.#turned !== this.#setup.screen.turned) {
			// What it was read from, as the system answers, once per reset that turns: a wrong reading (a
			// closed foldable) shows in the log at once, not as a device that dies.
			const size = (await this.#e.sh(['wm', 'size']).catch((error: unknown) => `wm size failed: ${firstLine(error)}`)).trim().replace(/\s+/g, ' ');
			const raw = `rotation ${await this.#e.rotation().catch(() => '?')}, ${size}${this.posture ? `, posture ${this.#posture}` : ''}`;
			if (now !== wanted && this.#turned === this.#setup.screen.turned)
				console.log(`The screen was ${now} as the scenario began (${raw}), not ${wanted} as its configuration: turned back`);
			else console.log(`The screen is turned to ${wanted} (read ${now}: ${raw})`);
			// A screen that will not turn back is a device that cannot go on: the next scenarios would only repeat it.
			await this.#turn(this.#setup.screen.turned).catch((error: unknown) => {
				throw new DeviceDied(`The screen does not turn back to ${wanted}, as its configuration is`, { cause: error });
			});
			const after = await orientation(this.#hinge);
			if (after !== wanted) throw new DeviceDied(`The screen stays ${after}: it did not turn back to ${wanted}, as its configuration is`);
		}
		// The last scenario looked for its marks on a screen that did not change: whether the window draws at all.
		if (this.#stoodStill) {
			this.#stoodStill = false;
			const stood = await this.#drawsAgain('since the last scenario');
			if (stood) this.#resetNotes.push(stood);
		}
		if (this.bars.place && this.#setup.screen.bars && this.#placed !== this.#setup.screen.bars) await this.#placeBars(this.#setup.screen.bars);
		// As after the first start, where the bar was placed. The scenario that started it again had it as it came.
		else if (this.#barFixed && this.#app?.name === 'firefox' && this.#setup.target.browser === 'firefox')
			await throughSettings(this.#ui).then(
				() => {
					this.#barFixed = false;
					console.log(`${this.info.browser} was started again: its settings were visited, for its bar to fold`);
				},
				(error: unknown) => {
					if (isDead(error)) throw error;
					// Tried once more before the next scenario, and no further.
					if (++this.#barVisits >= 2) this.#barFixed = false;
					const line = `${this.info.browser} was started again, and its bar may stay fixed (visit ${this.#barVisits} of 2 to its settings): ${firstLine(error)}`;
					console.log(`::warning title=Bar that stays fixed::${line}`);
					this.#resetNotes.push(line);
				}
			);
	}

	/** Whether the browser's window shows the page's new colour (windowDraws.ts). */
	#windowDraws(): Promise<boolean> {
		return windowDraws({
			fill: (colour) => this.call('fillWindow', [colour]),
			shot: () => this.#e.screenshot(),
			// The view read at each look: a dialog of Android's over the page hides it for a while.
			filled: async (png) => {
				const view = await this.#pageView();
				return view ? filledOff(await cropOff(png, view), FILL, FILLS) : filledOff(png, FILL);
			},
			pause: () => this.#sleep(500),
			now: () => Date.now()
		});
	}

	/** Sees that the browser's window draws, on the blank page; starts the browser again where it does not (windowDraws.ts), never silent. */
	async #drawsAgain(when: string): Promise<string | undefined> {
		if (this.#setup.driving === 'native' || this.#standsStill) return undefined;
		const stood = await drawsOrStartsAgain(when, {
			draws: () => this.#windowDraws(),
			answer: () =>
				this.#answer().catch((error: unknown) => {
					if (isDead(error)) throw error;
					return [];
				}),
			startAgain: () => this.reopen(this.#blank()),
			keep: () => this.#keepScreen('stood-still').catch(() => '')
		});
		if (!stood) return undefined;
		this.#standsStill = !stood.draws;
		console.log(`::warning title=Window not drawn::${this.info.browser} on ${this.info.system}: ${stood.said}`);
		return stood.said;
	}

	lease(): Device & { abandon(): void } {
		return lease(this);
	}

	/** Whether the browser still answers. After a failure (which is when the suite asks) the logs are kept. */
	async alive(): Promise<boolean> {
		// A browser driven by nothing has no page to ask: whether it runs is all there is.
		const living =
			this.#setup.driving === 'native'
				? (await this.#setup.emulator.alive()) && (await this.#running().catch(() => false))
				: !!this.#page && (await this.#setup.emulator.alive()) && (await this.#page.alive().catch(() => false));
		const crashes = await this.#setup.emulator.crashes(400);
		if (!living || /\S/.test(crashes.replace(/^-+ beginning of \w+\s*$/gm, ''))) await this.#saveLogs(living ? 'failure' : 'died');
		return living;
	}

	/**
	 * What a session that did not start leaves to read: the Appium server's log (its last 400 lines, which
	 * hold the session's attempt) and the device's log since the attempt began, kept as
	 * session-<n>-appium.log and session-<n>-logcat.log in the results. Returned: the files' names, for the
	 * failure's message (CI run 51774613083: "Appium Settings app is not running after 30000ms", and
	 * nothing more to go by). Never throws.
	 */
	async #keepSessionLogs(since: string): Promise<string> {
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
	async #systemRestarted(): Promise<void> {
		const now = (await this.#e.sh(['pidof', 'system_server']).catch(() => '')).trim();
		if (!now) return;
		if (this.#systemServer && now !== this.#systemServer) {
			const line = `Android's system started again before this scenario (system_server ${this.#systemServer} became ${now})`;
			console.log(`::warning title=System restarted::${this.info.browser} on ${this.info.system}: ${line}`);
			this.#resetNotes.push(line);
		}
		this.#systemServer = now;
	}

	/** crash.log and processes.log (what Android killed and why), kept for every failure. */
	async #saveLogs(label: string): Promise<string> {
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
	 * Brings a dead browser back on the blank page: relaunched first, the emulator rebooted when that
	 * fails or nothing is drawn, then everything provisioning set applied again. Why it died is logged
	 * (crash.log, processes.log); a film running is kept and goes on in a file of its own.
	 */
	async restart(): Promise<void> {
		const why = await this.#saveLogs('died');
		console.log(`::warning title=Browser died::${this.info.browser} on ${this.info.system} restarts. ${why.split('\n').slice(-3).join(' | ')}`);
		await this.#film.pause().catch((e: Error) => console.warn(`The film's part could not be kept: ${e.message}`));
		await this.#teardown();
		// The Appium server may have gone with the browser: start one again if none answers.
		this.#setup.appium = (await ensureAppium()) ?? this.#setup.appium;
		const e = this.#setup.emulator;
		let rebooted = false;
		if ((await e.alive()) && (await e.pidof('com.android.systemui')) !== '') {
			try {
				for (const pkg of toStop(this.#setup.target, this.#pkg())) await e.sh(['am', 'force-stop', pkg]);
				await this.#start(this.#blank());
				if (!(await this.#drawing())) throw Error('the screen stays black');
			} catch (error) {
				console.warn(`The browser did not restart (${messageOf(error)}): rebooting the emulator`);
				await this.#teardown();
				rebooted = true;
			}
		} else rebooted = true;
		if (rebooted) {
			// The suite's own reboot is no restart to report.
			this.#systemServer = undefined;
			await e.reboot();
			await prepare(this.#setup);
			this.#turned = false;
			this.#posture = undefined;
			this.#placed = undefined;
			this.#barSeen = undefined;
			this.#window = 'full';
			this.#state = this.#defaults();
			this.#schemeRead = false;
			await this.#start(this.#blank(), true);
			await this.#configure();
		}
		await this.#film.resume();
	}

	/** A new tab first, or closing the only one would leave the driver without a page. */
	async #replaceTab(url: string): Promise<void> {
		const old = this.#mainHandle!;
		const { handle } = await this.#web((b) => b.createWindow('tab'));
		await this.#web((b) => b.closeWindow());
		this.#mainHandle = handle;
		this.#currentHandle = undefined;
		for (const handles of [this.#startHandles, this.#known]) {
			handles.delete(old);
			handles.add(handle);
		}
		await this.open(url);
	}

	/**
	 * The browser in front again after another app's screen (Android's settings): what is resumed is read;
	 * if it is not the browser, the browser's own start brings it back on `at`, which is said; still not
	 * in front, a fault of the device.
	 */
	async #browserInFront(at: string, after: string): Promise<void> {
		const resumed = async () => resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => ''));
		const front = await resumed();
		if (front === this.#pkg() || front === null) return;
		console.log(`${front} was in front after ${after}: ${this.info.browser} brought back with its own start, on ${new URL(at).pathname}`);
		await this.#e.sh(this.#intent(at, false), 30_000);
		await this.#sleep(1500);
		const again = await resumed();
		if (again !== this.#pkg() && again !== null) throw new DeviceFault(`${this.info.browser} is not in front after ${after}: ${again} is`);
	}

	async reopen(url: string): Promise<void> {
		await this.#film.pause();
		await this.#teardown();
		for (const pkg of toStop(this.#setup.target, this.#pkg())) await this.#e.sh(['am', 'force-stop', pkg]);
		await this.#start(url);
		await this.#film.resume();
	}

	async close(): Promise<void> {
		await this.#film.stop().catch(() => {});
		await this.#teardown();
		await this.#setup.emulator.sh(['am', 'force-stop', this.#pkg()]).catch(() => {});
		await stopAppium(this.#setup.appium);
		await stopMarkers();
	}

	/**
	 * What lay around a control no press could reach, for the failure's message, so that one run tells a
	 * hiding keyboard, a bar, another window or a layer apart: the on-screen keyboard, the browser's bars
	 * and the page's view on the screen (screen pixels), the windows besides the page, the visual
	 * viewport (CSS pixels) and the page's open layer. Each part that cannot be read says so; it never
	 * fails the step itself.
	 */
	async #around(): Promise<string> {
		const read = async <T>(what: () => Promise<T>, text: (value: T) => string) =>
			what().then(text, (error: unknown) => `unread (${firstLine(error)})`);
		const parts = [
			`keyboard ${await read(() => this.#e.keyboardShown(), (up) => (up ? 'up' : 'down'))}`,
			`bars ${await read(() => this.#measureBars(), (b) => `top ${b.top}, bottom ${b.bottom}`)}`,
			`page view ${await read(
				async () => pageView(await this.#tree(), this.#pkg()),
				(v) => (v ? `${v.left},${v.top} to ${v.right},${v.bottom}` : 'none')
			)}`,
			`windows ${await read(() => this.#windows(), (w) => w.join(', ') || 'none')}`,
			`visual ${await read(
				() => this.call('viewport', [], { again: true }),
				(v) => `${Math.round(v.visual.width)}x${Math.round(v.visual.height)} at ${Math.round(v.visual.offsetLeft)},${Math.round(v.visual.offsetTop)} scale ${v.visual.scale.toFixed(2)}, scrolled ${Math.round(v.scrollY)}`
			)}`,
			`layer ${await read(
				async () => [await this.call('layer', [], { again: true }), await this.call('depth', [], { again: true })] as const,
				([kind, depth]) => `${kind ?? 'none'} (depth ${depth})`
			)}`
		];
		return ` [${parts.join('; ')}]`;
	}

	/** Whether the screen shows anything: after a crash the emulator's graphics can stay black. */
	async #drawing(): Promise<boolean> {
		return drawingOff(await this.#e.screenshot());
	}

	// ----- Orientation, posture, keyboard ---------------------------------------------------------

	/** Turns the screen; the page answers the turn over several frames. */
	async #turn(landscape: boolean): Promise<void> {
		await turn(this.#hinge, landscape);
		this.#turned = landscape;
		await this.#sleep(1200);
	}

	/**
	 * Runs `work` with the screen upright, as a person turns a phone to reach a menu longer than the
	 * landscape screen is tall, and turns it back after. `work` as it is on an upright screen.
	 */
	async #upright<T>(work: () => Promise<T>): Promise<T> {
		if (!this.#turned) return work();
		await this.#turn(false);
		try {
			return await work();
		} finally {
			await this.#turn(true);
		}
	}

	/** Folds or unfolds the hinge; the page answers over several frames. */
	async #fold(to: 'closed' | 'half' | 'open'): Promise<void> {
		await fold(this.#hinge, to);
		this.#posture = to;
		await this.#sleep(1200);
	}

	/**
	 * Puts the keyboard away with BACK. A keyboard still up 10 s on is one BACK does not reach: it went
	 * past the keyboard to the browser, which left its page. In CI run 51154186076 (API 34, Chrome 159)
	 * the keyboard stayed on screen over no field of Chrome's, and each later reset pressed BACK again,
	 * 49 times, until Chrome left its first page, closed the tab and stopped. So the browser is restarted
	 * at once (DeviceDied), which takes such a keyboard down with it.
	 */
	async #hideKeyboard(): Promise<void> {
		if (!(await this.#e.keyboardShown())) return;
		await this.#e.keyevent(BACK);
		const end = Date.now() + 10_000;
		while (await this.#e.keyboardShown()) {
			if (Date.now() > end) throw new DeviceDied('The keyboard stayed up 10 s after BACK: BACK does not reach it, and goes to the browser instead');
			await this.#sleep(250);
		}
		this.#keyboardGone = Date.now();
		await this.#sleep(400);
	}

	/**
	 * Leaves a Chromium browser's address bar in edit mode, as a person does: BACK takes its keyboard
	 * down, and BACK again leaves the bar. Its suggestions lie over the whole page, and the page opened
	 * under them is not reached. A Tab out of the page puts Chrome 159 so: after "focus in folder" in all
	 * five API 34 Chrome jobs of CI run 51154186076 (and "focus in pin-create" before it in two), the
	 * phones' presses found their controls hidden for 33 to 41 scenarios running, and the reset's one
	 * BACK for the keyboard left the bar editing. A bar still editing after two fails the reset by name.
	 */
	async #leaveAddressBar(): Promise<void> {
		const app = this.#app;
		if (app?.engine !== 'chromium' || this.#setup.target.browser === 'customtabs') return;
		const id = `${app.package}:id/${SUGGESTIONS_ID}`;
		const editing = async () => (await this.#native((s) => s.findElements('id', id))).length > 0;
		for (let press = 0; await editing(); press++) {
			if (press === 2) throw new DeviceDied(`${app.label}'s address bar stays in edit mode after two BACKs, its suggestions over the page`);
			await this.#e.keyevent(BACK);
			await this.#sleep(700);
		}
	}

	// ----- The browser's own windows and bars -----------------------------------------------------

	async #tree(): Promise<UiNode[]> {
		return parseHierarchy(await this.#native((s) => s.getPageSource()));
	}

	/**
	 * The page's view on screen; a dialog of the browser's own over it (ui.ts `ownDialog`, such as a
	 * link's long-press menu a swipe left behind) is closed with Back first, and reported.
	 */
	async #pageView(): Promise<Bounds | null> {
		return (await this.#pageViewOrKept(false)).view;
	}

	/**
	 * As `#pageView`, and with `keep` the view where it stood last where the system's tree leaves the browser
	 * out while it is in front (ui.ts `keptPageView`): only to swipe where a finger would, never to measure.
	 */
	async #pageViewOrKept(keep: boolean): Promise<{ view: Bounds | null; kept: boolean }> {
		let nodes = await this.#tree();
		let view = pageView(nodes, this.#pkg());
		if (!view && ((await this.#closeOffer(nodes, true)) || (await this.#closeOwnDialog(nodes)))) view = pageView((nodes = await this.#tree()), this.#pkg());
		const { width, height } = await display(this.#e);
		const where = `${width}x${height} ${this.#placed ?? '-'} ${this.#window}`;
		if (view) {
			this.#views.set(where, view);
			return { view, kept: false };
		}
		if (!keep) return { view: null, kept: false };
		const resumed = resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => ''));
		const kept = keptPageView(nodes, this.#pkg(), resumed, this.#views.get(where));
		if (kept) {
			const line = `${this.info.browser}: the system's tree listed none of its window while it was in front; swiped where its page view stood last (${where})`;
			console.log(`::warning title=Page view kept::${line}`);
			this.#actionNotes.push(line);
		}
		return { view: kept, kept: kept !== null };
	}

	/** Where the page view stood last, by the screen's size, where the bar is and the window: `#pageViewOrKept`. */
	readonly #views = new Map<string, Bounds>();

	/** How often each offer of the browser's own was closed (`#closeOffer`), and those closed in a step, for the next `popups.answer`. */
	readonly #offers = new Map<string, number>();
	readonly #offersClosed: string[] = [];

	/**
	 * Closes an offer the browser laid over the page by itself (browserUi.ts `closeOffer`). One closed in
	 * the middle of a step (`inStep`) is said in the scenario's notes and at the next `popups.answer`.
	 */
	async #closeOffer(nodes: UiNode[], inStep = false): Promise<string | undefined> {
		const closed = await closeOffer(this.#ui, nodes, this.#offers);
		if (closed && inStep) {
			this.#actionNotes.push(closed);
			this.#offersClosed.push(closed);
		}
		return closed;
	}

	/** Closes a dialog of the browser's own over the page (ui.ts `ownDialog`) with Back. Whether one was. */
	async #closeOwnDialog(nodes: UiNode[]): Promise<string | undefined> {
		const dialog = ownDialog(nodes, this.#pkg());
		if (!dialog) return undefined;
		const kept = await this.#keepScreen('own-dialog');
		await this.#e.keyevent(BACK);
		await this.#sleep(700);
		const what = `${this.info.browser}: its own dialog over the page closed with Back (${dialog.join(' | ')})`;
		console.log(`::warning title=Browser dialog::${what}${kept}`);
		return what;
	}

	async #measureBars(): Promise<{ top: number; bottom: number; left: number; right: number }> {
		const view = await this.#pageView();
		if (!view) throw Error(`No page view on screen to measure the bars around${await this.#keepScreen('no-page-view')}`);
		const { width, height } = await display(this.#e);
		return { top: view.top, bottom: height - view.bottom, left: view.left, right: width - view.right };
	}

	/** Whether the bars folded under a swipe over the page, `from` and `to` in parts of its height. */
	async #foldBars([from, to]: readonly [number, number] = SWIPED, ms = SWIPE_MS): Promise<boolean> {
		const { view, kept } = await this.#pageViewOrKept(true);
		if (!view) throw Error(`No page view on screen to swipe${await this.#keepScreen('no-page-view')}`);
		const { height: screen } = await display(this.#e);
		const before = view.top + (screen - view.bottom);
		const x = (view.left + view.right) / 2;
		const height = view.bottom - view.top;
		// Swiped where it last stood: whether the bars folded is the page's word on its own height then.
		const shown = async () => {
			const { innerHeight, visual } = await this.call('viewport', [], { again: true });
			return Math.max(innerHeight, visual.height);
		};
		const was = kept ? await shown() : 0;
		await this.#e.swipe(x, view.top + height * from, x, view.top + height * to, ms);
		await this.#sleep(900);
		if (kept) return (await shown()) > was + 4;
		const after = await this.#measureBars();
		return after.top + after.bottom < before - 4;
	}

	/** Moves the address bar or toolbar through the browser's own setting (browserUi.ts). */
	async #placeBars(where: 'top' | 'bottom' | 'compact'): Promise<void> {
		if (!this.#app) throw new Unsupported(`${this.info.browser}'s bar does not move`);
		await placeBars(this.#ui, this.#app, where);
		this.#placed = where;
		await this.#followRebuiltTab('its bar moved');
	}

	/**
	 * Chrome builds its tab again when the system's font size changes (Chrome 138 on Android 9,
	 * Repro28): the driver's handle for it goes, and for a moment no tab is listed at all. Every
	 * later call found "The browser's own tab is gone" (CI run 51320866412, the text size scenarios).
	 * Waited for, up to 15 s, the one tab there then is taken as the device's own; with more than one,
	 * which is the page's cannot be told, and the device is lost. Followed after a move of the bar
	 * too, in case: no rebuild was seen for one. `why` names what was changed, for the log.
	 */
	async #followRebuiltTab(why: string, rebuilds = false): Promise<void> {
		if (!(this.#page instanceof WebDriverChannel) || !this.#mainHandle) return;
		const before = this.#mainHandle;
		this.#mainHandle = undefined;
		try {
			const end = Date.now() + 15_000;
			// For a moment the browser may have no tab at all: a page it keeps for itself, alone in the list then, is not followed.
			const tabsListed = async () => this.#tabsOf(await this.#web((b) => b.getWindowHandles()), before);
			let listed = await tabsListed();
			let next = afterRebuild(before, listed, rebuilds);
			while (next === 'wait' && Date.now() < end) {
				await this.#sleep(500);
				listed = await tabsListed();
				next = afterRebuild(before, listed, rebuilds);
			}
			// Built again for certain, yet the old view stayed listed all along: said, and kept.
			if (next === 'wait' && listed.includes(before)) {
				console.warn(`${this.info.browser} was to build its view again as ${why}, and its old one stayed listed 15 s: the driver keeps it`);
				next = 'keep';
			}
			if (next === 'keep') {
				this.#mainHandle = before;
				return;
			}
			if (next === 'wait' || 'lost' in next)
				throw new DeviceDied(`${this.info.browser} built its tabs again as ${why}, and has ${next === 'wait' ? 0 : next.lost}: which is the page's is not known`);
			const tab = next.follow;
			this.#currentHandle = undefined;
			await this.#web((b) => b.switchToWindow(tab));
			await this.#adoptWindows();
			console.log(`${this.info.browser} built its tab again as ${why}: the driver follows the new one`);
		} finally {
			this.#mainHandle ??= before;
		}
	}

	/**
	 * The fallback for popups that prevention missed: declines any question over the page from the
	 * browser or the system, outside the page's own view, and names it once.
	 */
	async #answer(): Promise<string[]> {
		const answered: string[] = [];
		const pkgs = [this.#pkg(), 'android', 'com.android.permissioncontroller', 'com.google.android.permissioncontroller'];
		for (let round = 0; round < 5; round++) {
			const nodes = await this.#tree();
			// Chrome's offer to translate sits over the top of the page and is swiped away, as a person does.
			const translate = controls(nodes, /^translate (page|this page)|^tradurre|^traduci (la |questa )?pagina/i)[0];
			if (translate) {
				const at = middle(translate.bounds);
				await this.#e.swipe(at.x, at.y, at.x, Math.max(0, at.y - 400), 250);
				answered.push(`${this.info.browser}: offer to translate swiped away`);
				await this.#sleep(700);
				continue;
			}
			// The system's "isn't responding" dialog (waited on for the browser, the other app closed) or another app's "keeps stopping" (closed).
			const stuck = notResponding(nodes, [this.info.browser, this.#app?.label ?? '']);
			if (stuck) {
				const at = middle(stuck.node.bounds);
				await this.#e.tap(at.x, at.y);
				answered.push(`android: "${(stuck.node.text || stuck.node.desc).trim()}" to "${stuck.title}"`);
				await this.#sleep(1500);
				continue;
			}
			// An offer the browser made by itself, with no button that declines (Opera's night mode).
			const offer = await this.#closeOffer(nodes);
			if (offer) {
				answered.push(offer);
				continue;
			}
			// A dialog of the browser's own hiding the page (a link's long-press menu): once per round of answers.
			if (!answered.some((a) => a.includes('its own dialog'))) {
				const closed = await this.#closeOwnDialog(nodes);
				if (closed) {
					answered.push(closed);
					continue;
				}
			}
			const found = answerable(nodes, pkgs);
			if (!found) break;
			const at = middle(found.node.bounds);
			await this.#e.tap(at.x, at.y);
			answered.push(`${found.node.pkg || this.info.browser}: "${found.label}"${found.context ? ` to "${found.context}"` : ''}`);
			await this.#sleep(900);
		}
		return answered;
	}

	async #windows(): Promise<string[]> {
		const windows = await this.#mobile<WindowInfo[]>('listWindows', { skipScreenshots: true });
		return [...otherWindows(windows, this.#pkg()), ...sheets(await this.#tree(), this.#pkg())];
	}

	/**
	 * The text of one of the browser's own pages, shadow roots included; the tab goes back after.
	 * chrome://policy fills its table after loading, over WebUI messages: the text is read until two
	 * readings a second apart agree (as devices/desktop's readPage does), up to 20 s. One reading 1.5 s
	 * after an eager load found no policy on API 28's slower emulator while chrome://version, which
	 * loads whole, was read (CI run 50965071702).
	 */
	async #inspect(url: string): Promise<string> {
		if (!/^(chrome|about):/.test(url)) throw Error(`inspect reads the browser's own pages only, not ${url}`);
		const back = await this.#web((b) => b.getUrl());
		try {
			await this.#web((b) => b.url(url));
			const end = Date.now() + 20_000;
			let text = '';
			for (;;) {
				await this.#sleep(1000);
				const now = await this.#web((b) => b.execute(BROWSER_PAGE_TEXT) as Promise<string>);
				if ((now && now === text) || Date.now() > end) return now;
				text = now;
			}
		} finally {
			await this.#web((b) => b.url(back)).catch(() => {});
		}
	}

	// ----- Windows on tablets and foldables -------------------------------------------------------

	async #task(): Promise<{ id: number; mode: string }> {
		const pkg = this.#setup.target.browser === 'customtabs' ? TEST_APP.package : this.#pkg();
		const task = taskOf(await this.#e.sh(['dumpsys', 'activity', 'activities']), pkg);
		if (!task) throw Error(`No task of ${pkg}`);
		return task;
	}

	async #setWindow(mode: WindowMode): Promise<void> {
		if (!this.#setup.modes.includes(mode)) throw new Unsupported(`${mode} is not offered on ${this.info.system}`);
		const e = this.#e;
		if (mode === 'full') {
			if (this.#window === 'full') return;
			// Out of a split or a free window: the browser starts again full screen on its page.
			const url = (await this.call('url', [], { again: true }).catch(() => undefined)) as string | undefined;
			await this.reopen(url ?? this.#blank());
			this.#window = 'full';
			return;
		}
		let task = await this.#task();
		if (mode === 'split-half') {
			// The other half: the Settings app, which any image has.
			await e.sh(['am', 'start', '-W', '-a', 'android.settings.SETTINGS']);
			await e.sh(['dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'splitscreen', 'moveToSideStage', String(task.id), '1']);
		} else if (mode === 'freeform') {
			await e.sh(['am', 'start', '-W', '--windowingMode', '5', '-n', await this.#component()]);
			await this.#sleep(1000);
			task = await this.#task();
			const lost = /freeform/.test(task.mode) && !(await this.#windowDraws());
			if (lost) {
				const kept = await this.#keepScreen('free-window').catch(() => '');
				if (!losesFreeWindow(this.#setup.target)) throw Error(`The browser, moved open into a free window, drew nothing of its page there for ${DRAWS_WITHIN_MS / 1000} s${kept}`);
				const line = `known limit: ${this.info.browser}, moved open into a free window, drew nothing of its page there: started anew in one${kept}`;
				console.log(`::warning title=Free window::${this.info.browser} on ${this.info.system}: ${line}`);
				this.#actionNotes.push(line);
			}
			if (lost || !/freeform/.test(task.mode)) {
				// Android 11 makes no free window of a task that is open, in front or not: only a browser started
				// anew has one (Firefox on its tablet, run 52915526355; ActivityStarter.setTargetStackIfNeeded).
				this.#free = true;
				await this.reopen(this.#blank()).finally(() => (this.#free = false));
				// The start left a turned tablet upright.
				if ((await orientation(this.#hinge)) !== (this.#turned ? 'landscape' : 'portrait')) await this.#turn(this.#turned);
				task = await this.#task();
			}
			const { width, height } = await display(this.#e);
			await e.sh(['am', 'task', 'resize', String(task.id), ...[0.1 * width, 0.1 * height, 0.75 * width, 0.85 * height].map((n) => String(Math.round(n)))]);
		} else if (mode === 'desktop-windowing') {
			await e.sh(['dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'desktopmode', 'moveToDesktop', String(task.id)]);
		} else throw Error(`${mode} is not an Android window mode`);
		const wanted = mode === 'split-half' ? /multi-window|split/ : /freeform/;
		const end = Date.now() + 15_000;
		for (;;) {
			const now = await this.#task();
			if (wanted.test(now.mode)) break;
			if (Date.now() > end) throw Error(`The browser's window stayed ${now.mode}, not ${mode}`);
			await this.#sleep(500);
		}
		this.#window = mode;
		await this.#sleep(1200);
	}

	async #component(): Promise<string> {
		const pkg = this.#pkg();
		const resolved = (await this.#e.sh(['cmd', 'package', 'resolve-activity', '--brief', pkg]).catch(() => '')).trim().split('\n').pop() ?? '';
		return resolved.includes('/') ? resolved : this.#setup.target.browser === 'webview' ? TEST_APP.webview : `${pkg}/${this.#app!.activity}`;
	}
}

/** A setting of the system the page did not see in time, with what it saw last. */
const unseen = (what: string, seen: Appearance) => Error(`The page did not see the new ${what}: ${JSON.stringify(seen)}`);

/**
 * The text of one of the browser's own pages (`chrome://version`, `chrome://policy`), shadow roots
 * included. Those pages carry no page bundle, so this one fixed script reads them; it is sent to the
 * browser's own pages only (`#inspect` refuses any other address), never to the app's, which are
 * reached through `window.__ci` alone.
 */
export const BROWSER_PAGE_TEXT =
	'function t(n){var s="";if(n.shadowRoot)s+=t(n.shadowRoot);for(var c=n.firstChild;c;c=c.nextSibling){' +
	'if(c.nodeType===3)s+=c.nodeValue;else if(c.nodeType===1&&c.tagName!=="STYLE"&&c.tagName!=="SCRIPT")s+=t(c)+"\\n";}return s;}' +
	'return t(document.documentElement).replace(/\\n\\s*\\n+/g,"\\n");';
