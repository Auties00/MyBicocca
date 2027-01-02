// The Android browsers and in-app views the suite drives, what each needs to start with its offers
// turned off, and how its pages are reached.
//
// Chromium browsers (Chrome, Opera, the WebView) read their flags from a command-line file in
// /data/local/tmp, but a release build only does so as the device's debug app
// (`am set-debug-app --persistent`). Chromedriver writes Chrome's file only, and only when it starts the
// browser itself; here the file is written for every browser and the browser started through adb,
// then chromedriver attaches to it through Appium's web context and the browser's DevTools socket.
// Firefox reads its prefs from a YAML file, also only as the debug app.
import { CHROMIUM_CAMERA_SWITCHES, FIREFOX_CAMERA_PREFS, madeUpCamera } from '../../config/camera.ts';
import type { TargetOf } from '../../config/schema.ts';
import { imageChromeBelow } from '../../config/android.ts';
import type { Device } from '../device.ts';
import { softwarePaint } from './drawing.ts';

export type AndroidTarget = TargetOf<'android'>;

/** A browser app the suite installs or finds on the image. */
type AppName = 'chrome' | 'firefox' | 'opera';

/** How the page is reached: a WebDriver session for it, or the in-page probe (site/contract.ts). */
/**
 * How the page is reached: through a driver, through the in-page probe, or not at all (`native`: a
 * browser the app turns away, whose page no driver and no probe can reach; only the screen is read).
 */
export type Driving = 'chromedriver' | 'geckodriver' | 'probe' | 'native';

export interface BrowserApp {
	name: AppName;
	package: string;
	/** Its launcher activity; resolved again on the device when it differs between releases. */
	activity: string;
	engine: 'chromium' | 'gecko';
	/** The command-line file the browser reads as the debug app, under /data/local/tmp. */
	flagsFile?: string;
	/** Chromedriver's `androidExecName`, the process name it looks for. */
	execName?: string;
	/** The abstract DevTools socket, without `@`. Absent: found on the device while the browser runs. */
	socket?: string;
	/** Words for the report. */
	label: string;
}

export const APPS: Record<AppName, BrowserApp> = {
	chrome: {
		name: 'chrome',
		package: 'com.android.chrome',
		activity: 'com.google.android.apps.chrome.Main',
		engine: 'chromium',
		flagsFile: 'chrome-command-line',
		execName: 'chrome',
		socket: 'chrome_devtools_remote',
		label: 'Chrome'
	},
	opera: {
		name: 'opera',
		package: 'com.opera.browser',
		activity: 'com.opera.Opera',
		engine: 'chromium',
		// operachromiumdriver's own instructions: Opera reads `opera-browser-command-line`, and opens its
		// DevTools socket only with `--enable-remote-debugging` there (no socket otherwise, so
		// chromedriver had nothing to attach to). Opera 105 on API 30 read none of the file's flags,
		// that one included, and opened the socket all the same (chrome://version, probe run
		// 51896403194): its first run, tips and translation offers are answered as they come, and it
		// gets no made-up camera (config/camera.ts). Its onboarding stays a reactive answer.
		flagsFile: 'opera-browser-command-line',
		label: 'Opera'
	},
	firefox: {
		name: 'firefox',
		package: 'org.mozilla.firefox',
		activity: 'org.mozilla.fenix.HomeActivity',
		engine: 'gecko',
		label: 'Firefox'
	}
};

/** The suite's own app: a WebView activity and a Custom Tabs launcher (src/devices/android/apps). */
export const TEST_APP = {
	package: 'it.mybicocca.compat',
	webview: 'it.mybicocca.compat/.WebViewActivity',
	customTabs: 'it.mybicocca.compat/.CustomTabsActivity'
} as const;

/**
 * What is stopped, in this order, for a start of its own: the app that opened the Custom Tab before the browser.
 * With the browser gone first, that app's window came to the front, was made anew and opened its old address
 * again (4 of 4 times with the app alive, run 53093572911; 0 of 8 in this order, 53093636226). Probably the cause
 * of "No tab of Chrome shows .../login" (android-29-phone-customtabs-1, CI run 53017330283), not seen again since.
 */
