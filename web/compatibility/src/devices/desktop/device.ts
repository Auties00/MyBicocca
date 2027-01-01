// A desktop browser as a Device: Chrome, Edge, Brave, Vivaldi and Opera through their drivers and
// CDP, Firefox through geckodriver and BiDi (from 128; before it, prefs and its frame script),
// Safari through its own safaridriver. See ../device.ts for what each member promises, scripts.ts
// for everything sent to a page besides its bundle, and lease.ts for abandoned scenarios.
//
// This module starts, stops and restarts the browser. What happens in its windows has a module
// each: page calls (calls.ts), settings and sizes (settings.ts), native input (input.ts), the
// windows besides the page's (windows.ts) and the browser's own pages (browserPages.ts). An
// installed app window shares the browser and its profile where the browser can open one beside the
// page (Chrome and Edge with a window); otherwise it is a browser of its own.
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { remote } from 'webdriverio';
import type { Installed } from '../../config/env.ts';
import type { Printed } from '../device.ts';
import type { TargetOf } from '../../config/schema.ts';
import { run } from '../../core/process.ts';
import { firstLine } from '../../errors.ts';
import type { PageApi } from '../../page/index.ts';
import { within } from '../../time.ts';
import {
	DeviceDied,
	describeControl,
	Unsupported,
	type CallOptions,
	type Device,
	type DeviceInfo,
	type Point,
	type Settings
} from '../device.ts';
import { armClick, clicked } from '../clicked.ts';
import { cut, decode, pngSize } from '../picture/picture.ts';
import { checkPolicies, readPage } from './browserPages.ts';
import { PageCalls } from './calls.ts';
import {
	capabilities,
	engineOf,
	geckodriverVersionIn,
	type DesktopName,
	type Engine,
	type LaunchPlan
} from './capabilities.ts';
import { CdpTarget, targetIdOf } from './cdp.ts';
import { printByWindow, printFolder, PrintHangs, printsOnlyHeadless } from './windowPrint.ts';
import { barsOf, frameOf, offeredModes, screenNeeds, sizeText, unheld, WINDOW, type Bars } from './display.ts';
import { closedItself, isDead } from './errors.ts';
import { ERASE_PROOF, isHostedWindows, NotShown, overBrowser, PAINT_PROOF, provenOnScreen, staysOver } from './desktop.ts';
import { Film, grabStill, screenMayBeFilmed, type Region } from './film.ts';
import * as input from './input.ts';
import { checkpoint } from '../../core/lease.ts';
import { untilSeen } from '../../core/wait.ts';
import { ABANDON, lease } from './lease.ts';
import {
	CONTAINER_PROFILES,
	childDrivers,
	ensureScreen,
	executableOf,
	killDriversOnExit,
	killSafari,
	holding,
	killTree,
	listProcesses,
	ownChild,
	ownsScreen,
	processAt,
	processesWith,
	type ProcessEntry,
	startSafaridriver,
	startSelenium,
	stopScreen,
	systemName,
	type Driver
} from './processes.ts';
import { FirefoxHistory } from './firefoxHistory.ts';
import { safariHistory } from './safariDriver.ts';
import { ABORT, DOCUMENT, focusKey, keyCode, metrics, RELOAD } from './scripts.ts';
import { BAR_LIMIT_MS, BrowserSettings, DEFAULT_SETTINGS, type Viewport } from './settings.ts';
import { madeUpCamera } from '../../config/camera.ts';
import { BrowserWindows, tabAtStart, TabStrips, untilInteractive, untilOpened, type StartWindow } from './windows.ts';

export type DesktopTarget =
	TargetOf<'desktop'> | TargetOf<'old'> | TargetOf<'other'> | TargetOf<'sweep'>;

export interface LaunchOptions {
	/** The suite's blank page (`/__ci/blank`): where `reset` and `restart` leave the tab. */
	blank: string;
	/** What provisioning installed; absent: the system's own browser. */
	installed?: Installed;
	/** No window on any screen (local tests). CI runs headful: films and stills see the browser's bars. */
	headless?: boolean;
	/** Where drivers write their logs; absent: no logs. Profiles live in the temp folder. */
	results?: string;
	/** Where WebdriverIO keeps drivers and browsers it fetches. */
	cacheDir: string;
	/** The browser's language. Default `it`. */
	language?: string;
	/** The configuration's settings, which `reset` restores. */
	settings?: Partial<Settings>;
	/** The window's usual size. Default 1280×800. */
	window?: { width: number; height: number };
}

export interface DesktopDevice extends Device {
	/** The browser's main process, for tests that end it as a crash would. */
	browserPid(): Promise<number | undefined>;
	/** How many times the browser was started: a setting that relaunches adds one. */
	readonly launches: number;
	/**
	 * Fails unless the browser shows provisioning's policies active (`chrome://policy`, Firefox's
	 * policy service). Not part of any start: the suite runs it once per run as a scenario of its own,
	 * so that a policy problem fails that scenario and the rest still run.
	 */
	checkPolicies(): Promise<void>;
}

/** The policy check of a desktop device (`DesktopDevice.checkPolicies`); absent on other devices. */
export function policyCheck(device: Device): (() => Promise<void>) | undefined {
	const check = (device as Partial<DesktopDevice>).checkPolicies;
	return check && (() => check.call(device));
}

type Session = WebdriverIO.Browser;

/** Browsers that tell their pages a made-up screen by default (Desktop.#screenMetrics). */
const MADE_UP_SCREEN = new Set<DesktopName>(['brave']);

/** A screen as DevTools' Emulation.getScreenInfos gives it, in CSS pixels as the page's `screen`. */
interface ScreenInfo {
	left: number;
	top: number;
	width: number;
	height: number;
	availLeft: number;
	availTop: number;
	availWidth: number;
	availHeight: number;
}

class Desktop implements DesktopDevice {
	readonly info: DeviceInfo;
	readonly engine: Engine;
	readonly target: DesktopTarget;
	readonly options: LaunchOptions;
	readonly window: NonNullable<Device['window']>;
	readonly key: NonNullable<Device['key']>;
	readonly apply?: Device['apply'];
	readonly popups?: Device['popups'];
	readonly inspect?: Device['inspect'];
	readonly cpu?: Device['cpu'];
	readonly print?: Device['print'];
	readonly devtoolsCommand?: Device['devtoolsCommand'];
	readonly install?: Device['install'];
	readonly surroundings?: Device['surroundings'];
	readonly opened?: Device['opened'];
	readonly replaceTab?: Device['replaceTab'];
	readonly film?: Device['film'];

	/** The device whose browser this one shows a window of: itself, or the page's for an app window. */
	readonly #owner: Desktop;
	/** An installed app: its address (a window beside the page, or a browser of its own). */
	readonly #app?: { url: string };
	/** Whether this device is a tab the page opened (`opened()`). */
	readonly #tab: boolean;
	/** The window this device shows. */
	#handle = '';
	/** The viewport this window was sized to; undefined: the usual one. */
	viewport?: Viewport;

	// The browser's own state, kept on the owner and shared with its windows.
	readonly #calls: PageCalls;
	readonly #settings: BrowserSettings;
	readonly #windows: BrowserWindows<Desktop>;
	readonly #tabStrips = new TabStrips();
	#session?: Session;
	#driver?: Driver;
	#current = '';
	#profile = '';
	/** Whether this browser has made its first print, which saves nothing (windowPrint.ts). */
	#printWarm = false;
	#profilesRoot = '';
	readonly #profiles: string[] = [];
	readonly #cdp = new Map<string, CdpTarget>();
	#cpu = 1;
	#filming?: Film;
	/** Where the viewport starts in the window, in CSS pixels, measured at start. */
	#bars = { left: 0, top: 0 };
	#startNotes: string[] = [];
	/** Why the last start was not proven on the screen, until it is asked for (Device.notShown). */
	#notShown?: string;
	#launches = 0;
	/** Starts asked for, so that one given up on knows it. */
	#starts = 0;
	/** The screen in words, before what each start measures. */
	#screenBase = '';
	#gecko?: string;
	/** Firefox's main process as it was at the start (`moz:processID`). */
	#browserProcess?: ProcessEntry;

