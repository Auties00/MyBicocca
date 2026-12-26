// The text of anything thrown. A library may throw a string or a plain object, so no catch block may
// assume an Error.

/** What was thrown, in words: an Error's message, anything else as text. */
export function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** The first line of what was thrown, at most `max` characters. */
export function firstLine(error: unknown, max = 300): string {
	return messageOf(error).split('\n')[0].slice(0, max);
}
