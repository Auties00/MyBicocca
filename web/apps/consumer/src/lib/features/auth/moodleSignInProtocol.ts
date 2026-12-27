import {
	ELEARNING_ERROR_CODES,
	isMoodleTokens,
	type ElearningErrorCode,
	type MoodleTokens
} from '#lib/api/auth/moodleAuth.ts';

export type { ElearningErrorCode };

/*
 * How the E-Learning sign-in and the tab waiting for it find each other (see
 * `moodleHandoffStore.ts` for what they leave each other): the sign-in page's address and the
 * onboarding's address to come back to, what the page does once signed in, and how the waiting tab
 * sorts the messages it hears.
 */

/** The sign-in page's query: the one-time state, the onboarding address, and whether it is this tab. */
export const MOODLE_STATE_QUERY = 'state';
export const MOODLE_RETURN_QUERY = 'return';
export const MOODLE_SAME_TAB_QUERY = 'same';
/** The onboarding address's query naming the state it comes back for; dropped once read. */
export const MOODLE_RESUME_QUERY = 'moodle_state';
/** The onboarding address's query carrying the sign-in's failure, as a code (never text to show). */
export const MOODLE_ERROR_QUERY = 'elearning_error';

function isErrorCode(raw: string): raw is ElearningErrorCode {
	return (ELEARNING_ERROR_CODES as readonly string[]).includes(raw);
}

/** The code an address carries, if any: anything not one of them is an unknown failure. */
export function elearningErrorCode(raw: string | null): ElearningErrorCode | 'unknown' | null {
	if (raw === null) return null;
	return isErrorCode(raw) ? raw : 'unknown';
}

/** How long the sign-in waits for the tab holding its state to answer. */
export const MOODLE_ACK_TIMEOUT_MS = 1_500;
/**
 * How long it waits for that tab's answer once the tab said it is taking the tokens (`taking`): the
 * taking is storage work, slow in a tab just back from the background on a slow phone.
 */
export const MOODLE_TAKING_TIMEOUT_MS = 30_000;

/**
 * The address to go back to, which is only ever the onboarding (`allowedPath`, with its query); any
 * other, or one that normalises to another (`/.//host`, `/%2e//host`, `/a/..//host`), is replaced
 * by the onboarding itself. Checked on the normalised result, which is what `location` gets.
 */
export function safeReturnPath(
	raw: string | null | undefined,
	origin: string,
	allowedPath: string
): string {
	if (!raw || !raw.startsWith('/')) return allowedPath;
	let url: URL;
	try {
		url = new URL(raw, origin);
	} catch {
		return allowedPath;
	}
	if (url.origin !== origin || url.pathname !== allowedPath || url.username || url.password) {
		return allowedPath;
	}
	const result = url.pathname + url.search;
	if (result.startsWith('//') || new URL(result, origin).origin !== origin) return allowedPath;
	return result;
}

/** The sign-in page's address: its state, and for the onboarding where to go back and whether in this tab. */
export function remoteLoginUrl(
	base: string,
	path: string,
	state: string,
	returnPath?: string,
	sameTab = false
): string {
	const url = new URL(path, base);
	url.searchParams.set(MOODLE_STATE_QUERY, state);
	if (returnPath !== undefined) url.searchParams.set(MOODLE_RETURN_QUERY, returnPath);
	if (sameTab) url.searchParams.set(MOODLE_SAME_TAB_QUERY, '1');
	return url.toString();
}

/** The onboarding's own address with the state it comes back for, the step and the rest kept. */
export function resumePath(location: { pathname: string; search: string }, state: string): string {
	const query = new URLSearchParams(location.search);
	query.set(MOODLE_RESUME_QUERY, state);
	query.delete(MOODLE_ERROR_QUERY);
	return `${location.pathname}?${query.toString()}`;
}

/** What the sign-in page was opened with. */
export interface SignInHandoff {
	state: string | null;
	/** The onboarding to go back to, checked; null when there is none to go back to. */
	returnPath: string | null;
	/** The onboarding took this very tab here: nobody else can answer. */
	sameTab: boolean;
}

