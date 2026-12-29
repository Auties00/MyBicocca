// The WebDriver capabilities of one desktop browser start, built from a plan with nothing read from
// the machine, so that every browser, release and setting is covered by unit tests.
import { CHROMIUM_CAMERA_SWITCHES, FIREFOX_CAMERA_PREFS } from '../../config/camera.ts';
import type { Browser, Settings } from '../device.ts';
import { chromiumPrefs, firefoxPrefs, firefoxSettingPrefs } from './prefs.ts';
import { printFolder, printsByWindow, windowPrintPrefs } from './windowPrint.ts';

export type Engine = 'chromium' | 'firefox' | 'safari';
export type DesktopName =
	'chrome' | 'msedge' | 'firefox' | 'safari' | 'brave' | 'vivaldi' | 'opera';

export function engineOf(browser: Browser): Engine {
	if (browser === 'firefox') return 'firefox';
	if (browser === 'safari') return 'safari';
	if (['chrome', 'msedge', 'brave', 'vivaldi', 'opera'].includes(browser)) return 'chromium';
	throw Error(`${browser} is not a desktop browser`);
}

/**
 * Whether the session speaks WebDriver BiDi. Firefox from 128 does (its viewport, emulation and
 * screenshots); before 128 it lacks the network events WebdriverIO waits for on every navigation.
 * Chromium is driven through CDP, which every release has, and Safari speaks classic WebDriver.
 */
export function usesBidi(engine: Engine, major?: number): boolean {
	return engine === 'firefox' && (major === undefined || major >= 128);
}

/** Everything a start depends on. */
export interface LaunchPlan {
	browser: DesktopName;
	/** The engine's major version when known before the start (old releases, other browsers). */
	major?: number;
	channel: 'stable' | 'beta';
	/** An unpacked or installed browser; absent: the system's own. */
	binary?: string;
	/** Its driver; absent: the runner's (provisioning finds it) or one WebdriverIO fetches. */
	driver?: string;
	/** The driver's version to fetch, when there is no driver binary (Edge Beta). */
	driverVersion?: string;
	/** The geckodriver's version, when its binary is known (`geckodriver --version`). */
	geckodriver?: string;
	/** The session goes to a driver that is already running (Safari's own, a Selenium image). */
	remote?: boolean;
	headless: boolean;
	/** The profile folder, kept across `reopen` (cache, service worker, storage). */
	profile: string;
	language: string;
	/** Settings.fontSize, textScale and minimumFontSize: the profile's text sizes. */
	fontSize: number;
	textScale: number;
	minimumFontSize: number;
	/** The system's display scaling the browser renders at (Windows 125%, 150%). */
	scale: number;
	/**
	 * The scaling provisioning gave the system itself (Windows on a virtual display), where the
	 * browser has a window on it; absent where only the browser is scaled.
	 */
	systemScale?: number;
	window: { width: number; height: number };
	/** Opens this address as an installed app window (Chrome and Edge `--app`). */
	app?: string;
	/** Firefox without BiDi for them: these settings go in as prefs, read at start. */
	prefSettings?: Pick<Settings, 'colorScheme' | 'reducedMotion' | 'forcedColors' | 'pointer'>;
	/** Firefox without BiDi time zones: the zone the browser starts in (TZ). */
	timeZone?: string;
	/** A made-up camera, granted without asking (config/camera.ts): never the machine's own. */
	camera?: boolean;
	system: 'linux' | 'darwin' | 'win32';
}

/** Chromium switches for a plan. */
export function chromiumArgs(plan: LaunchPlan): string[] {
	const args = [
		'--no-first-run',
		'--no-default-browser-check',
		'--disable-search-engine-choice-screen',
		'--password-store=basic',
		`--lang=${plan.language}`,
		`--user-data-dir=${plan.profile}`,
		`--window-size=${plan.window.width},${plan.window.height}`,
		'--window-position=0,0'
	];
	// The new headless mode is the browser itself; the old one, before 109, a separate shell.
	if (plan.headless)
		args.push(plan.major !== undefined && plan.major < 109 ? '--headless' : '--headless=new');
	// Only where the system is not at that scaling itself: forced on a display Windows already scales,
	// Chromium divides the screen by it twice (2560×1440 at 125% seen as 2048×1151, 2560×1600 at 150%
	// as 1707×1067, Edge and Chrome, x64 and ARM: CI runs 50716138970, 50965071702), and the window
	// it is drawn in reads the display's own scaling anyway.
	if (plan.scale !== (plan.systemScale ?? 1)) args.push(`--force-device-scale-factor=${plan.scale}`);
	if (plan.app) args.push(`--app=${plan.app}`);
	if (plan.camera) args.push(...CHROMIUM_CAMERA_SWITCHES);
	// Printed through its window, without the print dialog (windowPrint.ts).
	if (printsByWindow('chromium', plan.major, !!plan.headless)) args.push('--kiosk-printing');
	// Ubuntu forbids the sandbox of browsers it did not install, and an old one's sandbox does not
	// start on a current kernel.
	if (plan.system === 'linux' && plan.binary) args.push('--no-sandbox', '--disable-dev-shm-usage');
	return args;
}

