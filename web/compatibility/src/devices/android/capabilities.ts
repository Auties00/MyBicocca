// What the Appium UiAutomator2 session and the geckodriver session are asked for, per browser.
//
// Every target gets one UiAutomator2 session (Appium 4, uiautomator2 driver), which starts no app of
// its own: the browser is started through adb with its flags in place, and the session gives native
// input, the screen recorder, the accessibility tree and the windows list. For chromedriver browsers
// the same session reaches the page through Appium's web context: chromedriver attaches to the
// running browser over its DevTools socket (`androidUseRunningApp`), which is the only way Appium lets
// chromedriver drive a Chromium browser that is not Chrome (its browserName sessions start Chrome's
// own activity). Firefox, once proven, gets a geckodriver session of its own, and so does a Chromium
// browser whose DevTools socket Appium does not list (Opera's `com.opera.browser.devtools`): a
// chromedriver session of its own, attached to that socket by name.
import { usesBidi } from '../desktop/capabilities.ts';
import { FIREFOX_EXTRAS, firefoxPrefs, TEST_APP, type BrowserApp, type Driving } from './browsers.ts';

/** Appium closes a session after this long without a command; longer than any job. */
const QUIET_SECONDS = 4 * 60 * 60;

export interface SessionPlan {
	serial: string;
	driving: Driving;
	/** The browser whose window shows the page; absent for the WebView test app. */
	app?: BrowserApp;
	/** The DevTools socket, found on the device when the table has none (Opera). */
	socket?: string;
	/** Where Appium keeps the chromedrivers it downloads for each browser's Chromium. */
	chromedriverDir?: string;
	/**
	 * A pinned chromedriver instead (pins.ts `chromedriverPinFor`: Chrome 138 on Android 9), and
	 * whether its check of the browser's major version is off (`--disable-build-check`).
	 */
	chromedriver?: { executable: string; disableBuildCheck: boolean };
}

export function appiumCapabilities(plan: SessionPlan): Record<string, unknown> {
	const caps: Record<string, unknown> = {
		platformName: 'Android',
		'appium:automationName': 'UiAutomator2',
		'appium:udid': plan.serial,
		// The browser's data, flags and policies stay as provisioning left them.
		'appium:noReset': true,
		'appium:dontStopAppOnReset': true,
		'appium:newCommandTimeout': QUIET_SECONDS,
		'appium:adbExecTimeout': 90_000,
		'appium:uiautomator2ServerLaunchTimeout': 120_000,
		'appium:uiautomator2ServerInstallTimeout': 120_000,
		'appium:androidInstallTimeout': 400_000,
		// The animator scale stays as it is: browsers read 0 as reduced motion.
		'appium:disableWindowAnimation': false,
		// The accessibility tree of every window, not only the focused one: popups have their own.
		'appium:settings[enableMultiWindows]': true,
		// The page loads in the background of `open`, which waits for an interactive document itself.
		pageLoadStrategy: 'eager'
	};
	if (plan.driving !== 'chromedriver') return caps;
	const pkg = plan.app?.package ?? TEST_APP.package;
	const socket = plan.app ? (plan.socket ?? plan.app.socket) : undefined;
	caps['appium:enableWebviewDetailsCollection'] = true;
	caps['appium:ensureWebviewsHavePages'] = true;
	caps['appium:showChromedriverLog'] = true;
	if (plan.chromedriver) {
		caps['appium:chromedriverExecutable'] = plan.chromedriver.executable;
		caps['appium:chromedriverDisableBuildCheck'] = plan.chromedriver.disableBuildCheck;
	} else if (plan.chromedriverDir) caps['appium:chromedriverExecutableDir'] = plan.chromedriverDir;
	if (socket) caps['appium:androidDeviceSocket'] = socket;
	caps['appium:chromeOptions'] = {
		androidPackage: pkg,
		androidUseRunningApp: true,
		...(plan.app?.execName && { androidExecName: plan.app.execName }),
		...(socket && { androidDeviceSocket: socket })
	};
	return caps;
}

/**
 * The Appium context whose chromedriver reaches the page: `CHROMIUM` for browsers on Chrome's socket,
 * `WEBVIEW_<name>` for other sockets and WebViews. Null while the browser has no page yet.
 */
export function pickContext(contexts: string[], plan: SessionPlan): string | null {
	const web = contexts.filter((c) => c !== 'NATIVE_APP');
	if (!plan.app) return web.find((c) => c === `WEBVIEW_${TEST_APP.package}`) ?? null;
	const socket = plan.socket ?? plan.app.socket;
	if (socket === 'chrome_devtools_remote') return web.find((c) => c === 'CHROMIUM') ?? null;
	const name = socket?.replace(/_devtools_remote.*$/, '');
	return web.find((c) => c === `WEBVIEW_${name}` || c === `WEBVIEW_${plan.app!.package}`) ?? null;
}

/**
 * The DevTools socket a running Chromium browser listens on, from `/proc/net/unix` (`@name`), for a
 * browser the table has none for. WebViews' sockets (`webview_devtools_remote_<pid>`) and Chrome's are
 * not the browser's own unless it is Chrome. Chromium names its socket `<prefix>_devtools_remote`;
 * Opera's has been written both so and as `com.opera.browser.devtools`, so a name the browser's own
 * prefix starts counts with `devtools` anywhere in it. Tethering sockets are not DevTools servers.
 */
