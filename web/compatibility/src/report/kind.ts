// What kind of failure a failed scenario is, so the comment can tell a broken page from a broken
// machine. A failure is `infrastructure` only when two things hold:
// - it came from the machinery: the error, or one of its causes, is a DeviceDied or was thrown in the
//   device layer or a driver library (WebdriverIO, Appium, appium-adb, node-simctl), never by a check
//   about the page; and
// - it matches a known hosted-runner failure: the hosted Mac lost, runners shutting down, the iOS
//   simulator's GPU stand-in crashing (SimMetalHost on a paravirtual GPU), adb losing the emulator,
//   a driver no longer answering or its session gone.
// So a network scenario whose check reports `ECONNREFUSED` stays the product's. A browser that died
// without those signs is `unknown` (a page can kill a browser), and so are timeouts and scenarios
// cancelled before they ended. Every other failure is the product's: a check found something wrong.
import type { ScenarioExtra } from '../contracts/report.ts';
import { SETUP_STOPPED } from '../setup/steadily.ts';

export type Kind = NonNullable<ScenarioExtra['kind']>;

/** Signs of a machine, a simulator, an emulator or a driver failing, not the app. */
export const INFRASTRUCTURE: readonly RegExp[] = [
	// Runners
	/runner has received a shutdown signal/i,
	/lost communication with the server/i,
	/hosted runner (was )?lost/i,
	/\bENOSPC\b|no space left on device/i,
	// The iOS simulator's GPU stand-in, and the simulator
	/SimMetalHost|MTLSim|paravirtual/i,
	/simctl.*(timed out|took longer than|failed|error)|Unable to boot (the )?(device|simulator)|CoreSimulatorService/i,
	/xcodebuild failed|WebDriverAgent|WDA (did not|failed|is not)/i,
	// adb and the emulator
	/\badb\b[^\n]*(offline|not found|unauthorized|closed|no devices|cannot connect|protocol fault)/i,
	/device (offline|not found)|no devices\/emulators found|device '[^']*' not found/i,
	/emulator[^\n]*(crash|did not boot|offline|killed)/i,
	/instrumentation process (is not running|cannot be initialized)|UiAutomator2 server/i,
	// Drivers and their sessions. Not `session deleted because of page crash`: the page killed its tab.
	/invalid session id|session not created|session is either terminated|no such session/i,
	/chrome not reachable|disconnected: not connected to DevTools|target (window|frame) (already )?closed/i,
	/Remote debugger is not connected|Could not navigate to webview|webviewConnectTimeout/i,
	/Could not proxy command|socket hang up|\bECONNREFUSED\b|\bECONNRESET\b|\bEPIPE\b/i,
	/(chromedriver|geckodriver|safaridriver|appium)[^\n]*(exited|crashed|not running|failed to start|unexpectedly)/i
];

/** Where errors of the machinery are thrown: the device layer and the driver libraries. */
const MACHINERY = [
	/[\\/]src[\\/]devices[\\/]/,
	/[\\/]node_modules[\\/](webdriverio|webdriver|@wdio[\\/][\w-]+|appium[\w-]*|@appium[\\/][\w-]+|node-simctl|@puppeteer[\\/]browsers)[\\/]/
];

/** Whether an error, or one of its causes, came from the device layer or a driver. */
export function fromMachinery(error: unknown): boolean {
	for (let e: unknown = error, depth = 0; e != null && depth < 6; depth++) {
		if (!(e instanceof Error)) return false;
		if (e.name === 'DeviceDied') return true;
		// The frames below the message: where it was thrown and who called.
		const frames = (e.stack ?? '').split('\n').slice(1, 4).join('\n');
		if (MACHINERY.some((place) => place.test(frames))) return true;
		e = e.cause;
	}
	return false;
}

export interface Facts {
	/** The error came from the device layer or a driver (fromMachinery). */
	machinery?: boolean;
	/** The browser died or was restarted after it. */
	died?: boolean;
	timedOut?: boolean;
	cancelled?: boolean;
}

/** Sorts a failure by its message (with its causes) and where it came from. */
export function classify(message: string, facts: Facts = {}): Kind {
	// Its own words, which no check has.
	if (message.includes(SETUP_STOPPED)) return 'infrastructure';
	if (facts.machinery && INFRASTRUCTURE.some((sign) => sign.test(message))) return 'infrastructure';
	if (facts.died || facts.timedOut || facts.cancelled) return 'unknown';
	return 'product';
}
