import { isMoodleTokens, type MoodleTokens } from '#lib/api/auth/moodleAuth.ts';
import {
	idbDelete,
	idbEntries,
	idbGet,
	idbPut,
	idbVolatile,
	onLeave,
	StorageNotAnswering,
	visit
} from '#lib/data/idb.ts';
import { LOCK_WAIT_MS, withLock } from '#lib/data/locks.ts';
import { vault } from '#lib/data/vault.ts';
import type { ElearningErrorCode } from './moodleSignInProtocol.ts';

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

/** How long a state, and the progress under it, waits for its sign-in. */
export const MOODLE_HANDOFF_TTL_MS = 10 * 60_000;
/** How long the tokens wait for the onboarding: it loads or wakes right after they are left. */
export const MOODLE_TOKENS_TTL_MS = 2 * 60_000;
/** How long the progress still waits once the onboarding took it. */
export const MOODLE_TAKEN_TTL_MS = 30_000;
/** How long a page that is being replaced may still hold what it came back for. */
const REPLACED_GRACE_MS = 2_000;
/** How often it is looked at meanwhile. */
const REPLACED_ASKS = 20;
/** How long an answer still gets once the time for it went by unnoticed. */
const LAST_WAIT_MS = 500;

const PREFIX = 'handoff/';

/** What is known of a state in the clear: never anything secret. */
interface HandoffMeta {
	expiresAt: number;
	/** Until when the tokens left under it may be taken. */
	tokensUntil?: number;
	/** The tokens were taken: nobody takes them again. */
	consumed?: boolean;
	/** The onboarding came back and took the progress: no sign-in goes on under the state. */
	returned?: boolean;
	/** The sign-in failed, for the onboarding coming back to say so. */
	failure?: ElearningErrorCode;
}

const metaKey = (state: string) => PREFIX + state;

/**
 * That the tokens left under a state were taken, until the state would have expired: outside the
 * state's own records, which go as the sign-in ends, so a tab coming back under it later still learns
 * that the sign-in ended in another tab. Nothing secret.
 */
const TAKEN_PREFIX = 'handoff-taken/';
const takenKey = (state: string) => TAKEN_PREFIX + state;
interface TakenMark {
	expiresAt: number;
	/** The taking tab's setup is stored: its account is there for any tab that starts now. */
	done?: true;
}

/**
 * The taking tab names the state it took in its own session storage, across its reloads (a copy of
 * the tab has it too, and goes on as that tab). Not the tab itself: a sign-in's tab opened by
 * `window.open` starts with a copy of its opener's session storage, made before the taking.
 */
const TOOK = 'mybicocca:took/';

function tookHere(state: string): boolean {
	try {
		return sessionStorage.getItem(TOOK + state) !== null;
	} catch {
		return false;
	}
}

function noteTook(state: string): boolean {
	try {
		sessionStorage.setItem(TOOK + state, '1');
		return true;
	} catch {
		return false;
	}
}

/** The states this tab took, as its session storage names them. */
function statesTookHere(): string[] {
	try {
		const states: string[] = [];
		for (let i = 0; i < sessionStorage.length; i++) {
			const key = sessionStorage.key(i);
			if (key?.startsWith(TOOK)) states.push(key.slice(TOOK.length));
		}
		return states;
	} catch {
		return [];
	}
}
const sealedKey = (state: string, part: 'progress' | 'tokens') => `${PREFIX}${state}/${part}`;

/** Each state's last run, settled: the next one waits for it. */
const chains = new Map<string, Promise<void>>();

let keepable: boolean | undefined;
let nextSweep: ReturnType<typeof setTimeout> | undefined;

/**
 * Whether states can be kept for another tab or a reload (IndexedDB opened, not this tab's memory):
 * undefined until known, which asking starts finding out; the app opens IndexedDB as it starts.
 */
export function canKeepHandoffs(): boolean | undefined {
	if (keepable === undefined) {
		void idbVolatile().then(
			(volatile) => (keepable = !volatile),
			// No answer is not "cannot keep": asked again on the next call.
			(error: unknown) => {
				if (!(error instanceof StorageNotAnswering)) keepable = false;
			}
		);
	}
	return keepable;
}

/**
 * Runs `run` alone for `state`: after this tab's other runs for it, and holding the lock across tabs. It is
 * given the visit (idb.ts) it began in, for its writes.
 */