export function socketFrom(procNetUnix: string, own: string[] = []): string | undefined {
	const names = [...procNetUnix.matchAll(/@([\w.]*devtools[\w.]*)/g)]
		.map((m) => m[1])
		.filter((n) => !n.includes('tethering') && (n.includes('_devtools_remote') || own.some((o) => n.startsWith(o))));
	const unique = [...new Set(names)];
	return (
		unique.find((n) => own.some((o) => n.startsWith(o))) ??
		unique.find((n) => !n.startsWith('webview_devtools_remote') && n !== 'chrome_devtools_remote')
	);
}

/**
 * The DevTools sockets listening on the device, from `/proc/net/unix` (`@name`, any name with
 * `devtools` in it): what the error of a browser with no web context lists.
 */
export function devtoolsSockets(procNetUnix: string): string[] {
	return [...new Set([...procNetUnix.matchAll(/@([\w.]*devtools[\w.]*)/g)].map((m) => m[1]))];
}

/**
 * The targets a DevTools socket's `/json/list` holds, for an error: each one's type and address
 * (shortened). chromedriver attaches only to one of type `page`, and after 60 s without one fails
 * "unable to discover open pages".
 */
export function targetsText(list: unknown): string {
	if (!Array.isArray(list)) return `not a list: ${JSON.stringify(list)?.slice(0, 200)}`;
	if (!list.length) return 'no targets';
	return list
		.map((target) => {
			const { type, url } = (target ?? {}) as Record<string, unknown>;
			const address = typeof url === 'string' ? (url.length > 100 ? `${url.slice(0, 100)}…` : url) : '';
			return `${String(type)}${address ? ` ${address}` : ''}`;
		})
		.join(', ');
}

/**
 * Whether Appium (appium-android-driver's `webviewsFromProcs`) can offer a context for a socket: it
 * lists only names its DEVTOOLS_SOCKET_PATTERN takes, `<name>_devtools_remote` (with a pid or a
 * package after it, or none: the Crosswalk form), and `setContext` refuses a name it did not list.
 * A socket it does not list gets a chromedriver session of its own (`chromedriverCapabilities`).
 */
export function appiumListsSocket(socket: string): boolean {
	const match = /@[\w.]+_devtools_remote_?([\w.]+_)?(\d+)?\b/.exec(`@${socket}`);
	return !!match && (!!match[2] || /@(?!stetho_)([\w.]+)_devtools_remote\b/.test(`@${socket}`));
}

/**
 * The Chromium milestone a DevTools socket's `/json/version` names: the user agent's `Chrome/N`
 * first, since an embedder may name itself in `Browser` (Opera's `OPR/…`), then `Browser`.
 */
export function chromiumMilestone(version: Record<string, unknown>): number | undefined {
	for (const text of [version['User-Agent'], version.Browser]) {
		const major = typeof text === 'string' ? text.match(/(?:Chrome|Chromium)\/(\d+)/)?.[1] : undefined;
		if (major) return Number(major);
	}
	return undefined;
}

interface ChromedriverPlan {
	serial: string;
	app: BrowserApp;
	/** The browser's DevTools socket as found on the device, without `@`. */
	socket: string;
}

/**
 * chromedriver's own session for a Chromium browser on a socket Appium does not list: it attaches to
 * the browser started through adb (`androidUseRunningApp`), with its flags in place, over the socket
 * named here (`androidDeviceSocket`). chromedriver keeps that socket for a package it does not know
 * only with an exec name of ASCII letters (`androidExecName`; device_manager.cc `Device::SetUp`), and
 * otherwise looks for a WebView's `@webview_devtools_remote_*<pid>`, as it did for Opera in CI run
 * 50965071702: the table's exec name, or the app's name. It writes no command-line file for a running
 * app.
 */
export function chromedriverCapabilities(plan: ChromedriverPlan): Record<string, unknown> {
	return {
		pageLoadStrategy: 'eager',
		'goog:chromeOptions': {
			androidPackage: plan.app.package,
			androidDeviceSerial: plan.serial,
			androidUseRunningApp: true,
			androidDeviceSocket: plan.socket,
			androidExecName: plan.app.execName ?? plan.app.name
		}
	};
}

interface GeckoPlan {
	serial: string;
	package: string;
	/** Firefox's major release: before 128 the session stays classic WebDriver (`usesBidi`). */
	major: number;
	/** A made-up camera, given without asking (config/camera.ts). */
	camera?: boolean;
	/** Firefox draws through the emulator's GPU (drawing.ts). */
	onGpu?: boolean;
}

/** geckodriver's session for Firefox for Android (the prototype, then MYBICOCCA_DRIVERS=firefox). */
export function geckoCapabilities(plan: GeckoPlan): Record<string, unknown> {
	return {
		browserName: 'firefox',
		pageLoadStrategy: 'eager',
		// Before 128, Firefox lacks the BiDi events WebdriverIO waits on: on Android 115 refused
		// `browsingContext.navigationStarted` (forward) and 122 timed every navigation out waiting for a
		// request payload (CI run 50965071702's prototypes), as on the desktop (desktop/capabilities.ts).
		...(!usesBidi('firefox', plan.major) && { 'wdio:enforceWebDriverClassic': true }),
		'moz:firefoxOptions': {
			androidPackage: plan.package,
			androidDeviceSerial: plan.serial,
			// From Firefox 153 the onboarding blocks automation unless the launch says otherwise.
			androidIntentArguments: ['-a', 'android.intent.action.VIEW', '-d', 'about:blank', ...FIREFOX_EXTRAS],
			prefs: firefoxPrefs(!!plan.camera, plan.onGpu)
		}
	};
}
