// The driver errors every platform reads the same way: the W3C session is gone, or the connection
// to the driver is. Each platform adds its own wordings (a browser's, a driver's) to this core, so a
// wording learned anywhere for these two conditions reaches all of them.

/** The session is gone: the browser or its driver ended it, or never had it. */
export const SESSION_GONE = [
	/invalid session id/i,
	/no such session/i,
	/A session is either terminated or not started|session (?:is either terminated|not created)/i
];

/** The connection to the driver is gone. */
export const CONNECTION_LOST = [/ECONNREFUSED|ECONNRESET|EPIPE|socket hang up|UND_ERR_SOCKET|other side closed|fetch failed/i];

/** The core: a driver error that means the session cannot go on, on any platform. */
export const DRIVER_GONE: readonly RegExp[] = [...SESSION_GONE, ...CONNECTION_LOST];

/** An error's name and message, as the patterns are matched against. */
export function errorWords(error: unknown): string {
	return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** Whether the error matches the core, or one of a platform's own `extra` patterns. */
export function driverGone(error: unknown, extra: readonly RegExp[] = []): boolean {
	const words = errorWords(error);
	return DRIVER_GONE.some((pattern) => pattern.test(words)) || extra.some((pattern) => pattern.test(words));
}
