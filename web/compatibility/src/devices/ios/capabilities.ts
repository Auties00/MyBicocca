// The XCUITest session's capabilities, per browser. Pages are driven through Appium's web context with
// a long webviewConnectTimeout (WEBVIEW_TIMEOUT), not through Appium's automation session, which
// hangs on a cold start.
import { Env } from '../../config/env.ts';
import { APPS, FENNEC, SAFARI, parseVersion, type IosTarget } from './versions.ts';

/**
 * How long the page may take to appear in the web inspector: cold starts measured 30–50 s on iOS 15.5
 * and 99–369 s on 27.2, so 600 s leaves room above the slowest seen. Appium's connect timeout and the
 * device's own wait (device.ts `toWeb`, DeviceDied when exceeded) both use it.
 */
export const WEBVIEW_TIMEOUT = 600000;

/**
 * How many times Appium looks for Safari's page as its session starts, half a second apart: the slowest
 * cold start measured on the other versions (WEBVIEW_TIMEOUT), not Appium's default of about 10 s.
 */
export const SAFARI_CONNECT_RETRIES = WEBVIEW_TIMEOUT / 500;

/**
 * What the simulator's `log stream` refuses, and ends at once. Appium keeps the web view's console only where
 * it also streams the system log, but goes on without the stream when that does not start.
 */
const REFUSED = 'no system log is asked for';

/** Appium ends a session after this long without a command; longer than any run. */
const QUIET = 4 * 60 * 60;

/**
 * Firefox's own launch arguments that skip its onboarding and offers (LaunchArguments.swift). The last two turn
 * its survey off, as Mozilla's own picture tests do: "Help us make Firefox better" took 286 of the 525 points of
 * an iPad's window from the page (CI run 52878852159). Only a developer's build shows it; in the Firefox a student
 * has it is off (microsurveyFeature.yaml).
 */
export const FIREFOX_ARGUMENTS = [
	'FIREFOX_PERFORMANCE_TEST',
	'FIREFOX_SKIP_INTRO',
	'FIREFOX_SKIP_WHATS_NEW',
	'FIREFOX_SKIP_ETP_COVER_SHEET',
	'FIREFOX_SKIP_CONTEXTUAL_HINTS',
	'FIREFOX_SKIP_SPONSORED_SHORTCUTS',
	'FIREFOX_SKIP_TERMS_OF_USE',
	'SKIP_DEFAULT_BROWSER_ONBOARDING',
	'SKIP_APPLE_INTELLIGENCE',
	'DISABLE_ANIMATIONS',
	'LOAD_EXPERIMENTdefaultEnabledOff',
	'EXPERIMENT_FEATURE_NAMEmicrosurvey-feature'
];

interface SessionInputs {
	udid: string;
	/** The runtime's version, as simctl lists it. */
	version: string;
	/** Where WDA was built for testing (provisioning). */
	wda: string;
	/** The page the browser starts on: the site's blank page. */
	blank: string;
}

/**
 * A slot's own ports (config/env.ts MYBICOCCA_IOS_SLOT): WebDriverAgent listens on 8100 for every
 * simulator unless told otherwise, so a second run on the same Mac could not reach its own. None for
 * no slot: the driver's defaults, as on CI.
 */
export function slotPorts(slot: number | undefined): Record<string, number> {
	if (slot === undefined) return {};
	return { 'appium:wdaLocalPort': 8200 + slot, 'appium:mjpegServerPort': 9200 + slot };
}

/** The port WebDriverAgent listens on: the driver's default, or the slot's. */
export const wdaPort = (slot: number | undefined = Env.parse(process.env).MYBICOCCA_IOS_SLOT) => slotPorts(slot)['appium:wdaLocalPort'] ?? 8100;

/** How long a touch waits for the browser's animations to end, in seconds (XCTest's own wait is 10). */
export const IDLE_WAIT = 1;

/**
 * The web view's console, for the errors the browser throws in the page itself (ownScripts.ts), and no system log
 * (`REFUSED`). `false` is Appium's own word for kept, but not printed.
 */
const CONSOLE = { 'appium:skipLogCapture': false, 'appium:iosSimulatorLogsPredicate': REFUSED, 'appium:showSafariConsoleLog': false };

