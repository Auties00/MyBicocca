import type { MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import { idbDelete, idbEntries, idbGet, idbPut, idbVolatile } from '#lib/data/idb.ts';
import { withLock } from '#lib/data/locks.ts';
import { vault } from '#lib/data/vault.ts';

/*
 * The E-Learning sign-in opens in a tab of its own. An in-app browser built on a bare WebView has
 * no second tab: `window.open` gives nothing, or loads the sign-in over the onboarding, which is
 * then gone. So every sign-in is opened under a one-time state, recorded before the tokens can
 * come: the sign-in seals the tokens under it in IndexedDB (the vault's key, shared by the origin's
 * tabs), and the tab holding the state takes them, once, under a lock. The channel only wakes that
 * tab; with nobody awake, the sign-in goes back to the onboarding, which takes them on loading. The
 * onboarding's progress waits under the state the same way, sealed: nothing secret is ever in Web
 * Storage or in the address.
 */

/** The sign-in page's query: the one-time state, the onboarding address, and whether it is this tab. */
export const MOODLE_STATE_QUERY = 'state';
export const MOODLE_RETURN_QUERY = 'return';
export const MOODLE_SAME_TAB_QUERY = 'same';
/** The onboarding address's query naming the state it comes back for; dropped once read. */
export const MOODLE_RESUME_QUERY = 'moodle_state';
/** The onboarding address's query carrying the sign-in's failure, as a code (never text to show). */
export const MOODLE_ERROR_QUERY = 'elearning_error';

/**
 * Why a sign-in came back without tokens, as the onboarding's address or the kept state says it:
 * the sign-in failed, or this browser opened no page for it. Each shows a message of its own.
 */
export type ElearningErrorCode = 'signin_failed' | 'no_window';
const ERROR_CODES: readonly string[] = [
	'signin_failed',
	'no_window'
] satisfies ElearningErrorCode[];

/** The code an address carries, if any: anything not one of them is an unknown failure. */
export function elearningErrorCode(raw: string | null): ElearningErrorCode | 'unknown' | null {
	if (raw === null) return null;
	return ERROR_CODES.includes(raw) ? (raw as ElearningErrorCode) : 'unknown';
}

/** How long a state, and the progress under it, waits for its sign-in. */
export const MOODLE_HANDOFF_TTL_MS = 10 * 60_000;
/** How long the tokens wait for the onboarding: it loads or wakes right after they are left. */
export const MOODLE_TOKENS_TTL_MS = 2 * 60_000;
/** How long the sign-in waits for the tab holding its state to answer. */
export const MOODLE_ACK_TIMEOUT_MS = 1_500;

const PREFIX = 'handoff/';

/** What is known of a state in the clear: never anything secret. */
interface HandoffMeta {
	expiresAt: number;
	/** Until when the tokens left under it may be taken. */
	tokensUntil?: number;
	/** The tokens were taken: nobody takes them again. */
	consumed?: boolean;
	/** The sign-in failed, for the onboarding coming back to say so. */
	failure?: ElearningErrorCode;
}

const metaKey = (state: string) => PREFIX + state;
const sealedKey = (state: string, part: 'progress' | 'tokens') => `${PREFIX}${state}/${part}`;

const chains = new Map<string, Promise<unknown>>();

let keepable: boolean | undefined;

/**
 * Whether states can be kept for another tab or a reload (IndexedDB opened, not this tab's memory):
 * undefined until known, which asking starts finding out; the app opens IndexedDB as it starts.
 */
export function canKeepHandoffs(): boolean | undefined {
	if (keepable === undefined) {
		void idbVolatile().then(
			(volatile) => (keepable = !volatile),
			() => (keepable = false)
		);
	}
	return keepable;
}

/** Runs `run` alone for `state`: after this tab's other runs for it, and holding the lock across tabs. */
function exclusive<T>(state: string, run: () => Promise<T>): Promise<T> {
	const previous = chains.get(state) ?? Promise.resolve();
	const next = previous.then(
		() => withLock(`moodle-handoff:${state}`, run),
		() => withLock(`moodle-handoff:${state}`, run)
	);
	const settled = next.catch(() => undefined);
	chains.set(state, settled);
	void settled.then(() => {
		if (chains.get(state) === settled) chains.delete(state);
	});
	return next;
}

async function liveMeta(state: string, now: number): Promise<HandoffMeta | undefined> {
	const meta = await idbGet<HandoffMeta>('meta', metaKey(state));
	if (meta === undefined) return undefined;
	if (meta.expiresAt <= now) {
		await removeHandoff(state);
		return undefined;
	}
	return meta;
}

async function removeHandoff(state: string): Promise<void> {
	await Promise.all([
		idbDelete('meta', metaKey(state)),
		vault.delete(sealedKey(state, 'progress')),
		vault.delete(sealedKey(state, 'tokens'))
	]);
}

/**
 * Records a state as its sign-in opens, with the onboarding's progress sealed under it (again, as
 * it is now, when the same state opens another sign-in). False where it can't be kept for another
 * tab or a reload (IndexedDB refused: this tab's memory), or once its tokens were taken.
 */
export async function openHandoff(state: string, progress: unknown, now: number): Promise<boolean> {
	try {
		if (await idbVolatile()) {
			keepable = false;
			return false;
		}
		keepable = true;
		return await exclusive(state, async () => {
			const meta = await liveMeta(state, now);
			if (meta?.consumed) return false;
			if (progress !== undefined) await vault.set(sealedKey(state, 'progress'), progress);
			await idbPut('meta', metaKey(state), {
				...meta,
				failure: undefined,
				expiresAt: now + MOODLE_HANDOFF_TTL_MS
			} satisfies HandoffMeta);
			return true;
		});
	} catch {
		return false;
	}
}

/** Notes that the sign-in under `state` failed, for the onboarding coming back to it. */
export async function leaveFailure(
	state: string,
	failure: ElearningErrorCode,
	now: number
): Promise<boolean> {
	try {
		return await exclusive(state, async () => {
			const meta = await liveMeta(state, now);
			if (meta === undefined || meta.consumed) return false;
			await idbPut('meta', metaKey(state), { ...meta, failure } satisfies HandoffMeta);
			return true;
		});
	} catch {
		return false;
	}
}

/** The failure noted under `state`, if any. */
export async function failureOf(
	state: string,
	now: number
): Promise<ElearningErrorCode | undefined> {
	try {
		return (await liveMeta(state, now))?.failure;
	} catch {
		return undefined;
	}
}

/**
 * Seals the tokens under `state`, for the tab holding it. Only under a state some tab of this
 * origin opened and not yet used, and only once.
 */
export async function leaveTokens(
	state: string,
	tokens: MoodleTokens,
	now: number
): Promise<boolean> {
	try {
		return await exclusive(state, async () => {
			const meta = await liveMeta(state, now);
			if (meta === undefined || meta.consumed || meta.tokensUntil !== undefined) return false;
			await vault.set(sealedKey(state, 'tokens'), tokens);
			await idbPut('meta', metaKey(state), {
				...meta,
				tokensUntil: now + MOODLE_TOKENS_TTL_MS
			} satisfies HandoffMeta);
			return true;
		});
	} catch {
		return false;
	}
}

/** The tokens left under `state`, once across every tab: whoever takes them first has them. */
export async function takeTokens(state: string, now: number): Promise<MoodleTokens | undefined> {
	try {
		return await exclusive(state, async () => {
			const meta = await liveMeta(state, now);
			if (meta === undefined || meta.consumed || meta.tokensUntil === undefined) return undefined;
			if (meta.tokensUntil <= now) {
				await vault.delete(sealedKey(state, 'tokens'));
				return undefined;
			}
			const tokens = await vault.get<MoodleTokens>(sealedKey(state, 'tokens'));
			await idbPut('meta', metaKey(state), { ...meta, consumed: true } satisfies HandoffMeta);
			await vault.delete(sealedKey(state, 'tokens'));
			return typeof tokens?.wsToken === 'string' && tokens.wsToken !== '' ? tokens : undefined;
		});
	} catch {
		return undefined;
	}
}

/** The progress kept under `state`, once: it is gone after. */
export async function takeProgress<T>(state: string, now: number): Promise<T | undefined> {
	try {
		return await exclusive(state, async () => {
			if ((await liveMeta(state, now)) === undefined) return undefined;
			const progress = await vault.get<T>(sealedKey(state, 'progress'));
			await vault.delete(sealedKey(state, 'progress'));
			return progress;
		});
	} catch {
		return undefined;
	}
}

/** Forgets a state and all kept under it: the sign-in is done, failed or left. */
export async function dropHandoff(state: string): Promise<void> {
	try {
		await exclusive(state, () => removeHandoff(state));
	} catch {
		// Nothing kept can be forgotten.
	}
}

/** Clears the expired states and anything sealed under a state no longer known: at every start. */
export async function sweepHandoffs(now: number): Promise<void> {
	try {
		const states = new Set<string>();
		for (const [key, meta] of await idbEntries<HandoffMeta>('meta', PREFIX)) {
			if (meta.expiresAt <= now) states.add(key.slice(PREFIX.length));
		}
		const known = new Set((await idbEntries<unknown>('meta', PREFIX)).map(([key]) => key));
		for (const [key] of await idbEntries<unknown>('vault', PREFIX)) {
			const state = key.slice(PREFIX.length).split('/')[0];
			if (!known.has(metaKey(state))) states.add(state);
		}
		/* Each checked again under its lock: a sign-in opening right now writes its seal first. */
		for (const state of states) {
			await exclusive(state, async () => {
				const meta = await idbGet<HandoffMeta>('meta', metaKey(state));
				if (meta === undefined || meta.expiresAt <= now) await removeHandoff(state);
			});
		}
	} catch {
		// What is left expires on the next start.
	}
}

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
	| { kind: 'no_opener' };

export interface SignInDelivery {
	/** Seals the tokens under the state (`leaveTokens`). */
	leave: (state: string, tokens: MoodleTokens) => Promise<boolean>;
	/** Wakes the tab holding the state: whether it answers within `ms`. */
	acknowledged: (state: string, ms: number) => Promise<boolean>;
	/**
	 * Hands the tokens to the window that opened this one, and to it alone (where no state could be
	 * kept): whether it answers within `ms`.
	 */
	toOpener: (tokens: MoodleTokens, ms: number) => Promise<boolean>;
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
		const answered = await delivery.toOpener(tokens, MOODLE_ACK_TIMEOUT_MS);
		return answered ? { kind: 'close' } : { kind: 'no_opener' };
	}
	if (sameTab && returnPath !== null) return { kind: 'back', to: returnPath };
	if (await delivery.acknowledged(state, MOODLE_ACK_TIMEOUT_MS)) return { kind: 'close' };
	return returnPath === null ? { kind: 'no_opener' } : { kind: 'return', to: returnPath };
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
	| { kind: 'tokens'; tokens: MoodleTokens }
	| { kind: 'error'; message: string; state?: string }
	| { kind: 'ignore' };

/**
 * Sorts a sign-in's message: a sign-in under a state wakes only the tab holding it (`accepts`),
 * which then takes the sealed tokens; one opened without a state is taken only from the window
 * this tab opened (`fromOwnPopup`), never from the channel any tab hears.
 */
export function routeSignInMessage(
	message: unknown,
	accepts: (state: string) => boolean,
	fromOwnPopup: boolean
): SignInMessageAction {
	if (typeof message !== 'object' || message === null) return { kind: 'ignore' };
	const msg = message as { type?: unknown; state?: unknown; tokens?: unknown; message?: unknown };
	const state = typeof msg.state === 'string' && msg.state !== '' ? msg.state : undefined;
	if (msg.type === 'ready') {
		return state !== undefined && accepts(state) ? { kind: 'take', state } : { kind: 'ignore' };
	}
	if (msg.type === 'tokens') {
		const tokens = msg.tokens as MoodleTokens | undefined;
		return fromOwnPopup && state === undefined && typeof tokens?.wsToken === 'string'
			? { kind: 'tokens', tokens }
			: { kind: 'ignore' };
	}
	if (msg.type === 'error' && typeof msg.message === 'string') {
		const ours = state === undefined ? fromOwnPopup : accepts(state);
		return ours ? { kind: 'error', message: msg.message, state } : { kind: 'ignore' };
	}
	return { kind: 'ignore' };
}