export function readSignInQuery(
	search: string,
	origin: string,
	allowedPath: string
): SignInHandoff {
	const query = new URLSearchParams(search);
	const raw = query.get(MOODLE_RETURN_QUERY);
	return {
		state: query.get(MOODLE_STATE_QUERY) || null,
		returnPath: raw === null ? null : safeReturnPath(raw, origin, allowedPath),
		sameTab: query.get(MOODLE_SAME_TAB_QUERY) === '1'
	};
}

/**
 * What the sign-in page does once done: close; go back to the onboarding (`replace` with the
 * address, or `back` in this tab's history to the entry it came from, the address if that fails);
 * or say the tokens were not delivered.
 */
export type SignInOutcome =
	| { kind: 'close' }
	| { kind: 'return'; to: string }
	| { kind: 'back'; to: string }
	| { kind: 'no_opener' }
	/** Given up, and still here: this page would not close, and the one that opened it is there. */
	| { kind: 'given_up' };

export interface SignInDelivery {
	/** Seals the tokens under the state (`leaveTokens`). */
	leave: (state: string, tokens: MoodleTokens) => Promise<boolean>;
	/**
	 * Wakes the tab holding the state: whether it answers within `ms`, or, once it said it is taking
	 * the tokens, within `MOODLE_TAKING_TIMEOUT_MS` (sooner false if it closes or its page goes).
	 */
	acknowledged: (state: string, ms: number) => Promise<boolean>;
	/**
	 * Hands the tokens to the window that opened this one, and to it alone (where no state could be
	 * kept), with the state it was opened under if any, for the answer to name: whether it answers
	 * within `ms`.
	 */
	toOpener: (tokens: MoodleTokens, state: string | null, ms: number) => Promise<boolean>;
}

/**
 * What the sign-in page does with the tokens: seal them under its state, then go straight back to
 * the onboarding when it came from this tab; else wake the tab holding the state, and close once
 * it answers, or go back to the onboarding when nobody does. Without a state kept (or a sealed
 * store), it hands them to the window that opened it, which alone takes them, or says it could not.
 */
export async function finishSignIn(
	tokens: MoodleTokens,
	handoff: SignInHandoff,
	delivery: SignInDelivery
): Promise<SignInOutcome> {
	const { state, returnPath, sameTab } = handoff;
	if (state === null || !(await delivery.leave(state, tokens))) {
		const answered = await delivery.toOpener(tokens, state, MOODLE_ACK_TIMEOUT_MS);
		return answered ? { kind: 'close' } : { kind: 'no_opener' };
	}
	if (sameTab && returnPath !== null) return { kind: 'back', to: returnPath };
	if (await delivery.acknowledged(state, MOODLE_ACK_TIMEOUT_MS)) return { kind: 'close' };
	return returnPath === null ? { kind: 'no_opener' } : { kind: 'return', to: returnPath };
}

export interface GivingUp {
	/** Tells the tab that opened the sign-in: whether it answers. */
	told: () => Promise<boolean>;
	/** Whether the window that opened this one is still there, awake or not. */
	openerOpen: () => boolean;
	/** Closes this page; it comes back only where the page is still there. */
	close: () => Promise<void>;
}

/**
 * What the sign-in page does when the student leaves it without signing in: back in this tab's own
 * history when it came from there; else it tells the tab waiting for it and closes. Where it does not
 * close, it goes to the app (`home`, or the onboarding it came from) in this very tab, but only with
 * no MyBicocca behind it: a second one is never opened by itself.
 */
export async function giveUpSignIn(
	{ returnPath, sameTab }: SignInHandoff,
	home: string,
	{ told, openerOpen, close }: GivingUp
): Promise<SignInOutcome> {
	const to = returnPath ?? home;
	if (sameTab) return { kind: 'back', to };
	const answered = await told();
	await close();
	return answered || openerOpen() ? { kind: 'given_up' } : { kind: 'return', to };
}

