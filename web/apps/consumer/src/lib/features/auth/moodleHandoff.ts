import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';

/*
 * The E-Learning sign-in opens in a tab of its own and hands the tokens back over a channel. An
 * in-app browser built on a bare WebView has no second tab: `window.open` gives nothing, or loads
 * the sign-in over the onboarding, which is then gone. So the onboarding saves what it needs under
 * a one-time state before it opens the sign-in, and the sign-in, when no onboarding holding that
 * state answers, leaves the tokens under it and goes back to the onboarding, which takes them.
 */

/** The sign-in page's query: the one-time state, and the onboarding address to go back to. */
export const MOODLE_STATE_QUERY = 'state';
export const MOODLE_RETURN_QUERY = 'return';
/** The onboarding address's query naming the state it comes back for; dropped once read. */
export const MOODLE_RESUME_QUERY = 'moodle_state';

/** How long the onboarding's progress is kept for the sign-in to come back to. */
export const MOODLE_PROGRESS_TTL_MS = 10 * 60_000;
/** How long the tokens wait for the onboarding: it loads right after they are left. */
export const MOODLE_TOKENS_TTL_MS = 2 * 60_000;
/** How long the sign-in waits for the onboarding holding its state to answer. */
export const MOODLE_ACK_TIMEOUT_MS = 1_500;

/*
 * The progress holds the Esse3 password: it is kept in the tab's session storage, gone with the
 * tab, which a window the sign-in opens starts with a copy of. Only the tokens, which a tab the
 * onboarding is still open in must find, go to local storage, and only until taken.
 */
const PROGRESS_PREFIX = 'mybicocca:moodle-progress:';
const TOKENS_PREFIX = 'mybicocca:moodle-tokens:';

export type HandoffStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

interface Stored<T> {
	expiresAt: number;
	value: T;
}

function put<T>(storage: HandoffStorage, key: string, value: T, ttl: number, now: number): boolean {
	try {
		storage.setItem(key, JSON.stringify({ expiresAt: now + ttl, value } satisfies Stored<T>));
		return true;
	} catch {
		return false;
	}
}

function read<T>(storage: HandoffStorage, key: string, now: number): T | undefined {
	try {
		const raw = storage.getItem(key);
		if (raw === null) return undefined;
		const stored = JSON.parse(raw) as Partial<Stored<T>> | null;
		if (typeof stored?.expiresAt !== 'number' || stored.expiresAt <= now) {
			storage.removeItem(key);
			return undefined;
		}
		return stored.value;
	} catch {
		return undefined;
	}
}

/** Reads a value once: it is gone after, read or expired. */
function take<T>(storage: HandoffStorage, key: string, now: number): T | undefined {
	const value = read<T>(storage, key, now);
	try {
		storage.removeItem(key);
	} catch {
		// Storage that cannot be written held nothing.
	}
	return value;
}

function remove(storage: HandoffStorage, key: string): void {
	try {
		storage.removeItem(key);
	} catch {
		// Storage that cannot be written held nothing.
	}
}

export function saveProgress<T>(storage: HandoffStorage, state: string, progress: T, now: number) {
	return put(storage, PROGRESS_PREFIX + state, progress, MOODLE_PROGRESS_TTL_MS, now);
}

export function peekProgress<T>(storage: HandoffStorage, state: string, now: number) {
	return read<T>(storage, PROGRESS_PREFIX + state, now);
}

export function dropProgress(storage: HandoffStorage, state: string): void {
	remove(storage, PROGRESS_PREFIX + state);
}

/** The states with progress saved under them, the expired ones cleared. */
export function savedStates(storage: HandoffStorage, now: number): string[] {
	return keysWith(storage, PROGRESS_PREFIX).filter(
		(state) => read(storage, PROGRESS_PREFIX + state, now) !== undefined
	);
}

export function leaveTokens(
	storage: HandoffStorage,
	state: string,
	tokens: MoodleTokens,
	now: number
): boolean {
	return put(storage, TOKENS_PREFIX + state, tokens, MOODLE_TOKENS_TTL_MS, now);
}

/** The tokens left under `state`, once: whoever takes them first has them. */
export function takeTokens(
	storage: HandoffStorage,
	state: string,
	now: number
): MoodleTokens | undefined {
	const tokens = take<MoodleTokens>(storage, TOKENS_PREFIX + state, now);
	return typeof tokens?.wsToken === 'string' && tokens.wsToken !== '' ? tokens : undefined;
}

/** Clears what expired of the progress and the tokens: nothing is left behind for long. */
export function sweep(storage: HandoffStorage, now: number): void {
	for (const prefix of [PROGRESS_PREFIX, TOKENS_PREFIX]) {
		for (const state of keysWith(storage, prefix)) read(storage, prefix + state, now);
	}
}

function keysWith(storage: HandoffStorage, prefix: string): string[] {
	const found: string[] = [];
	try {
		for (let i = 0; i < storage.length; i++) {
			const key = storage.key(i);
			if (key?.startsWith(prefix)) found.push(key.slice(prefix.length));
		}
	} catch {
		// Storage that cannot be read holds nothing.
	}
	return found;
}

/**
 * The path to go back to, if it is one of this origin's own (`/login?step=…`); otherwise
 * `fallback`. Absolute addresses, other origins and scheme-relative `//host` paths are refused.
 */
export function safeReturnPath(raw: string | null | undefined, origin: string, fallback: string) {
	if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return fallback;
	try {
		const url = new URL(raw, origin);
		return url.origin === origin ? url.pathname + url.search + url.hash : fallback;
	} catch {
		return fallback;
	}
}

/** The sign-in page's address for a state, and the onboarding address it goes back to. */
export function remoteLoginUrl(
	base: string,
	path: string,
	state: string,
	returnPath: string
): string {
	const url = new URL(path, base);
	url.searchParams.set(MOODLE_STATE_QUERY, state);
	url.searchParams.set(MOODLE_RETURN_QUERY, returnPath);
	return url.toString();
}

/** The onboarding's own address with the state it comes back for, the step and the rest kept. */
export function resumePath(location: { pathname: string; search: string }, state: string) {
	const query = new URLSearchParams(location.search);
	query.set(MOODLE_RESUME_QUERY, state);
	return `${location.pathname}?${query.toString()}`;
}

/**
 * What the sign-in does once it has the tokens: close when the onboarding holding its state
 * answered; else go back to it, the tokens left under the state, when there is a state; else say
 * that it can't (a sign-in opened without one, as before).
 */
export function afterDelivery(
	acknowledged: boolean,
	state: string | null
): 'close' | 'return' | 'no_opener' {
	if (acknowledged) return 'close';
	return state ? 'return' : 'no_opener';
}

/** Whether an answer on the channel is for this sign-in: any answer when it was opened without a state. */
export function acknowledges(state: string | null, answer: { state?: string }): boolean {
	return state === null || answer.state === state;
}
