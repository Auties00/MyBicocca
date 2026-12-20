// What a driver's error means, from its message: drivers, versions and WebdriverIO word the same
// condition differently, and these tables are where each wording seen is kept.

/** The browser or its driver is gone: the session cannot go on (DeviceDied). */
const DEAD = [
	/invalid session id/i,
	/session (?:deleted|not found|is not active|timed out)/i,
	/no such session/i,
	/chrome not reachable/i,
	/disconnected: (?:not connected to DevTools|unable to connect)/i,
	/target window already closed/i,
	/web view not found/i,
	/browsing context has been discarded/i,
	/failed to decode response from marionette/i,
	/tried to run command without establishing a connection/i,
	/failed to write request to stream/i,
	/ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|fetch failed|other side closed/i,
	/A session id is required/i,
	/WebSocket is not open|socket (?:closed|disconnected)/i,
	/session was closed|browser has closed the connection/i,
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

function message(error: unknown): string {
	if (error instanceof Error) return `${error.name}: ${error.message}`;
	return String(error);
}

export function isDead(error: unknown): boolean {
	const text = message(error);
	return DEAD.some((pattern) => pattern.test(text));
}

export function isUnloaded(error: unknown): boolean {
	const text = message(error);
	return !isDead(error) && UNLOADED.some((pattern) => pattern.test(text));
}

export function isUnsupported(error: unknown): boolean {
	const text = message(error);
	return !isDead(error) && UNSUPPORTED.some((pattern) => pattern.test(text));
}

/** The first line of an error, for messages that name it. */
export function firstLine(error: unknown): string {
	return message(error).split('\n')[0]!;
}
