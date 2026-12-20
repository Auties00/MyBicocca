// One Android browser (or in-app view) on one emulator, as the suite's Device.
//
// Per browser:
// - Chrome, Edge, Opera, the WebView test app, Custom Tabs hosted by Chrome or Edge: the page through
//   chromedriver in the UiAutomator2 session's web context; native presses predicted with
//   `mobile: viewportElementRect`.
// - Firefox and Samsung Internet (and Custom Tabs they host): the in-page probe, the browser started
//   through adb and navigated by the page's own `go`, as before the rewrite; presses predicted from
//   the page's own rectangle and the page view's place in the accessibility tree. With
//   MYBICOCCA_DRIVERS naming them, Firefox goes through geckodriver and Samsung Internet through
//   chromedriver instead.
// Every press is a native tap (adb input), proven by the marker pixels (devices/native.ts, searched
// in a worker thread). Every step checks the scenario's lease (lease.ts), so work of a scenario that
// timed out stops at its next step.
import type { ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { remote } from 'webdriverio';
import type { Screen } from '../../config/schema.ts';
import type { Rect, Viewport } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import type { Site } from '../../site/contract.ts';
import {
	DeviceDied,
	Unsupported,
	type CallOptions,
	type Device,
	type DeviceInfo,
	type Point,
	type Settings,
	type WindowMode
} from '../device.ts';
import type { Markers } from '../native.ts';
import type { Emulator } from './adb.ts';
import { APPS, FIREFOX_EXTRAS, TEST_APP, geckodriverFor, type AndroidTarget, type BrowserApp, type Driving } from './browsers.ts';
import { appiumCapabilities, geckoCapabilities, pickContext, socketFrom, type SessionPlan } from './capabilities.ts';
import { APPIUM, chromedriverDir, ensureAppium, startGeckodriver } from './drivers.ts';
import { AsyncLocalStorage } from 'node:async_hooks';
import { checkLease, guarded, lease, sameLease } from './lease.ts';
import { joinFilms, partOf } from './films.ts';
import { cropOff, drawingOff, findMarkersOff, markersGoneOff, stopMarkers } from './markers.ts';
import { Claims, classify, isDead, openedDocument, ProbeChannel, Timeout, WebDriverChannel, within, type PageChannel } from './page.ts';
import { HOME_TIME_ZONE, applyDeviceSettings, setTimeZone } from './provision.ts';
import { NAVBAR_OVERLAYS_FROM_API, expectedOverlays, overlays, screenCommands, threeButtonsOnPie, type Physical } from './screen.ts';
import {
	addressBar,
	answerable,
	area,
	barPosition,
	checkedState,
	controls,
	hingeAngle,
	middle,
	otherWindows,
	pageView,
	parseHierarchy,
	sheets,
	taskOf,
	type UiNode,
	type WindowInfo
} from './ui.ts';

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
const MOVE_END = 123;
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
export const ONE_WINDOW =
	'The WebView test app cannot open a second window: multiple windows are not enabled in its WebView, so window.open loads the address in the same view and the opener is gone';

/** What the device was started with: the matrix's target, one screen configuration, the site. */
export interface AndroidSetup {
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
}

/** Android has none of these: asking for them fails, rather than leaving the page as it was. */
export function unsupported(settings: Partial<Settings>): string[] {
	const asked: string[] = [];
	if (settings.forcedColors) asked.push('forced colours');
	if (settings.zoom !== undefined && settings.zoom !== 100) asked.push(`page zoom ${settings.zoom}%`);
	if (settings.pointer === 'fine') asked.push('a fine pointer (the screen is touch)');
	if (settings.fontSize !== undefined && settings.fontSize !== 16) asked.push(`a default font size of ${settings.fontSize}px (a desktop setting)`);
	if (settings.minimumFontSize !== undefined && settings.minimumFontSize !== 0)
		asked.push(`a minimum font size of ${settings.minimumFontSize}px (a desktop setting)`);
	return asked;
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
	readonly windowing: Device['windowing'];
	readonly film: NonNullable<Device['film']>;
	readonly opened: NonNullable<Device['opened']>;

	readonly #setup: AndroidSetup;
	/** The emulator, each of its commands checking the scenario's lease before and after. */
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	#socket?: string;
	#session?: WebdriverIO.Browser;
	#gecko?: { browser: WebdriverIO.Browser; process: ChildProcess };
	#page?: PageChannel;
	#webContext: string | null = null;
	#inWeb = false;
	/** Session commands, one at a time; each epoch (one session) has its own queue. */
	#queue: Promise<unknown> = Promise.resolve();
	#epoch = 0;
	/** The film being made: its file, and the parts recorded so far (one per browser start). */
	#film?: { file: string; parts: string[]; recording: boolean };
	#deaths = 0;
	/** What the device is set to now, so a reset only changes what a scenario changed. */
	#state: Settings;
	#turned: boolean;
	#posture?: 'closed' | 'half' | 'open';
	#placed?: 'top' | 'bottom' | 'compact';
	#window: WindowMode = 'full';
	/** WebDriver: the tab this device drives, the tab the driver is on now, the tabs there at start. */
	#mainHandle?: string;
	#currentHandle?: string;
	#startHandles = new Set<string>();
	/** Every tab known not to be a new one: those at start and those `opened` already returned. */
	#known = new Set<string>();
	/** The probe: the documents bound to this browser's devices (this one's, and its opened tabs'). */
	readonly #claims = new Claims();
	/** When the last action that may open a tab began (a press, a key, a navigation). */
	#actionAt = 0;
	/** Whether Firefox's automatic font sizing was checked to be on. */
	#automaticFonts = false;

	constructor(setup: AndroidSetup) {
		this.#setup = setup;
		this.#e = guarded(setup.emulator);
		this.#app =
			setup.target.browser === 'webview'
				? undefined
				: APPS[setup.target.browser === 'customtabs' ? (setup.target.host ?? 'chrome') : setup.target.browser];
		this.info = setup.info;
		this.#state = this.#defaults();
		this.#turned = setup.screen.turned;
		this.#posture = setup.screen.posture;
		this.#placed = setup.screen.bars;

		this.key = async (key: string) => {
			this.#actionAt = Date.now();
			const code = KEYCODES[key];
			if (code) await this.#e.keyevent(code);
			else if ([...key].length === 1) await this.#typeText(key);
			else throw Error(`No such key on Android: ${key}`);
		};
		this.orientation = {
			get: () => this.#orientation(),
			set: (to) => this.#turn(to === 'landscape')
		};
		this.posture = setup.target.family === 'foldable' ? { set: (to) => this.#fold(to) } : undefined;
		this.keyboard = { shown: () => this.#e.keyboardShown(), hide: () => this.#hideKeyboard() };
		// Samsung Internet and Edge move their bar in their settings; Chrome and Firefox too. Custom Tabs
		// and in-app views have their own bars, which do not move.
		const movable = ['chrome', 'firefox', 'samsung', 'edge'].includes(this.#app?.name ?? '') && setup.target.browser !== 'customtabs';
		this.bars = {
			measure: () => this.#measureBars(),
			fold: () => this.#foldBars(),
			...(movable && { place: (where: 'top' | 'bottom' | 'compact') => this.#placeBars(where) })
		};
		this.popups = { answer: () => this.#answer(), windows: () => this.#windows() };
		this.inspect = setup.driving === 'chromedriver' && this.#app ? (url: string) => this.#inspect(url) : undefined;
		this.windowing = setup.modes.length > 1 ? { modes: setup.modes, set: (mode) => this.#setWindow(mode) } : undefined;
		this.film = { start: (file) => this.#startFilm(file), stop: () => this.#stopFilm() };
		this.opened = () => this.#opened();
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
			desktopSite: false,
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
				return await within(limit, 'The driver', work());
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
		const gecko = this.#gecko;
		const session = this.#session;
		const epoch = this.#epoch;
		const want = tabs.getStore()?.handle ?? this.#mainHandle;
		return this.#exclusive(async () => {
			let browser: WebdriverIO.Browser;
			if (gecko) browser = gecko.browser;
			else {
				if (!session) throw new DeviceDied('The Appium session is gone');
				if (!this.#webContext) throw new DeviceDied('The browser has no page to drive');
				if (!this.#inWeb) {
					await session.switchAppiumContext(this.#webContext);
					// A switch that finishes after the session was replaced says nothing about the new one.
					if (epoch !== this.#epoch) throw new DeviceDied('The session this command was for has ended');
					this.#inWeb = true;
				}
				browser = session;
			}
			// The tab this call is for: switching brings it to the front, where native input reaches it.
			if (want && want !== this.#currentHandle) {
				await browser.switchToWindow(want);
				if (epoch === this.#epoch) this.#currentHandle = want;
			}
			return work(browser);
		}, limit);
	};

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
			driving: this.#setup.driving === 'geckodriver' ? 'probe' : this.#setup.driving,
			app: this.#setup.target.browser === 'webview' ? undefined : this.#app,
			socket: this.#socket,
			chromedriverDir: chromedriverDir()
		};
	}

	#pkg(): string {
		return this.#app?.package ?? TEST_APP.package;
	}

	/** The intent that shows an address: in the browser, the Custom Tab, or the WebView. */
	#intent(url: string, fresh: boolean): string[] {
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
		await this.#start(this.#blank());
		await this.#configure();
	}

	#blank() {
		return this.#setup.site.url('demo', '__ci/blank');
	}

	/** Orientation, posture and bar position as the screen configuration says. */
	async #configure() {
		const { screen } = this.#setup;
		if ((await this.#orientation()) !== (screen.turned ? 'landscape' : 'portrait')) await this.#turn(screen.turned);
		if (this.posture) await this.#fold(screen.posture ?? 'open');
		if (screen.bars && this.bars.place) await this.#placeBars(screen.bars);
		// Firefox's automatic font sizing and Samsung Internet's own text size, as the configuration's.
		if (this.#app?.name === 'firefox' || this.#app?.name === 'samsung') await this.#textSize(screen.text);
	}

	/** The browser's user agent, where a WebDriver session reaches the page. */
	async userAgent(): Promise<string | undefined> {
		if (!(this.#page instanceof WebDriverChannel)) return undefined;
		return (await this.#web((b) => b.execute('return navigator.userAgent'))) as string;
	}

	/** Starts the browser at an address and connects the page channel to it. */
	async #start(url: string): Promise<void> {
		const { driving, site } = this.#setup;
		if (driving === 'geckodriver') {
			// geckodriver starts Firefox itself, with the prefs in its config file.
			const driver = await startGeckodriver(geckodriverFor(this.info.browserVersion));
			try {
				const browser = await remote({
					hostname: '127.0.0.1',
					port: driver.port,
					path: '/',
					capabilities: geckoCapabilities({ serial: this.#setup.emulator.serial, package: this.#pkg() }) as WebdriverIO.Capabilities,
					connectionRetryCount: 0,
					connectionRetryTimeout: 300_000,
					logLevel: 'warn'
				});
				this.#gecko = { browser, process: driver.process };
			} catch (error) {
				driver.process.kill();
				throw new DeviceDied(`geckodriver could not start Firefox: ${(error as Error).message}`, { cause: error });
			}
			await this.#newSession();
			const channel = new WebDriverChannel(this.#web);
			this.#page = channel;
			await this.#web((b) => b.url(url));
			await channel.ready();
			await this.#adoptWindows();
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
			await site.probe.next(generation, 90_000).catch((error: Error) => {
				throw new DeviceDied(`${this.info.browser} opened no page that the probe could reach: ${error.message}`);
			});
			// This device's own document: the newest, which the start just loaded.
			if (!channel.resolve()) throw new DeviceDied(`${this.info.browser}'s page is not connected to the probe`);
			return;
		}
		await this.#e.sh(this.#intent(url, true), 120_000);
		if (this.#app && !this.#app.socket && !this.#socket) {
			// Opera: its DevTools socket is found while it runs.
			for (let i = 0; i < 40 && !this.#socket; i++) {
				this.#socket = socketFrom(await this.#e.expr('cat /proc/net/unix'), [this.#app.package]);
				if (!this.#socket) await this.#sleep(500);
			}
			if (!this.#socket) throw new DeviceDied(`${this.#app.label} opened no DevTools socket`);
		}
		await this.#newSession();
		const plan = this.#plan();
		const end = Date.now() + 90_000;
		for (;;) {
			const contexts = (await this.#native((s) => s.getAppiumContexts())).map((c) => (typeof c === 'string' ? c : c.id));
			this.#webContext = pickContext(contexts, plan);
			if (this.#webContext) break;
			if (Date.now() > end) throw new DeviceDied(`No web context for ${this.info.browser}: ${contexts.join(', ')}`);
			await this.#sleep(1000);
		}
		const channel = new WebDriverChannel(this.#web);
		this.#page = channel;
		if (this.#setup.target.browser === 'customtabs') await this.#focusTab(url);
		await this.#adoptWindows();
		await channel.ready();
	}

	/** The tab the driver is on is this device's own; every tab there now is not a new one. */
	async #adoptWindows() {
		const [handle, all] = await this.#web(async (b) => [await b.getWindowHandle(), await b.getWindowHandles()] as const);
		this.#mainHandle = this.#currentHandle = handle;
		this.#startHandles = new Set(all);
		this.#known = new Set(all);
	}

	/**
	 * The tab the last action opened, as a device of its own once its document is interactive: the
	 * tab that was not there before, found by comparing the tabs then and now. Its calls run in that
	 * tab (brought to the front, so native input reaches it) under the same lease.
	 * - WebDriver (chromedriver, geckodriver; Custom Tabs hosted by Chrome or Edge, whose new tab opens
	 *   in the host browser): window handles.
	 * - The probe: the document that connected after the action and that no device holds; the new
	 *   device is bound to it, and this one keeps its own, so both stay drivable while the tab is open
	 *   and after it closes.
	 * - The WebView test app: it cannot open a second window (ONE_WINDOW).
	 */
	async #opened(): Promise<Device> {
		if (this.#setup.target.browser === 'webview') throw Error(ONE_WINDOW);
		const page = this.#channel();
		const end = Date.now() + 30_000;
		if (page instanceof WebDriverChannel) {
			let fresh: string[];
			for (;;) {
				const all = await this.#web((b) => b.getWindowHandles());
				fresh = all.filter((h) => !this.#known.has(h));
				if (fresh.length) break;
				if (Date.now() > end) throw Error(`No new tab opened in ${this.info.browser} (${all.length} tabs, none new)`);
				await this.#sleep(300);
			}
			if (fresh.length > 1) throw Error(`${fresh.length} new tabs opened in ${this.info.browser}, not one`);
			const handle = fresh[0];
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

	/** Closes the tabs the scenario opened (between scenarios), back on this device's own. */
	async #closeOpened() {
		const page = this.#page;
		if (page instanceof WebDriverChannel && this.#mainHandle) {
			const main = this.#mainHandle;
			const extra = (await this.#web((b) => b.getWindowHandles())).filter((h) => !this.#startHandles.has(h));
			for (const handle of extra)
				await tabs.run({ handle }, () => this.#web((b) => b.closeWindow())).catch((error) => {
					if (isDead(error)) throw error;
				});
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
			this.#claims.keepOnly(page.doc);
	}
	}

	/** A new UiAutomator2 session, for a new epoch: commands queued for the old one never run. */
	async #newSession(): Promise<void> {
		if (this.#session) return;
		const session = await remote({
			hostname: APPIUM.host,
			port: APPIUM.port,
			path: '/',
			capabilities: appiumCapabilities(this.#plan()) as WebdriverIO.Capabilities,
			connectionRetryCount: 0,
			connectionRetryTimeout: 300_000,
			logLevel: 'warn'
		}).catch((error: Error) => {
			throw new DeviceDied(`The UiAutomator2 session did not start: ${error.message}`, { cause: error });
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
		const gecko = this.#gecko;
		const session = this.#session;
		this.#gecko = undefined;
		this.#session = undefined;
		this.#webContext = null;
		this.#inWeb = false;
		this.#mainHandle = this.#currentHandle = undefined;
		this.#page = undefined;
		if (gecko) {
			await within(30_000, 'Ending geckodriver', gecko.browser.deleteSession()).catch(() => {});
			gecko.process.kill('SIGKILL');
		}
		if (session) await within(30_000, 'Ending the Appium session', session.deleteSession()).catch(() => {});
	}

	/** The page channel of the tab the call is for: an opened tab's, or this device's own. */
	#channel(): PageChannel {
		const tab = tabs.getStore()?.channel;
		if (tab) return tab;
		if (!this.#page) throw new DeviceDied('The browser is not running');
		return this.#page;
	}

	// ----- Pages ----------------------------------------------------------------------------------

	async open(url: string): Promise<void> {
		this.#actionAt = Date.now();
		const page = this.#channel();
		if (page instanceof WebDriverChannel) {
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
		await this.#e.keyevent(BACK);
		await page.next(before, 30_000);
		checkLease('Going back');
	}

	async forward(): Promise<void> {
		const page = this.#channel();
		if (page instanceof WebDriverChannel) {
			await this.#web((b) => b.forward());
			await page.ready();
			return;
		}
		const before = await page.document();
		await this.#menu('(?i)^(forward|avanti)$');
		await page.next(before, 30_000);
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
		await this.#menu('(?i)^(reload|refresh|ricarica|aggiorna)$');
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
		if (page instanceof WebDriverChannel && !this.#gecko) {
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
				const message = (error as Error).message.split('\n')[0];
				if (/unknown (command|method)|not (yet )?implemented|unsupported|not a known command/i.test(message))
					throw Error(`${what}: mobile: viewportElementRect is missing from this Appium driver (${message}): install uiautomator2 10.8 or later`);
				throw Error(`${what}: mobile: viewportElementRect failed (${message}): the control is outside the page's view`, { cause: error });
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

	/** Seeks the control, paints its markers, finds them, erases them: where to press. */
	async #prove(what: { css: string; text?: string }, retried = false): Promise<Point> {
		const name = describe(what);
		const sought = await this.call('seek', [what]);
		if (sought !== 'found') throw Error(`${name}: ${sought}`);
		const before = await this.call('target', []);
		if (!before) throw Error(`${name}: nothing is marked`);
		const near = await this.#predict(name, before.rect, before.viewport);
		let markers: Markers = { missing: true, screen: { width: 0, height: 0 } };
		await this.call('paint', []);
		try {
			// An emulator's screenshot can lag the renderer by frames, longer after a turn.
			for (let attempt = 0; attempt < 6; attempt++) {
				markers = await findMarkersOff(await this.#e.screenshot(), near);
				checkLease('Looking for the markers');
				if ('found' in markers || 'ambiguous' in markers) break;
				await this.#sleep(300);
			}
		} finally {
			await this.call('erase', []).catch((error) => {
				if (isDead(error)) throw error;
			});
		}
		if (!('found' in markers)) {
			// Under the keyboard, a person puts the keyboard away and looks again.
			if (!retried && (await this.#e.keyboardShown())) {
				await this.#hideKeyboard();
				return this.#prove(what, true);
			}
			throw Error(`${name}: ${explain(markers)}`);
		}
		const found = markers.found;
		// Gone where the set was, with a margin: a copy of the control elsewhere says nothing.
		const where = { at: found, radius: near.radius + 48 };
		for (let attempt = 0; ; attempt++) {
			if (await markersGoneOff(await this.#e.screenshot(), where)) break;
			if (attempt === 5) throw Error(`${name}: the markers stayed on screen after they were erased`);
			await this.#sleep(200);
		}
		const after = await this.call('target', []);
		if (!after || Math.abs(after.rect.x - before.rect.x) > 1 || Math.abs(after.rect.y - before.rect.y) > 1)
			throw Error(`${name}: the control moved before the press`);
		return found;
	}

	locate(what: { css: string; text?: string }): Promise<Point> {
		return this.#prove(what);
	}

	async press(what: { css: string; text?: string }): Promise<void> {
		const at = await this.#prove(what);
		this.#actionAt = Date.now();
		await this.#e.tap(at.x, at.y);
	}

	/**
	 * Types text: printable ASCII a key at a time through `input text`; anything else (accents,
	 * Italian names) through the clipboard and a paste, which `input text` cannot carry.
	 */
	async #typeText(text: string) {
		for (const run of text.match(/[\x20-\x7e]+|[^\x20-\x7e]+/g) ?? []) {
			if (/^[\x20-\x7e]+$/.test(run)) await this.#e.type(run);
			else {
				await this.#mobile('setClipboard', { content: Buffer.from(run).toString('base64'), contentType: 'plaintext' });
				await this.#e.keyevent(PASTE);
				await this.#sleep(200);
			}
		}
	}

	async fill(what: { css: string }, text: string): Promise<void> {
		await this.press(what);
		const end = Date.now() + 20_000;
		while (!(await this.#e.keyboardShown())) {
			if (Date.now() > end) throw Error(`${describe(what)}: no keyboard came up for the field`);
			await this.#sleep(250);
		}
		// The keyboard's own animation, after which letters reach the field.
		await this.#sleep(400);
		// A slow emulator now and then loses a letter: the field is read back, as a person looks at it.
		for (let attempt = 1; ; attempt++) {
			await this.#typeText(text);
			await this.#sleep(500);
			const value = await this.call('written', [what.css], { again: true });
			if (value === text) return;
			if (value === null) throw Error(`${describe(what)}: the field is gone after typing`);
			if (attempt === 2) throw Error(`${describe(what)}: typed "${text}", the field holds "${value}"`);
			console.warn(`${describe(what)}: typed "${text}", the field holds "${value}"; typing it again`);
			await this.#e.keyevent(MOVE_END);
			for (let i = 0; i < [...value].length; i++) await this.#e.keyevent(DEL);
		}
	}

	async swipe(from: Point, to: Point, ms = 300): Promise<void> {
		this.#actionAt = Date.now();
		await this.#e.swipe(from.x, from.y, to.x, to.y, ms);
	}

	async screenshot(of: 'viewport' | 'screen'): Promise<Buffer> {
		if (of === 'screen') return this.#e.screenshot();
		const page = this.#channel();
		if (page instanceof WebDriverChannel) return Buffer.from(await this.#web((b) => b.takeScreenshot()), 'base64');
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
		if (settings.colorScheme && settings.colorScheme !== s.colorScheme) {
			await e.sh(['cmd', 'uimode', 'night', settings.colorScheme === 'dark' ? 'yes' : 'no']);
			s.colorScheme = settings.colorScheme;
			await this.#reaches('prefers-color-scheme', (a) => a.dark === (settings.colorScheme === 'dark'));
		}
		if (settings.reducedMotion !== undefined && settings.reducedMotion !== s.reducedMotion) {
			// Android's "remove animations": browsers report prefers-reduced-motion from it.
			await e.setting('global', 'animator_duration_scale', settings.reducedMotion ? 0 : 1);
			s.reducedMotion = settings.reducedMotion;
			await this.#reaches('prefers-reduced-motion', (a) => a.reducedMotion === settings.reducedMotion);
		}
		if (settings.timeZone && settings.timeZone !== s.timeZone) {
			await setTimeZone(e, settings.timeZone);
			s.timeZone = settings.timeZone;
		}
		if (settings.textScale !== undefined && settings.textScale !== s.textScale) {
			await this.#textSize(settings.textScale);
			s.textScale = settings.textScale;
		}
		if (settings.desktopSite !== undefined && settings.desktopSite !== s.desktopSite) {
			await this.#desktopSite(settings.desktopSite);
			s.desktopSite = settings.desktopSite;
		}
	};

	/**
	 * Text size, as each browser takes it:
	 * - Chrome, Edge, Opera and the WebView scale text by the system font size (their own text
	 *   scaling follows it unless changed in their settings, which provisioning never does): the
	 *   system's `font_scale` is their text size.
	 * - Firefox follows it while "Automatic font sizing" is on (its default), checked once in its
	 *   accessibility settings and turned on if off.
	 * - Samsung Internet has a text size of its own (Settings › Accessibility › Text size), set to the
	 *   same percentage and read back from its label.
	 */
	async #textSize(scale: number): Promise<void> {
		await this.#e.setting('system', 'font_scale', scale);
		await this.#sleep(1000);
		const app = this.#app?.name;
		if (app === 'firefox' && !this.#automaticFonts) {
			await this.#menu('(?i)^(settings|impostazioni)$');
			await this.#step('(?i)^(accessibility|accessibilità)$', 'in its settings');
			const nodes = await this.#tree();
			const item = controls(nodes, /^(automatic font sizing|ridimensionamento automatico dei caratteri)$/i)[0];
			const on = item && checkedState(nodes, item);
			if (!item || on === null) throw Error("Firefox's accessibility settings do not say whether automatic font sizing is on");
			if (!on) await this.#e.tap(middle(item.bounds).x, middle(item.bounds).y);
			for (let i = 0; i < 2; i++) await this.#e.keyevent(BACK);
			this.#automaticFonts = true;
		}
		if (app === 'samsung' && this.#setup.target.browser !== 'customtabs') await this.#samsungTextSize(Math.round(scale * 100));
	}

	/** Samsung Internet's own text size slider, moved a step at a time until its label says `percent`%. */
	async #samsungTextSize(percent: number): Promise<void> {
		await this.#menu('(?i)^(settings|impostazioni)$');
		await this.#step('(?i)^(accessibility|accessibilità)$', 'in its settings');
		const label = async () => {
			const nodes = await this.#tree();
			const shown = nodes.find((n) => !n.inPage && /^\d+\s?%$/.test(n.text.trim()));
			const bar = nodes.find((n) => !n.inPage && /SeekBar/.test(n.cls));
			return { value: shown ? Number.parseInt(shown.text, 10) : NaN, bar };
		};
		let now = await label();
		if (!now.bar || Number.isNaN(now.value)) throw Error("Samsung Internet's accessibility settings show no text size slider");
		// The slider takes the arrow keys once it has the focus: a tap at its thumb's end gives it.
		const end = now.bar.bounds;
		await this.#e.tap(now.value >= percent ? end.left + 8 : end.right - 8, middle(end).y);
		for (let i = 0; i < 60; i++) {
			now = await label();
			if (now.value === percent) break;
			await this.#e.keyevent(now.value < percent ? 22 : 21);
			await this.#sleep(150);
		}
		for (let i = 0; i < 2; i++) await this.#e.keyevent(BACK);
		if (now.value !== percent) throw Error(`Samsung Internet's text size stayed at ${now.value}%, not ${percent}%`);
	}

	/** Waits until the page sees a system setting (the browser passes it on a moment later). */
	async #reaches(what: string, test: (appearance: Awaited<ReturnType<PageApi['appearance']>>) => boolean) {
		const end = Date.now() + 10_000;
		for (;;) {
			const seen = await this.call('appearance', [], { again: true, timeout: 10_000 });
			if (test(seen)) return;
			if (Date.now() > end) throw Error(`The page did not see the new ${what}: ${JSON.stringify(seen)}`);
			await this.#sleep(500);
		}
	}

	async reset(): Promise<void> {
		// The logs of a failure then hold only this scenario.
		await this.#e.clearLogs();
		if (await this.#e.keyboardShown()) await this.#hideKeyboard();
		if (this.#window !== 'full') await this.#setWindow('full');
		await this.#closeOpened();
		// The blank page first: it carries the page bundle, which the settings are checked through.
		await this.open(this.#blank());
		await this.apply(this.#defaults());
		if (this.#turned !== this.#setup.screen.turned) await this.#turn(this.#setup.screen.turned);
		if (this.posture && this.#posture !== (this.#setup.screen.posture ?? 'open')) await this.#fold(this.#setup.screen.posture ?? 'open');
		if (this.bars.place && this.#setup.screen.bars && this.#placed !== this.#setup.screen.bars) await this.#placeBars(this.#setup.screen.bars);
	}

	lease(): Device & { abandon(): void } {
		return lease(this);
	}

	/** Whether the browser still answers. After a failure (which is when the suite asks) the logs are kept. */
	async alive(): Promise<boolean> {
		const living = !!this.#page && (await this.#setup.emulator.alive()) && (await this.#page.alive().catch(() => false));
		const crashes = await this.#setup.emulator.crashes(400);
		if (!living || /\S/.test(crashes.replace(/^-+ beginning of \w+\s*$/gm, ''))) await this.#saveLogs(living ? 'failure' : 'died');
		return living;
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
		await this.#pauseFilm().catch((e: Error) => console.warn(`The film's part could not be kept: ${e.message}`));
		await this.#teardown();
		// The Appium server may have gone with the browser: start one again if none answers.
		this.#setup.appium = (await ensureAppium()) ?? this.#setup.appium;
		const e = this.#setup.emulator;
		let rebooted = false;
		if ((await e.alive()) && (await e.pidof('com.android.systemui')) !== '') {
			try {
				await e.sh(['am', 'force-stop', this.#pkg()]);
				await this.#start(this.#blank());
				if (!(await this.#drawing())) throw Error('the screen stays black');
			} catch (error) {
				console.warn(`The browser did not restart (${(error as Error).message}): rebooting the emulator`);
				await this.#teardown();
				rebooted = true;
			}
		} else rebooted = true;
		if (rebooted) {
			await e.reboot();
			await prepare(this.#setup);
			this.#turned = false;
			this.#posture = undefined;
			this.#placed = undefined;
			this.#window = 'full';
			this.#state = this.#defaults();
			await this.#start(this.#blank());
			await this.#configure();
		}
		await this.#resumeFilm();
	}

	async reopen(url: string): Promise<void> {
		await this.#pauseFilm();
		await this.#teardown();
		await this.#e.sh(['am', 'force-stop', this.#pkg()]);
		if (this.#setup.target.browser === 'customtabs') await this.#e.sh(['am', 'force-stop', TEST_APP.package]);
		await this.#start(url);
		await this.#resumeFilm();
	}

	async close(): Promise<void> {
		if (this.#film) await this.#stopFilm().catch(() => {});
		await this.#teardown();
		await this.#setup.emulator.sh(['am', 'force-stop', this.#pkg()]).catch(() => {});
		this.#setup.appium?.kill();
		await stopMarkers();
	}

	/** Whether the screen shows anything: after a crash the emulator's graphics can stay black. */
	async #drawing(): Promise<boolean> {
		return drawingOff(await this.#e.screenshot());
	}

	// ----- Orientation, posture, keyboard ---------------------------------------------------------

	async #display(): Promise<{ width: number; height: number }> {
		const png = await this.#e.screenshot();
		return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
	}

	/** From the screen's rotation (appium-adb), turned from the display's natural orientation. */
	async #orientation(): Promise<'portrait' | 'landscape'> {
		return orientationOf(await this.#e.rotation(), this.#setup.physical);
	}

	/** Turns the screen; checked on the screenshot, and asked again once if the emulator let it go by. */
	async #turn(landscape: boolean): Promise<void> {
		const natural = this.#setup.physical.width > this.#setup.physical.height;
		const rotation = landscape === natural ? '0' : '1';
		for (let attempt = 1; ; attempt++) {
			await this.#e.setting('system', 'accelerometer_rotation', 0);
			await this.#e.setting('system', 'user_rotation', rotation);
			if (attempt > 1) await this.#e.sh(['wm', 'user-rotation', 'lock', rotation]).catch(() => {});
			const end = Date.now() + (attempt === 1 ? 15_000 : 30_000);
			while (Date.now() < end) {
				// The rotation says the system turned; the screenshot, that the screen shows it.
				const want = landscape ? 'landscape' : 'portrait';
				const shown = await this.#display();
				if ((await this.#orientation()) === want && (shown.width > shown.height ? 'landscape' : 'portrait') === want) {
					this.#turned = landscape;
					// The page answers the turn over several frames.
					await this.#sleep(1200);
					return;
				}
				await this.#sleep(500);
			}
			if (attempt === 2) throw Error(`The screen did not turn to ${landscape ? 'landscape' : 'portrait'}`);
		}
	}

	/**
	 * The hinge, through the emulator console: folded, half open (90°) or open (180°). Checked with
	 * `cmd device_state` from API 31; on API 30, which has none, with the hinge sensor read back and the
	 * display's size (the outer screen is the smaller). A posture that cannot be checked fails.
	 */
	async #fold(to: 'closed' | 'half' | 'open'): Promise<void> {
		const e = this.#e;
		if (to === 'closed') await e.emu('fold');
		else {
			await e.emu('unfold');
			await e.emu('sensor', 'set', 'hinge-angle0', to === 'half' ? '90' : '180');
		}
		const api = await e.api();
		const end = Date.now() + 15_000;
		for (;;) {
			const seen = api >= 31 ? await this.#deviceState(to) : await this.#hingeState(to);
			if (seen === true) break;
			if (Date.now() > end) throw Error(`The hinge did not reach ${to}: ${seen}`);
			await this.#sleep(500);
		}
		this.#posture = to;
		await this.#sleep(1200);
	}

	async #deviceState(to: 'closed' | 'half' | 'open'): Promise<true | string> {
		const state = (await this.#e.sh(['cmd', 'device_state', 'state'])).trim();
		const wanted = { closed: /CLOSED|FOLDED/i, half: /HALF/i, open: /\bOPEN(ED)?\b/i }[to];
		return wanted.test(state) && !(to === 'open' && /HALF/i.test(state)) ? true : state;
	}

	async #hingeState(to: 'closed' | 'half' | 'open'): Promise<true | string> {
		const { width, height } = await this.#display();
		const open = width * height >= 0.75 * this.#setup.physical.width * this.#setup.physical.height;
		if (to === 'closed') return open ? `the display is still ${width}×${height}` : true;
		const angle = hingeAngle(await this.#e.emu('sensor', 'get', 'hinge-angle0'));
		const wanted = to === 'half' ? 90 : 180;
		return open && Math.abs(angle - wanted) <= 5 ? true : `hinge at ${angle}°, display ${width}×${height}`;
	}

	async #hideKeyboard(): Promise<void> {
		if (!(await this.#e.keyboardShown())) return;
		await this.#e.keyevent(BACK);
		const end = Date.now() + 10_000;
		while (await this.#e.keyboardShown()) {
			if (Date.now() > end) throw Error('The keyboard stayed up');
			await this.#sleep(250);
		}
		await this.#sleep(400);
	}

	// ----- The browser's own windows and bars -----------------------------------------------------

	async #tree(): Promise<UiNode[]> {
		return parseHierarchy(await this.#native((s) => s.getPageSource()));
	}

	async #measureBars(): Promise<{ top: number; bottom: number }> {
		const view = pageView(await this.#tree(), this.#pkg());
		if (!view) throw Error('No page view on screen to measure the bars around');
		const { height } = await this.#display();
		return { top: view.top, bottom: height - view.bottom };
	}

	async #foldBars(): Promise<boolean> {
		const view = pageView(await this.#tree(), this.#pkg());
		if (!view) throw Error('No page view on screen to swipe');
		const { height: screen } = await this.#display();
		const before = view.top + (screen - view.bottom);
		const x = (view.left + view.right) / 2;
		const height = view.bottom - view.top;
		await this.#e.swipe(x, view.top + height * 0.7, x, view.top + height * 0.35, 450);
		await this.#sleep(900);
		const after = await this.#measureBars();
		return after.top + after.bottom < before - 4;
	}

	/**
	 * Taps the browser's control whose text (or description) matches a Java regular expression,
	 * scrolling a list to it when it is further down (settings screens): UiAutomator's own search.
	 */
	async #tapText(pattern: string): Promise<boolean> {
		const java = pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
		const selectors = [
			`new UiSelector().textMatches("${java}")`,
			`new UiSelector().descriptionMatches("${java}")`,
			`new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().textMatches("${java}"))`
		];
		for (const selector of selectors) {
			const clicked = await this.#native(async (s) => {
				const found = await s.findElements('-android uiautomator', selector);
				if (!found.length) return false;
				await s.elementClick(Object.values(found[0])[0]);
				return true;
			}).catch((error) => {
				if (isDead(error)) throw error;
				return false;
			});
			if (clicked) {
				await this.#sleep(700);
				return true;
			}
		}
		return false;
	}

	/** Taps a step of a settings path, or fails naming it: a setting never silently stays as it was. */
	async #step(pattern: string, where: string) {
		if (!(await this.#tapText(pattern))) throw Error(`${this.info.browser} shows no ${pattern} ${where}`);
	}

	/** Opens the browser's menu. */
	async #openMenu(): Promise<void> {
		const opened =
			(await this.#tapText('(?i)^(more options|menu|main menu|customize and control .*|tools|altre opzioni)$')) ||
			(await this.#tapId(/:id\/(menu_button|mozac_browser_toolbar_menu|menu|more\w*)$/));
		if (!opened) throw Error(`${this.info.browser} shows no menu button`);
	}

	/** Opens the browser's menu and picks an item. */
	async #menu(item: string): Promise<void> {
		await this.#openMenu();
		if (!(await this.#tapText(item))) {
			await this.#e.keyevent(BACK);
			throw Error(`${this.info.browser}'s menu has no item ${item}`);
		}
	}

	async #tapId(id: RegExp): Promise<boolean> {
		const found = (await this.#tree()).find((n) => !n.inPage && id.test(n.id) && area(n.bounds) > 0);
		if (!found) return false;
		const at = middle(found.bounds);
		await this.#e.tap(at.x, at.y);
		await this.#sleep(700);
		return true;
	}

	/** Asks for the desktop or mobile site from the menu, after reading whether it is on already. */
	async #desktopSite(on: boolean): Promise<void> {
		const page = this.#channel();
		const label = /^(desktop site|desktop version|view desktop site|request desktop site|sito desktop)$/i;
		await this.#openMenu();
		const nodes = await this.#tree();
		const item = controls(nodes, label)[0];
		if (!item) {
			await this.#e.keyevent(BACK);
			throw Error(`${this.info.browser}'s menu has no desktop site item`);
		}
		const state = checkedState(nodes, item);
		if (state === null) {
			await this.#e.keyevent(BACK);
			throw Error(`${this.info.browser}'s menu does not say whether the desktop site is on`);
		}
		if (state === on) {
			await this.#e.keyevent(BACK);
			return;
		}
		const before = await page.document();
		const at = middle(item.bounds);
		await this.#e.tap(at.x, at.y);
		await page.next(before, 30_000).catch(() => {
			throw Error(`Asking for the ${on ? 'desktop' : 'mobile'} site did not load the page again`);
		});
	}

	/** Where the browser's address bar or toolbar is now. */
	async #barAt(): Promise<'top' | 'bottom' | undefined> {
		const bar = addressBar(await this.#tree(), this.#pkg());
		if (!bar) return undefined;
		return barPosition(bar.bounds, (await this.#display()).height);
	}

	/**
	 * Moves the address bar or toolbar, through each browser's own setting, and checks where it ends
	 * up: Chrome through its address bar's long-press menu (Chrome 135 on) or Settings › Address bar;
	 * Firefox through Settings › Customize; Samsung Internet through Settings › Layout and menus;
	 * Edge through its settings. A position that is not reached fails.
	 */
	async #placeBars(where: 'top' | 'bottom' | 'compact'): Promise<void> {
		if (where === 'compact') throw new Unsupported(`${this.info.browser} has no compact bar`);
		const app = this.#app!;
		if ((await this.#barAt()) === where) {
			this.#placed = where;
			return;
		}
		const option = where === 'bottom' ? '(?i)^(bottom|show at bottom|at the bottom|in basso|bottom of screen)$' : '(?i)^(top|show at top|at the top|in alto|top of screen)$';
		const settings = '(?i)^(settings|impostazioni)$';
		const back = async (n: number) => {
			for (let i = 0; i < n; i++) await this.#e.keyevent(BACK);
		};
		if (app.name === 'chrome') {
			const bar = addressBar(await this.#tree(), app.package);
			if (bar) {
				await this.#mobile('longClickGesture', { ...middle(bar.bounds), duration: 1000 });
				await this.#sleep(700);
				if (!(await this.#tapText(`(?i)^move (the )?(address|search) bar to (the )?${where}$`))) await back(1);
			}
			if ((await this.#barAt()) !== where) {
				await this.#menu(settings);
				await this.#step('(?i)^(address bar|barra degli indirizzi)$', 'in its settings');
				await this.#step(option, 'for the address bar');
				await back(2);
			}
		} else if (app.name === 'firefox') {
			await this.#menu(settings);
			await this.#step('(?i)^(customize|personalizza)$', 'in its settings');
			await this.#step(option, 'for the toolbar');
			await back(2);
		} else if (app.name === 'samsung') {
			await this.#menu(settings);
			await this.#step('(?i)^(layout and menus|layout e menu)$', 'in its settings');
			await this.#step('(?i)^(address bar( position)?|toolbar( position)?|posizione barra degli indirizzi)$', 'in Layout and menus');
			await this.#step(option, 'for the address bar');
			await back(3);
		} else if (app.name === 'edge') {
			await this.#menu(settings);
			await this.#tapText('(?i)^(appearance|aspetto|general|generale)$');
			await this.#step('(?i)^(address bar( position)?|toolbar( position)?|address bar location|posizione barra degli indirizzi)$', 'in its settings');
			await this.#step(option, 'for the address bar');
			await back(3);
		} else throw new Unsupported(`${app.label}'s bar does not move`);
		await this.#sleep(1000);
		const now = await this.#barAt();
		if (now !== where) throw Error(`${this.info.browser}'s bar is at the ${now ?? 'unknown place'}, not the ${where}`);
		this.#placed = where;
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
			const translate = controls(nodes, /^translate (page|this page)|^tradurre/i)[0];
			if (translate) {
				const at = middle(translate.bounds);
				await this.#e.swipe(at.x, at.y, at.x, Math.max(0, at.y - 400), 250);
				answered.push(`${this.info.browser}: offer to translate swiped away`);
				await this.#sleep(700);
				continue;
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

	/** The text of one of the browser's own pages, shadow roots included; the tab goes back after. */
	async #inspect(url: string): Promise<string> {
		if (!/^(chrome|edge|internet|about):/.test(url)) throw Error(`inspect reads the browser's own pages only, not ${url}`);
		const back = await this.#web((b) => b.getUrl());
		try {
			await this.#web((b) => b.url(url));
			await this.#sleep(1500);
			return await this.#web((b) => b.execute(BROWSER_PAGE_TEXT) as Promise<string>);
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
		const task = await this.#task();
		if (mode === 'split-half') {
			// The other half: the Settings app, which any image has.
			await e.sh(['am', 'start', '-W', '-a', 'android.settings.SETTINGS']);
			await e.sh(['dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'splitscreen', 'moveToSideStage', String(task.id), '1']);
		} else if (mode === 'freeform') {
			await e.sh(['am', 'start', '-W', '--windowingMode', '5', '-n', await this.#component()]);
			const { width, height } = await this.#display();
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

	// ----- Films ----------------------------------------------------------------------------------

	/**
	 * Starts a film. Appium's recorder joins its 3-minute screenrecord pieces with ffmpeg, up to its
	 * 30-minute limit; a browser restart in the middle starts a new part, joined into the one file
	 * when the film stops, so the report links one film per scenario.
	 */
	async #startFilm(file: string): Promise<void> {
		if (this.#film) await this.#stopFilm();
		this.#film = { file, parts: [], recording: false };
		await this.#resumeFilm();
	}

	async #resumeFilm(): Promise<void> {
		const film = this.#film;
		if (!film || film.recording) return;
		const session = this.#session;
		await this.#exclusive(async () => {
			if (!session) throw new DeviceDied('The Appium session is gone');
			await session.startRecordingScreen({ timeLimit: '1800', bitRate: '4000000', forceRestart: true });
		});
		film.recording = true;
	}

	/** Ends the part being recorded and keeps it. */
	async #pauseFilm(): Promise<void> {
		const film = this.#film;
		if (!film?.recording) return;
		film.recording = false;
		const session = this.#session;
		const video = await this.#exclusive(async () => {
			if (!session) throw new DeviceDied('The Appium session is gone');
			return session.stopRecordingScreen();
		});
		if (!video) return;
		const part = partOf(film.file, film.parts.length + 1);
		await writeFile(part, Buffer.from(video, 'base64'));
		film.parts.push(part);
	}

	async #stopFilm(): Promise<void> {
		const film = this.#film;
		if (!film) return;
		try {
			await this.#pauseFilm();
		} finally {
			this.#film = undefined;
			await joinFilms(film.parts, film.file);
		}
	}
}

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

/** Portrait or landscape, from quarter turns away from the display's natural orientation. */
export function orientationOf(rotation: number, natural: Physical): 'portrait' | 'landscape' {
	const naturallyWide = natural.width > natural.height;
	return (rotation % 2 === 1) !== naturallyWide ? 'landscape' : 'portrait';
}

/** Applies what the emulator itself holds for a screen configuration (again after a reboot). */
export async function prepare(setup: Pick<AndroidSetup, 'emulator' | 'screen' | 'site' | 'target' | 'physical'>): Promise<void> {
	const e = setup.emulator;
	await e.ready();
	await applyDeviceSettings(e, setup.target);
	await e.reverse([setup.site.prod, setup.site.demo]);
	const api = await e.api();
	const commands = screenCommands(setup.screen, setup.physical, overlays(await e.sh(['cmd', 'overlay', 'list'])), api);
	await e.retry('Applying the screen configuration', async () => {
		for (const command of commands) await e.sh(command);
	});
	await e.setting('global', 'animator_duration_scale', 1);
	// A navigation mode or cutout change restarts SystemUI: a browser started meanwhile stays black.
	await e.ready();
	const enabled = overlays(await e.sh(['cmd', 'overlay', 'list'])).enabled;
	const missing = expectedOverlays(setup.screen, api).filter((o) => !enabled.includes(o));
	if (missing.length) throw Error(`The screen configuration did not take: ${missing.join(', ')} not enabled`);
	if (setup.screen.navigation === 'threebutton' && api < NAVBAR_OVERLAYS_FROM_API) {
		const mode = await e.getSetting('secure', 'navigation_mode');
		const swipe = await e.getSetting('secure', 'swipe_up_to_switch_apps_enabled');
		if (!threeButtonsOnPie(mode, swipe)) throw Error(`Android ${api} does not show three buttons (navigation_mode ${mode}, swipe up ${swipe})`);
	}
}

function describe(what: { css: string; text?: string }) {
	return what.text ? `${what.css} "${what.text}"` : what.css;
}

function explain(markers: Markers): string {
	if ('missing' in markers)
		return `no marker on the ${markers.screen.width}×${markers.screen.height} screen: something hides the control (the keyboard, a bar, another window)`;
	if ('covered' in markers) return `partly covered: ${markers.seen} of the 3 marker colours seen, not a whole set in one column`;
	if ('ambiguous' in markers) return `ambiguous: ${markers.count} copies of the control on screen`;
	return 'found';
}