	constructor(
		target: DesktopTarget,
		options: LaunchOptions,
		app?: { url: string; owner?: Desktop; handle?: string; tab?: boolean }
	) {
		this.target = target;
		this.options = options;
		// A tab the page opened is a window of the browser like an app's, but no installed app.
		this.#app = app && !app.tab ? { url: app.url } : undefined;
		this.#tab = !!app?.tab;
		this.#owner = app?.owner ?? this;
		if (app?.handle) this.#handle = app.handle;
		const browser = target.browser as DesktopName;
		this.engine = engineOf(browser);
		const installed = options.installed ?? {};
		const owner = this.#owner;
		this.#calls = owner === this ? new PageCalls() : owner.#calls;
		this.#settings =
			owner === this
				? new BrowserSettings(this.engine, installed.major, options.settings, this.scale, browser)
				: owner.#settings;
		this.#windows = owner === this ? new BrowserWindows<Desktop>(this) : owner.#windows;
		const usual = this.usual;
		this.#screenBase = `${usual.width}×${usual.height} window${this.scale !== 1 ? ` at ${Math.round(this.scale * 100)}%` : ''}${options.headless ? ', headless' : ''}${app?.tab ? ', opened tab' : app ? ', installed app' : ''}`;
		this.info = {
			platform: 'desktop',
			browser,
			browserVersion: installed.version ?? '',
			...(installed.basedOn && { basedOn: installed.basedOn }),
			system: systemName() + (installed.image ? ' (Selenium image)' : ''),
			device: target.runner,
			screen: this.#screenBase,
			touch: false
		};

		const settings = this.#settings;
		this.window = {
			resize: (width, height, devicePixelRatio) =>
				this.guard(async () => {
					await settings.resize(this, { width, height, devicePixelRatio });
					return { width, height };
				}),
			get min() {
				return settings.min;
			},
			emulated: this.engine !== 'safari'
		};
		// A chord (Shift+Tab) holds its first keys while the last is pressed; `+` alone is a character.
		this.key = (asked) =>
			this.guard(() => {
				// What this browser's users press for it: Option+Tab in Safari (scripts.ts `focusKey`).
				const key = focusKey(this.engine, asked);
				return key.length > 1 && key.includes('+') ? input.chord(this, key.split('+').map(keyCode)) : input.keys(this, [keyCode(key)]);
			});
		const sameBrowserApp = !!app?.owner;
		if (this.engine !== 'safari') this.print = () => this.guard(() => this.pdf());
		if (this.engine === 'chromium') this.devtoolsCommand = (command: string, params?: object) => this.guard(() => this.cdp(command, params ?? {}));
		// The window as the browser gives it, less the page in it: the driver reads both.
		if (!options.headless)
			this.surroundings = () =>
				this.guard(async () => {
					const s = await this.on();
					return { height: barsOf(await s.getWindowRect(), await metrics(s)).top };
				});
		if (sameBrowserApp) return;
		// What follows belongs to a browser, not to an app window beside its page.
		if (this.engine !== 'safari')
			this.apply = (changes) =>
				this.guard(() => settings.change(this, changes, () => this.relaunch()));
		this.popups = {
			answer: () => this.guard(() => this.#windows.answer()),
			// WebDriver lists the browser's own windows only: another program's over them is Windows' to name.
			windows: () => this.guard(async () => [...(await this.#windows.others()).map((w) => w.name), ...(await staysOver(() => this.overIt()))])
		};
		if (this.engine !== 'safari') this.inspect = (url) => this.guard(() => readPage(this, url));
		this.opened = (expect) => this.guard(() => this.openedTab(expect));
		if (!app) this.replaceTab = (url) => this.guard(() => this.renewTab(url));
		if (this.engine === 'chromium')
			this.cpu = (slowdown) =>
				this.guard(async () => {
					await this.cdp('Emulation.setCPUThrottlingRate', { rate: slowdown });
					this.#cpu = slowdown;
				});
		// Opera opens an ordinary window for `--app`, and Chrome 91's driver cannot start one.
		if (
			!app &&
			this.engine === 'chromium' &&
			browser !== 'opera' &&
			!(installed.major !== undefined && installed.major < 92)
		)
			this.install = (url) => this.guard(() => this.openApp(url));
		if (!options.headless && !app && screenMayBeFilmed()) {
			const film = new Film();
			this.film = {
				start: async (file) => {
					await film.start(file);
					this.#filming = film;
				},
				stop: async () => {
					await film.stop();
					this.#filming = undefined;
				}
			};
		}
	}

	/** The window's usual size, in Safari with the room of its scroll bar. */
	get usual() {
		const { width, height } = this.options.window ?? WINDOW;
		return { width: width + this.#settings.bar, height };
	}

	get scale() {
		return this.target.kind === 'desktop' ? this.target.scale : 1;
	}

	get launches() {
		return this.#owner.#launches;
	}

	get isWindowOfOwner() {
		return this.#owner !== this;
	}

	get handle() {
		return this.#handle;
	}

	get headless() {
		return !!this.options.headless;
	}

	get settings() {
		return this.#settings;
	}

	get viewportOffset() {
		return this.#owner.#bars;
	}

	/** The bars measured again (settings.ts, before and after sizing a window for a viewport). */
	set viewportOffset(bars: Bars) {
		this.#owner.#bars = bars;
	}

	// ---- the session ----

	/** The running session, or DeviceDied; throws for an abandoned lease's work. */
	live(): Session {
		checkpoint();
		const o = this.#owner;
		if (!o.#session) throw new DeviceDied('The browser is not running');
		return o.#session;
	}

	/** The session, with this device's window the current one. */
	async on(): Promise<Session> {
		const s = this.live();
		const o = this.#owner;
		if (o.#current !== this.#handle) {
			await s.switchToWindow(this.#handle);
			o.#current = this.#handle;
		}
		return s;
	}

	/** Makes a window of the browser the session's current one. */
	async select(handle: string) {
		await this.live().switchToWindow(handle);
		this.#owner.#current = handle;
	}

	/** Makes the page's window the current one again, after the current one closed. */
	async home() {
		const o = this.#owner;
		o.#current = '';
		await o.on();
	}

	/**
	 * Runs a member's work: a browser or driver that stopped answering becomes DeviceDied. A tab the
	 * page opened that closed itself is no browser gone (closedItself): its window closed, as the
	 * driver says of it, or the iOS device of a tab its inspector lists no more.
	 */
	async guard<T>(work: () => Promise<T>): Promise<T> {
		try {
			return await work();
		} catch (error) {
			if (error instanceof DeviceDied) throw error;
			if (!isDead(error)) throw error;
			if (await this.#closedItself(error))
				throw Error(`The tab's window closed: ${this.engine === 'firefox' ? 'the driver' : 'DevTools'} lists it no more, its browser still answering`, { cause: error });
			throw new DeviceDied(firstLine(error), { cause: error });
		}
	}

	#closedItself(error: unknown): Promise<boolean> {
		const s = this.#owner.#session;
		if (!this.#tab || this.engine === 'safari' || !s) return Promise.resolve(false);
		if (this.engine === 'firefox') {
			const listed = async () => (await within(() => s.getWindowHandles(), 3000, 'The list of windows')).map((id) => ({ id }));
			return closedItself(error, this.#handle, listed);
		}
		return closedItself(error, targetIdOf(this.#handle), () => CdpTarget.targets(this.#debuggerAddress(s), 3000));
	}

	async plan(): Promise<LaunchPlan> {
		const installed = this.options.installed ?? {};
		const t = this.target;
		const s = this.#settings.current;
		return {
			browser: t.browser as DesktopName,
			major: installed.major,
			channel: t.kind === 'desktop' && t.channel === 'beta' ? 'beta' : 'stable',
			binary: installed.binary,
			driver: installed.driver ?? this.runnerDriver(),
			...(this.engine === 'firefox' && { geckodriver: await this.geckodriverVersion() }),
			driverVersion: installed.driverVersion,
			remote: !!(installed.image || this.engine === 'safari'),
			headless: !!this.options.headless,
			profile: this.profileForBrowser(),
			language: this.options.language ?? 'it',
			fontSize: s.fontSize,
			textScale: s.textScale,
			minimumFontSize: s.minimumFontSize,
			scale: this.scale,
			systemScale: this.options.headless ? undefined : this.options.installed?.scaling,
			window: this.usual,
			app: this.#app?.url,
			// Firefox reads these at start: they hold even where BiDi overrides them later.
			...(this.engine === 'firefox' && { prefSettings: s, timeZone: s.timeZone }),
			camera: madeUpCamera(t),
			system: process.platform as LaunchPlan['system']
		};
	}

	/** The version of the geckodriver binary this browser starts with, asked once. */
	async geckodriverVersion(): Promise<string | undefined> {
		const driver = this.options.installed?.driver ?? this.runnerDriver();
		if (!driver) return undefined;
		this.#gecko ??= geckodriverVersionIn((await run(driver, ['--version'], { limit: 60_000 }).catch(() => undefined))?.stdout ?? '') ?? '0.0.0';
		return this.#gecko;
	}

	/** The profile as the browser sees it: inside a Selenium image, the host's folder is mounted. */
	profileForBrowser(): string {
		// A start still running when the device closed finds no profile: an empty one would put the
		// browser's profile in the working folder.
		if (!this.#profile) throw new Error('The browser has no profile: the device was closed');
		return this.options.installed?.image
			? `${CONTAINER_PROFILES}/${basename(this.#profile)}`
			: this.#profile;
	}

	/** The driver GitHub's runner images carry for their own browsers (stable channel only). */
	runnerDriver(): string | undefined {
		const t = this.target;
		if (
			this.options.installed?.binary ||
			(t.kind === 'desktop' && t.channel !== 'stable') ||
			t.kind === 'old' ||
			t.kind === 'other' ||
			this.engine === 'safari'
		)
			return undefined;
		const [variable, name] =
			this.engine === 'firefox'
				? ['GECKOWEBDRIVER', 'geckodriver']
				: t.browser === 'msedge'
					? ['EDGEWEBDRIVER', 'msedgedriver']
					: ['CHROMEWEBDRIVER', 'chromedriver'];
		const folder = process.env[variable];
		if (!folder) return undefined;
		const file = join(folder, name + (process.platform === 'win32' ? '.exe' : ''));
		try {
			readFileSync(file).subarray(0, 1);
			return file;
		} catch {
			return undefined;
		}
	}

	newProfile() {
		if (!this.#profilesRoot) {
			// Never in the results: a job cut off would upload the whole profile with them.
			this.#profilesRoot = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'profiles-'));
			this.#profiles.push(this.#profilesRoot);
		}
		this.#profile = mkdtempSync(join(this.#profilesRoot, `${this.target.browser}-`));
		// A Selenium image's browser runs as the image's own user: it must write the runner's folders.
		if (this.options.installed?.image)
			for (const folder of [this.#profilesRoot, this.#profile]) chmodSync(folder, 0o777);
		this.#printWarm = false;
	}

	/** Starts the browser at an address. A start that fails is tried again; no check ever is. */
	async start(url: string) {
		checkpoint();
		if (!this.#profile) this.newProfile();
		if (!this.options.headless) await ensureScreen();
		let last: unknown;
		for (let attempt = 1; attempt <= 3; attempt++) {
			checkpoint();
			try {
				// A start that hangs (a driver or browser that never answers) is ended and tried again.
				const id = ++this.#starts;
				await within(() => this.startOnce(id), 180_000, 'Starting the browser');
				break;
			} catch (error) {
				last = error;
				console.warn(
					`${this.target.browser} did not start, attempt ${attempt}: ${firstLine(error)}`
				);
				await this.stop();
				if (attempt === 3) throw last;
			}
		}
		this.#launches++;
		const s = this.live();
		this.#handle = await this.#firstTab(s);
		this.#current = this.#handle;
		if (!this.info.browserVersion)
			this.info.browserVersion = String(s.capabilities.browserVersion ?? '');
		// Brave, Vivaldi and Opera open their welcome tabs a moment after the start.
		if (this.target.kind === 'other') await delay(2000);
		if (this.engine === 'chromium' && !this.#app) await this.#blankTab(s);
		await this.#windows.closeOthers(true);
		if (!this.options.headless && !this.#app) {
			await s.setWindowRect(0, 0, this.usual.width, this.usual.height).catch(() => {});
			// Measured again each time a window is sized for a viewport (settings.ts): a bar can come later.
			this.#bars = barsOf(await s.getWindowRect(), await metrics(s));
		}
		this.#startNotes = [];
		if (this.engine === 'safari') {
			await this.#settings.measureMin(s);
			await s.setWindowRect(0, 0, this.usual.width, this.usual.height);
		} else if (!this.#app) await this.checkScreen();
		if (!this.options.headless && !this.#app && isHostedWindows()) {
			this.#notShown = undefined;
			const late = await this.#proveOnScreen(s).catch((error: unknown) => {
				if (!(error instanceof NotShown)) throw error;
				this.#notShown = error.message;
			});
			if (late) this.#startNotes.push(late);
		}
		await this.#settings.emulate(this);
		if (this.viewport || this.#settings.current.zoom !== 100)
			await this.#settings.resize(this, this.viewport);
		if (this.#cpu !== 1) await this.cdp('Emulation.setCPUThrottlingRate', { rate: this.#cpu });
		await this.navigate(url);
		// A first run can open its own tabs late, or take the page's tab over (Edge's new tab page
		// without its policies): named once, like the windows found at start, and the page put back.
		await this.#windows.closeOthers(true);
		const at = await s.getUrl().catch(() => url);
		if (new URL(at).href.split('#')[0] !== new URL(url).href.split('#')[0]) {
			this.#windows.closedAtStart.push(`the page's tab taken over by ${at}, at start`);
			await this.navigate(url);
		}
		// Opera's "Aiutaci a migliorare Opera" comes over the page with the first web page of each start
		// (CI run 51320866412), after the bars were measured on the blank tab: waited for, 3 s at most.
		if (this.target.browser === 'opera' && !this.options.headless && !this.#app) {
			const bar = await this.#settings.settleBars(this);
			const note = bar.came
				? `a bar came over the page ${(bar.ms / 1000).toFixed(1)} s after the first page (the bars above it ${bar.from}, then ${bar.to} CSS pixels high): the window sized again`
				: `no bar came over the page within ${BAR_LIMIT_MS / 1000} s of the first page (the bars above it ${bar.from} CSS pixels high)`;
			this.#startNotes.push(note);
			if (this.#launches > 1) console.log(`opera started again: ${note}`);
		}
	}

	/** Proves that the screen shows this browser's page, on the blank tab, where nothing can cover the markers. */
	#proveOnScreen(s: Session): Promise<string | undefined> {
		return provenOnScreen({
			paint: () => s.executeScript(PAINT_PROOF, []),
			erase: () => s.executeScript(ERASE_PROOF, []),
			picture: async () => grabStill(await this.#place(s)),
			over: () => this.overIt()
		});
	}

	/** Where the browser's window is on the screen, in its pixels. */
	async #place(s: Session): Promise<Region> {
		const rect = await s.getWindowRect();
		return {
			x: Math.max(0, Math.round(rect.x * this.scale)),
			y: Math.max(0, Math.round(rect.y * this.scale)),
			width: Math.round(rect.width * this.scale),
			height: Math.round(rect.height * this.scale)
		};
	}

	/** The windows of other programs that lie over this one (desktop.ts): none but on a hosted Windows. */
	async overIt(): Promise<string[]> {
		if (this.options.headless || !isHostedWindows()) return [];
		return overBrowser(this.target.browser, await this.#place(await this.on()));
	}

	/** Said once (Device.notShown). */
	notShown(): string | undefined {
		const o = this.#owner;
		const why = o.#notShown;
		o.#notShown = undefined;
		return why;
	}

	/** What the last start needed besides opening the address, for the report (Device.startNotes). */
	startNotes(): string[] {
		return [...this.#owner.#startNotes];
	}

	/** A line in the run's log (settings.ts: a bar over the page that came or went). */
	note(text: string) {
		console.log(`${this.info.browser}: ${text}`);
	}

	/** The page's real height in its window (input.ts' `clipped`). */
	shownHeight(): Promise<number> {
		return this.#settings.shownHeight(this);
	}

	async startOnce(id: number) {
		const installed = this.options.installed ?? {};
		if (this.engine === 'safari') await killSafari();
		const caps = capabilities(await this.plan());
		this.#driver = (await this.ownDriver(installed.image)) ?? this.#driver;
		const results = this.options.results && resolve(this.options.results);
		if (results) mkdirSync(results, { recursive: true });
		killDriversOnExit();
		// WebdriverIO starts the driver before the session: a session that fails leaves it running.
		const before = new Set(this.#driver ? [] : childDrivers(await listProcesses()).map((p) => p.pid));
		const session = await this.connect(caps, results).catch(async (error: unknown) => {
			if (!this.#driver) {
				const list = await listProcesses();
				for (const driver of childDrivers(list)) if (!before.has(driver.pid)) killTree(driver, ownChild, list);
			}
			throw error;
		});
		// A start given up on meanwhile: this late session is ended, not used.
		if (id !== this.#starts) {
			await within(() => session.deleteSession(), 15_000, 'Ending the late session').catch(async () => {
				const list = await listProcesses();
				killTree(processAt(session.capabilities['wdio:driverPID' as keyof typeof session.capabilities] as number | undefined, list), ownChild, list);
			});
			throw Error('A start given up on');
		}
		this.#session = session;
		// Firefox's own process, known again by its start should it have to be ended (stop()).
		const firefox = session.capabilities['moz:processID' as keyof typeof session.capabilities];
		this.#browserProcess = typeof firefox === 'number' ? processAt(firefox, await listProcesses()) : undefined;
		await session.setTimeouts(0, 60_000, 30_000);
		await this.#calls.follow(session);
	}

	/** The driver this module starts: a Selenium image's, or Safari's; none where WebdriverIO starts one. */
	async ownDriver(image: string | undefined): Promise<Driver | undefined> {
		if (image) return startSelenium(image, !!this.options.headless, this.#profilesRoot);
		if (this.engine === 'safari') return startSafaridriver();
		return undefined;
	}

	/** A WebdriverIO session, with the driver it starts or the one this module started. */
	connect(caps: ReturnType<typeof capabilities>, results: string | undefined): Promise<Session> {
		return remote({
			capabilities: caps,
			// Failures come back as exceptions: the log would repeat them, and the probes for dialogs.
			logLevel: 'silent',
			cacheDir: this.options.cacheDir,
			...(results && { outputDir: results }),
			// No command waits longer: page calls on classic drivers poll a job instead of waiting.
			connectionRetryTimeout: 90_000,
			connectionRetryCount: 0,
			...(this.#driver && { hostname: '127.0.0.1', port: this.#driver.port, path: '/' })
		});
	}

	/** Ends the session, the browser and the driver, whatever state they are in. */
	async stop() {
		const s = this.#session;
		this.#session = undefined;
		this.#current = '';
		for (const target of this.#cdp.values()) target.close();
		this.#cdp.clear();
		this.#calls.stopped();
		const ended = s
			? await within(() => s.deleteSession(), 15_000, 'Ending the session').then(
					() => true,
					() => false
				)
			: false;
		// A dead or hung browser: its driver, its main process and whatever still holds its profile.
		if (!ended) {
			// From one listing of the processes (a PowerShell one takes seconds), not one per process.
			const list = await listProcesses();
			// Each only while it is still the process the suite started (killTree): Windows reuses pids.
			if (s) {
				killTree(processAt(s.capabilities['wdio:driverPID' as keyof typeof s.capabilities] as number | undefined, list), ownChild, list);
				killTree(this.#browserProcess, () => true, list);
			}
			// Chromium's processes, and those of a browser whose launcher ended first: by its profile.
			if (this.#profile && !this.options.installed?.image)
				for (const leftover of processesWith(this.#profile, list)) killTree(leftover, holding(this.#profile), list);
		}
		if (this.engine === 'safari') await killSafari();
		await this.#driver?.stop();
		this.#driver = undefined;
	}

	async pidOf(s: Session): Promise<number | undefined> {
		const firefox = s.capabilities['moz:processID' as keyof typeof s.capabilities];
		if (typeof firefox === 'number') return firefox;
		if (this.engine !== 'chromium' || !this.#profile || this.options.installed?.image)
			return undefined;
		return processesWith(this.#profile, await listProcesses()).find((p) => p.main)?.pid;
	}

	browserPid() {
		const o = this.#owner;
		return o.#session ? o.pidOf(o.#session) : Promise.resolve(undefined);
	}

	/** A CDP command through chromedriver, to this device's window. */
	async cdp<T = unknown>(command: string, params: object = {}): Promise<T> {
		return (await (await this.on()).sendCommandAndGetResult(command, params)) as T;
	}

	/** Where the driver's Chromium takes DevTools connections. */
	#debuggerAddress(s: Session): string {
		const options = (s.capabilities[
			(this.target.browser === 'msedge'
				? 'ms:edgeOptions'
				: 'goog:chromeOptions') as keyof typeof s.capabilities
		] ?? {}) as { debuggerAddress?: string };
		if (!options.debuggerAddress) throw Error('The driver gave no DevTools address');
		return options.debuggerAddress;
	}

	/**
	 * The window the page takes at start (tabAtStart): in a Chromium, one in a window's tab strip,
	 * made the session's current one where the driver's first window is in none.
	 */
	async #firstTab(s: Session): Promise<string> {
		const first = await s.getWindowHandle();
		if (this.engine !== 'chromium' || this.#app) return first;
		const address = this.#debuggerAddress(s);
		let shown: StartWindow[] = [];
		const look = async () => {
			const handles = await s.getWindowHandles();
			const targets = (await CdpTarget.targets(address)).filter((t) => handles.some((h) => targetIdOf(h) === t.id));
			const inOne = await this.#owner.#tabStrips.inOne(targets, this.#askWindows(address));
			return (shown = handles.map((handle) => {
				const id = targetIdOf(handle);
				return { handle, url: targets.find((t) => t.id === id)?.url ?? '', inStrip: inOne.has(id) };
			}));
		};
		const tab = await tabAtStart(first, look);
		if (tab === first) return first;
		await s.switchToWindow(tab);
		const at = (handle: string) => shown.find((w) => w.handle === handle)?.url || '(no address yet)';
		console.log(`${this.target.browser}'s driver started on ${at(first)}, in no tab strip: the page takes the tab on ${at(tab)}`);
		return tab;
	}

	/** Questions about targets' windows, through one target's DevTools connection (TabStrips). */
	#askWindows(address: string) {
		return async (through: string, ask: (ask: (targetId: string) => Promise<unknown>) => Promise<void>) => {
			const page = await CdpTarget.connect(address, through);
			try {
				await ask((targetId) => page.send('Browser.getWindowForTarget', { targetId }, 10_000));
			} finally {
				page.close();
			}
		};
	}

	/**
	 * Chromium browsers start on a page of their own, which can be a remote one: Edge's new tab page
	 * from ntp.msn.com, heavy, and loading itself again as it signs in. chromedriver holds a tab's
	 * commands until that tab's renderer answers, and on a busy runner Edge's did not in 60 s (CI runs
	 * 50945138036 and 51060324812: "Timed out receiving message from renderer: 60.000" on the start's
	 * first script; locally, a start tab whose script never yields holds the first script for good).
	 * So, before the driver is asked anything about it, the first tab is put on about:blank through
	 * our own DevTools connection, which navigates from the browser's side: the renderer of the page
	 * it leaves need not answer (locally, from a script that never yields, in 1.5 s). The tab stays
	 * the browser's own: Opera does not close its start tab, and Vivaldi's tab strip takes no tab
	 * opened from outside it. A browser that goes on to its start page by itself a moment later is
	 * put back. What the tab showed is said in the log, and a tab that cannot be moved is left where
	 * it is, as before, saying why.
	 */
	async #blankTab(s: Session) {
		if (this.target.browser === 'opera') return this.#ownTab(s);
		const address = this.#debuggerAddress(s);
		const id = targetIdOf(this.#handle);
		const urlOf = async () => (await CdpTarget.targets(address)).find((t) => t.id === id)?.url;
		const shown = new Set<string>();
		const tab = await CdpTarget.connect(address, this.#handle);
		try {
			for (let round = 0; round < 3; round++) {
				const url = await urlOf();
				if (url === undefined) throw Error(`The browser's first tab ${id} is gone`);
				if (url !== 'about:blank') {
					shown.add(url || '(no address yet)');
					await tab.send('Page.navigate', { url: 'about:blank' }, 15_000);
				}
				// On about:blank, and still there a moment later.
				let at: string | undefined;
				for (const until = Date.now() + 10_000; Date.now() < until; await delay(100))
					if ((at = await urlOf()) === 'about:blank') break;
				if (at !== 'about:blank') throw Error(`The browser's first tab did not go to about:blank: it is at ${at}`);
				await delay(1000);
				if ((await urlOf()) === 'about:blank') break;
			}
		} catch (error) {
			// Left as the browser opened it, as before: the start goes on, and says why.
			console.warn(`${this.target.browser} left on its start page ${[...shown].join(', ')}: ${firstLine(error)}`);
			return;
		} finally {
			tab.close();
		}
		console.log(
			`${this.target.browser} started on ${shown.size ? [...shown].join(', then ') + ', put on about:blank' : 'about:blank'}`
		);
	}

	/**
	 * Opera starts on its Speed Dial, and that tab's own contents, moved to a page from outside (by
	 * DevTools or the driver), take the browser down (SIGTRAP) once the page opens a tab: the flows'
	 * E-Learning sign-in, Opera 142 on CI and locally, also with DevTools alone. A person never moves
	 * them: an address typed there loads in Opera's preloaded start page instead, whose tab opens
	 * tabs as any (xdotool, Opera 142). So the page gets a tab of its own, as a person's next one,
	 * and the Speed Dial tab is closed; its contents stay loaded out of sight (Desktop.surfaces).
	 */
	async #ownTab(s: Session) {
		const address = this.#debuggerAddress(s);
		const start = targetIdOf(this.#handle);
		const first = await CdpTarget.connect(address, this.#handle);
		let made: string;
		try {
			({ targetId: made } = await first.send<{ targetId: string }>('Target.createTarget', { url: 'about:blank' }, 15_000));
		} finally {
			first.close();
		}
		const own = await CdpTarget.connect(address, made);
		try {
			await own.send('Target.closeTarget', { targetId: start }, 15_000);
		} finally {
			own.close();
		}
		const handle = (await s.getWindowHandles()).find((h) => targetIdOf(h) === made);
		if (!handle) throw Error(`Opera's new tab ${made} is not among the driver's windows`);
		this.#handle = handle;
		await s.switchToWindow(handle);
		this.#owner.#current = handle;
		console.log('opera started on its Speed Dial: the page has a tab of its own, the Speed Dial tab closed');
	}

	/** Our own DevTools connection to this device's window (Chromium). */
	async devtools(): Promise<CdpTarget> {
		const o = this.#owner;
		const s = this.live();
		const known = o.#cdp.get(this.#handle);
		if (known && !known.closed) return known;
		const target = await CdpTarget.connect(this.#debuggerAddress(s), this.#handle);
		this.#calls.watch(target, this.#handle);
		// Page events tell of dialogs: one already open is told again as the domain is enabled.
		await target.send('Page.enable', {}, 10_000);
		o.#cdp.set(this.#handle, target);
		return target;
	}

	async navigate(url: string) {
		this.#calls.navigated();
		await this.snapshotWindows();
		const s = await this.on();
		await s.navigateTo(url);
		if (this.engine === 'chromium') await untilOpened(s, url);
	}

	/**
	 * The scaling the target asks for must be what the page sees: it is given to Windows itself where
	 * provisioning could give it a virtual display (`installed.scaling`), Chromium then taking it from
	 * the display, and otherwise to the browser (`--force-device-scale-factor`); Firefox is always
	 * given it (`layout.css.devPixelsPerPx`). The screen must have
	 * the resolution provisioning set, and hold, besides the taskbar and at that scaling, the window
	 * and the window of each viewport drawn on the screen below the browser's bars as measured: a
	 * window the screen clips would test a smaller one, and a viewport it clips hides the controls the
	 * suite must find on the screen. Any of them missing fails the start, where the screen was sized
	 * for the run (a Windows runner's display, Linux's virtual screen). It also notes the screen's
	 * room, which windows grow into for viewports larger than their page (settings.ts).
	 */
	async checkScreen() {
		const m = await this.#screenMetrics();
		const ratio = m.ratio;
		// A target at 100% takes the screen's own ratio (a Retina Mac's 2), recorded below.
		if (this.scale !== 1 && Math.abs(ratio - this.scale) > 0.01)
			throw Error(
				`The page sees a pixel ratio of ${ratio}, not the ${this.scale} the target asks for`
			);
		// Where provisioning set the system's scaling (Windows on a virtual display), the page's ratio
		// is the system's: Chromium is not forced to it (capabilities.ts), Firefox's factor repeats it.
		const system = this.options.headless ? undefined : this.options.installed?.scaling;
		if (system !== undefined && Math.abs(ratio - system) > 0.01)
			throw Error(
				`The page sees a pixel ratio of ${ratio}, but provisioning set Windows to ${Math.round(system * 100)}%`
			);
		// Chromium scaled by a factor the system does not have divides the screen's size by it twice
		// (Edge at 125% on Windows at 100%: 1638×921 for 2560×1440), and what the taskbar leaves of it
		// once, as it should: a screen smaller than that is one divided twice. Forced on a system at the
		// same scaling it divides the screen twice too, which is why it is not forced there: a screen
		// that is not the one provisioning set fails below.
		const twice = system === undefined && m.screenWidth < m.availWidth - 1 ? ratio : 1;
		const screen = {
			width: Math.round(m.screenWidth * twice),
			height: Math.round(m.screenHeight * twice)
		};
		const room = {
			x: Math.ceil(m.availLeft),
			y: Math.ceil(m.availTop),
			width: Math.floor(m.availWidth),
			height: Math.floor(m.availHeight)
		};
		this.#settings.room = this.options.headless ? undefined : room;
		const pixels = (s: { width: number; height: number }) => ({
			width: Math.round(s.width * ratio),
			height: Math.round(s.height * ratio)
		});
		const [screenPixels, roomPixels] = [pixels(screen), pixels(room)];
		const wanted = this.options.installed?.screen;
		if (wanted && !this.options.headless) {
			const { width: w, height: h } = screenPixels;
			if (Math.abs(w - wanted.width) > 2 || Math.abs(h - wanted.height) > 2)
				throw Error(
					`The screen is ${w}×${h}, not the ${wanted.width}×${wanted.height} provisioning set`
				);
		}
		if (!this.options.headless && (wanted || ownsScreen())) {
			// Provisioning sets the largest mode offered when none holds them all (two pixels for the
			// rounding of the screen's CSS size).
			const bars = this.#bars;
			const missing = unheld(screenNeeds(this.usual, frameOf(bars), ratio), roomPixels, 2);
			if (missing.length)
				throw Error(
					`The screen, ${sizeText(screenPixels)} (${sizeText(roomPixels)} besides the taskbar), cannot hold at ${Math.round(ratio * 100)}%, below the browser's bars (${bars.left} and ${bars.top} CSS pixels at the side and top): ${missing.join('; ')}. The display offers ${process.platform === 'win32' ? await offeredModes() : sizeText(screenPixels)}`
				);
		}
		// Built afresh from the base description at each start: a relaunch measures again, it never adds.
		this.info.screen = `${this.#screenBase}, screen ${screen.width}×${screen.height} at ${ratio}${m.told ? `, the page told ${m.told}` : ''}`;
	}

	/**
	 * METRICS, with the screen from the browser itself where the page is told another. Brave's
	 * fingerprinting protection, on by default, gives each page a made-up screen, a new one each
	 * launch (1366×768 and 1360×996 on a 1920×1200 Xvfb, 1680×1050 on a 1638×921 Windows screen),
	 * and leaves the window's sizes and the pixel ratio alone. DevTools' Emulation.getScreenInfos
	 * answers what Chrome's page sees (the same size divided twice at a forced scale, Brave 1.101 on
	 * Windows), so checkScreen reads the same on both, and Brave keeps its Shields at their defaults,
	 * as its users have them. The made-up screen is noted beside the real one.
	 */
	async #screenMetrics() {
		const m = await metrics(this.live());
		if (!MADE_UP_SCREEN.has(this.target.browser)) return { ...m, told: '' };
		const { screenInfos: screens } = await this.cdp<{ screenInfos: ScreenInfo[] }>(
			'Emulation.getScreenInfos'
		);
		const rect = screens.length === 1 ? undefined : await this.live().getWindowRect();
		const [x, y] = rect ? [rect.x + rect.width / 2, rect.y + rect.height / 2] : [0, 0];
		const real = rect
			? screens.find((s) => x >= s.left && x < s.left + s.width && y >= s.top && y < s.top + s.height)
			: screens[0];
		if (!real)
			throw Error(
				`The browser names no screen under its window (${JSON.stringify(rect)}): ${JSON.stringify(screens)}`
			);
		return {
			...m,
			screenWidth: real.width,
			screenHeight: real.height,
			availWidth: real.availWidth,
			availHeight: real.availHeight,
			availLeft: real.availLeft,
			availTop: real.availTop,
			told: `${m.screenWidth}×${m.screenHeight}`
		};
	}

	/** Fails unless the browser shows provisioning's policies active. Opera reads none (known). */
	checkPolicies(): Promise<void> {
		return this.guard(() => checkPolicies(this, this.target.browser));
	}

	/** Starts the browser again with its profile, on the page it showed. */
	async relaunch() {
		const url = await (await this.on()).getUrl().catch(() => this.options.blank);
		checkpoint();
		await this.#windows.closeApps();
		await this.stop();
		await this.start(url);
	}

	// ---- the page ----

	open(url: string) {
		return this.guard(() => this.navigate(url));
	}
	back() {
		return this.guard(async () => (this.#calls.navigated(), this.#traverse(await this.on(), 'back')));
	}
	forward() {
		return this.guard(async () => (this.#calls.navigated(), this.#traverse(await this.on(), 'forward')));
	}

	readonly #firefoxHistory = new FirefoxHistory();

	/**
	 * Back or Forward as the browser's buttons do. Firefox's browsingContext.traverseHistory fails
	 * with "History was not updated for index N" when the entry it went to did not stay (the page it
	 * showed went on elsewhere at once): said with where the page is instead.
	 */
	async #traverse(s: Session, way: 'back' | 'forward') {
		// safaridriver carries Back and Forward out without answering (safariDriver.ts).
		if (this.engine === 'safari') {
			const note = await safariHistory(s, way);
			if (note) console.log(note);
			return;
		}
		try {
			if (this.engine === 'firefox' && s.isBidi) await this.#firefoxHistory.go(s, way, this.#handle);
			else await (way === 'back' ? s.back() : s.forward());
		} catch (error) {
			if (isDead(error) || !/History was not updated for index/.test(String(error))) throw error;
			const at = await s.getUrl().then((url) => new URL(url), () => undefined);
			throw Error(`${way === 'back' ? 'Back' : 'Forward'} did not stay on the entry it went to: the page is at ${at ? at.pathname + at.search : 'an address it would not say'} (${firstLine(error)})`);
		}
	}

	/**
	 * Reloads as the reload button does. Chromium's WebDriver refresh is that (CDP Page.reload,
	 * through the service worker); geckodriver's skips the worker, so an offline reload would show
	 * Firefox's error page instead of the worker's copy: there, and on Safari, the page reloads
	 * itself, and the next document is waited for until it is interactive.
	 */
	reload() {
		return this.guard(async () => {
			this.#calls.navigated();
			const s = await this.on();
			if (this.engine === 'chromium') return void (await s.refresh());
			const left = (await s.executeScript(RELOAD, [])) as string;
			const look = async () => {
				checkpoint();
				await delay(100);
				const now = (await s.executeScript(DOCUMENT, []).catch((error: unknown) => {
					if (isDead(error)) throw error;
					return undefined;
				})) as [string, string] | undefined;
				return (now && now[0] !== left && now[1] !== 'loading') || undefined;
			};
			await untilSeen(look, { limit: 60_000, every: 0, late: () => Error('The page did not come back from its reload in 60 s') });
		});
	}

	call<K extends keyof PageApi>(
		name: K,
		args: Parameters<PageApi[K]>,
		options: CallOptions = {}
	): Promise<Awaited<ReturnType<PageApi[K]>>> {
		return this.guard(() => this.callPage(name, args, options)) as Promise<
			Awaited<ReturnType<PageApi[K]>>
		>;
	}

	callPage(name: keyof PageApi, args: unknown[], options: CallOptions = {}): Promise<unknown> {
		return this.#calls.call(this, name, args, options);
	}

	/** Ends the calls still running in this browser's pages (a lease was abandoned). */
	[ABANDON]() {
		const o = this.#owner;
		const s = o.#session;
		if (!s) return;
		const windows = [o, ...o.#windows.apps.filter((a) => a.isWindowOfOwner)];
		for (const w of windows) {
			if (o.engine === 'chromium')
				o.#cdp
					.get(w.#handle)
					?.send('Runtime.evaluate', { expression: `(function () {${ABORT}})()` })
					.catch(() => {});
			else if (s.isBidi)
				s.scriptCallFunction({
					functionDeclaration: `function () {${ABORT}}`,
					awaitPromise: false,
					target: { context: w.#handle }
				}).catch(() => {});
		}
		// Classic drivers: the polling stops at its next step; the page's own deadline ends the call.
	}

	locate(what: { css: string; text?: string }): Promise<Point> {
		return this.guard(() => input.locate(this, what));
	}

	press(what: { css: string; text?: string }): Promise<void> {
		return this.guard(async () => {
			// Armed between the seek and the tap: the count then knows the control, and the seek's scroll is behind it.
			const armed = (await input.press(this, what, () => armClick(this))) ?? null;
			// Ended by its click (devices/clicked.ts), as on the phones: nothing may scroll before it.
			const note = await clicked(this, what, armed);
			if (note) console.log(`${describeControl(what)}: ${note}`);
		});
	}

	fill(what: { css: string }, text: string): Promise<void> {
		return this.guard(() => input.fill(this, what, text));
	}

	swipe(from: Point, to: Point, ms = 300): Promise<void> {
		return this.guard(() => input.swipe(this, from, to, ms));
	}

	screenshot(of: 'viewport' | 'screen'): Promise<Buffer> {
		return this.guard(async () => {
			const s = await this.on();
			// The real screen only where nothing else is on it (film.ts); elsewhere the page's own picture.
			if (of === 'screen' && !this.options.headless && screenMayBeFilmed()) return grabStill(await this.#place(s));
			if (s.isBidi) {
				const { data } = await s.browsingContextCaptureScreenshot({
					context: this.#handle,
					origin: 'viewport'
				});
				return Buffer.from(data, 'base64');
			}
			const png = Buffer.from(await s.takeScreenshot(), 'base64');
			return this.engine === 'safari' ? this.safariViewport(png) : png;
		});
	}

	/** Safari pictures its whole window: the viewport is the part at the bottom, between the borders. */
	async safariViewport(png: Buffer): Promise<Buffer> {
		const { width, height, ratio } = await metrics(await this.on());
		const image = pngSize(png);
		const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
		if (image.width <= w && image.height <= h) return png;
		const size = { width: Math.min(w, image.width), height: Math.min(h, image.height) };
		const x = Math.max(0, Math.floor((image.width - size.width) / 2));
		return cut(await decode(png), { x, y: image.height - size.height, ...size });
	}

	async pdf(): Promise<Printed> {
		const s = await this.on();
		try {
			return Buffer.from(await s.printPage('portrait', 1, true), 'base64');
		} catch (error) {
			if (this.engine !== 'chromium' || isDead(error)) throw error;
		}
		// Older drivers print only headless; CDP prints a window too, from Chromium's headful printing on.
		try {
			const { data } = await this.cdp<{ data: string }>('Page.printToPDF', {
				printBackground: true
			});
			return Buffer.from(data, 'base64');
		} catch (error) {
			if (!printsOnlyHeadless(error)) throw error;
		}
		// Before it (Chrome 91): as a person prints, window.print() saved as PDF (windowPrint.ts; the
		// browser started for it, capabilities.ts).
		const address = this.#debuggerAddress(s);
		const { pdf, ms } = await printByWindow({
			address,
			folder: printFolder(this.#profile),
			warm: this.#printWarm,
			print: (expression) => this.cdp('Runtime.evaluate', { expression })
		}).catch(async (error: unknown) => {
			if (!(error instanceof PrintHangs) || (await this.#leavePrint(address))) throw error;
			throw new DeviceDied(`${error.message}; the browser did not come back from it`, { cause: error });
		});
		this.#printWarm = true;
		const printed: Printed = pdf;
		printed.how = `printed from the window (window.print(), saved as PDF) in ${(ms / 1000).toFixed(1)} s: ${this.info.browser} ${this.info.browserVersion} prints no window over DevTools`;
		return printed;
	}

	/**
	 * Leaves a page whose print never ends, and tells whether the browser came back: Edge 104 can go
	 * down with it, some time after (CI run 51951865907).
	 */
	async #leavePrint(address: string): Promise<boolean> {
		try {
			const page = await CdpTarget.connect(address, this.#handle);
			try {
				await page.send('Page.navigate', { url: 'about:blank' }, 10_000);
			} finally {
				page.close();
			}
			await delay(3000);
			const open = (await CdpTarget.targets(address)).some((t) => /^(?:chrome|edge):\/\/print\//.test(t.url));
			return !open && (await this.alive());
		} catch {
			return false;
		}
	}

	// ---- windows ----

	/** Notes the browser's windows before an action: a window that comes after it is the one it opened. */
	snapshotWindows() {
		return this.#windows.snapshot();
	}

	/**
	 * The handles among these whose DevTools target is the browser's own interface: of type `other`,
	 * or a page in no window's tab strip, as `Browser.getWindowForTarget` tells (TabStrips): the footer
	 * of Chrome's new tab page (Chrome 141), Vivaldi's whole window, Opera's address bar dropdown once
	 * shown and its Speed Dial, kept loaded beside the tabs. Closed, they come back under a new handle.
	 */
	async surfaces(handles: string[]): Promise<Set<string>> {
		if (this.engine !== 'chromium') return new Set();
		const address = this.#debuggerAddress(this.live());
		const targets = (await CdpTarget.targets(address)).filter((t) => handles.some((h) => targetIdOf(h) === t.id));
		const own = await this.#owner.#tabStrips.without(targets, targetIdOf(this.#handle), this.#askWindows(address));
		return new Set(handles.filter((h) => own.has(targetIdOf(h))));
	}

	/** Declines the dialog over this window, if one is open; returns its text. */
	async dismissDialog(): Promise<string | undefined> {
		const s = await this.on();
		try {
			const text = await s.getAlertText();
			await s.dismissAlert();
			this.#calls.answered(this.#handle);
			return text;
		} catch {
			// No dialog open.
			return undefined;
		}
	}

	/**
	 * An installed app: a window of this browser beside the page, with its profile, where the
	 * browser opens one (the browser started again with `--app` hands the address to the running
	 * one); headless browsers do not, so there it is a browser of its own.
	 */
	async openApp(url: string): Promise<Device> {
		if (!this.options.headless) {
			const handle = await this.appWindow(url);
			if (handle) {
				const app = new Desktop(this.target, this.options, { url, owner: this, handle });
				this.#windows.apps.push(app);
				await this.#settings.emulate(app);
				return app;
			}
			console.warn(
				'The browser opened no app window beside its page: the app gets a browser of its own'
			);
		}
		const app = new Desktop(this.target, this.options, { url });
		this.#windows.apps.push(app);
		await app.start(url);
		return app;
	}

	/**
	 * The tab the page opened last, as a device showing that window of this browser, once its
	 * document is interactive. It counts among the device's own windows (no popup to report or
	 * close) and reset closes it.
	 */
	async openedTab(expect?: RegExp): Promise<Device> {
		const handle = await this.#windows.opened(expect);
		const tab = new Desktop(this.target, this.options, {
			url: '',
			owner: this.#owner,
			handle,
			tab: true
		});
		this.#windows.apps.push(tab);
		await untilInteractive(() => tab.on());
		await this.#settings.emulate(tab);
		return tab;
	}

	/** Asks the running browser for an app window; returns its handle, or nothing if none came. */
	appWindow(url: string): Promise<string | undefined> {
		// The driver starts the browser with this `--test-type`. Without it here too, Chromium's warning about
		// `--no-sandbox` (Edge 119, Brave) lands in the app's window: a bar no student has.
		const args = [`--user-data-dir=${this.profileForBrowser()}`, `--app=${url}`, '--test-type=webdriver'];
		return this.#windows.added(async () => {
			if (this.options.installed?.image) {
				await this.#driver?.exec?.(['microsoft-edge', ...args]);
				return true;
			}
			const binary =
				this.options.installed?.binary ??
				processesWith(this.#profile, await listProcesses())
					.filter((p) => p.main)
					.map((p) => executableOf(p.command))[0];
			if (!binary) return false;
			// A start that fails is this call's failure, not an error event nobody listens to.
			const child = spawn(binary, args, { stdio: 'ignore', detached: true });
			await new Promise<void>((started, failed) => {
				child.once('spawn', started);
				child.once('error', (error) => failed(Error(`The browser, ${binary}, did not start for an app window: ${error.message}`)));
			});
			child.unref();
			return true;
		});
	}

	// ---- between scenarios ----

	reset(): Promise<void> {
		return this.guard(async () => {
			if (this.isWindowOfOwner) {
				await this.#settings.resize(this, undefined);
				await this.navigate(this.options.blank);
				await this.#regainFocus();
				return;
			}
			const s = await this.on();
			await this.dismissDialog();
			await this.#windows.closeApps();
			await this.#windows.closeOthers();
			const relaunch = this.#settings.restore();
			this.viewport = undefined;
			this.#cpu = 1;
			if (relaunch) {
				checkpoint();
				await this.stop();
				await this.start(this.options.blank);
				return;
			}
			await this.#settings.emulate(this);
			if (this.engine === 'chromium') await this.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
			await this.#settings.resize(this, undefined);
			if (!this.options.headless && !this.#app)
				await s.setWindowRect(0, 0, this.usual.width, this.usual.height).catch(() => {});
			await this.navigate(this.options.blank);
			await this.#regainFocus();
		});
	}

	/**
	 * Gives the page back the focus it had as the browser started, should it have none. A Tab that left
	 * a dialog for the browser's own interface (a dialog failing the keyboard walk) leaves it there, and
	 * WebDriver's keys, clicks and same-origin documents never bring it back; switching to the page's
	 * window again does (measured on 24 Dec 2026 in Firefox, Edge and Chrome, headless). The reset's
	 * blank page gave it back by itself in the same measurements: this is a check, and the switch is
	 * logged when it is needed. Not an error when the page stays unfocused: Chrome 91 drawn under Xvfb,
	 * with no window manager to give its window the focus, has none from its start (its very first
	 * reset, before any scenario, logs it), and its keyboard checks pass all the same.
	 * Chrome 160 and later no longer give it back on the switch: the page then has no focus on its next
	 * document, and a field focused by script matches no :focus, though the page may say it has the focus
	 * right after the switch. DevTools' bringToFront does, in Chrome 159, 160 and 161 alike (measured on
	 * 29 Dec 2026 with each one's own driver): in Chromium it is asked after every switch, and said in the line.
	 */
	async #regainFocus(): Promise<void> {
		const s = this.live();
		const focused = async () => (await s.executeScript('return document.hasFocus()', [])) === true;
		if (await focused()) return;
		await s.switchToWindow(this.#handle);
		let after = await focused();
		let how = 'switched to its window again';
		if (this.engine === 'chromium') {
			await this.cdp('Page.bringToFront').catch(() => {});
			after = await focused();
			how += ' and brought it to the front by DevTools';
		}
		console.warn(`${this.target.browser}: the page had no focus after the reset; ${how}, ${after ? 'which gave it back' : 'and it still has none'}`);
	}

	async alive(): Promise<boolean> {
		const o = this.#owner;
		const s = o.#session;
		if (!s) return false;
		try {
			if (this.isWindowOfOwner && !(await s.getWindowHandles()).includes(this.#handle))
				return false;
			// A script, not a handle: a driver answers for a window from memory after its browser died.
			await within(() => s.executeScript('return 1', []), 10_000, 'The browser');
			return true;
		} catch (error) {
			// A dialog over the page: the browser answers, it only waits for the dialog.
			return /unexpected alert open/i.test(String(error));
		}
	}

	async restart(): Promise<void> {
		if (this.isWindowOfOwner) return this.#owner.restart();
		await this.#windows.closeApps();
		await this.stop();
		// A fresh profile: the one the dead browser left may be what killed it.
		this.newProfile();
		this.#settings.afresh();
		this.viewport = undefined;
		this.#cpu = 1;
		await this.start(this.options.blank);
	}

	async reopen(url: string): Promise<void> {
		if (this.#tab)
			throw new Unsupported(
				'A tab the page opened is not reopened by itself: the page opens it again'
			);
		if (this.isWindowOfOwner) {
			// The installed app started fresh: its window closed, and a new one asked for.
			await this.closeWindow();
			const handle = await this.#owner.appWindow(url);
			if (!handle) throw Error('The browser opened no app window');
			this.#handle = handle;
			this.viewport = undefined;
			await this.#settings.emulate(this);
			return;
		}
		await this.#windows.closeApps();
		await this.stop();
		await this.start(url);
	}

	/** A new tab first, or closing the only one would end the browser. */
	async renewTab(url: string) {
		const s = await this.on();
		const old = this.#handle;
		const { handle } = await s.createWindow('tab');
		this.#cdp.get(old)?.close();
		this.#cdp.delete(old);
		await this.select(old);
		await s.closeWindow();
		this.#handle = handle;
		await this.home();
		await this.#settings.emulate(this);
		if (this.viewport || this.#settings.current.zoom !== 100)
			await this.#settings.resize(this, this.viewport);
		if (this.#cpu !== 1) await this.cdp('Emulation.setCPUThrottlingRate', { rate: this.#cpu });
		await this.navigate(url);
	}

	async closeWindow() {
		const o = this.#owner;
		if (!o.#session) return;
		o.#cdp.get(this.#handle)?.close();
		o.#cdp.delete(this.#handle);
		await this.on()
			.then((s) => s.closeWindow())
			.catch(() => {});
		o.#current = '';
		await o.on().catch(() => {});
	}

	async close(): Promise<void> {
		if (this.isWindowOfOwner) {
			await this.closeWindow();
			const apps = this.#windows.apps;
			const at = apps.indexOf(this);
			if (at >= 0) apps.splice(at, 1);
			return;
		}
		await this.#windows.closeApps();
		if (this.#filming) await this.#filming.stop();
		await this.stop();
		for (const folder of this.#profiles.splice(0))
			try {
				rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
			} catch (error) {
				// A helper process of the browser can hold a file a moment longer: a temporary folder stays.
				console.warn(`The profiles in ${folder} stay: ${firstLine(error)}`);
			}
		this.#profile = '';
		this.#profilesRoot = '';
		if (!this.#app && ownsScreen() && !this.options.headless) stopScreen();
	}

	lease(): Device & { abandon(): void } {
		return lease(this);
	}
}

/** For the tests that stand a session in for the browser's (fixtures/standIn.ts). */
export const internals = { Desktop };

/** Starts a desktop browser for a target, on the blank page, with the configuration's settings. */
export async function launch(
	target: DesktopTarget,
	options: LaunchOptions
): Promise<DesktopDevice> {
	if (target.browser === 'safari') {
		const settings = { ...DEFAULT_SETTINGS, ...options.settings };
		const unsupported = (['fontSize', 'minimumFontSize', 'textScale', 'zoom'] as const).filter(
			(k) => settings[k] !== DEFAULT_SETTINGS[k]
		);
		if (unsupported.length)
			throw new Unsupported(
				`Safari cannot be set to these through WebDriver: ${unsupported.join(', ')}`
			);
	}
	const device = new Desktop(target, options);
	try {
		await device.start(options.blank);
	} catch (error) {
		await device.close().catch(() => {});
		throw error;
	}
	return device;
}