/**
 * Whether geckodriver is asked for the chrome context (`--allow-system-access`), which the policy
 * check needs: geckodriver 0.36 and later know the switch, older ones refuse to start with it (and
 * open the chrome context without asking). No version: the newest, which WebdriverIO fetches.
 */
export function geckodriverAllowsSystemAccess(version?: string): boolean {
	if (!version) return true;
	const [major = 0, minor = 0] = version.split('.').map(Number);
	return major > 0 || minor >= 36;
}

/** The version in `geckodriver --version`'s first line (`geckodriver 0.35.0 (…)`). */
export function geckodriverVersionIn(text: string): string | undefined {
	return text.match(/geckodriver\s+(\d+\.\d+(?:\.\d+)?)/)?.[1];
}

/** Firefox arguments for a plan. */
function firefoxArgs(plan: LaunchPlan): string[] {
	const args = [
		'-profile',
		plan.profile,
		'-width',
		String(plan.window.width),
		'-height',
		String(plan.window.height)
	];
	if (plan.headless) args.push('-headless');
	return args;
}

/** Every Firefox pref of a plan: the popups, the language, the text, and settings without BiDi. */
function allFirefoxPrefs(plan: LaunchPlan): Record<string, string | number | boolean> {
	const prefs: Record<string, string | number | boolean> = {
		...firefoxPrefs(plan),
		...(plan.prefSettings && firefoxSettingPrefs(plan.prefSettings)),
		...(plan.camera && FIREFOX_CAMERA_PREFS)
	};
	// A denser screen is a setting of the whole browser in Firefox. Written at every start, -1 (the
	// system's own) included: a profile kept across a restart also keeps the density a scenario gave
	// it (FIREFOX_FRAME), and the next one started at 150 % on a screen too small for it.
	prefs['layout.css.devPixelsPerPx'] = plan.scale === 1 ? '-1.0' : String(plan.scale);
	return prefs;
}

type Capabilities = WebdriverIO.Capabilities & Record<string, unknown>;

export function capabilities(plan: LaunchPlan): Capabilities {
	const engine = engineOf(plan.browser);
	const common = {
		// Interactive is enough: the page's code waits for what it needs.
		pageLoadStrategy: 'eager',
		// A dialog stays open until `popups.answer` declines and names it.
		unhandledPromptBehavior: 'ignore',
		...(!usesBidi(engine, plan.major) && { 'wdio:enforceWebDriverClassic': true })
	} as const;
	if (engine === 'safari')
		return {
			...common,
			browserName: 'safari',
			'wdio:enforceWebDriverClassic': true
		};
	if (engine === 'firefox')
		return {
			...common,
			browserName: 'firefox',
			...(plan.channel === 'beta' && !plan.binary && { browserVersion: 'beta' }),
			'moz:firefoxOptions': {
				...(plan.binary && { binary: plan.binary }),
				args: firefoxArgs(plan),
				prefs: allFirefoxPrefs(plan),
				...(plan.timeZone && { env: { TZ: plan.timeZone } })
			},
			...(!plan.remote && {
				'wdio:geckodriverOptions': {
					...(plan.driver && { binary: plan.driver }),
					// The chrome context, where the policy check reads Firefox's policy service: from 128
					// geckodriver (0.36 on) opens it on request; older ones open it without asking.
					...(geckodriverAllowsSystemAccess(plan.geckodriver) && { allowSystemAccess: true })
				} as WebdriverIO.GeckodriverOptions
			})
		};
	const options = {
		...(plan.binary && { binary: plan.binary }),
		args: chromiumArgs(plan),
		prefs: {
			...chromiumPrefs(plan),
			...(printsByWindow('chromium', plan.major, !!plan.headless) && windowPrintPrefs(printFolder(plan.profile)))
		},
		// No "controlled by automated software" bar over the page.
		excludeSwitches: ['enable-automation']
	};
	if (plan.browser === 'msedge')
		return {
			...common,
			browserName: 'MicrosoftEdge',
			'ms:edgeOptions': options,
			...(!plan.remote &&
				(plan.driver || plan.driverVersion) && {
					// The edgedriver package reads `edgeDriverVersion`; WebdriverIO's types do not list it.
					'wdio:edgedriverOptions': (plan.driver
						? { binary: plan.driver }
						: { edgeDriverVersion: plan.driverVersion }) as WebdriverIO.EdgedriverOptions
				})
		};
	return {
		...common,
		browserName: 'chrome',
		...(plan.channel === 'beta' && !plan.binary && { browserVersion: 'beta' }),
		'goog:chromeOptions': options,
		...(plan.driver && !plan.remote && { 'wdio:chromedriverOptions': { binary: plan.driver } })
	};
}
