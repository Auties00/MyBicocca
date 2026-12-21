// What the Appium UiAutomator2 session and the geckodriver session are asked for, per browser.
//
// Every target gets one UiAutomator2 session (Appium 4, uiautomator2 driver), which starts no app of
// its own: the browser is started through adb with its flags in place, and the session gives native
// input, the screen recorder, the accessibility tree and the windows list. For chromedriver browsers
// the same session reaches the page through Appium's web context: chromedriver attaches to the
// running browser over its DevTools socket (`androidUseRunningApp`), which is the only way Appium lets
// chromedriver drive a Chromium browser that is not Chrome (its browserName sessions start Chrome's
// own activity). Firefox, once proven, gets a geckodriver session of its own.
import { FIREFOX_EXTRAS, FIREFOX_PREFS, TEST_APP, type BrowserApp, type Driving } from './browsers.ts';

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
 * Whether Appium (appium-android-driver's `webviewsFromProcs`) can offer a context for a socket: it
 * lists only names its DEVTOOLS_SOCKET_PATTERN takes, `<name>_devtools_remote` (with a pid or a
 * package after it, or none: the Crosswalk form).
 */
export function appiumListsSocket(socket: string): boolean {
	const match = /@[\w.]+_devtools_remote_?([\w.]+_)?(\d+)?\b/.exec(`@${socket}`);
	return !!match && (!!match[2] || /@(?!stetho_)([\w.]+)_devtools_remote\b/.test(`@${socket}`));
}

interface GeckoPlan {
	serial: string;
	package: string;
}

/** geckodriver's session for Firefox for Android (the prototype, then MYBICOCCA_DRIVERS=firefox). */
export function geckoCapabilities(plan: GeckoPlan): Record<string, unknown> {
	return {
		browserName: 'firefox',
		pageLoadStrategy: 'eager',
		'moz:firefoxOptions': {
			androidPackage: plan.package,
			androidDeviceSerial: plan.serial,
			// From Firefox 153 the onboarding blocks automation unless the launch says otherwise.
			androidIntentArguments: ['-a', 'android.intent.action.VIEW', '-d', 'about:blank', ...FIREFOX_EXTRAS],
			prefs: FIREFOX_PREFS
		}
	};
}
