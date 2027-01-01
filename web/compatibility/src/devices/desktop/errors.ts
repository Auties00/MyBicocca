// What a driver's error means: by its code where the driver gives one, else by its words. Drivers, versions and
// WebdriverIO word the same condition differently, and this table is where each wording seen is kept.
import { CdpError } from './cdp.ts';
import { driverGone, errorWords } from '../driverErrors.ts';

type Condition = 'dead' | 'unloaded' | 'unsupported';

/** Who words a condition so: a driver, the browser through DevTools, or WebdriverIO and the connections under it. */
type Speaker = 'chromedriver' | 'devtools' | 'geckodriver' | 'webdriverio' | 'any';

/**
 * The words each condition is known by, each row with a line of its own in errors.test.ts.
 * - dead: the browser or the driver is gone, beyond the core every platform shares (driverErrors.ts): the session cannot
 *   go on (DeviceDied). A crashed tab counts: the session cannot carry on in it.
 * - unloaded: the document went away during a script: the next one may answer.
 * - unsupported: the driver lacks the command (an older release, a protocol it does not speak).
 */
export const WORDS: Readonly<Record<Condition, readonly (readonly [Speaker, RegExp])[]>> = {
	dead: [
		['any', /session (?:deleted|not found|is not active|timed out)/i],
		['chromedriver', /chrome not reachable/i],
		['chromedriver', /disconnected: (?:not connected to DevTools|unable to connect)/i],
		['chromedriver', /target window already closed/i],
		['chromedriver', /web view not found/i],
		['geckodriver', /browsing context has been discarded/i],
		['geckodriver', /failed to decode response from marionette/i],
		['geckodriver', /tried to run command without establishing a connection/i],
		['geckodriver', /failed to write request to stream/i],
		['webdriverio', /A session id is required/i],
		['webdriverio', /WebSocket is not open|socket (?:closed|disconnected)/i],
		['any', /session was closed|browser has closed the connection/i],
		// WebdriverIO's BiDi socket closed under a pending command: its error is named `session ended`.
		['webdriverio', /session ended: .*closed the connection/i],
		['chromedriver', /page crash|tab crashed/i],
		// Our own connection's (cdp.ts).
		['devtools', /CDP connection closed/i]
	],
	unloaded: [
		['devtools', /cannot find context with specified id/i],
		['devtools', /execution context was destroyed/i],
		['devtools', /inspected target navigated or closed/i],
		['any', /no such (?:frame|realm)/i],
		['chromedriver', /aborted by navigation/i],
		['geckodriver', /document (?:was )?unloaded/i],
		['any', /navigation (?:was )?(?:started|canceled|committed)/i],
		['devtools', /node with given id does not belong to the document/i],
		['devtools', /promise was collected/i],
		['devtools', /could not find object with given id/i],
		['any', /realm (?:was )?destroyed/i]
	],
	unsupported: [
		['any', /unknown command/i],
		['any', /unsupported operation/i],
		['any', /unknown method/i],
		['any', /not (?:yet )?implemented/i],
		['devtools', /'[\w.]+' wasn't found/i],
		['devtools', /method not found/i],
		['any', /is not supported/i]
	]
};

const says = (condition: Condition, error: unknown) => {
	const words = errorWords(error);
	return WORDS[condition].some(([, pattern]) => pattern.test(words));
};

/** JSON-RPC's number for a method the other side does not have: DevTools' answer to a command it lacks. */
const NO_SUCH_METHOD = -32601;

export const isDead = (error: unknown): boolean => driverGone(error) || says('dead', error);

export const isUnloaded = (error: unknown): boolean => !isDead(error) && says('unloaded', error);

export function isUnsupported(error: unknown): boolean {
	if (error instanceof CdpError && error.code === NO_SUCH_METHOD) return true;
	return !isDead(error) && says('unsupported', error);
}

/** How a call to a tab that went fails: DevTools' connection to it closed, or Firefox 115's own words (CI run 52150353281). */
const TAB_WENT = /CDP connection closed|browsing context has been discarded/i;

/**
 * Where a call to a tab the page opened failed as the tab went, whether it closed itself, its
 * browser still answering: DevTools, or Firefox's driver, still lists the browser's pages
 * (`listed`) but not the tab. That is the tab's window closing, as a press that closes its own tab
 * does (E-Learning's sign-in hands its token back and goes), not a browser gone. Where the list does
 * not come, or still has the tab, it is the browser or the tab that died.
 */
export async function closedItself(
	error: unknown,
	tabId: string,
	listed: () => Promise<{ id: string }[]>
): Promise<boolean> {
	if (!TAB_WENT.test(errorWords(error))) return false;
	try {
		return !(await listed()).some((t) => t.id === tabId);
	} catch {
		return false;
	}
}
