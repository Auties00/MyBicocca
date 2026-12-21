// The Android browsers and in-app views the suite drives, what each needs to start with its offers
// turned off, and how its pages are reached.
//
// Chromium browsers (Chrome, Samsung Internet, Edge, Opera, the WebView) read their flags from a
// command-line file in /data/local/tmp, but a release build only does so as the device's debug app
// (`am set-debug-app --persistent`). Chromedriver writes Chrome's file only, and only when it starts the
// browser itself; here the file is written for every browser and the browser started through adb,
// then chromedriver attaches to it through Appium's web context and the browser's DevTools socket
// (browsertime's settings for Samsung Internet: `.SBrowserLauncherActivity`, `terrace`,
// `Terrace_devtools_remote`). Firefox reads its prefs from a YAML file, also only as the debug app.
import type { TargetOf } from '../../config/schema.ts';
import type { Device } from '../device.ts';

export type AndroidTarget = TargetOf<'android'>;

/** A browser app the suite installs or finds on the image. */
type AppName = 'chrome' | 'firefox' | 'samsung' | 'edge' | 'opera';

/** How the page is reached: a WebDriver session for it, or the in-page probe (site/contract.ts). */
export type Driving = 'chromedriver' | 'geckodriver' | 'probe';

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
	samsung: {
		name: 'samsung',
		package: 'com.sec.android.app.sbrowser',
		activity: '.SBrowserLauncherActivity',
		engine: 'chromium',
		flagsFile: 'terrace-command-line',
		execName: 'terrace',
		socket: 'Terrace_devtools_remote',
		label: 'Samsung Internet'
	},
	edge: {
		name: 'edge',
		package: 'com.microsoft.emmx',
		activity: 'com.microsoft.ruby.Main',
		engine: 'chromium',
		// browsertime: Edge reads Chrome's file name, not its own exec name's.
		flagsFile: 'chrome-command-line',
		execName: 'edge',
		socket: 'chrome_devtools_remote',
		label: 'Edge'
	},
	opera: {
		name: 'opera',
		package: 'com.opera.browser',
		activity: 'com.opera.Opera',
		engine: 'chromium',
		// operachromiumdriver's own instructions: Opera reads `opera-browser-command-line`, and opens its
		// DevTools socket only with `--enable-remote-debugging` there (no socket otherwise, so
		// chromedriver had nothing to attach to). Its onboarding stays a reactive answer.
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
 * MYBICOCCA_DRIVERS (`firefox,samsung`). Until the prototype has passed on Firefox 115 and 122 and on
 * Samsung Internet, both keep the in-page probe, the path known to work on them.
 */
export function proven(env: NodeJS.ProcessEnv = process.env): Set<'firefox' | 'samsung'> {
	const names = (env.MYBICOCCA_DRIVERS ?? '').split(',').map((s) => s.trim());
	return new Set(names.filter((n): n is 'firefox' | 'samsung' => n === 'firefox' || n === 'samsung'));
}

export function driving(target: AndroidTarget, env: NodeJS.ProcessEnv = process.env): Driving {
	const app = appOf(target);
	if (!app) return 'chromedriver';
	if (app.name === 'firefox') return proven(env).has('firefox') ? 'geckodriver' : 'probe';
	if (app.name === 'samsung') return proven(env).has('samsung') ? 'chromedriver' : 'probe';
	return 'chromedriver';
}

/** The DevTools socket name Opera is asked for (`chromiumFlags`); found on the device either way. */
export const OPERA_SOCKET = 'opera_devtools_remote';

/**
 * Chromium flags, written to the browser's command-line file. What each turns off:
 * - first run, the default-browser question and the welcome (`--disable-fre`, `--no-first-run`,
 *   `--no-default-browser-check`);
 * - the offer to translate (`Translate` until Chrome 137, `TranslateTrigger` after; between them only
 *   the TestDPC policy does);
 * - tips in bubbles (`--propagate-iph-for-testing` shows none unless asked);
 * - the snackbar saying flags were read from a file (`--enable-test-intents`, as browsertime does).
 * And for Opera, what it needs on: its DevTools socket (`--enable-remote-debugging`), under a name
 * Appium lists (`--remote-debugging-socket-name`).
 */
export function chromiumFlags(app: AppName | 'webview'): string[] {
	const disabled = ['Translate', 'TranslateTrigger'];
	if (app === 'edge')
		disabled.push('msShoppingTrigger', 'msEdgeShoppingUI', 'msAutofillEdgeCoupons', 'msWebAssist');
	const flags = [
		'--disable-fre',
		'--no-first-run',
		'--no-default-browser-check',
		'--propagate-iph-for-testing',
		'--enable-test-intents',
		'--disable-features=' + disabled.join(',')
	];
	// Samsung Internet's own introduction, which only this flag turns off.
	if (app === 'samsung') flags.push('--disable-help-ux');
	// Opera opens its DevTools socket, which chromedriver attaches through, only when asked to, and
	// names it so Appium can list it: Appium offers a context only for a `<name>_devtools_remote`
	// socket, and Opera's own name has been written `com.opera.browser.devtools`. Chromium on Android
	// takes the socket's name from `--remote-debugging-socket-name` (chrome/browser/android/
	// devtools_server.cc), which Opera inherits.
	if (app === 'opera') flags.push('--enable-remote-debugging', `--remote-debugging-socket-name=${OPERA_SOCKET}`);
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
 * later and takes the screen with it, so Firefox draws in software; its video decoder needs the host's
 * GPU, so lessons decode in software as on a phone without one.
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
	return chromiumFlags(app.name).filter((flag) => !version.includes(flag.split('=')[0]));
}