function exclusive<T>(state: string, run: (since: number) => Promise<T>): Promise<T> {
	const previous = chains.get(state) ?? Promise.resolve();
	const next = previous.then(() => withLock(`moodle-handoff:${state}`, () => run(visit())));
	const settled = next.then(
		() => undefined,
		() => undefined
	);
	chains.set(state, settled);
	void settled.then(() => {
		if (chains.get(state) === settled) chains.delete(state);
	});
	return next;
}

/**
 * `run`, or `fallback` when IndexedDB, the vault or the lock fails: the hand-off then goes on as if
 * nothing were kept, and the failure is logged, as nothing else would show it.
 */
async function guarded<T, F>(what: string, fallback: F, run: () => Promise<T>): Promise<T | F> {
	try {
		return await run();
	} catch (error) {
		console.warn(`E-Learning hand-off: ${what} failed`, error);
		return fallback;
	}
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
export function openHandoff(state: string, progress: unknown, now: number): Promise<boolean> {
	return guarded('keeping the state', false, async () => {
		if (await idbVolatile()) {
			keepable = false;
			return false;
		}
		keepable = true;
		return exclusive(state, async (since) => {
			const meta = await liveMeta(state, now);
			if (meta?.consumed || meta?.returned) return false;
			if (progress !== undefined) await vault.set(sealedKey(state, 'progress'), progress, since);
			await idbPut(
				'meta',
				metaKey(state),
				{
					...meta,
					failure: undefined,
					expiresAt: now + MOODLE_HANDOFF_TTL_MS
				} satisfies HandoffMeta,
				since
			);
			return true;
		});
	});
}

/** Whether a sign-in may go on under `state`: opened, not expired, and not used. */
export function handoffOpen(state: string, now: number): Promise<boolean> {
	return guarded('reading the state', true, async () => {
		const meta = await liveMeta(state, now);
		return meta !== undefined && !meta.consumed && !meta.returned;
	});
}

/** Notes that the sign-in under `state` failed, for the onboarding coming back to it. */
export function leaveFailure(
	state: string,
	failure: ElearningErrorCode,
	now: number
): Promise<boolean> {
	return guarded('noting the failure', false, () =>
		exclusive(state, async (since) => {
			const meta = await liveMeta(state, now);
			if (meta === undefined || meta.consumed || meta.returned) return false;
			await idbPut('meta', metaKey(state), { ...meta, failure } satisfies HandoffMeta, since);
			return true;
		})
	);
}

/** The failure noted under `state`, if any. */
export function failureOf(state: string, now: number): Promise<ElearningErrorCode | undefined> {
	return guarded(
		'reading the failure',
		undefined,
		async () => (await liveMeta(state, now))?.failure
	);
}

/**
 * Seals the tokens under `state`, for the tab holding it. Only under a state some tab of this
 * origin opened and not yet used, and only once.
 */
export function leaveTokens(state: string, tokens: MoodleTokens, now: number): Promise<boolean> {
	return guarded('leaving the tokens', false, () =>
		exclusive(state, async (since) => {
			const meta = await liveMeta(state, now);
			if (meta === undefined || meta.consumed || meta.returned || meta.tokensUntil !== undefined)
				return false;
			await vault.set(sealedKey(state, 'tokens'), tokens, since);
			await idbPut(
				'meta',
				metaKey(state),
				{
					...meta,
					tokensUntil: now + MOODLE_TOKENS_TTL_MS
				} satisfies HandoffMeta,
				since
			);
			return true;
		})
	);
}

/**
 * The tokens left under `state`, once across every tab: whoever takes them first has them.
 * `failed` when they could not be read, which is not the same as none left.
 */
export function takeTokens(
	state: string,
	now: number
): Promise<MoodleTokens | 'failed' | undefined> {
	return guarded('taking the tokens', 'failed' as const, () =>
		exclusive(state, async (since) => {
			const meta = await liveMeta(state, now);
			if (meta === undefined || meta.consumed || meta.tokensUntil === undefined) return undefined;
			if (meta.tokensUntil <= now) {
				await vault.delete(sealedKey(state, 'tokens'));
				return undefined;
			}
			const tokens = await vault.get(sealedKey(state, 'tokens'));
			await idbPut(
				'meta',
				metaKey(state),
				{ ...meta, consumed: true } satisfies HandoffMeta,
				since
			);
			// Only a hint for a tab coming back: it may fail without the tokens in hand being lost, and a
			// tab that cannot name the state as its own leaves no mark that others would take as another's.
			// Unreadable tokens are none taken: no mark, or another tab would wait for them.
			const good = isMoodleTokens(tokens);
			if (good && noteTook(state))
				await idbPut(
					'meta',
					takenKey(state),
					{ expiresAt: meta.expiresAt } satisfies TakenMark,
					since
				).catch(() => undefined);
			await vault.delete(sealedKey(state, 'tokens'));
			return good ? tokens : undefined;
		})
	);
}

/**
 * The progress kept under `state`, for the page the tab came back to. It stays sealed a moment more
 * (`MOODLE_TAKEN_TTL_MS`, never past its own time), until that page forgets it: a page can itself be
 * replaced right after taking it, by a load the browser had under way, and the next takes it again.
 * No sign-in goes on under the state from here on. `unanswered` where storage did not give it: it may
 * still be there.
 */
export function takeProgress<T>(state: string, now: number): Promise<T | 'unanswered' | undefined> {
	return guarded('taking the progress', 'unanswered' as const, () =>
		exclusive(state, async (since) => {
			const meta = await liveMeta(state, now);
			if (meta === undefined) return undefined;
			// Read first: storage that gives no answer here leaves it all the time it has.
			const progress = await vault.get<T>(sealedKey(state, 'progress'));
			if (!meta.returned)
				await idbPut(
					'meta',
					metaKey(state),
					{
						...meta,
						returned: true,
						expiresAt: Math.min(meta.expiresAt, now + MOODLE_TAKEN_TTL_MS)
					} satisfies HandoffMeta,
					since
				);
			return progress;
		})
	);
}

/**
 * Makes this page the one that comes back under `state`, until it ends that (`release`) or is gone.
 * `elsewhere` where another page took the setup: a duplicated tab has the state's name too, and the setup
 * stays with the tab that took it. A page this one replaces is given a moment to be gone. `unanswered`
 * where nobody can say yet: the browser gives no answer, or a page has the lock and has taken nothing (one
 * the browser froze there). Only who has the lock takes the setup, so this page then leaves it as it is.
 */
export async function holdReturn(
	state: string
): Promise<(() => void) | 'elsewhere' | 'unanswered'> {
	const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
	if (locks === undefined) return () => {};
	for (let refused = 0; refused <= REPLACED_ASKS; refused++) {
		if (refused > 0)
			await new Promise((resolve) => setTimeout(resolve, REPLACED_GRACE_MS / REPLACED_ASKS));
		const answer = await askReturn(locks, `mybicocca:moodle-return:${state}`);
		if (answer !== 'held') return answer;
	}
	const now = Date.now();
	return guarded('reading the state', 'unanswered' as const, async () => {
		const meta = await liveMeta(state, now);
		return meta === undefined || meta.returned || meta.consumed ? 'elsewhere' : 'unanswered';
	});
}

/**
 * Asks for the lock: its release, or `held` where the browser says that another page has it. Only that
 * says so: a slow phone, busy starting the page, takes seconds to give a free lock, and the setup was lost
 * over it. One given after this page stopped waiting is let go at once.
 */
function askReturn(
	locks: LockManager,
	name: string
): Promise<(() => void) | 'held' | 'unanswered'> {
	return new Promise((resolve) => {
		let late = false;
		let timer: ReturnType<typeof setTimeout>;
		const wait = (ms: number) => {
			const due = Date.now() + ms;
			timer = setTimeout(() => {
				// The device slept, or the page was busy, over it: the answer may be here, behind this timer.
				if (Date.now() - due > LAST_WAIT_MS) return wait(LAST_WAIT_MS);
				late = true;
				resolve('unanswered');
			}, ms);
		};
		wait(LOCK_WAIT_MS);
		locks
			.request(name, { ifAvailable: true }, (lock) => {
				clearTimeout(timer);
				if (late) return undefined;
				if (lock === null) {
					resolve('held');
					return undefined;
				}
				// Left, even if the browser keeps it: the next page is the one that comes back.
				return new Promise<void>((release) => {
					onLeave(release);
					resolve(release);
				});
			})
			.catch(() => {
				/* No lock to be had: as without them. */
				clearTimeout(timer);
				resolve(() => {});
			});
	});
}

/** Forgets a state and all kept under it: the sign-in is done, failed or left. */
export async function dropHandoff(state: string): Promise<void> {
	await guarded('forgetting the state', undefined, () =>
		exclusive(state, () => removeHandoff(state))
	);
}

/**
 * Where the tokens left under `state` stand for a tab coming back under it: taken by another tab whose
 * setup is stored (`done`) or not yet (`pending`); or `none`, taken here (this tab's session storage
 * names the state), or no mark at all (expired, unknown, unreadable, a taking tab with no session
 * storage, or the other tab gave its setup up: then nothing is coming).
 */
export function takenState(state: string, now: number): Promise<'done' | 'pending' | 'none'> {
	return guarded('reading the state', 'none' as const, async () => {
		const mark = await idbGet<TakenMark>('meta', takenKey(state));
		if (mark === undefined || mark.expiresAt <= now || tookHere(state)) return 'none';
		return mark.done ? 'done' : 'pending';
	});
}

/**
 * How long a tab waits, at most, for the tab that took its tokens to store the setup, before it lets
 * the student open the app all the same: that tab may have been closed, ended or stopped by the system
 * before it settled its mark, or the student is taking minutes over it there. At worst the app then
 * opens without the new account, and the student comes to the sign-in again.
 */
export const TAKEN_WAIT_MS = 10_000;

/**
 * Waits until the tab that took the tokens under `state` stored its setup or gave it up (`settled`),
 * or `atMostMs` went by (`waited`), looking every `everyMs`.
 */
export async function waitForTaken(
	state: string,
	{ everyMs = 500, atMostMs = TAKEN_WAIT_MS } = {}
): Promise<'settled' | 'waited'> {
	const end = Date.now() + atMostMs;
	while ((await takenState(state, Date.now())) === 'pending') {
		const left = end - Date.now();
		if (left <= 0) return 'waited';
		await new Promise((resolve) => setTimeout(resolve, Math.min(everyMs, left)));
	}
	return 'settled';
}

/** Whether the tokens left under `state` were taken by another tab (`takenState`). */
export async function takenElsewhere(state: string, now: number): Promise<boolean> {
	return (await takenState(state, now)) !== 'none';
}

/**
 * Settles this tab's marks of tokens it took: its setup is stored (`done`), and a tab waiting on it may
 * open the app; or given up, and the marks go, so that none waits on what is not coming.
 */
export function settleTaken(done: boolean): Promise<void> {
	return guarded('settling the marks', undefined, async () => {
		for (const state of statesTookHere()) {
			const mark = await idbGet<TakenMark>('meta', takenKey(state));
			if (mark === undefined || mark.done) continue;
			if (done) await idbPut('meta', takenKey(state), { ...mark, done: true } satisfies TakenMark);
			else await idbDelete('meta', takenKey(state));
		}
	});
}

/** Clears the expired states and anything sealed under a state no longer known: at every start, and as the rest expire. */
export async function sweepHandoffs(now: number): Promise<void> {
	clearTimeout(nextSweep);
	await guarded('sweeping', undefined, async () => {
		const [metas, sealed] = await Promise.all([
			idbEntries<HandoffMeta>('meta', PREFIX),
			idbEntries<unknown>('vault', PREFIX)
		]);
		const known = new Set(metas.map(([key]) => key.slice(PREFIX.length)));
		const states = new Set(
			metas.filter(([, meta]) => meta.expiresAt <= now).map(([key]) => key.slice(PREFIX.length))
		);
		for (const [key] of sealed) {
			const state = key.slice(PREFIX.length).split('/')[0];
			if (!known.has(state)) states.add(state);
		}
		/* A page that took its progress and went cannot forget it: this one does, in its time. */
		const next = Math.min(...metas.map(([, meta]) => meta.expiresAt).filter((at) => at > now));
		if (next !== Infinity) nextSweep = setTimeout(() => void sweepHandoffs(Date.now()), next - now);
		/* Each checked again under its lock: a sign-in opening right now writes its seal first. */
		for (const state of states) {
			await exclusive(state, async () => {
				const meta = await idbGet<HandoffMeta>('meta', metaKey(state));
				if (meta === undefined || meta.expiresAt <= now) await removeHandoff(state);
			});
		}
		for (const [key, mark] of await idbEntries<TakenMark>('meta', TAKEN_PREFIX))
			if (mark.expiresAt <= now) await idbDelete('meta', key);
	});
}
