/** Another service that the pages show something of. Its message ends a sentence. */
export class SourceError extends Error {
	readonly status: number;

	constructor(message: string, status = 502) {
		super(message);
		this.status = status;
	}
}

/** One whose key isn't there: the pages tell what to do about it. */
export const NOT_CONNECTED = 501;

const WAIT_MS = 15_000;

/** Asks another service, and tells apart what a person can do something about. */
export async function ask(
	who: string,
	url: string,
	init: RequestInit,
	refusals: Partial<Record<number, string>> = {}
): Promise<Response> {
	let response: Response;
	try {
		response = await fetch(url, { ...init, signal: AbortSignal.timeout(WAIT_MS) });
	} catch {
		throw new SourceError(`${who} didn't answer`);
	}
	if (response.ok) return response;
	const why = (await response.text()).slice(0, 2000);
	console.error(who, response.status, why);
	if (why.includes('SERVICE_DISABLED'))
		throw new SourceError(`${who}'s API isn't enabled in the Google Cloud project`);
	if (refusals[response.status]) throw new SourceError(refusals[response.status]!);
	if (response.status === 401 || response.status === 403)
		throw new SourceError(`${who} doesn't accept the key on the server`);
	if (response.status === 429) throw new SourceError(`${who} has been asked too often`);
	throw new SourceError(`${who} answered ${response.status}`);
}

const kept = new Map<string, { value: unknown; untilMs: number }>();

/**
 * Keeps an answer for a while, as every visit would ask for it again. Only the answer itself: one
 * request may not wait for what another one is still asking.
 */
export async function keep<T>(name: string, ms: number, find: () => Promise<T>): Promise<T> {
	const known = kept.get(name);
	if (known && known.untilMs > Date.now()) return known.value as T;
	const value = await find();
	kept.set(name, { value, untilMs: Date.now() + ms });
	return value;
}

export async function answer<T>(find: Promise<T>): Promise<{ found: T } | { problem: string }> {
	try {
		return { found: await find };
	} catch (e) {
		if (!(e instanceof SourceError)) throw e;
		return { problem: e.message };
	}
}