export function capabilities(
	target: IosTarget,
	inputs: SessionInputs,
	slot: number | undefined = Env.parse(process.env).MYBICOCCA_IOS_SLOT
): Record<string, unknown> {
	const common = {
		...slotPorts(slot),
		platformName: 'iOS',
		'appium:automationName': 'XCUITest',
		'appium:udid': inputs.udid,
		'appium:deviceName': target.device,
		'appium:platformVersion': inputs.version,
		// Provisioning booted and configured the simulator: no reset, no second UI launch.
		'appium:noReset': true,
		'appium:isHeadless': true,
		'appium:simulatorStartupTimeout': 420000,
		// Typing goes through the software keyboard, as a student's does.
		'appium:forceSimulatorSoftwareKeyboardPresence': true,
		'appium:connectHardwareKeyboard': false,
		// Compiled once per runner, outside the session's startup budget.
		'appium:usePrebuiltWDA': true,
		'appium:derivedDataPath': inputs.wda,
		'appium:wdaLaunchTimeout': 300000,
		'appium:wdaStartupRetries': 1,
		'appium:showXcodeLog': true,
		// XCTest waits before and after each touch until the app draws no animation, by default up to 10 s.
		// Safari of iOS 26.5 now and then never says so again, from a tap in a sign-in form on until it is
		// started afresh: every touch then took 20 s more, for 26 to 52 minutes of a pass (4 times in 69
		// typed passwords, 25 and 26 Dec 2026). A Safari that comes to rest within a second is waited for as
		// before, and that a control stands still the suite sees to itself: its box must be the same before
		// and after its markers (device.ts, mark). Other apps keep XCTest's 10 s (ui.ts, turnTo).
		'appium:waitForIdleTimeout': IDLE_WAIT,
		// No stream of the simulator's system log for the session: nothing reads it (the evidence asks
		// `log show` and the crash reports themselves, provision.ts), and on iOS 27.2 the stream and the
		// log daemon serving it took 59% of a core of the host's 3 on average (CI run 51343538369).
		...CONSOLE,
		'appium:newCommandTimeout': QUIET,
		'appium:webviewConnectTimeout': WEBVIEW_TIMEOUT,
		// The final budget of any script in the page; Device.call keeps its own, shorter, timeouts.
		'appium:webviewAtomWaitTimeout': 900000,
		'appium:fullContextList': true,
		// Popups are prevented, and the fallback names what it answers: nothing is accepted silently.
		'appium:autoAcceptAlerts': false,
		'appium:autoDismissAlerts': false,
		// Appium advertises BiDi before its navigation commands work.
		'wdio:enforceWebDriverClassic': true
	};
	switch (target.browser) {
		case 'safari':
			return {
				...common,
				browserName: 'Safari',
				'appium:safariInitialUrl': inputs.blank,
				'appium:safariIgnoreFraudWarning': true,
				// Appium joins Safari's page as the session starts, and gives up after webviewConnectRetries, by
				// default about 10 s: on iOS 17.5 the page is listed after 15 s even once Safari has had its
				// first life (versions.ts, firstLife), and without this no session started there ("none of them
				// had pages after 9804ms", 24 Dec 2026, and every 17.5 target in CI run 50716138970).
				'appium:webviewConnectRetries': SAFARI_CONNECT_RETRIES,
				// Home Screen web apps (iOS 26 and later) run outside Safari: their web views are listed
				// only when every app's are; the device picks a page by its app's bundle id.
				...(parseVersion(inputs.version).major >= 26 ? { 'appium:additionalWebviewBundleIds': ['*'] } : {})
			};
		case 'firefox':
			return {
				...common,
				'appium:bundleId': FENNEC,
				'appium:processArguments': { args: launchArguments(target, inputs.blank) },
				'appium:autoWebview': false
			};
		case 'wkwebview':
			return {
				...common,
				'appium:bundleId': APPS.wkwebview.bundle,
				'appium:processArguments': { args: launchArguments(target, inputs.blank) },
				// The device waits for the page itself (WEBVIEW_TIMEOUT). Appium's own wait, at session
				// start, gives up after webviewConnectRetries (17 s on iOS 27.2 while the app's page was
				// still loading: "Empty page dictionary received", run 51190861449).
				'appium:autoWebview': false
			};
		case 'sfsafariviewcontroller':
			return {
				...common,
				'appium:bundleId': APPS.sfsafariviewcontroller.bundle,
				'appium:processArguments': { args: launchArguments(target, inputs.blank) },
				// The page runs in Safari's view service, not in the app.
				'appium:additionalWebviewBundleIds': ['com.apple.SafariViewService', '*'],
				'appium:includeSafariInWebviews': true,
				'appium:autoWebview': false
			};
	}
}

/**
 * What an app starts with: Firefox its arguments that skip onboarding (it opens pages from
 * `simctl openurl`); the test apps the page to open (read as the `url` default).
 */
export function launchArguments(target: Pick<IosTarget, 'browser'>, url: string): string[] {
	if (target.browser === 'firefox') return FIREFOX_ARGUMENTS;
	if (target.browser === 'safari') return [];
	return ['-url', url];
}

/** The address that opens a page in the browser from outside it (`simctl openurl`). */
export function openUrl(target: Pick<IosTarget, 'browser'>, url: string) {
	switch (target.browser) {
		case 'safari':
			return url;
		case 'firefox':
			// Fennec's internal scheme (Fennec.xcconfig: MOZ_INTERNAL_URL_SCHEME).
			return `fennec://open-url?url=${encodeURIComponent(url)}`;
		case 'wkwebview':
		case 'sfsafariviewcontroller':
			return `${APPS[target.browser].scheme}://open?url=${encodeURIComponent(url)}`;
	}
}

/** The app that shows the page. */
export function bundleOf(target: Pick<IosTarget, 'browser'>) {
	switch (target.browser) {
		case 'safari':
			return SAFARI;
		case 'firefox':
			return FENNEC;
		case 'wkwebview':
		case 'sfsafariviewcontroller':
			return APPS[target.browser].bundle;
	}
}