export const toStop = (target: Pick<AndroidTarget, 'browser'>, pkg: string): string[] =>
	target.browser === 'customtabs' ? [TEST_APP.package, pkg] : [pkg];

/** The pinned Android System WebView, which the test app's WebView draws with. */
export const WEBVIEW_PACKAGE = 'com.google.android.webview';

/** The app whose window shows the page: the browser, or the browser that hosts the Custom Tab. */
export function appOf(target: AndroidTarget): BrowserApp | undefined {
	if (target.browser === 'webview') return undefined;
	if (target.browser === 'customtabs') return APPS[target.host ?? 'chrome'];
	return APPS[target.browser];
}

/**
 * Browsers proven to work through their driver (src/devices/android/prototype.ts), named in
 * MYBICOCCA_DRIVERS (`firefox`). Until the prototype has passed on Firefox 115 and 122, Firefox keeps
 * the in-page probe, the path known to work on it.
 */
export function proven(env: NodeJS.ProcessEnv = process.env): Set<'firefox'> {
	const names = (env.MYBICOCCA_DRIVERS ?? '').split(',').map((s) => s.trim());
	return new Set(names.filter((n): n is 'firefox' => n === 'firefox'));
}

export function driving(target: AndroidTarget, env: NodeJS.ProcessEnv = process.env): Driving {
	const app = appOf(target);
	if (!app) return 'chromedriver';
	if (app.name === 'firefox') return proven(env).has('firefox') ? 'geckodriver' : 'probe';
	// Chrome 69, the API 28 image's: Appium's chromedriver client takes no ChromeDriver older than its
	// W3C status (`ready`, ChromeDriver 75), and the probe's bundle is built for Chrome 91.
	if (imageChromeBelow(target)) return 'native';
	return 'chromedriver';
}

/**
 * Chromium flags, written to the browser's command-line file. What each turns off:
 * - first run, the default-browser question and the welcome (`--disable-fre`, `--no-first-run`,
 *   `--no-default-browser-check`);
 * - the offer to translate (`Translate` until Chrome 137, `TranslateTrigger` after; between them only
 *   the TestDPC policy does);
 * - tips in bubbles (`--propagate-iph-for-testing` shows none unless asked);
 * - the snackbar saying flags were read from a file (`--enable-test-intents`, as browsertime does).
 * And for Chrome, what its users have on: the address bar at the bottom (`AndroidBottomToolbar`).
 * And for Opera, what it needs on: its DevTools socket (`--enable-remote-debugging`).
 */
export function chromiumFlags(app: AppName | 'webview', camera = false, inSoftware = false): string[] {
	const flags = [
		'--disable-fre',
		'--no-first-run',
		'--no-default-browser-check',
		'--propagate-iph-for-testing',
		'--enable-test-intents',
		'--disable-features=Translate,TranslateTrigger'
	];
	// Chrome's address bar at the bottom (Settings › Address bar, and the bar's long-press menu) came
	// to Chrome 137 and 138 through a field trial, which an emulator never joins: Chrome 138 on
	// Android 9 offered neither (CI run 50965071702). Its users had it; later Chromes have it on.
	if (app === 'chrome') flags.push('--enable-features=AndroidBottomToolbar');
	// Opera opens its DevTools socket, which chromedriver attaches through, only when asked to. It
	// names the socket itself, `com.opera.browser.devtools`, whatever `--remote-debugging-socket-name`
	// says (CI run 50856409011): the name is found on the device (start/start.ts), and chromedriver attaches
	// to it in a session of its own, since Appium lists only `<name>_devtools_remote`.
	if (app === 'opera') flags.push('--enable-remote-debugging');
	// Pages painted in software, where the emulator's GPU loses their letters (drawing.ts).
	if (inSoftware) flags.push('--disable-gpu-rasterization');
	// A made-up camera, granted without asking, where the target has one (config/camera.ts).
	if (camera) flags.push(...CHROMIUM_CAMERA_SWITCHES);
	return flags;
}

