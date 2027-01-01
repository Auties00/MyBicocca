// Text sent to a field reaches it later than the sending ends: read back until it is there.

/**
 * How long a field's value must stay as it is before it is taken for what the typing gave. A page laying itself
 * out for the keyboard took its paste about 3 s after the keys (Firefox 128 on Android 13, CI run 52878852159):
 * read after 0.5 s the field was empty, the user name was pasted once more, and both arrived.
 */
export const QUIET = 5000;
/** The longest in all: a value that never stands still is told as it is. */
export const MOST = 20_000;
const POLL = 250;

/** What `read` gives once it is `text`, the field is gone (null), or it has not changed for `QUIET` ms; after `MOST` at the latest. */
export async function valueWritten(read: () => Promise<string | null>, text: string, sleep: (ms: number) => Promise<unknown>, now: () => number = Date.now): Promise<string | null> {
	let value = await read();
	const start = now();
	for (let since = start; value !== text && value !== null && now() - since < QUIET && now() - start < MOST; ) {
		await sleep(POLL);
		const next = await read();
		if (next !== value) since = now();
		value = next;
	}
	return value;
}
