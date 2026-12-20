// A desktop browser as a Device: Chrome, Edge, Brave, Vivaldi and Opera through their drivers and
// CDP, Firefox through geckodriver and BiDi (from 128; before it, prefs and its frame script),
// Safari through its own safaridriver. See ../device.ts for what each member promises, scripts.ts
// for everything sent to a page besides its bundle, and lease.ts for abandoned scenarios.
//
// Page calls never repeat and never hold the driver: Chromium calls go through a DevTools
// connection of our own (cdp.ts) and check the document they were meant for; Firefox's are pinned
// to the document's realm, whose end counts as an unload; classic WebDriver starts a job in the page
// and polls it. An installed app window shares the browser and its profile where the browser can
// open one beside the page (Chrome and Edge with a window); otherwise it is a browser of its own.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir, version as osVersion } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { remote } from 'webdriverio';
import type { TargetOf } from '../../config/schema.ts';
import type { PageApi } from '../../page/index.ts';
import {
	DeviceDied,
	Unsupported,
	type CallOptions,
	type Device,
	type DeviceInfo,
	type Point,
	type Settings
} from '../device.ts';
import { findMarkers } from '../native.ts';
import {
	capabilities,
	engineOf,
	geckodriverVersionIn,
	usesBidi,
	type DesktopName,
	type Engine,
	type LaunchPlan
} from './capabilities.ts';
import { CdpTarget, targetIdOf } from './cdp.ts';
import { firstLine, isDead, isUnloaded, isUnsupported } from './errors.ts';
import { Film, grabStill, type Region } from './film.ts';
import { ABANDON, checkpoint, lease } from './lease.ts';
import { effectiveFontSize, fixedFontSize } from './prefs.ts';
import {
	CONTAINER_PROFILES,
	childDrivers,
	ensureScreen,
	killDriversOnExit,
	killSafari,
	killTree,
	ownsScreen,
	startSafaridriver,
	startSelenium,
	stopScreen,
	type Driver
} from './processes.ts';
import type { Installed } from './provision.ts';
import {
	ABORT,
	CALL,
	DOCUMENT,
	FIREFOX_FRAME,
	keyCode,
	METRICS,
	ORIGIN,
	PLACE,
	POLL,
	RELOAD,
	START
} from './scripts.ts';

export type DesktopTarget =
	TargetOf<'desktop'> | TargetOf<'old'> | TargetOf<'other'> | TargetOf<'sweep'>;

export interface LaunchOptions {
	/** The suite's blank page (`/__ci/blank`): where `reset` and `restart` leave the tab. */
	blank: string;
	/** What provisioning installed; absent: the system's own browser. */
	installed?: Installed;
	/** No window on any screen (local tests). CI runs headful: films and stills see the browser's bars. */
	headless?: boolean;
	/** Where drivers write their logs and profiles live; absent: no logs, profiles in the temp folder. */
	results?: string;
	/** Where WebdriverIO keeps drivers and browsers it fetches. */
	cacheDir?: string;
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

/** What a scenario starts from when the configuration says nothing. */
export const DEFAULT_SETTINGS: Settings = {
	colorScheme: 'light',
	reducedMotion: false,
	forcedColors: false,
	// Where the students are; time-zone scenarios set their own.
	timeZone: 'Europe/Rome',
	textScale: 1,
	zoom: 100,
	pointer: 'fine',
	desktopSite: true,
	fontSize: 16,
	minimumFontSize: 0
};

/** A page call made while one of the page's dialogs (alert, confirm, prompt) is open. */
export class DialogOpen extends Error {
	override name = 'DialogOpen';
	readonly text: string;
	constructor(text: string) {
		super(`A dialog is open over the page: "${text}"`);
		this.text = text;
	}
}

/** Policies each browser must show active once provisioning wrote them (`checkPolicies`). */
export const EXPECTED_POLICIES: Record<'chromium' | 'firefox', string[]> = {
	chromium: ['TranslateEnabled', 'PasswordManagerEnabled', 'BrowserSignin'],
	firefox: ['PasswordManagerEnabled', 'OfferToSaveLogins', 'DisableTelemetry']
};

/** The id in a WebDriver element reference. */
function elementId(reference: object): string {
	return (reference as Record<string, string>)['element-6066-11e4-a52e-4f735466cecf']!;
}

function describe(what: { css: string; text?: string }) {
	return what.text ? `${what.css} "${what.text}"` : what.css;
}

function withTimeout<T>(promise: Promise<T>, ms: number, error: () => Error): Promise<T> {
	let timer: NodeJS.Timeout;
	return Promise.race([
		promise,
		new Promise<never>((_, reject) => {
			timer = setTimeout(() => reject(error()), ms);
		})
	]).finally(() => clearTimeout(timer));
}

/** The system in words: `Windows Server 2025 Datacenter`, `Ubuntu 24.04.1 LTS`, `macOS 15.5`. */
function systemName(): string {
	if (process.platform === 'linux')
		try {
			return (
				readFileSync('/etc/os-release', 'utf8').match(/^PRETTY_NAME="?([^"\n]+)/m)?.[1] ?? 'Linux'
			);
		} catch {
			return 'Linux';
		}
	if (process.platform === 'darwin')
		return 'macOS ' + spawnSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).stdout.trim();
	return osVersion();
}

/** Processes whose command line names a folder, with whether each is a browser's main process. */
function processesWith(folder: string): { pid: number; main: boolean; command: string }[] {
	const lines =
		process.platform === 'win32'
			? spawnSync(
					'powershell',
					[
						'-NoProfile',
						'-Command',
						'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }'
					],
					{ encoding: 'utf8', maxBuffer: 1 << 26 }
				).stdout
			: spawnSync('ps', ['-eo', 'pid=,args='], { encoding: 'utf8', maxBuffer: 1 << 26 }).stdout;
	const found: { pid: number; main: boolean; command: string }[] = [];
	for (const line of lines.split('\n')) {
		const m = line.trim().match(/^(\d+) (.*)$/);
		if (!m || !m[2]!.includes(folder)) continue;
		found.push({
			pid: Number(m[1]),
			main: !/--type=|-contentproc|chromedriver|msedgedriver|geckodriver/.test(m[2]!),
			command: m[2]!
		});
	}
	return found;
}

/** The executable a command line starts (quoted on Windows when its path has spaces). */
export function executableOf(command: string): string {
	return command.startsWith('"')
		? command.slice(1, command.indexOf('"', 1))
		: command.split(' ')[0]!;
}

/** Whether a policy page's text shows each expected policy; returns the missing ones. */
export function missingPolicies(text: string, expected: string[]): string[] {
	return expected.filter((name) => !new RegExp(`(^|\\W)${name}(\\W|$)`).test(text));
}

/**
 * The policies chrome://policy does not show active: missing, or with a status other than OK (an
 * error, ignored, a conflict). Each row reads name, value, scope, level and status in its text; the
 * status is looked for in the lines after the name.
 */
export function inactivePolicies(text: string, expected: string[]): string[] {
	const lines = text
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
	const trouble =
		/error|errore|ignor|warning|avviso|conflict|conflitto|deprecat|obsolet|unknown|sconosciut|non valid|invalid/i;
	return expected.filter((name) => {
		const at = lines.indexOf(name);
		if (at < 0) return true;
		for (const line of lines.slice(at + 1, at + 14)) {
			if (/^ok$/i.test(line)) return false;
			if (trouble.test(line) || expected.includes(line)) return true;
		}
		return true;
	});
}