/**
 * Runs one piece of work per key at a time: asked again while it runs, the same work's end answers
 * (`joined`), and nothing runs beside it; asked once it ended, it runs anew.
 */
export function onePerKey<T>(): (
	key: string,
	work: () => Promise<T>
) => Promise<{ joined: boolean; result: T }> {
	const running = new Map<string, Promise<T>>();
	return async (key, work) => {
		const under = running.get(key);
		if (under) return { joined: true, result: await under };
		const done = work().finally(() => running.delete(key));
		running.set(key, done);
		return { joined: false, result: await done };
	};
}

/**
 * What a tab that said `taking` answers once it tried to take the tokens: its `ack` once it has them
 * (`complete`) or had them already (`ack`); otherwise `left`, so the sign-in stops waiting at once and
 * goes on as when nobody answers, the taking failed or nothing was left to take.
 */
export function afterTaking(
	taken: MoodleTokens | 'failed' | undefined,
	delivered: boolean
): 'complete' | 'ack' | 'left' {
	if (taken !== undefined && taken !== 'failed') return 'complete';
	if (taken === undefined && delivered) return 'ack';
	return 'left';
}

/** Whether an answer is for this sign-in: the one naming its state; any, opened without one. */
export function acknowledges(state: string | null, answer: { state?: string }): boolean {
	return state === null || answer.state === state;
}

/** Where the sign-in page shows its failure: the onboarding it came from, the progress restored. */
export function failureAddress(
	handoff: SignInHandoff,
	allowedPath: string,
	failure: ElearningErrorCode
): string {
	const url = new URL(handoff.returnPath ?? allowedPath, 'http://onboarding.invalid');
	url.searchParams.set(MOODLE_ERROR_QUERY, failure);
	return url.pathname + url.search;
}

/** What a tab waiting for a sign-in does with a message from one. */
export type SignInMessageAction =
	| { kind: 'take'; state: string }
	| { kind: 'tokens'; tokens: MoodleTokens; state?: string }
	| { kind: 'error'; code: ElearningErrorCode | 'unknown'; state?: string }
	/** `own`: said by the window this tab opened last, not by an earlier sign-in still open. */
	| { kind: 'given_up'; own: boolean; state?: string }
	| { kind: 'ignore' };

/**
 * Sorts a sign-in's message: a sign-in under a state wakes only the tab holding it (`accepts`),
 * which then takes the sealed tokens. Tokens handed over in the message are taken only from the
 * window this tab opened (`fromOwnPopup`), never from the channel any tab hears, and under a state
 * only if this tab holds it. A failure is only ever a code: text from another page is never shown.
 */
export function routeSignInMessage(
	message: unknown,
	accepts: (state: string) => boolean,
	fromOwnPopup: boolean
): SignInMessageAction {
	if (typeof message !== 'object' || message === null) return { kind: 'ignore' };
	const msg = message as { type?: unknown; state?: unknown; tokens?: unknown; code?: unknown };
	const state = typeof msg.state === 'string' && msg.state !== '' ? msg.state : undefined;
	if (msg.type === 'ready') {
		return state !== undefined && accepts(state) ? { kind: 'take', state } : { kind: 'ignore' };
	}
	if (msg.type === 'tokens') {
		const ours = fromOwnPopup && (state === undefined || accepts(state));
		return ours && isMoodleTokens(msg.tokens)
			? { kind: 'tokens', tokens: msg.tokens, state }
			: { kind: 'ignore' };
	}
	if (msg.type === 'error') {
		const ours = state === undefined ? fromOwnPopup : accepts(state);
		const code = typeof msg.code === 'string' && isErrorCode(msg.code) ? msg.code : 'unknown';
		return ours ? { kind: 'error', code, state } : { kind: 'ignore' };
	}
	if (msg.type === 'given_up') {
		const ours = state === undefined ? fromOwnPopup : accepts(state);
		return ours ? { kind: 'given_up', own: fromOwnPopup, state } : { kind: 'ignore' };
	}
	return { kind: 'ignore' };
}
