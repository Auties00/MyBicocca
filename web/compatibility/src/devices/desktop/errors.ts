// What a driver's error means, from its message: drivers, versions and WebdriverIO word the same
// condition differently, and these tables are where each wording seen is kept.
import { driverGone, errorWords } from '../driverErrors.ts';

/**
 * The desktop drivers' own words, beyond the shared core, for a browser or driver that is gone: the
 * session cannot go on (DeviceDied). A crashed tab counts: the session cannot carry on in it.
 */
const DEAD = [
	/session (?:deleted|not found|is not active|timed out)/i,
	/chrome not reachable/i,
	/disconnected: (?:not connected to DevTools|unable to connect)/i,
	/target window already closed/i,
	/web view not found/i,
	/browsing context has been discarded/i,
	/failed to decode response from marionette/i,
	/tried to run command without establishing a connection/i,
	/failed to write request to stream/i,
	/A session id is required/i,
	/WebSocket is not open|socket (?:closed|disconnected)/i,
	/session was closed|browser has closed the connection/i,
	// WebdriverIO's BiDi socket closed under a pending command: its error is named `session ended`.
	/session ended: .*closed the connection/i,
	/page crash|tab crashed/i,
	/CDP connection closed/i
];

/** The document went away during a script: the next one may answer. */
const UNLOADED = [
	/cannot find context with specified id/i,
	/execution context was destroyed/i,
	/inspected target navigated or closed/i,
	/no such (?:frame|realm)/i,
	/aborted by navigation/i,
	/document (?:was )?unloaded/i,
	/navigation (?:was )?(?:started|canceled|committed)/i,
	/node with given id does not belong to the document/i,
	/promise was collected/i,
	/could not find object with given id/i,
	/realm (?:was )?destroyed/i
];

/** The driver lacks the command (an older release, a protocol it does not speak). */
const UNSUPPORTED = [
	/unknown command/i,
	/unsupported operation/i,
	/unknown method/i,
	/not (?:yet )?implemented/i,
	/'[\w.]+' wasn't found/i,
	/method not found/i,
	/is not supported/i
];

export function isDead(error: unknown): boolean {
	return driverGone(error, DEAD);
}

export function isUnloaded(error: unknown): boolean {
	const text = errorWords(error);
	return !isDead(error) && UNLOADED.some((pattern) => pattern.test(text));
}

export function isUnsupported(error: unknown): boolean {
	const text = errorWords(error);
	return !isDead(error) && UNSUPPORTED.some((pattern) => pattern.test(text));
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
