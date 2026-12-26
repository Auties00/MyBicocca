import { relayError } from './errors.ts';
import type { MoodleHealth, MoodleHealthResponse } from './protocol.ts';

/** Moodle's own call for the state of the site, open to anyone; it sends no CORS headers. */
const FUNCTION = 'tool_mobile_get_public_config';
const ENDPOINT = `https://elearning.unimib.it/lib/ajax/service-nologin.php?info=${FUNCTION}`;
/** Less than the app waits, so that Moodle giving no answer reaches it as that. */
const TIMEOUT_MS = 6_000;

/**
 * How long one answer does for everyone, per isolate. When E-Learning goes down a whole campus asks at
 * once, from the university's one address: Moodle is asked a few times a minute however many they are,
 * so no caller has to be turned away.
 */
const KEPT_MS = 15_000;
/** How often a request looks whether the one that is asking Moodle has its answer. */
const POLL_MS = 100;

/**
 * Says whether E-Learning is up, for an app whose key was just refused. It asks Moodle this one thing
 * and takes nothing from the caller, neither a header nor a body, so it can't be made to ask for
 * anything else.
 */
export function createMoodleHealth(
	send: typeof fetch,
	now: () => number
): (request: Request) => Promise<Response> {
	/** `at`: when Moodle was asked, not when it answered. */
	let kept: { health: MoodleHealth; at: number } | undefined;
	let asking: { at: number } | undefined;

	const lasts = (at: number, ms: number) => now() >= at && now() - at < ms;

	async function ask(): Promise<{ health: MoodleHealth; at: number }> {
		for (;;) {
			if (kept !== undefined && lasts(kept.at, KEPT_MS)) return kept;
			// Whoever asks may be gone with its caller: it is waited for no longer than it can take.
			if (asking === undefined || !lasts(asking.at, TIMEOUT_MS)) break;
			// Looked for, not awaited: a Worker may not wait for what another request has under way.
			await new Promise((done) => setTimeout(done, POLL_MS));
		}
		const mine = (asking = { at: now() });
		try {
			return (kept = { health: await health(send), at: mine.at });
		} finally {
			if (asking === mine) asking = undefined;
		}
	}

	return async (request) => {
		// A POST: neither the browser nor anything on the way keeps its answer.
		if (request.method !== 'POST') return relayError(405, 'method_not_allowed', 'POST only');
		const came = now();
		const { health, at } = await ask();
		const body: MoodleHealthResponse = { health, age: Math.max(0, came - at) };
		return Response.json(body, { headers: { 'cache-control': 'no-store' } });
	};
}

async function health(send: typeof fetch): Promise<MoodleHealth> {
	try {
		const response = await send(ENDPOINT, {
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify([{ index: 0, methodname: FUNCTION, args: {} }]),
			redirect: 'manual',
			signal: AbortSignal.timeout(TIMEOUT_MS)
		});
		const text = await response.text();
		if (response.status >= 500) return 'down';
		// Refused, moved or gone: the site answers, but not this question.
		if (response.status !== 200) return 'unknown';
		// A maintenance page comes with status 200, but is no JSON: caught below as down.
		return read(JSON.parse(text));
	} catch {
		return 'down';
	}
}

/** What Moodle's answer says: its state, or `unknown` where it answers but not this question. */
function read(json: unknown): MoodleHealth {
	const first = (Array.isArray(json) ? json[0] : json) as Record<string, unknown> | null;
	if (typeof first !== 'object' || first === null) return 'unknown';
	const exception = first.exception as { errorcode?: unknown } | undefined;
	if (exception?.errorcode === 'sitemaintenance' || first.errorcode === 'sitemaintenance') {
		return 'down';
	}
	const config = first.data as Record<string, unknown> | undefined;
	if (first.error !== false || typeof config !== 'object' || config === null) return 'unknown';
	const { maintenanceenabled, enablewebservices, enablemobilewebservice } = config;
	if (truthy(maintenanceenabled)) return 'down';
	return truthy(enablewebservices) && truthy(enablemobilewebservice) ? 'up' : 'down';
}

const truthy = (value: unknown) => value === 1 || value === true || value === '1';
