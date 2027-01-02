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
//
// This file makes the device's parts and takes them through a start, a reset, a restart and the end. What each does:
//   start/     start.ts, the ways to start a browser and reach its page; sessions.ts, the sessions it is driven through
//   page/      tabs.ts; navigation.ts, its addresses
//   input/     press.ts, a press proven on the screen; typing.ts; scroll.ts, the suite's own scrolls
//   screen/    pageView.ts, where the page stands; dialogs.ts; windows.ts; stance.ts, turned, folded, its bar, the keyboard
//   settings.ts, evidence.ts
// A part says what it needs of the others (its `Needs`), and is given that here, as it is made.
import { setTimeout as delay } from 'node:timers/promises';
import type { PageApi } from '../../page/index.ts';
import { DeviceDied, type CallOptions, type Device, type DeviceInfo, type Point, type Settings } from '../device.ts';
import type { Emulator } from './adb.ts';
import { APPS, TEST_APP, toStop, type BrowserApp } from './browsers.ts';
import { ensureAppium, stopAppium } from './drivers.ts';
import { checkpoint } from '../../core/lease.ts';
import { lease } from '../lease.ts';
import { guarded } from './lease.ts';
import { Notes, type AndroidSetup, type Common } from './parts.ts';
import { AppiumFilm } from './films.ts';
import { throughSettings, type BrowserUi } from './browserUi.ts';
import { cropOff, drawingOff, stopMarkers } from './markers.ts';
import { isDead, WebDriverChannel } from './page.ts';
import { orientation, type Hinged } from './posture.ts';
import { swipeOnceMore } from './firstSwipe.ts';
import { prepare } from './screen.ts';
import { edgesShown, pageView, resumedPackage, type WindowInfo } from './ui.ts';
import { firstLine, messageOf } from '../../errors.ts';
import { Evidence } from './evidence.ts';
import { KEY_TAB, KEYCODES, META_SHIFT } from './keys.ts';
import { Tabs } from './page/tabs.ts';
import { Scroll } from './input/scroll.ts';
import { PageView } from './screen/pageView.ts';
import { Dialogs } from './screen/dialogs.ts';
import { Windows } from './screen/windows.ts';
import { Stance } from './screen/stance.ts';
import { DeviceSettings } from './settings.ts';
import { Navigation } from './page/navigation.ts';
import { Typing } from './input/typing.ts';
import { Sessions } from './start/sessions.ts';
import { Start } from './start/start.ts';
import { Press } from './input/press.ts';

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
	readonly events: Device['events'];
	readonly systemState: Device['systemState'];
	readonly windowing: Device['windowing'];
	readonly film: NonNullable<Device['film']>;
	readonly opened: NonNullable<Device['opened']>;
	readonly replaceTab?: Device['replaceTab'];

	readonly #setup: AndroidSetup;
	/** The emulator, each of its commands checking the scenario's lease before and after. */
	readonly #e: Emulator;
	readonly #app?: BrowserApp;
	readonly #notes = new Notes();
	readonly #tabs: Tabs;
	readonly #evidence: Evidence;
	readonly #scroll: Scroll;
	readonly #view: PageView;
	readonly #dialogs: Dialogs;
	readonly #windows: Windows;
	readonly #stance: Stance;
	readonly #settings: DeviceSettings;
	readonly #navigation: Navigation;
	readonly #typing: Typing;
	readonly #sessions: Sessions;
	readonly #starting: Start;
	readonly #pressing: Press;
	readonly #film: AppiumFilm;
	/** The browser's own UI, as browserUi.ts drives it. */
	readonly #ui: BrowserUi;
	/** Turning and folding, as posture.ts does them. */
	readonly #hinge: Hinged;
	/** Which image and emulator ran, for the start's notes (evidence.ts `readImage`). */
	#imageLine?: string;

	constructor(setup: AndroidSetup) {
		this.#setup = setup;
		this.#e = guarded(setup.emulator);
		this.#app =
			setup.target.browser === 'webview'
				? undefined
				: APPS[setup.target.browser === 'customtabs' ? (setup.target.host ?? 'chrome') : setup.target.browser];
		this.info = setup.info;
		const common: Common = { setup, e: this.#e, app: this.#app, info: this.info, notes: this.#notes };
		this.#tabs = new Tabs(common, {
			device: () => this,
			reached: () => this.#sessions.reached,
			channel: () => this.#sessions.channel(),
			socket: () => this.#sessions.socket,
			web: (work) => this.#sessions.web(work),
			tree: () => this.#sessions.tree(),
			pkg: () => this.#pkg(),
			running: () => this.#running(),
			sleep: (ms) => this.#sleep(ms),
			open: (url) => this.#navigation.open(url)
		});
		this.#evidence = new Evidence(common, {
			session: () => this.#sessions.session !== undefined,
			pkg: () => this.#pkg(),
			running: () => this.#running(),
			native: (work) => this.#sessions.native(work),
			tree: () => this.#sessions.tree(),
			windows: () => this.#windows.windows(),
			measureBars: () => this.#view.measureBars(),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.#ui = {
			browser: setup.info.browser,
			pkg: this.#pkg(),
			e: this.#e,
			native: (work) => this.#sessions.native(work),
			mobile: (name, args) => this.#sessions.mobile(name, args),
			tree: () => this.#sessions.tree(),
			sleep: (ms) => this.#sleep(ms),
			keep: (label) => this.#evidence.keepScreen(label),
			closeOffer: async () => !!(await this.#dialogs.closeOffer(await this.#sessions.tree(), true)),
			barBack: () => this.#scroll.barBack(),
			turned: () => this.#stance.turned,
			upright: (work) => this.#stance.upright(work)
		};
		this.#hinge = { e: this.#e, physical: setup.physical, sleep: (ms) => this.#sleep(ms) };
		this.#film = new AppiumFilm((work) => {
			const session = this.#sessions.session;
			return this.#sessions.exclusive(async () => {
				if (!session) throw new DeviceDied('The Appium session is gone');
				return work(session);
			});
		});
		this.#scroll = new Scroll(common, {
			evidence: this.#evidence,
			state: () => this.#settings.state,
			placed: () => this.#stance.placed,
			pkg: () => this.#pkg(),
			tree: () => this.#sessions.tree(),
			pageViewOrKept: (keep) => this.#view.pageViewOrKept(keep),
			measureBars: () => this.#view.measureBars(),
			channel: () => this.#sessions.channel(),
			sleep: (ms) => this.#sleep(ms),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.#view = new PageView(common, {
			evidence: this.#evidence,
			placed: () => this.#stance.placed,
			window: () => this.#windows.window,
			pkg: () => this.#pkg(),
			tree: () => this.#sessions.tree(),
			closeOffer: (nodes, inStep) => this.#dialogs.closeOffer(nodes, inStep),
			closeOwnDialog: (nodes) => this.#dialogs.closeOwnDialog(nodes)
		});
		this.#dialogs = new Dialogs(common, {
			evidence: this.#evidence,
			ui: this.#ui,
			pkg: () => this.#pkg(),
			tree: () => this.#sessions.tree(),
			sleep: (ms) => this.#sleep(ms)
		});
		this.#windows = new Windows(common, {
			evidence: this.#evidence,
			view: this.#view,
			dialogs: this.#dialogs,
			hinge: this.#hinge,
			turned: () => this.#stance.turned,
			pkg: () => this.#pkg(),
			blank: () => this.#blank(),
			tree: () => this.#sessions.tree(),
			mobile: (name, args) => this.#sessions.mobile(name, args),
			turn: (landscape) => this.#stance.turn(landscape),
			reopen: (url) => this.reopen(url),
			sleep: (ms) => this.#sleep(ms),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.#stance = new Stance(common, {
			tabs: this.#tabs,
			ui: this.#ui,
			hinge: this.#hinge,
			posture: () => this.posture,
			native: (work) => this.#sessions.native(work),
			sleep: (ms) => this.#sleep(ms)
		});
		this.#settings = new DeviceSettings(common, {
			tabs: this.#tabs,
			dialogs: this.#dialogs,
			ui: this.#ui,
			pkg: () => this.#pkg(),
			intent: (url, fresh) => this.#starting.intent(url, fresh),
			channel: () => this.#sessions.channel(),
			reopen: (url) => this.reopen(url),
			sleep: (ms) => this.#sleep(ms),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.#navigation = new Navigation(common, {
			evidence: this.#evidence,
			tabs: this.#tabs,
			scroll: this.#scroll,
			stance: this.#stance,
			ui: this.#ui,
			pkg: () => this.#pkg(),
			running: () => this.#running(),
			intent: (url, fresh) => this.#starting.intent(url, fresh),
			channel: () => this.#sessions.channel(),
			web: (work) => this.#sessions.web(work),
			sleep: (ms) => this.#sleep(ms)
		});
		this.#typing = new Typing(common, {
			press: (what) => this.#pressing.press(what),
			stance: this.#stance,
			mobile: (name, args) => this.#sessions.mobile(name, args),
			sleep: (ms) => this.#sleep(ms),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.#sessions = new Sessions(common, {
			evidence: this.#evidence,
			running: () => this.#running(),
			sleep: (ms) => this.#sleep(ms)
		});
		this.#starting = new Start(common, {
			sessions: this.#sessions,
			evidence: this.#evidence,
			tabs: this.#tabs,
			dialogs: this.#dialogs,
			stance: this.#stance,
			windows: this.#windows,
			pkg: () => this.#pkg(),
			running: () => this.#running(),
			sleep: (ms) => this.#sleep(ms)
		});
		this.#pressing = new Press(common, {
			device: () => this,
			sessions: this.#sessions,
			evidence: this.#evidence,
			tabs: this.#tabs,
			dialogs: this.#dialogs,
			windows: this.#windows,
			stance: this.#stance,
			scroll: this.#scroll,
			typing: this.#typing,
			pkg: () => this.#pkg(),
			sleep: (ms) => this.#sleep(ms),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.key = async (key: string) => {
			this.#tabs.actionAt = Date.now();
			const code = KEYCODES[key];
			if (key === 'Shift+Tab') await this.#sessions.mobile('pressKey', { keycode: KEY_TAB, metastate: META_SHIFT });
			else if (code) await this.#e.keyevent(code);
			else if ([...key].length === 1) await this.#typing.typeText(key);
			else throw Error(`No such key on Android: ${key}`);
		};
		this.orientation = {
			get: () => orientation(this.#hinge),
			set: (to) => this.#stance.turn(to === 'landscape')
		};
		this.posture = setup.target.family === 'foldable' ? { set: (to) => this.#stance.fold(to) } : undefined;
		this.keyboard = { shown: () => this.#e.keyboardShown(), hide: () => this.#stance.hideKeyboard() };
		// Chrome and Firefox move their bar in their settings. Custom Tabs and in-app views have their
		// own bars, which do not move.
		const movable = ['chrome', 'firefox'].includes(this.#app?.name ?? '') && setup.target.browser !== 'customtabs';
		this.bars = {
			measure: () => this.#view.measureBars(),
			fold: () => this.#scroll.foldBars(),
			...(movable && { place: (where: 'top' | 'bottom' | 'compact') => this.#stance.placeBars(where) })
		};
		this.popups = { answer: async () => [...this.#dialogs.offersClosed.splice(0), ...(await this.#dialogs.answer()).map((a) => a.said)], windows: () => this.#windows.windows() };
		this.inspect = setup.driving === 'chromedriver' && this.#app ? (url: string) => this.#navigation.inspect(url) : undefined;
		this.startNotes = () => [...(this.#imageLine ? [this.#imageLine] : []), ...this.#notes.startNotes];
		this.resetNotes = () => [...this.#notes.resetNotes];
		this.actionNotes = () => this.#notes.actionNotes.splice(0);
		this.events = () => this.#notes.happened.splice(0);
		// Whether the browser was still in front when a scenario failed, and what moved it if not
		// (android-34-phone-firefox-3, CI run 51320866412: its menus read only the system's bars).
		this.systemState = async () => {
			const resumed = resumedPackage(await this.#e.sh(['dumpsys', 'activity', 'activities'], 30_000).catch(() => ''));
			const windows = await this.#sessions.mobile<WindowInfo[]>('listWindows', { skipScreenshots: true })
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
			const nodes = await this.#sessions.tree();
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
		this.windowing = setup.modes.length > 1 ? { modes: setup.modes, set: (mode) => this.#windows.setWindow(mode) } : undefined;
		this.film = { start: (file) => this.#film.start(file), stop: () => this.#film.stop() };
		this.opened = (expect) => this.#tabs.opened(expect);
		// geckodriver gives each start of Firefox a profile of its own, so `reopen` would lose the site's
		// storage and workers there.
		if (setup.driving === 'geckodriver') this.replaceTab = (url) => this.#tabs.replaceTab(url);
	}

	async #sleep(ms: number) {
		await delay(ms);
		checkpoint();
	}

	#pkg(): string {
		return this.#app?.package ?? TEST_APP.package;
	}

	async #running(): Promise<boolean> {
		return (await this.#e.pidof(this.#pkg())) !== '';
	}

	/**
	 * Starts the browser on the blank page, then turns, folds and places the bar as the screen
	 * configuration says. Called once by `launch`.
	 */
	async boot(): Promise<void> {
		this.#imageLine ??= await this.#evidence.readImage();
		await this.#evidence.systemRestarted();
		// Folded first (start/start.ts `start`): the browser's first tab asks for the site as the configured screen has it.
		await this.#starting.start(this.#blank(), true);
		await this.#configure();
		if (this.#setup.driving !== 'native') {
			this.#settings.desktopDefault = await this.call('asksDesktop', [], { again: true });
			this.#settings.state.desktopSite = this.#settings.desktopDefault;
		}
	}

	#blank() {
		return this.#setup.site.url('demo', '__ci/blank');
	}

	/** Orientation, posture and bar position as the screen configuration says. */
	async #configure() {
		const { screen } = this.#setup;
		// The posture was set before the browser started (screen/stance.ts `foldAsConfigured`), and so before the turn, as
		// reset() does: a fold turned and then closed shows its outer panel at the inner one's rotation,
		// which stands it upright on a turned configuration.
		this.#windows.standsStill = false;
		const turns = (await orientation(this.#hinge)) !== (screen.turned ? 'landscape' : 'portrait');
		if (turns) await this.#stance.turn(screen.turned);
		const stood = await this.#windows.drawsAgain(turns ? 'after the turn that follows its start' : 'after its start');
		if (stood) this.#notes.startNotes.push(stood);
		if (screen.bars && this.bars.place) await this.#stance.placeBars(screen.bars);
		// Firefox's automatic font sizing, as the configuration's text size needs it.
		if (this.#app?.name === 'firefox') await this.#settings.textSize(screen.text);
	}

	/** The browser's user agent, where a WebDriver session reaches the page. */
	async userAgent(): Promise<string | undefined> {
		if (!(this.#sessions.reached?.channel instanceof WebDriverChannel)) return undefined;
		return (await this.#sessions.web((b) => b.execute('return navigator.userAgent'))) as string;
	}

	closeOpened(): Promise<void> {
		return this.#tabs.closeOpened();
	}

	// ----- Pages ----------------------------------------------------------------------------------

	fullScreenHint(wait?: number, answer?: boolean): Promise<string | undefined> {
		return this.#dialogs.fullScreenHint(wait, answer);
	}

	readonly open = (url: string): Promise<void> => this.#navigation.open(url);
	readonly back = (): Promise<void> => this.#navigation.back();
	readonly backKey = (): Promise<void> => this.#navigation.backKey();
	readonly forward = (): Promise<void> => this.#navigation.forward();
	readonly reload = (): Promise<void> => this.#navigation.reload();

	async call<K extends keyof PageApi>(name: K, args: Parameters<PageApi[K]>, options?: CallOptions): Promise<Awaited<ReturnType<PageApi[K]>>> {
		checkpoint();
		// What the page does itself may open a tab too.
		if (name === 'click' || name === 'go') this.#tabs.actionAt = Date.now();
		const value = (await this.#sessions.channel().call(name, args, options)) as Awaited<ReturnType<PageApi[K]>>;
		checkpoint();
		return value;
	}

	// ----- Native input ---------------------------------------------------------------------------

	readonly locate = (what: { css: string; text?: string }): Promise<Point> => this.#pressing.locate(what);
	readonly press = (what: { css: string; text?: string }): Promise<void> => this.#pressing.press(what);
	readonly fill = (what: { css: string }, text: string): Promise<void> => this.#typing.fill(what, text);

	async swipe(from: Point, to: Point, ms = 300): Promise<void> {
		this.#tabs.actionAt = Date.now();
		// The first swipe of a fresh Chrome may be cancelled by Chrome itself (firstSwipe.ts; CI runs
		// 51863140669 and 51865018948): made once more from the same start, said in the log and the report.
		await swipeOnceMore({
			first: this.#e.swipes === 0,
			browser: this.info.browser,
			swipe: async () => {
				this.#tabs.actionAt = Date.now();
				await this.#e.swipe(from.x, from.y, to.x, to.y, ms);
			},
			gesture: async () => {
				await delay(150);
				return this.call('lastGesture', [], { again: true, timeout: 5000 }).catch(() => null);
			},
			note: (line) => {
				console.log(`::warning title=First swipe::${this.info.browser} on ${this.info.system}: ${line}`);
				this.#notes.actionNotes.push(line);
			}
		});
	}

	async screenshot(of: 'viewport' | 'screen'): Promise<Buffer> {
		if (of === 'screen') return this.#e.screenshot();
		const page = this.#sessions.channel();
		// The WebView lays the page out anew while its driver takes the picture, by halves: names 8 px above their
		// place, ticks beside their circle, on a screen that showed all of it right (Android 12L, WebView 158, the
		// colours' cards, run 53015408308). So there the screen's own picture is taken, as a person sees it.
		if (page instanceof WebDriverChannel && this.#setup.target.browser !== 'webview') return Buffer.from(await this.#sessions.web((b) => b.takeScreenshot()), 'base64');
		const view = pageView(await this.#sessions.tree(), this.#pkg());
		if (!view) throw Error('No page view on screen to take the viewport from');
		return cropOff(await this.#e.screenshot(), view);
	}

	readonly apply = (settings: Partial<Settings>): Promise<void> => this.#settings.apply(settings);

	async reset(): Promise<void> {
		this.#notes.resetNotes = [];
		await this.#evidence.systemRestarted();
		// The logs of a failure then hold only this scenario.
		await this.#e.clearLogs();
		await this.#stance.leaveAddressBar();
		if (await this.#e.keyboardShown()) await this.#stance.hideKeyboard();
		if (this.#windows.window !== 'full') await this.#windows.setWindow('full');
		await this.closeOpened();
		// The blank page first: it carries the page bundle, which the settings are checked through.
		await this.#navigation.open(this.#blank());
		await this.#settings.apply(this.#settings.defaults());
		if (this.posture && this.#stance.posture !== (this.#setup.screen.posture ?? 'open')) await this.#stance.fold(this.#setup.screen.posture ?? 'open');
		// The screen's own position, not the one last asked for: a scenario that turned it otherwise, or
		// Android turning it by itself, left the next scenarios upright on a turned configuration
		// (android-29-phone-chrome-3, CI run 51320866412: every axe CoffeecApp layer, upright, failed).
		// After the posture: a foldable that a scenario left half folded is turned as it is configured.
		const wanted = this.#setup.screen.turned ? 'landscape' : 'portrait';
		const now = await orientation(this.#hinge);
		if (now !== wanted || this.#stance.turned !== this.#setup.screen.turned) {
			// What it was read from, as the system answers, once per reset that turns: a wrong reading (a
			// closed foldable) shows in the log at once, not as a device that dies.
			const size = (await this.#e.sh(['wm', 'size']).catch((error: unknown) => `wm size failed: ${firstLine(error)}`)).trim().replace(/\s+/g, ' ');
			const raw = `rotation ${await this.#e.rotation().catch(() => '?')}, ${size}${this.posture ? `, posture ${this.#stance.posture}` : ''}`;
			if (now !== wanted && this.#stance.turned === this.#setup.screen.turned)
				console.log(`The screen was ${now} as the scenario began (${raw}), not ${wanted} as its configuration: turned back`);
			else console.log(`The screen is turned to ${wanted} (read ${now}: ${raw})`);
			// A screen that will not turn back is a device that cannot go on: the next scenarios would only repeat it.
			await this.#stance.turn(this.#setup.screen.turned).catch((error: unknown) => {
				throw new DeviceDied(`The screen does not turn back to ${wanted}, as its configuration is`, { cause: error });
			});
			const after = await orientation(this.#hinge);
			if (after !== wanted) throw new DeviceDied(`The screen stays ${after}: it did not turn back to ${wanted}, as its configuration is`);
		}
		// The last scenario looked for its marks on a screen that did not change: whether the window draws at all.
		if (this.#windows.stoodStill) {
			this.#windows.stoodStill = false;
			const stood = await this.#windows.drawsAgain('since the last scenario');
			if (stood) this.#notes.resetNotes.push(stood);
		}
		if (this.bars.place && this.#setup.screen.bars && this.#stance.placed !== this.#setup.screen.bars) await this.#stance.placeBars(this.#setup.screen.bars);
		// As after the first start, where the bar was placed. The scenario that started it again had it as it came.
		else if (this.#starting.barFixed && this.#app?.name === 'firefox' && this.#setup.target.browser === 'firefox')
			await throughSettings(this.#ui).then(
				() => {
					this.#starting.barFixed = false;
					console.log(`${this.info.browser} was started again: its settings were visited, for its bar to fold`);
				},
				(error: unknown) => {
					if (isDead(error)) throw error;
					// Tried once more before the next scenario, and no further.
					if (++this.#starting.barVisits >= 2) this.#starting.barFixed = false;
					const line = `${this.info.browser} was started again, and its bar may stay fixed (visit ${this.#starting.barVisits} of 2 to its settings): ${firstLine(error)}`;
					console.log(`::warning title=Bar that stays fixed::${line}`);
					this.#notes.resetNotes.push(line);
				}
			);
	}

	lease(): Device & { abandon(): void } {
		return lease(this);
	}

	/** Whether the browser still answers. After a failure (which is when the suite asks) the logs are kept. */
	async alive(): Promise<boolean> {
		const reached = this.#sessions.reached;
		// A browser driven by nothing has no page to ask: whether it runs is all there is.
		const living =
			this.#setup.driving === 'native'
				? (await this.#setup.emulator.alive()) && (await this.#running().catch(() => false))
				: !!reached && (await this.#setup.emulator.alive()) && (await reached.channel.alive().catch(() => false));
		const crashes = await this.#setup.emulator.crashes(400);
		if (!living || /\S/.test(crashes.replace(/^-+ beginning of \w+\s*$/gm, ''))) await this.#evidence.saveLogs(living ? 'failure' : 'died');
		return living;
	}

	/**
	 * Brings a dead browser back on the blank page: relaunched first, the emulator rebooted when that
	 * fails or nothing is drawn, then everything provisioning set applied again. Why it died is logged
	 * (crash.log, processes.log); a film running is kept and goes on in a file of its own.
	 */
	async restart(): Promise<void> {
		const why = await this.#evidence.saveLogs('died');
		console.log(`::warning title=Browser died::${this.info.browser} on ${this.info.system} restarts. ${why.split('\n').slice(-3).join(' | ')}`);
		await this.#film.pause().catch((e: Error) => console.warn(`The film's part could not be kept: ${e.message}`));
		await this.#sessions.teardown();
		// The Appium server may have gone with the browser: start one again if none answers.
		this.#setup.appium = (await ensureAppium()) ?? this.#setup.appium;
		const e = this.#setup.emulator;
		let rebooted = false;
		if ((await e.alive()) && (await e.pidof('com.android.systemui')) !== '') {
			try {
				for (const pkg of toStop(this.#setup.target, this.#pkg())) await e.sh(['am', 'force-stop', pkg]);
				await this.#starting.start(this.#blank());
				if (!(await this.#drawing())) throw Error('the screen stays black');
			} catch (error) {
				console.warn(`The browser did not restart (${messageOf(error)}): rebooting the emulator`);
				await this.#sessions.teardown();
				rebooted = true;
			}
		} else rebooted = true;
		if (rebooted) {
			// The suite's own reboot is no restart to report.
			this.#evidence.systemServer = undefined;
			await e.reboot();
			await prepare(this.#setup);
			this.#stance.turned = false;
			this.#stance.posture = undefined;
			this.#stance.placed = undefined;
			this.#scroll.barSeen = undefined;
			this.#windows.window = 'full';
			this.#settings.state = this.#settings.defaults();
			this.#settings.schemeRead = false;
			await this.#starting.start(this.#blank(), true);
			await this.#configure();
		}
		await this.#film.resume();
	}

	async reopen(url: string): Promise<void> {
		await this.#film.pause();
		await this.#sessions.teardown();
		for (const pkg of toStop(this.#setup.target, this.#pkg())) await this.#e.sh(['am', 'force-stop', pkg]);
		await this.#starting.start(url);
		await this.#film.resume();
	}

	async close(): Promise<void> {
		await this.#film.stop().catch(() => {});
		await this.#sessions.teardown();
		await this.#setup.emulator.sh(['am', 'force-stop', this.#pkg()]).catch(() => {});
		await stopAppium(this.#setup.appium);
		await stopMarkers();
	}

	/** Whether the screen shows anything: after a crash the emulator's graphics can stay black. */
	async #drawing(): Promise<boolean> {
		return drawingOff(await this.#e.screenshot());
	}

}
