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
import { setTimeout as delay } from 'node:timers/promises';
import type { Rect, Viewport } from '../../page/contract.ts';
import type { PageApi } from '../../page/index.ts';
import { DeviceDied, NotPressable, PressCovered, describeControl, type CallOptions, type Device, type DeviceInfo, type Point, type Settings } from '../device.ts';
import { armClick, clicked, ClickedElsewhere, pressedAgain } from '../clicked.ts';
import { explainMarkers, holdsStill, leftItsPlace, LIFT_EDGE, notDrawnYet, panFor, redrawPartlySeen, resizedMeanwhile, standing, stillAfterKeyboard, untilDrawn, viewMoved, viewText, wentWithPage, type Markers, type Placed } from '../native.ts';
import type { Emulator } from './adb.ts';
import { APPS, TEST_APP, toStop, type BrowserApp } from './browsers.ts';
import { ensureAppium, stopAppium } from './drivers.ts';
import { checkLease, guarded, lease } from './lease.ts';
import { Notes, type AndroidSetup, type Common } from './parts.ts';
import { AppiumFilm } from './films.ts';
import type { BrowserUi } from './browserUi.ts';
import { cropOff, drawingOff, findMarkersOff, markersGoneOff, stopMarkers } from './markers.ts';
import { BEHIND_MS, marksOff, seekMarkers } from './samePicture.ts';
import { classify, isDead, WebDriverChannel } from './page.ts';
import { orientation, type Hinged } from './posture.ts';
import { Covered, Moved, OutsideView, provenAfterScroll } from './fingerScroll.ts';
import { swipeOnceMore } from './firstSwipe.ts';
import { prepare } from './screen.ts';
import { edgesShown, pageView, resumedPackage, type WindowInfo } from './ui.ts';
import { firstLine, messageOf } from '../../errors.ts';
import { withBarOver } from './barOverPage.ts';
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
/** The most, in CSS px, Firefox takes a page back at its end for its toolbar: 41 to 75 in 176 of them (runs 53044480963 to 53051495981). */
const TOOLBAR_MOST = 80;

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
	readonly #starting: Start;
	readonly #sessions: Sessions;
	readonly #typing: Typing;
	readonly #navigation: Navigation;
	readonly #settings: DeviceSettings;
	readonly #stance: Stance;
	readonly #windows: Windows;
	readonly #dialogs: Dialogs;
	readonly #view: PageView;
	readonly #scroll: Scroll;
	readonly #tabs: Tabs;
	readonly #evidence: Evidence;
	readonly #app?: BrowserApp;
	readonly #notes = new Notes();
	readonly #film: AppiumFilm;
	/** The browser's own UI, as browserUi.ts drives it. */
	readonly #ui: BrowserUi;
	/** Turning and folding, as posture.ts does them. */
	readonly #hinge: Hinged;
	/** Which image and emulator ran, for the start's notes (`#readImage`). */
	#imageLine?: string;
	/** Firefox's bar over the page with a layer open, as the press being made found it (barOffPage): said with its failure. */
	#barOverLayer: string | undefined;
	/** Whether the press under way had its marks drawn again (`redrawPartlySeen`), and how many presses did so far. */
	#redrawn = false;
	/** Whether the press under way has put the keyboard away for its control (`#prove`): once only. */
	#keyboardAway = false;
	#redraws = 0;
	/** Whether the press under way has already moved a zoomed page to show its control (`#panTo`). */
	#panned = false;
	/** How often such a set was also painted over (`repaintOver`), the browser having left them unpainted. */
	#paintedOver = 0;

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
			page: () => this.#sessions.page,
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
			press: (what) => this.press(what),
			web: (work) => this.#sessions.web(work),
			mobile: (name, args) => this.#sessions.mobile(name, args),
			sleep: (ms) => this.#sleep(ms),
			call: (name, args, options) => this.call(name, args, options)
		});
		this.#sessions = new Sessions(common, {
			evidence: this.#evidence,
			tabs: this.#tabs,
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
		checkLease('Waiting');
	}

	// ----- Sessions -------------------------------------------------------------------------------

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
		// Folded first (`#start`): the browser's first tab asks for the site as the configured screen has it.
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
		// The posture was set before the browser started (`#foldAsConfigured`), and so before the turn, as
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
		if (!(this.#sessions.page instanceof WebDriverChannel)) return undefined;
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
		checkLease(`Calling ${String(name)}`);
		// What the page does itself may open a tab too.
		if (name === 'click' || name === 'go') this.#tabs.actionAt = Date.now();
		const value = (await this.#sessions.channel().call(name, args, options)) as Awaited<ReturnType<PageApi[K]>>;
		checkLease(`Calling ${String(name)}`);
		return value;
	}

	// ----- Native input ---------------------------------------------------------------------------

	/** Where the marked control should be on screen, and how far from it to look first. */
	async #predict(what: string, rect: Rect, viewport: Viewport): Promise<{ at: Point; radius: number }> {
		const page = this.#sessions.channel();
		const scale = viewport.devicePixelRatio * viewport.visual.scale;
		const radius = Math.max(48, (Math.max(rect.width, rect.height) * scale) / 2 + 32);
		// `mobile: viewportElementRect` is Appium's, in its web context: a page driven outside Appium
		// (geckodriver, chromedriver of its own) is placed by the page view, as Appium's own fallback does.
		if (page instanceof WebDriverChannel && !this.#sessions.own) {
			try {
				const box = await this.#sessions.web(async (b) => {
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
		const view = pageView(await this.#sessions.tree(), this.#pkg());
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

	/**
	 * Moves a zoomed page with a finger until the marked control shows (`panFor`), as a person does; once a press.
	 * Said each time. Whether it was moved.
	 */
	async #panTo(name: string, at: Placed): Promise<boolean> {
		if (this.#app?.engine !== 'gecko' || this.#panned) return false;
		const pan = panFor(at);
		const from = pan && !(await this.#e.keyboardShown()) && (await this.call('panFrom', []));
		const view = from && pageView(await this.#sessions.tree(), this.#pkg());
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
		this.#notes.actionNotes.push(line);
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
				this.#notes.actionNotes.push(line);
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
		if (sought !== 'found') throw new NotPressable(`${name}: ${sought}${why ? ` (${why})` : ''}`, sought, why);
		// Scrolled to the page's end by the look, and corrected by Firefox: judged where it then stands.
		if (this.#app?.engine === 'gecko') {
			const went = await this.call('onePlaceStill', []);
			if (went) {
				const line = went.still
					? `${name}: the page went from ${went.from} to ${went.to} px after the scroll to it, in ${went.ms} ms`
					: `${name}: Firefox still had the page at two places after the scroll to it, told of ${went.to} px`;
				// Up by a toolbar at most is Firefox's own; anything else may be the app's, and is told in the report.
				const back = went.from - went.to;
				if (went.still && back >= 0 && back <= TOOLBAR_MOST) console.log(line);
				else {
					console.log(`::warning title=Page moved at its end::${this.info.browser}: ${line}`);
					this.#notes.actionNotes.push(line);
				}
			}
		}
		const before = await this.call('target', []);
		if (!before) throw new NotPressable(`${name}: nothing is marked`, 'gone');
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
			this.#notes.actionNotes.push(line);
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
			this.#notes.actionNotes.push(line);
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
				this.#notes.actionNotes.push(line);
			}
		}
		if (!('found' in markers)) {
			// Under the keyboard, a person puts the keyboard away and looks again, once the control stands still:
			// a page can lay itself out again after the keyboard, later than its window grows (the app lock's
			// PIN dialog, its "Avanti" 84 px lower, Firefox on Android 10, probe run 52002289858). Said with
			// the times, after the keyboard went: when the control last moved, and when it stood still.
			if (!retried && !this.#keyboardAway && (await this.#e.keyboardShown())) {
				this.#keyboardAway = true;
				await this.#stance.hideKeyboard();
				const start = Date.now();
				const settled = await stillAfterKeyboard(() => this.call('target', []), (ms) => this.#sleep(ms));
				const after = (ms: number) => `${Math.round(start - this.#stance.keyboardGone + ms)} ms after the keyboard went`;
				const line =
					`${name}: the keyboard put away; ` +
					(settled.moved === undefined ? 'the control did not move, ' : `the control moved last ${after(settled.moved)}, `) +
					(settled.still ? `still ${after(settled.ms)}` : `not still ${after(settled.ms)}`);
				console.log(line);
				this.#notes.actionNotes.push(line);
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
				const answered = (await this.#dialogs.answer()).map((a) => a.said);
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
			if (frozen !== undefined) this.#windows.stoodStill = true;
			const how = `${name}: ${explainMarkers(markers)}${now ? ` (${standing(before)}, then ${standing(now)})` : ''}${still}${await this.#evidence.around()}`;
			if (now && wentWithPage(before, now)) throw new Moved(how);
			throw 'covered' in markers ? new Covered(how) : Error(how);
		}
		const found = markers.found;
		// A screen that has shown the page's marks draws.
		this.#windows.standsStill = false;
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
			throw new Moved(`${name}: the page moved on the screen before the press (${viewText(before.viewport)} to ${viewText(after.viewport)})${await this.#evidence.around()}`);
		}
		if (!after || Math.abs(after.rect.x - before.rect.x) > 1 || Math.abs(after.rect.y - before.rect.y) > 1) {
			// Still settling (Firefox 162 most of all: 72 such failures on Android 10 in CI run
			// 50965071702): proven again, once, after it held still; one that keeps moving fails.
			if (!retried && after && (await this.#stillAgain())) return this.#prove(what, true, lifted, resized);
			const message = `${name}: the control moved before the press`;
			if (!after) throw new NotPressable(`${message}: it is gone`, 'gone');
			const how = `${message} (${standing(before)} to ${standing(after)})`;
			throw wentWithPage(before, after) ? new Moved(how) : Error(how);
		}
		// Back where it stood, and maybe elsewhere as the screen showed the marks. A second look of its own (`resized`),
		// as the keyboard can come by itself after any other one; never pressed where it may have been.
		if (resizedMeanwhile(before, after)) {
			const line = `${name}: the window changed its size while the marks were looked for, and was back`;
			if (resized || !(await this.#stillAgain())) throw Error(`${line}; ${resized ? 'so it did at the second look' : 'it did not hold still after that'}`);
			console.log(`${line}; looked for again`);
			this.#notes.actionNotes.push(`${line}; looked for again`);
			return this.#prove(what, retried, lifted, true);
		}
		// The marks prove what is drawn, not who takes the tap: the page's own word on the point to be
		// pressed, next to them (a floating bar can let marks drawn above it show while it takes the tap).
		const elsewhere = await this.call('aimed', []);
		if (elsewhere) throw new PressCovered(`${name}: the page says a press where it is marked meets ${elsewhere}, not the control`, elsewhere);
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
		await this.#typing.previewAway();
		this.#panned = false;
		// Each press's own: what an earlier one found cannot speak for it.
		this.#barOverLayer = await this.#scroll.barOffPage(describeControl(what));
		return provenAfterScroll({
			prove: () => this.#prove(what),
			engine: this.#app?.engine,
			keyboardShown: () => this.#e.keyboardShown(),
			layer: () => this.call('layer', [], { again: true }),
			scroll: () => this.#scroll.fingerScroll(),
			warn: (line) => console.log(`::warning title=Finger's scroll::${this.info.browser}: ${line}`),
			note: (line) => console.log(line)
		}).catch((error: unknown) => {
			throw withBarOver(error, this.#barOverLayer);
		});
	}

	locate(what: { css: string; text?: string }): Promise<Point> {
		return this.#proven(what);
	}

	async press(what: { css: string; text?: string }, again = false): Promise<void> {
		const at = await this.#proven(what);
		const sign = this.#barOverLayer;
		const armed = await armClick(this);
		this.#tabs.actionAt = Date.now();
		await this.#e.tap(at.x, at.y);
		// Ended by its click (devices/clicked.ts): nothing may scroll before it. A click that reached something
		// else is no press made: once more when the page holds still, and said with the scenario. Where Firefox's
		// bar lay over the page, a layer open, the failure says so (barOverLayer).
		const note = await clicked(this, what, armed).catch(async (error: unknown) => {
			if (again || !(error instanceof ClickedElsewhere) || !(await this.#stillAgain())) throw withBarOver(error, sign);
			const line = `${error.message}: pressed once more when the page held still`;
			console.log(line);
			this.#notes.actionNotes.push(line);
			this.#notes.happened.push({ event: 'pressed-again', why: 'moved' });
			await pressedAgain(error.message, () => this.press(what, true));
			return undefined;
		});
		if (note) console.log(`${describeControl(what)}: ${note}`);
	}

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

	// ----- Settings -------------------------------------------------------------------------------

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
				: !!this.#sessions.page && (await this.#setup.emulator.alive()) && (await this.#sessions.page.alive().catch(() => false));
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

	// ----- Orientation, posture, keyboard ---------------------------------------------------------

	// ----- Windows on tablets and foldables -------------------------------------------------------
}