type Session = WebdriverIO.Browser;
type Viewport = { width: number; height: number; devicePixelRatio?: number };
type Answer = { missing?: boolean; moved?: boolean; state?: string; value?: unknown };

/** Settings Chromium reads only at start; the rest change at once through CDP. */
const CHROMIUM_LAUNCH_ONLY: (keyof Settings)[] = ['minimumFontSize'];
/** Settings Firefox reads only from prefs at start: its text sizes, and every one before BiDi. */
const FIREFOX_LAUNCH_ONLY: (keyof Settings)[] = ['fontSize', 'textScale', 'minimumFontSize'];
const FIREFOX_EMULATED: (keyof Settings)[] = [
	'colorScheme',
	'reducedMotion',
	'forcedColors',
	'pointer',
	'timeZone'
];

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
	readonly install?: Device['install'];
	readonly opened?: Device['opened'];
	readonly film?: Device['film'];

	/** The device whose browser this one shows a window of: itself, or the page's for an app window. */
	readonly #owner: Desktop;
	/** An installed app: its address (a window beside the page, or a browser of its own). */
	readonly #app?: { url: string };
	/** The window this device shows. */
	#handle = '';
	#viewport?: Viewport;

	// The browser's own state, kept on the owner.
	#session?: Session;
	#driver?: Driver;
	#current = '';
	#profile = '';
	#profilesRoot = '';
	readonly #profiles: string[] = [];
	readonly #defaults: Settings;
	#settings: Settings;
	#cpu = 1;
	#scriptTimeout = 0;
	#baseRatio = 1;
	#launchOnly = new Set<keyof Settings>();
	#closedAtStart: string[] = [];
	/** Windows of this browser the device owns besides the page: app windows and opened tabs. */
	readonly #apps: Desktop[] = [];
	/** The browser's windows as they were before the last action that could open one. */
	#known = new Set<string>();
	/** Whether this device is a tab the page opened (`opened()`). */
	readonly #tab: boolean;
	readonly #cdp = new Map<string, CdpTarget>();
	/** Firefox: the documents (realms) calls are waiting in, and what ends each wait. */
	/**
	 * Calls waiting in a page, by what ends them: a realm (Firefox's document), a window. Each ends
	 * with the error its event means (an unload, a dialog).
	 */
	readonly #waiting = new Map<string, Set<(error: Error) => void>>();
	/** Firefox: documents calls saw unload (a cached one keeps its realm), never called again. */
	readonly #endedRealms = new Set<string>();
	/** Dialogs open now, by window, with their text. */
	readonly #dialogs = new Map<string, string>();
	/** Firefox: the settings its BiDi overrides as media features. */
	readonly #overridable = new Set<keyof Settings>();
	#filming?: Film;
	#min = { width: 1, height: 1 };
	#bars = { left: 0, top: 0 };
	#launches = 0;
	/** Starts asked for, so that one given up on knows it. */
	#starts = 0;
	/** The screen in words, before what each start measures. */
	#screenBase = '';
	#gecko?: string;
	#jobs = 0;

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
		this.#defaults = { ...DEFAULT_SETTINGS, ...options.settings };
		this.#settings = { ...this.#defaults };
		this.#baseRatio = this.scale;
		const installed = options.installed ?? {};
		const usual = this.usual;
		this.#screenBase = `${usual.width}×${usual.height} window${this.scale !== 1 ? ` at ${Math.round(this.scale * 100)}%` : ''}${options.headless ? ', headless' : ''}${app?.tab ? ', opened tab' : app ? ', installed app' : ''}`;
		for (const key of this.engine === 'chromium'
			? CHROMIUM_LAUNCH_ONLY
			: this.engine === 'firefox'
				? FIREFOX_LAUNCH_ONLY
				: [])
			this.#launchOnly.add(key);
		if (this.engine === 'firefox' && !usesBidi('firefox', installed.major))
			for (const key of FIREFOX_EMULATED) this.#launchOnly.add(key);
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

		const owner = this.#owner;
		this.window = {
			resize: (width, height, devicePixelRatio) =>
				this.guard(() => this.resize({ width, height, devicePixelRatio })),
			get min() {
				return owner.#min;
			},
			emulated: this.engine !== 'safari'
		};
		this.key = (key) => this.guard(() => this.keys([keyCode(key)]));
		const sameBrowserApp = !!app?.owner;
		if (this.engine !== 'safari') this.print = () => this.guard(() => this.pdf());
		if (sameBrowserApp) return;
		// What follows belongs to a browser, not to an app window beside its page.
		if (this.engine !== 'safari')
			this.apply = (settings) => this.guard(() => this.change(settings));
		this.popups = {
			answer: () => this.guard(() => this.answer()),
			windows: () => this.guard(async () => (await this.others()).map((w) => w.name))
		};
		if (this.engine !== 'safari') this.inspect = (url) => this.guard(() => this.readPage(url));
		this.opened = () => this.guard(() => this.openedTab());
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
		if (!options.headless && !app) {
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

	get usual() {
		return this.options.window ?? { width: 1280, height: 800 };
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

	/** Runs a member's work: a browser or driver that stopped answering becomes DeviceDied. */
	async guard<T>(work: () => Promise<T>): Promise<T> {
		try {
			return await work();
		} catch (error) {
			if (error instanceof DeviceDied) throw error;
			if (isDead(error)) throw new DeviceDied(firstLine(error), { cause: error });
			throw error;
		}
	}

	plan(): LaunchPlan {
		const installed = this.options.installed ?? {};
		const t = this.target;
		const s = this.#settings;
		return {
			browser: t.browser as DesktopName,
			major: installed.major,
			channel: t.kind === 'desktop' && t.channel === 'beta' ? 'beta' : 'stable',
			binary: installed.binary,
			driver: installed.driver ?? this.runnerDriver(),
			...(this.engine === 'firefox' && { geckodriver: this.geckodriverVersion() }),
			driverVersion: installed.driverVersion,
			remote: !!(installed.image || this.engine === 'safari'),
			headless: !!this.options.headless,
			profile: this.profileForBrowser(),
			language: this.options.language ?? 'it',
			fontSize: s.fontSize,
			textScale: s.textScale,
			minimumFontSize: s.minimumFontSize,
			scale: this.scale,
			window: this.usual,
			app: this.#app?.url,
			// Firefox reads these at start: they hold even where BiDi overrides them later.
			...(this.engine === 'firefox' && { prefSettings: s, timeZone: s.timeZone }),
			system: process.platform as LaunchPlan['system']
		};
	}

	/** The version of the geckodriver binary this browser starts with, asked once. */
	geckodriverVersion(): string | undefined {
		const driver = this.options.installed?.driver ?? this.runnerDriver();
		if (!driver) return undefined;
		this.#gecko ??=
			geckodriverVersionIn(spawnSync(driver, ['--version'], { encoding: 'utf8' }).stdout ?? '') ??
			'0.0.0';
		return this.#gecko;
	}

	/** The profile as the browser sees it: inside a Selenium image, the host's folder is mounted. */
	profileForBrowser(): string {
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
			const base = this.options.results ? resolve(this.options.results) : tmpdir();
			mkdirSync(base, { recursive: true });
			this.#profilesRoot = mkdtempSync(join(base, 'profiles-'));
			this.#profiles.push(this.#profilesRoot);
		}
		this.#profile = mkdtempSync(join(this.#profilesRoot, `${this.target.browser}-`));
		// A Selenium image's browser runs as the image's own user: it must write the runner's folders.
		if (this.options.installed?.image)
			for (const folder of [this.#profilesRoot, this.#profile]) chmodSync(folder, 0o777);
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
				await withTimeout(this.startOnce(id), 180_000, () =>
					Error('The browser did not start in 180 s')
				);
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
		this.#handle = await s.getWindowHandle();
		this.#current = this.#handle;
		if (!this.info.browserVersion)
			(this.info as { browserVersion: string }).browserVersion = String(
				s.capabilities.browserVersion ?? ''
			);
		// Brave, Vivaldi and Opera open their welcome tabs a moment after the start.
		if (this.target.kind === 'other') await delay(2000);
		await this.closeOthers(true);
		if (!this.options.headless && !this.#app) {
			await s.setWindowRect(0, 0, this.usual.width, this.usual.height).catch(() => {});
			const rect = await s.getWindowRect();
			const [width, height] = (await s.executeScript(METRICS, [])) as number[];
			const left = Math.max(0, (rect.width - width!) / 2);
			this.#bars = { left, top: Math.max(0, rect.height - height! - left) };
		}
		if (this.engine === 'safari') await this.measureMin();
		else if (!this.#app) await this.checkScreen();
		await this.emulate();
		if (this.#viewport || this.#settings.zoom !== 100) await this.resize(this.#viewport);
		if (this.#cpu !== 1) await this.cdp('Emulation.setCPUThrottlingRate', { rate: this.#cpu });
		await this.navigate(url);
		// A first run can open its own tabs late, or take the page's tab over (Edge's new tab page
		// without its policies): named once, like the windows found at start, and the page put back.
		await this.closeOthers(true);
		const at = await s.getUrl().catch(() => url);
		if (new URL(at).href.split('#')[0] !== new URL(url).href.split('#')[0]) {
			this.#closedAtStart.push(`the page's tab taken over by ${at}, at start`);
			await this.navigate(url);
		}
	}

	async startOnce(id: number) {
		const installed = this.options.installed ?? {};
		if (this.engine === 'safari') await killSafari();
		const caps = capabilities(this.plan());
		if (installed.image)
			this.#driver = await startSelenium(
				installed.image,
				!!this.options.headless,
				this.#profilesRoot
			);
		if (this.engine === 'safari') this.#driver = await startSafaridriver();
		const results = this.options.results && resolve(this.options.results);
		if (results) mkdirSync(results, { recursive: true });
		killDriversOnExit();
		// WebdriverIO starts the driver before the session: a session that fails leaves it running.
		const before = new Set(this.#driver ? [] : childDrivers());
		const session = await this.connect(caps, results).catch((error: unknown) => {
			if (!this.#driver) for (const pid of childDrivers()) if (!before.has(pid)) killTree(pid);
			throw error;
		});
		// A start given up on meanwhile: this late session is ended, not used.
		if (id !== this.#starts) {
			await withTimeout(session.deleteSession(), 15_000, () => Error('hung')).catch(() => {
				killTree(
					session.capabilities['wdio:driverPID' as keyof typeof session.capabilities] as
						number | undefined
				);
			});
			throw Error('A start given up on');
		}
		this.#session = session;
		await this.#session.setTimeouts(0, 60_000, 30_000);
		this.#scriptTimeout = 30_000;
		if (this.#session.isBidi) {
			const s = this.#session;
			// WebdriverIO dismisses every dialog of a BiDi session unless someone listens for them: this
			// listener keeps them open, so that a call fails naming one and `popups.answer` declines it.
			s.on('dialog', () => {});
			// Each event on its own: a release that lacks one still gets the others.
			for (const event of [
				'script.realmDestroyed',
				'browsingContext.navigationStarted',
				'browsingContext.userPromptOpened',
				'browsingContext.userPromptClosed'
			])
				await withTimeout(s.sessionSubscribe({ events: [event] }), 10_000, () =>
					Error('hung')
				).catch(() => {});
			const unloaded = () =>
				Error('The document unloaded: its realm ended, or its window navigated');
			s.on('script.realmDestroyed', ({ realm }: { realm: string }) =>
				this.endWaits(realm, unloaded())
			);
			// A document kept in the back-forward cache keeps its realm: the navigation is the unload.
			s.on('browsingContext.navigationStarted', ({ context }: { context: string }) =>
				this.endWaits(context, unloaded())
			);
			s.on(
				'browsingContext.userPromptOpened',
				({ context, message }: { context: string; message?: string }) => {
					this.#dialogs.set(context, message ?? '');
					this.endWaits(context, new DialogOpen(message ?? ''));
				}
			);
			s.on('browsingContext.userPromptClosed', ({ context }: { context: string }) => {
				this.#dialogs.delete(context);
			});
		}
	}

	/** A WebdriverIO session, with the driver it starts or the one this module started. */
	connect(caps: ReturnType<typeof capabilities>, results: string | undefined): Promise<Session> {
		return remote({
			capabilities: caps,
			// Failures come back as exceptions: the log would repeat them, and the probes for dialogs.
			logLevel: 'silent',
			cacheDir: this.options.cacheDir ?? join(tmpdir(), 'mybicocca-browsers'),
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
		for (const key of [...this.#waiting.keys()])
			this.endWaits(key, new DeviceDied('The browser was stopped'));
		this.#dialogs.clear();
		const ended = s
			? await withTimeout(s.deleteSession(), 15_000, () => Error('deleteSession hung')).then(
					() => true,
					() => false
				)
			: false;
		// A dead or hung browser: its driver, its main process and whatever still holds its profile.
		if (!ended) {
			if (s) {
				killTree(
					s.capabilities['wdio:driverPID' as keyof typeof s.capabilities] as number | undefined
				);
				killTree(await this.pidOf(s).catch(() => undefined));
			}
			if (this.#profile && !this.options.installed?.image)
				for (const leftover of processesWith(this.#profile)) killTree(leftover.pid);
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
		return processesWith(this.#profile).find((p) => p.main)?.pid;
	}

	browserPid() {
		const o = this.#owner;
		return o.#session ? o.pidOf(o.#session) : Promise.resolve(undefined);
	}

	/** A CDP command through chromedriver, to this device's window. */
	async cdp<T = unknown>(command: string, params: object = {}): Promise<T> {
		return (await (await this.on()).sendCommandAndGetResult(command, params)) as T;
	}

	/** Our own DevTools connection to this device's window (Chromium). */
	async devtools(): Promise<CdpTarget> {
		const o = this.#owner;
		const s = this.live();
		const known = o.#cdp.get(this.#handle);
		if (known && !known.closed) return known;
		const options = (s.capabilities[
			(this.target.browser === 'msedge'
				? 'ms:edgeOptions'
				: 'goog:chromeOptions') as keyof typeof s.capabilities
		] ?? {}) as { debuggerAddress?: string };
		if (!options.debuggerAddress) throw Error('The driver gave no DevTools address');
		const target = await CdpTarget.connect(options.debuggerAddress, this.#handle);
		const handle = this.#handle;
		target.on('Page.javascriptDialogOpening', ({ message }) => {
			o.#dialogs.set(handle, String(message ?? ''));
			this.endWaits(handle, new DialogOpen(String(message ?? '')));
		});
		target.on('Page.javascriptDialogClosed', () => o.#dialogs.delete(handle));
		// Page events tell of dialogs: one already open is told again as the domain is enabled.
		await target.send('Page.enable', {}, 10_000);
		o.#cdp.set(this.#handle, target);
		return target;
	}

	async navigate(url: string) {
		this.navigated();
		await this.snapshotWindows();
		await (await this.on()).navigateTo(url);
	}

	// ---- the browser's screen and policies, checked at each start ----

	/**
	 * The scaling the target asks for must be what the page sees: the system's scaling is given to the
	 * browser (`--force-device-scale-factor`, `layout.css.devPixelsPerPx`), and the screen must have
	 * the resolution provisioning set. Either missing fails the start.
	 */
	async checkScreen() {
		const s = this.live();
		const [, , ratio, width, height] = (await s.executeScript(METRICS, [])) as number[];
		// A target at 100% takes the screen's own ratio (a Retina Mac's 2), recorded below.
		if (this.scale !== 1 && Math.abs(ratio! - this.scale) > 0.01)
			throw Error(
				`The page sees a pixel ratio of ${ratio}, not the ${this.scale} the target asks for`
			);
		const wanted = this.options.installed?.screen;
		if (wanted && !this.options.headless) {
			const [w, h] = [Math.round(width! * ratio!), Math.round(height! * ratio!)];
			if (Math.abs(w - wanted.width) > 2 || Math.abs(h - wanted.height) > 2)
				throw Error(
					`The screen is ${w}×${h}, not the ${wanted.width}×${wanted.height} provisioning set`
				);
		}
		// Built afresh from the base description at each start: a relaunch measures again, it never adds.
		(this.info as { screen: string }).screen =
			`${this.#screenBase}, screen ${width}×${height} at ${ratio}`;
	}

	/** Fails unless the browser shows provisioning's policies active. Opera reads none (known). */
	checkPolicies(): Promise<void> {
		return this.guard(() => this.readPolicies());
	}

	async readPolicies() {
		if (this.engine === 'safari' || this.target.browser === 'opera') return;
		const firefox = this.engine === 'firefox';
		const text = await this.readPage(firefox ? 'about:policies' : 'chrome://policy');
		// Firefox's policy service lists only the policies in effect; chrome://policy lists each with
		// its status.
		const missing = firefox
			? missingPolicies(text, EXPECTED_POLICIES.firefox)
			: inactivePolicies(text, EXPECTED_POLICIES.chromium);
		if (missing.length)
			throw Error(`The browser does not show these policies active: ${missing.join(', ')}`);
	}

	// ---- settings, windows and emulation ----

	/** Puts every runtime setting into this device's window as they stand. */
	async emulate() {
		const s = this.#owner.#settings;
		const launchOnly = this.#owner.#launchOnly;
		if (this.engine === 'chromium') {
			await this.cdp('Emulation.setEmulatedMedia', {
				media: '',
				features: [
					{ name: 'prefers-color-scheme', value: s.colorScheme },
					{ name: 'prefers-reduced-motion', value: s.reducedMotion ? 'reduce' : 'no-preference' },
					{ name: 'forced-colors', value: s.forcedColors ? 'active' : 'none' }
				]
			});
			await this.cdp('Emulation.setTimezoneOverride', { timezoneId: s.timeZone });
			const coarse = s.pointer === 'coarse';
			await this.cdp('Emulation.setTouchEmulationEnabled', {
				enabled: coarse,
				...(coarse && { maxTouchPoints: 5 })
			});
			if (!launchOnly.has('fontSize'))
				try {
					const standard = effectiveFontSize(s);
					await this.cdp('Page.setFontSizes', {
						fontSizes: { standard, fixed: fixedFontSize(standard) }
					});
				} catch (error) {
					if (!isUnsupported(error) && !/not found|wasn't found/i.test(String(error))) throw error;
					// This release sets them in its profile only, at start.
					launchOnly.add('fontSize');
					launchOnly.add('textScale');
				}
		}
		const session = this.live();
		if (this.engine === 'firefox' && session.isBidi) {
			const contexts = [this.#handle];
			// Each media feature this Firefox overrides through BiDi, found out once per feature: the
			// others it reads from prefs, at start (Firefox 162 overrides the colour scheme only).
			const coarse = s.pointer === 'coarse';
			const features: Partial<Record<keyof Settings, Record<string, string>>> = {
				colorScheme: { 'prefers-color-scheme': s.colorScheme },
				reducedMotion: { 'prefers-reduced-motion': s.reducedMotion ? 'reduce' : 'no-preference' },
				forcedColors: { 'forced-colors': s.forcedColors ? 'active' : 'none' },
				pointer: {
					pointer: coarse ? 'coarse' : 'fine',
					'any-pointer': coarse ? 'coarse' : 'fine',
					hover: coarse ? 'none' : 'hover',
					'any-hover': coarse ? 'none' : 'hover'
				}
			};
			const known = this.#owner.#overridable;
			for (const key of Object.keys(features) as (keyof Settings)[]) {
				if (launchOnly.has(key) || known.has(key)) continue;
				try {
					await session.emulationSetMediaFeaturesOverride({
						features: features[key] as never,
						contexts
					});
					known.add(key);
				} catch (error) {
					if (!isUnsupported(error) && !/invalid argument/i.test(String(error))) throw error;
					launchOnly.add(key);
				}
			}
			const all = Object.assign({}, ...[...known].map((key) => features[key]));
			if (known.size)
				await session.emulationSetMediaFeaturesOverride({ features: all as never, contexts });
			if (!launchOnly.has('timeZone'))
				try {
					await session.emulationSetTimezoneOverride({ timezone: s.timeZone, contexts });
				} catch (error) {
					if (!isUnsupported(error)) throw error;
					launchOnly.add('timeZone');
				}
		}
	}

	async change(settings: Partial<Settings>) {
		if (this.engine === 'safari')
			throw new Unsupported('Safari has no settings WebDriver can apply');
		// A desktop browser shows the desktop site: there is no mobile site to ask for.
		if (settings.desktopSite === false)
			throw new Unsupported('A desktop browser has no mobile site to request');
		const before = this.#settings;
		const next = { ...before, ...settings };
		const changed = (Object.keys(next) as (keyof Settings)[]).filter((k) => next[k] !== before[k]);
		if (!changed.length) return;
		this.#settings = next;
		if (changed.some((k) => this.#launchOnly.has(k))) return this.relaunch();
		await this.emulate();
		if (changed.includes('zoom')) await this.resize(this.#viewport);
		// A setting found to be launch-only just now: the browser reads it at start.
		if (changed.some((k) => this.#launchOnly.has(k))) await this.relaunch();
	}

	/** Starts the browser again with its profile, on the page it showed. */
	async relaunch() {
		const url = await (await this.on()).getUrl().catch(() => this.options.blank);
		checkpoint();
		await this.closeApps();
		await this.stop();
		await this.start(url);
	}

	/** The viewport as the page lays out at the current zoom: the browser's zoom gives it a smaller or larger window. */
	zoomed(viewport: Viewport): Required<Viewport> {
		const zoom = this.#owner.#settings.zoom / 100;
		return {
			width: Math.max(1, Math.round(viewport.width / zoom)),
			height: Math.max(1, Math.round(viewport.height / zoom)),
			devicePixelRatio: (viewport.devicePixelRatio ?? this.#owner.#baseRatio) * zoom
		};
	}

	usualViewport(): Viewport {
		// The window less the browser's bars is what the page gets; zoom needs a size to divide.
		return { width: this.usual.width, height: this.usual.height - 80 };
	}

	/** Sizes the page's viewport; `undefined` puts the usual window back. */
	async resize(viewport: Viewport | undefined) {
		const s = await this.on();
		const zoom = this.#owner.#settings.zoom;
		const asked = viewport ?? (zoom !== 100 ? { ...this.usualViewport() } : undefined);
		if (this.engine === 'safari') {
			if (!viewport) {
				await s.setWindowRect(null, null, this.usual.width, this.usual.height);
				this.#viewport = undefined;
				return;
			}
			const [, , ratio] = (await s.executeScript(METRICS, [])) as number[];
			if (viewport.devicePixelRatio && viewport.devicePixelRatio !== ratio)
				throw new Unsupported(`Safari's windows keep the screen's pixel ratio (${ratio})`);
			const min = this.#owner.#min;
			if (viewport.width < min.width || viewport.height < min.height)
				throw new Unsupported(`Safari's window cannot get smaller than ${min.width}×${min.height}`);
			// The window holds the browser's own bars as well: grown by what they take.
			await s.setWindowRect(null, null, viewport.width, viewport.height);
			const [width, height] = (await s.executeScript(METRICS, [])) as number[];
			if (width !== viewport.width || height !== viewport.height)
				await s.setWindowRect(
					null,
					null,
					viewport.width * 2 - width!,
					viewport.height * 2 - height!
				);
			this.#viewport = viewport;
			return;
		}
		this.#viewport = viewport;
		if (this.engine === 'chromium') {
			if (!asked) return void (await this.cdp('Emulation.clearDeviceMetricsOverride'));
			const z = this.zoomed(asked);
			await this.cdp('Emulation.setDeviceMetricsOverride', {
				width: z.width,
				height: z.height,
				// 0: the screen's own ratio.
				deviceScaleFactor:
					asked.devicePixelRatio === undefined && zoom === 100 ? 0 : z.devicePixelRatio,
				mobile: false
			});
			return;
		}
		if (s.isBidi) {
			const z = asked && this.zoomed(asked);
			await s.browsingContextSetViewport({
				context: this.#handle,
				viewport: z ? { width: z.width, height: z.height } : null,
				devicePixelRatio:
					z && (asked!.devicePixelRatio !== undefined || zoom !== 100) ? z.devicePixelRatio : null
			});
			return;
		}
		// Firefox before 128: a window larger than the frame, so that the frame alone sizes the page.
		const z = asked ? this.zoomed(asked) : undefined;
		if (z) await s.setWindowRect(null, null, Math.max(z.width, 1280) + 50, z.height + 200);
		await s.setMozContext('chrome');
		try {
			await s.executeScript(FIREFOX_FRAME, [
				z?.width ?? 0,
				z?.height ?? 0,
				z ? z.devicePixelRatio : this.#owner.#baseRatio
			]);
		} finally {
			await s.setMozContext('content');
		}
	}

	/** Safari's real windows: the smallest inner size the system lets a window have. */
	async measureMin() {
		const s = this.live();
		await s.setWindowRect(null, null, 1, 1).catch(() => {});
		const [width, height, ratio] = (await s.executeScript(METRICS, [])) as number[];
		this.#min = { width: width!, height: height! };
		this.#baseRatio = ratio!;
		await s.setWindowRect(0, 0, this.usual.width, this.usual.height);
	}

	// ---- the page ----

	open(url: string) {
		return this.guard(() => this.navigate(url));
	}
	back() {
		return this.guard(async () => (this.navigated(), (await this.on()).back()));
	}
	forward() {
		return this.guard(async () => (this.navigated(), (await this.on()).forward()));
	}
	/**
	 * Reloads as the reload button does. Chromium's WebDriver refresh is that (CDP Page.reload,
	 * through the service worker); geckodriver's skips the worker, so an offline reload would show
	 * Firefox's error page instead of the worker's copy: there, and on Safari, the page reloads
	 * itself, and the next document is waited for until it is interactive.
	 */
	reload() {
		return this.guard(async () => {
			this.navigated();
			const s = await this.on();
			if (this.engine === 'chromium') return void (await s.refresh());
			const left = (await s.executeScript(RELOAD, [])) as number;
			for (const until = Date.now() + 60_000; ;) {
				checkpoint();
				await delay(100);
				const now = (await s.executeScript(DOCUMENT, []).catch((error: unknown) => {
					if (isDead(error)) throw error;
					return undefined;
				})) as [number, string] | undefined;
				if (now && now[0] !== left && now[1] !== 'loading') return;
				if (Date.now() > until) throw Error('The page did not come back from its reload in 60 s');
			}
		});
	}

	/** Our own navigation: a document the cache gives back may be one a call saw unload, and it answers again. */
	navigated() {
		this.#owner.#endedRealms.clear();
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

	async callPage(
		name: string,
		args: unknown[],
		{ timeout = 30_000, again = false }: CallOptions
	): Promise<unknown> {
		const end = Date.now() + timeout;
		const late = () => Error(`window.__ci.${name} did not answer in ${timeout} ms`);
		const unloaded = (cause?: unknown) =>
			Error(`The document unloaded during window.__ci.${name}`, { cause });
		for (;;) {
			checkpoint();
			const left = end - Date.now();
			if (left <= 0) throw late();
			let result: Answer;
			try {
				result = await this.callOnce(name, args, left, again);
			} catch (error) {
				if (error instanceof DialogOpen) throw error;
				const alert = String(error).match(
					/unexpected alert open:?\s*(?:\{Alert text\s*:\s*)?([^}\n]*)/i
				);
				if (alert) throw new DialogOpen(alert[1]!.trim());
				if (error instanceof DeviceDied) {
					// The browser itself, or only this page's script? A browser that answers is alive.
					if (await this.alive()) throw late();
					throw error;
				}
				if (isUnloaded(error)) {
					if (!again) throw unloaded(error);
					await delay(150);
					continue;
				}
				// The page's own deadline: the browser answered, the call did not finish.
				if (/timed out/i.test(String(error)) && !isDead(error)) throw late();
				throw error;
			}
			// Every answer is an object: anything else is a document that went away mid-call, which
			// some drivers report as an empty result rather than an error.
			const answered =
				typeof result === 'object' &&
				result !== null &&
				('value' in result || 'missing' in result || 'moved' in result);
			if (!answered || result.moved) {
				if (!again) throw unloaded();
				await delay(150);
				continue;
			}
			if (result.missing) {
				if (!again)
					throw Error(
						`This document has no window.__ci (${await this.live()
							.getUrl()
							.catch(() => '?')})`
					);
				await delay(150);
				continue;
			}
			return result.value;
		}
	}

	/** One attempt at a call, by the way this browser runs scripts (this file's head). */
	async callOnce(name: string, args: unknown[], timeout: number, again: boolean): Promise<Answer> {
		const s = await this.on();
		const hung = () => new DeviceDied(`The browser did not answer in ${timeout + 30_000} ms`);
		await this.noDialog();
		if (this.engine === 'chromium') {
			const devtools = await this.devtools();
			const evaluate = async (body: string, values: unknown[], limit: number) => {
				const reply = await this.waitOn(
					[this.#handle],
					devtools.send<{
						result?: { value?: unknown };
						exceptionDetails?: { text?: string; exception?: { description?: string } };
					}>(
						'Runtime.evaluate',
						{
							expression: `(function () {\n${body}\n}).apply(null, ${JSON.stringify(values)})`,
							awaitPromise: true,
							returnByValue: true
						},
						limit
					)
				).catch(async (error: unknown) => {
					// No answer: a dialog the events missed, or a browser that stopped answering.
					if (!/no answer in/.test(String(error))) throw error;
					const dialog = await this.dialogText();
					if (dialog !== undefined) throw new DialogOpen(dialog);
					throw hung();
				});
				if (reply.exceptionDetails)
					throw Error(
						'javascript error: ' +
							(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text ?? '')
					);
				return reply.result?.value;
			};
			// The document the call is meant for, unless any will do.
			const expected = again ? null : ((await evaluate(ORIGIN, [], 10_000)) as number);
			checkpoint();
			return (await evaluate(CALL, [name, args, expected, timeout], timeout + 30_000)) as Answer;
		}
		if (s.isBidi) {
			// The document's realm: the call runs there or nowhere, and its end is an unload.
			// A document a call saw unload stays current until the next one commits: wait for that one.
			const ended = this.#owner.#endedRealms;
			let realm: string | undefined;
			for (const until = Date.now() + timeout; ;) {
				checkpoint();
				const { realms } = await s.scriptGetRealms({ context: this.#handle, type: 'window' });
				realm = realms.find((r) => !(r as { sandbox?: string }).sandbox)?.realm;
				if (realm && !ended.has(realm)) break;
				if (Date.now() > until) throw Error('no such realm: the next document never came');
				await delay(100);
			}
			try {
				const call = s.scriptCallFunction({
					functionDeclaration: `async function () {\nreturn JSON.stringify(await (function () {\n${CALL}\n}).apply(null, ${JSON.stringify([name, args, null, timeout])}));\n}`,
					awaitPromise: true,
					target: { realm }
				});
				// Its realm ending, its window navigating (a cached document keeps its realm) and a
				// dialog opening each end the wait.
				const reply = await withTimeout(
					this.waitOn([realm, this.#handle], call),
					timeout + 30_000,
					hung
				);
				if (reply.type === 'exception')
					throw Error(
						'javascript error: ' +
							String((reply.exceptionDetails.exception as { value?: unknown }).value ?? '') +
							' ' +
							reply.exceptionDetails.text
					);
				const value = (reply.result as { value?: string }).value;
				return value === undefined ? (undefined as never) : (JSON.parse(value) as Answer);
			} catch (error) {
				if (isUnloaded(error)) ended.add(realm);
				throw error;
			}
		}
		// Classic WebDriver: a job in the page, polled, so that no request waits for the call.
		const id = `ci${++this.#owner.#jobs}`;
		await this.scriptTimeout(30_000);
		const started = (await s.executeScript(START, [name, args as object, timeout, id])) as
			{ started: true; origin: number } | Answer;
		if (!('started' in started)) return started as Answer;
		const deadline = Date.now() + timeout + 30_000;
		for (;;) {
			checkpoint();
			const poll = (await (await this.on()).executeScript(POLL, [id, started.origin])) as
				{ pending: true } | { error: string } | Answer;
			if ('error' in poll) throw Error('javascript error: ' + poll.error);
			if (!('pending' in poll)) return poll as Answer;
			if (Date.now() > deadline) throw hung();
			await delay(100);
		}
	}

	async scriptTimeout(ms: number) {
		const o = this.#owner;
		if (o.#scriptTimeout === ms) return;
		await this.live().setTimeouts(undefined, undefined, ms);
		o.#scriptTimeout = ms;
	}

	/** Ends every call waiting on `key` (a realm or a window) with `error`. */
	endWaits(key: string, error: Error) {
		const o = this.#owner;
		for (const end of o.#waiting.get(key) ?? []) end(error);
		o.#waiting.delete(key);
	}

	/** Races `work` against the events that end a call waiting on these keys. */
	async waitOn<T>(keys: string[], work: Promise<T>): Promise<T> {
		const o = this.#owner;
		let end!: (error: Error) => void;
		const ended = new Promise<never>((_, reject) => (end = reject));
		ended.catch(() => {});
		for (const key of keys) {
			const set = o.#waiting.get(key) ?? new Set();
			set.add(end);
			o.#waiting.set(key, set);
		}
		try {
			return await Promise.race([work, ended]);
		} finally {
			for (const key of keys) o.#waiting.get(key)?.delete(end);
		}
	}

	/** Fails at once when a dialog is open over this window: a call would wait behind it. */
	async noDialog() {
		const o = this.#owner;
		const known = o.#dialogs.get(this.#handle) ?? o.#dialogs.get(targetIdOf(this.#handle));
		if (known !== undefined) throw new DialogOpen(known);
	}

	/** Asks the driver whether a dialog is open, for a call that got no answer. */
	async dialogText(): Promise<string | undefined> {
		try {
			return await withTimeout(this.live().getAlertText(), 10_000, () => Error('No answer'));
		} catch {
			return undefined;
		}
	}

	/** Ends the calls still running in this browser's pages (a lease was abandoned). */
	[ABANDON]() {
		const o = this.#owner;
		const s = o.#session;
		if (!s) return;
		const windows = [o, ...o.#apps.filter((a) => a.#owner === o)];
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

	/** The marked control's centre in CSS pixels of the viewport, after `seek` found it. */
	async seekCentre(what: { css: string; text?: string }) {
		const sought = await this.callPage('seek', [what], {});
		if (sought !== 'found') throw Error(`${describe(what)}: ${sought}`);
		const target = (await this.callPage('target', [], {})) as Awaited<
			ReturnType<PageApi['target']>
		>;
		if (!target) throw Error(`${describe(what)}: found, then no longer marked`);
		return {
			x: target.rect.x + target.rect.width / 2,
			y: target.rect.y + target.rect.height / 2,
			ratio: target.viewport.devicePixelRatio
		};
	}

	/**
	 * Where the viewport's pixels are in a `screen` still. Headless, the still is the viewport itself
	 * (scale 0: the page's own ratio). With a window, the still is the window, and the viewport (real
	 * or emulated) starts below the browser's bars, measured once at start.
	 */
	screenOffset(): { x: number; y: number; scale: number } {
		if (this.options.headless) return { x: 0, y: 0, scale: 0 };
		const bars = this.#owner.#bars;
		return { x: bars.left * this.scale, y: bars.top * this.scale, scale: this.scale };
	}

	/**
	 * Finds the control and proves it is drawn: headless, at the centre `seek` gives; with a window,
	 * where its marker pixels are found in a still of the screen (devices/native.ts).
	 */
	locate(what: { css: string; text?: string }): Promise<Point> {
		return this.guard(async () => {
			const centre = await this.seekCentre(what);
			const offset = this.screenOffset();
			const scale = offset.scale || centre.ratio;
			const predicted = {
				x: Math.round(offset.x + centre.x * scale),
				y: Math.round(offset.y + centre.y * scale)
			};
			if (this.options.headless) return predicted;
			await this.callPage('paint', [], {});
			try {
				const found = findMarkers(await this.screenshot('screen'), { at: predicted, radius: 80 });
				if ('found' in found) return found.found;
				throw Error(
					`${describe(what)} is not drawn where it can be pressed: ${JSON.stringify(found)}`
				);
			} finally {
				await this.callPage('erase', [], {}).catch(() => {});
			}
		});
	}

	pointer(): 'mouse' | 'touch' {
		return this.#owner.#settings.pointer === 'coarse' && this.engine === 'chromium'
			? 'touch'
			: 'mouse';
	}

	/** Notes the browser's windows before an action: a window that comes after it is the one it opened. */
	async snapshotWindows() {
		this.#owner.#known = new Set(await this.live().getWindowHandles());
	}

	async tap(x: number, y: number) {
		await this.snapshotWindows();
		const s = await this.on();
		await s.performActions([
			{
				type: 'pointer',
				id: 'press',
				parameters: { pointerType: this.pointer() },
				actions: [
					{
						type: 'pointerMove',
						duration: 0,
						origin: 'viewport',
						x: Math.round(x),
						y: Math.round(y)
					},
					{ type: 'pointerDown', button: 0 },
					{ type: 'pause', duration: 50 },
					{ type: 'pointerUp', button: 0 }
				]
			}
		]);
		try {
			await s.releaseActions();
		} catch (error) {
			// A tab the page opened may close itself on the press (a sign-in handing back its session).
			if (!this.isWindowOfOwner || !/no such window|window already closed/i.test(String(error)))
				throw error;
		}
	}

	press(what: { css: string; text?: string }): Promise<void> {
		return this.guard(async () => {
			const { x, y } = await this.seekCentre(what);
			checkpoint();
			await this.tap(x, y);
		});
	}

	async keys(codes: string[]) {
		await this.snapshotWindows();
		const s = await this.on();
		await s.performActions([
			{
				type: 'key',
				id: 'keyboard',
				actions: codes.flatMap((value) => [
					{ type: 'keyDown', value },
					{ type: 'keyUp', value }
				])
			}
		]);
		await s.releaseActions();
	}

	fill(what: { css: string }, text: string): Promise<void> {
		return this.guard(async () => {
			const { x, y } = await this.seekCentre(what);
			checkpoint();
			await this.tap(x, y);
			checkpoint();
			// SafariDriver drops keys sent as actions now and then: the field is given them itself, in
			// the frame that holds it when it is in one (a mirrored sign-in page).
			if (this.engine !== 'safari' || !(await this.typeIntoMarked(text)))
				await this.keys([...text]);
		});
	}

	/**
	 * Types into the control `seek` marked with Element Send Keys, looking for it in the page and
	 * then in its frames (same-origin ones, which a page can mark controls in), a few levels deep.
	 * Returns whether it was found.
	 */
	async typeIntoMarked(text: string): Promise<boolean> {
		const s = await this.on();
		// WebDriver's Switch To Frame, which WebdriverIO keeps out of its types (its own switchFrame
		// wants its element objects): an element reference picks the frame, null the top document.
		const frames = s as unknown as { switchToFrame(id: object | null): Promise<void> };
		const search = async (depth: number): Promise<boolean> => {
			const [element] = await s.findElements('css selector', '[data-ci-target]');
			if (element) {
				await s.elementSendKeys(elementId(element), text);
				return true;
			}
			if (depth >= 3) return false;
			for (const frame of await s.findElements('css selector', 'iframe, frame')) {
				checkpoint();
				await frames.switchToFrame(frame);
				try {
					if (await search(depth + 1)) return true;
				} finally {
					await s.switchToParentFrame();
				}
			}
			return false;
		};
		try {
			return await search(0);
		} finally {
			await frames.switchToFrame(null);
		}
	}

	swipe(from: Point, to: Point, ms = 300): Promise<void> {
		return this.guard(async () => {
			const offset = this.screenOffset();
			const scale =
				offset.scale ||
				(this.#viewport?.devicePixelRatio ?? this.#owner.#baseRatio) *
					(this.#owner.#settings.zoom / 100);
			const css = (p: Point) => ({
				x: Math.round((p.x - offset.x) / scale),
				y: Math.round((p.y - offset.y) / scale)
			});
			const [a, b] = [css(from), css(to)];
			const s = await this.on();
			await s.performActions([
				{
					type: 'pointer',
					id: 'swipe',
					parameters: { pointerType: this.pointer() },
					actions: [
						{ type: 'pointerMove', duration: 0, origin: 'viewport', ...a },
						{ type: 'pointerDown', button: 0 },
						{ type: 'pointerMove', duration: ms, origin: 'viewport', ...b },
						{ type: 'pointerUp', button: 0 }
					]
				}
			]);
			await s.releaseActions();
		});
	}

	screenshot(of: 'viewport' | 'screen'): Promise<Buffer> {
		return this.guard(async () => {
			const s = await this.on();
			if (of === 'screen' && !this.options.headless) {
				const rect = await s.getWindowRect();
				const region: Region = {
					x: Math.max(0, Math.round(rect.x * this.scale)),
					y: Math.max(0, Math.round(rect.y * this.scale)),
					width: Math.round(rect.width * this.scale),
					height: Math.round(rect.height * this.scale)
				};
				return grabStill(region);
			}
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
		const [width, height, ratio] = (await (await this.on()).executeScript(METRICS, [])) as number[];
		const image = PNG.sync.read(png);
		const [w, h] = [Math.round(width! * ratio!), Math.round(height! * ratio!)];
		if (image.width <= w && image.height <= h) return png;
		const out = new PNG({ width: Math.min(w, image.width), height: Math.min(h, image.height) });
		const left = Math.max(0, Math.floor((image.width - out.width) / 2));
		PNG.bitblt(image, out, left, image.height - out.height, out.width, out.height, 0, 0);
		return PNG.sync.write(out);
	}

	// ---- windows, popups, the browser's pages ----

	/** The windows of this browser the device owns beside its page: app windows and opened tabs. */
	appHandles(): Set<string> {
		return new Set(this.#owner.#apps.filter((a) => a.#owner === this.#owner).map((a) => a.#handle));
	}

	/** Every window of this session other than the page's and its app windows, by title and address. */
	async others(): Promise<{ handle: string; name: string }[]> {
		const o = this.#owner;
		const s = this.live();
		const handles = await s.getWindowHandles();
		const mine = new Set([o.#handle, ...this.appHandles()]);
		const found: { handle: string; name: string }[] = [];
		try {
			for (const handle of handles) {
				if (mine.has(handle)) continue;
				await s.switchToWindow(handle);
				o.#current = handle;
				const [title, url] = await Promise.all([
					s.getTitle().catch(() => ''),
					s.getUrl().catch(() => '')
				]);
				found.push({ handle, name: `window "${title}" (${url})` });
			}
		} finally {
			if (found.length) await o.on();
		}
		return found;
	}

	/** Closes every window but the page's and its app windows. At start, their names are kept. */
	async closeOthers(atStart = false) {
		const o = this.#owner;
		const s = this.live();
		const others = await this.others();
		for (const other of others) {
			await s.switchToWindow(other.handle);
			o.#current = other.handle;
			await s.closeWindow().catch(() => {});
		}
		if (others.length) await o.on();
		if (atStart) o.#closedAtStart.push(...others.map((w) => w.name + ', open at start'));
	}

	async answer(): Promise<string[]> {
		const o = this.#owner;
		const s = await o.on();
		const names = o.#closedAtStart.splice(0);
		try {
			const text = await s.getAlertText();
			await s.dismissAlert();
			names.push(`dialog "${text}"`);
		} catch {
			// No dialog open.
		}
		const others = await this.others();
		for (const other of others) {
			await s.switchToWindow(other.handle);
			o.#current = other.handle;
			await s.closeWindow().catch(() => {});
			names.push(other.name);
		}
		if (others.length) await o.on();
		return names;
	}

	/**
	 * Firefox's active policies, by name, from its policy service: WebDriver may not open
	 * about:policies. Read in the chrome context, which `-remote-allow-system-access` opens.
	 */
	async firefoxPolicies(): Promise<string> {
		const s = this.live();
		await s.setMozContext('chrome');
		try {
			return (await s.executeScript(
				'return Object.keys(Services.policies.getActivePolicies() || {}).join("\\n")',
				[]
			)) as string;
		} finally {
			await s.setMozContext('content');
		}
	}

	/** The text of one of the browser's own pages, shadow roots included, read in a tab of its own. */
	async readPage(url: string): Promise<string> {
		if (this.engine === 'firefox' && url === 'about:policies') return this.firefoxPolicies();
		const o = this.#owner;
		const s = this.live();
		const tab = await s.createWindow('tab');
		await s.switchToWindow(tab.handle);
		o.#current = tab.handle;
		try {
			// A page that does not load is an error to see, not an empty text.
			await s.navigateTo(url);
			let text = '';
			// These pages fill in their tables after loading: read until two readings agree.
			for (let i = 0; i < 20; i++) {
				checkpoint();
				await delay(250);
				const now =
					this.engine === 'chromium'
						? await this.domText(s)
						: await s.getElementText(elementId(await s.findElement('css selector', 'body')));
				if (now && now === text) break;
				text = now;
			}
			return text;
		} finally {
			await s.closeWindow().catch(() => {});
			o.#current = '';
			await o.on();
		}
	}

	async domText(s: Session): Promise<string> {
		type Node = {
			nodeType: number;
			nodeName: string;
			nodeValue?: string;
			children?: Node[];
			shadowRoots?: Node[];
			contentDocument?: Node;
		};
		const { root } = (await s.sendCommandAndGetResult('DOM.getDocument', {
			depth: -1,
			pierce: true
		})) as { root: Node };
		const parts: string[] = [];
		const walk = (node: Node) => {
			if (node.nodeName === 'SCRIPT' || node.nodeName === 'STYLE' || node.nodeName === 'TEMPLATE')
				return;
			if (node.nodeType === 3 && node.nodeValue?.trim()) parts.push(node.nodeValue.trim());
			for (const child of [
				...(node.shadowRoots ?? []),
				...(node.children ?? []),
				...(node.contentDocument ? [node.contentDocument] : [])
			])
				walk(child);
		};
		walk(root);
		return parts.join('\n');
	}

	async pdf(): Promise<Buffer> {
		const s = await this.on();
		try {
			return Buffer.from(await s.printPage('portrait', 1, true), 'base64');
		} catch (error) {
			if (this.engine !== 'chromium' || isDead(error)) throw error;
			// Older drivers print only headless; CDP prints a window too.
			const { data } = await this.cdp<{ data: string }>('Page.printToPDF', {
				printBackground: true
			});
			return Buffer.from(data, 'base64');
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
				this.#apps.push(app);
				await app.emulate();
				return app;
			}
			console.warn(
				'The browser opened no app window beside its page: the app gets a browser of its own'
			);
		}
		const app = new Desktop(this.target, this.options, { url });
		this.#apps.push(app);
		await app.start(url);
		return app;
	}

	/**
	 * The tab the page opened last, as a device showing that window of this browser, once its
	 * document is interactive. It is found by comparing the browser's windows with those before the
	 * last action (press, key, fill, open): handle order means nothing. It counts among the device's
	 * own windows (no popup to report or close) and reset closes it.
	 */
	async openedTab(): Promise<Device> {
		const o = this.#owner;
		const s = this.live();
		const mine = new Set([o.#handle, ...this.appHandles()]);
		let fresh: string[] = [];
		for (let i = 0; i < 40 && !fresh.length; i++) {
			checkpoint();
			fresh = (await s.getWindowHandles()).filter((h) => !o.#known.has(h) && !mine.has(h));
			if (!fresh.length) await delay(250);
		}
		if (!fresh.length) throw Error('The page opened no tab');
		if (fresh.length > 1)
			throw Error(`The page opened ${fresh.length} tabs at once: which came last is not known`);
		const handle = fresh[0]!;
		o.#known.add(handle);
		const tab = new Desktop(this.target, this.options, { url: '', owner: o, handle, tab: true });
		o.#apps.push(tab);
		await tab.untilInteractive();
		await tab.emulate();
		return tab;
	}

	/**
	 * Waits until this window's document is interactive. A new tab shows about:blank first, before
	 * the address it was opened at: that one counts only if it stays.
	 */
	async untilInteractive(ms = 30_000) {
		const until = Date.now() + ms;
		for (;;) {
			checkpoint();
			const [state, href] = (await (
				await this.on()
			)
				.executeScript(PLACE, [])
				.catch((error: unknown) => {
					if (isDead(error)) throw error;
					return ['loading', ''];
				})) as [string, string];
			if (state !== 'loading' && href !== 'about:blank') return;
			if (Date.now() > until) {
				if (state !== 'loading') return;
				throw Error(`The opened tab's document did not become interactive in ${ms} ms`);
			}
			await delay(100);
		}
	}

	/** Asks the running browser for an app window; returns its handle, or nothing if none came. */
	async appWindow(url: string): Promise<string | undefined> {
		const s = this.live();
		const before = new Set(await s.getWindowHandles());
		const args = [`--user-data-dir=${this.profileForBrowser()}`, `--app=${url}`];
		if (this.options.installed?.image) this.#driver?.exec?.(['microsoft-edge', ...args]);
		else {
			const binary =
				this.options.installed?.binary ??
				processesWith(this.#profile)
					.filter((p) => p.main)
					.map((p) => executableOf(p.command))[0];
			if (!binary) return undefined;
			spawn(binary, args, { stdio: 'ignore', detached: true }).unref();
		}
		for (let i = 0; i < 60; i++) {
			checkpoint();
			await delay(250);
			const added = (await s.getWindowHandles()).find((h) => !before.has(h));
			if (added) return added;
		}
		return undefined;
	}

	async closeApps() {
		for (const app of this.#apps.splice(0)) await app.close().catch(() => {});
	}

	// ---- between scenarios ----

	reset(): Promise<void> {
		return this.guard(async () => {
			if (this.isWindowOfOwner) {
				await this.resize(undefined);
				await this.navigate(this.options.blank);
				return;
			}
			const s = await this.on();
			try {
				await s.dismissAlert();
			} catch {
				// No dialog open.
			}
			await this.closeApps();
			await this.closeOthers();
			const before = this.#settings;
			this.#settings = { ...this.#defaults };
			const relaunch = (Object.keys(before) as (keyof Settings)[]).some(
				(k) => before[k] !== this.#settings[k] && this.#launchOnly.has(k)
			);
			this.#viewport = undefined;
			this.#cpu = 1;
			if (relaunch) {
				checkpoint();
				await this.stop();
				await this.start(this.options.blank);
				return;
			}
			await this.emulate();
			if (this.engine === 'chromium') await this.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
			await this.resize(undefined);
			if (!this.options.headless && !this.#app)
				await s.setWindowRect(0, 0, this.usual.width, this.usual.height).catch(() => {});
			await this.navigate(this.options.blank);
		});
	}

	async alive(): Promise<boolean> {
		const o = this.#owner;
		const s = o.#session;
		if (!s) return false;
		try {
			if (this.isWindowOfOwner && !(await s.getWindowHandles()).includes(this.#handle))
				return false;
			// A script, not a handle: a driver answers for a window from memory after its browser died.
			await withTimeout(s.executeScript('return 1', []), 10_000, () => Error('No answer'));
			return true;
		} catch (error) {
			// A dialog over the page: the browser answers, it only waits for the dialog.
			return /unexpected alert open/i.test(String(error));
		}
	}

	async restart(): Promise<void> {
		if (this.isWindowOfOwner) return this.#owner.restart();
		await this.closeApps();
		await this.stop();
		// A fresh profile: the one the dead browser left may be what killed it.
		this.newProfile();
		this.#settings = { ...this.#defaults };
		this.#viewport = undefined;
		this.#cpu = 1;
		if (this.engine === 'firefox' && usesBidi('firefox', this.options.installed?.major))
			for (const key of FIREFOX_EMULATED)
				if (!this.#overridable.has(key)) this.#launchOnly.delete(key);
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
			this.#viewport = undefined;
			await this.emulate();
			return;
		}
		await this.closeApps();
		await this.stop();
		await this.start(url);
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
			const at = this.#owner.#apps.indexOf(this);
			if (at >= 0) this.#owner.#apps.splice(at, 1);
			return;
		}
		await this.closeApps();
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

export { keyCode, lease };