/** The command-line file's text, as Chromium reads it: a program name, then the flags, quoted. */
export function commandLine(flags: string[]): string {
	const quoted = flags.map((flag) => {
		const i = flag.indexOf('=');
		return i > 0 && /\s/.test(flag) ? `${flag.slice(0, i + 1)}"${flag.slice(i + 1)}"` : flag;
	});
	return `_ ${quoted.join(' ')}\n`;
}

/**
 * Firefox prefs, read from the GeckoView config file (the probe) or sent as `moz:firefoxOptions.prefs`
 * (geckodriver, which writes the same file). Offers turned off: saving and generating passwords,
 * address and card autofill, Relay, translations. The emulator's GPU stand-in stops painting sooner or
 * later and takes the screen with it, so Firefox draws in software, but for the rows of drawing.ts; its
 * video decoder needs the host's GPU, so lessons decode in software as on a phone without one. Tried again on the tablets of Android 12
 * and 12L, where software leaves parts of a page blank: the screen stopped answering after 13 minutes and
 * after 90 seconds (run 53019795675). The emulator's own drawing is drawing.ts.
 */
export const FIREFOX_PREFS: Record<string, string | number | boolean> = {
	'gfx.webrender.software': true,
	'media.hardware-video-decoding.enabled': false,
	'intl.accept_languages': 'it',
	'signon.rememberSignons': false,
	'signon.generation.enabled': false,
	'signon.autofillForms': false,
	'signon.firefoxRelay.feature': 'disabled',
	'signon.management.page.breach-alerts.enabled': false,
	'extensions.formautofill.addresses.enabled': false,
	'extensions.formautofill.creditCards.enabled': false,
	'browser.translations.enable': false,
	'browser.translations.automaticallyPopup': false,
	'browser.translations.panelShown': true
};

/** The Firefox prefs, with the made-up camera where the target has one (config/camera.ts), and `onGpu` as drawing.ts says. */
export function firefoxPrefs(camera: boolean, onGpu = false): Record<string, string | number | boolean> {
	return { ...FIREFOX_PREFS, 'gfx.webrender.software': !onGpu, ...(camera && FIREFOX_CAMERA_PREFS) };
}

/** The GeckoView config file Firefox reads as the debug app. */
export const geckoConfigPath = (pkg: string) => `/data/local/tmp/${pkg}-geckoview-config.yaml`;

/** YAML for the GeckoView config file: `prefs` (and `args`), quoted so any value stays a scalar. */
export function geckoConfig(prefs: Record<string, string | number | boolean>, args: string[] = []): string {
	const lines = ['# Written by src/devices/android, read by GeckoView as the debug app.'];
	if (args.length) lines.push('args:', ...args.map((a) => `  - ${JSON.stringify(a)}`));
	lines.push('prefs:');
	for (const [key, value] of Object.entries(prefs))
		lines.push(`  ${JSON.stringify(key)}: ${typeof value === 'string' ? JSON.stringify(value) : value}`);
	return lines.join('\n') + '\n';
}

/**
 * Firefox's launch intent extras: `automationtest` skips the onboarding (and geckodriver needs it from
 * Firefox 153 on), `performancetest` the remaining first-run sheets.
 */
export const FIREFOX_EXTRAS = ['--ez', 'automationtest', 'true', '--ez', 'performancetest', 'true'];

/**
 * The flags a Chromium browser did not read from its command-line file (which it reads only as the
 * debug app), from `chrome://version`; empty when all were read, or for browsers with no flags file.
 * For the suite's start area, which checks it once per configuration as a scenario of its own.
 */
export async function unreadFlags(device: Device, target: AndroidTarget): Promise<string[]> {
	const app = appOf(target);
	if (!app?.flagsFile) return [];
	if (!device.inspect) throw Error(`${app.label} is not driven through chromedriver here: its chrome://version cannot be read`);
	const version = await device.inspect('chrome://version');
	return chromiumFlags(app.name, madeUpCamera(target), softwarePaint(target)).filter((flag) => !version.includes(flag.split('=')[0]));
}
