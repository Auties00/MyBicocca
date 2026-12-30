import { MOODLE_BROWSER_PREWARM_PATH } from '@mybicocca/relay/browser-protocol';
import { openNewTab } from '#lib/newTab.ts';

export const MOODLE_URL = 'https://elearning.unimib.it';

/** Same-origin separate tab hosting the live DOM-mirrored remote Moodle sign-in session. */
export const MOODLE_REMOTE_PATH = '/login/moodle-remote';

/** BroadcastChannel `/login/moodle-remote` wakes the tab waiting for its sign-in on (see `MoodleAuthChannelMessage`). */
export const MOODLE_AUTH_CHANNEL = 'mybicocca-moodle-auth';

/** The tokens Moodle's mobile launch callback delivers: `wsToken` for API calls, `privateToken` for autologin. */
export interface MoodleTokens {
	wsToken: string;
	privateToken: string;
}

/** Whether a value read back or received is usable tokens: both of them, or it is none. */
export function isMoodleTokens(value: unknown): value is MoodleTokens {
	if (typeof value !== 'object' || value === null) return false;
	const { wsToken, privateToken } = value as Partial<Record<keyof MoodleTokens, unknown>>;
	return (
		typeof wsToken === 'string' &&
		wsToken !== '' &&
		typeof privateToken === 'string' &&
		privateToken !== ''
	);
}

/**
 * Why a sign-in came back without tokens: the sign-in failed, Moodle gave only one of the two, or this
 * browser opened no page for it.
 * Only ever a code, wherever it travels (an address, the kept state, a message): each tab words it.
 */
export const ELEARNING_ERROR_CODES = ['signin_failed', 'no_private_token', 'no_window'] as const;
export type ElearningErrorCode = (typeof ELEARNING_ERROR_CODES)[number];

/**
 * What the sign-in tabs and the tab waiting for them say. `state` is the one-time value the sign-in
 * was opened with (see `moodleHandoffStore.ts`): `ready` only wakes the tab holding it, which takes the
 * sealed tokens and answers (`ack`) naming it. `tokens` is handed to the window that opened the
 * sign-in alone, where none could be sealed under its state (or it has none), and is answered naming
 * the state it came with. An `error` names its failure by code.
 */
export type MoodleAuthChannelMessage =
	| { type: 'ready'; state: string }
	| { type: 'tokens'; tokens: MoodleTokens; state?: string }
	| { type: 'error'; code: ElearningErrorCode; state?: string }
	/** The student left the sign-in without signing in: nothing failed, and nothing is coming. */
	| { type: 'given_up'; state?: string }
	| { type: 'ack'; state?: string }
	/** Said at once by the tab taking the tokens, before its storage work: the sign-in waits for its `ack`. */
	| { type: 'taking'; state: string }
	/** Said by that tab as its page goes before it answered: the sign-in stops waiting for it. */
	| { type: 'left'; state: string };

const PREWARM_THROTTLE_MS = 25_000;
let lastPrewarmAt = 0;

/**
 * Fires a non-blocking, throttled wake hint so the remote Chromium container starts booting
 * before the user opens or connects to `/login/moodle-remote`.
 */
export function prewarmRemoteMoodleBrowser(origin?: string): void {
	// The demo signs itself in: no browser is needed for it.
	if (__DEMO__ || typeof window === 'undefined' || typeof fetch !== 'function') return;
	const now = Date.now();
	if (now - lastPrewarmAt < PREWARM_THROTTLE_MS) return;
	const base = origin ?? window.location?.origin ?? '';
	if (!/^https?:\/\//i.test(base)) return;
	lastPrewarmAt = now;
	try {
		void fetch(`${base}${MOODLE_BROWSER_PREWARM_PATH}`, {
			method: 'POST',
			keepalive: true
		}).catch(() => {});
	} catch {
		// Ignore non-browser or offline pre-warm errors.
	}
}

/**
 * Opens our dedicated remote DOM-mirroring sign-in tab (`/login/moodle-remote`) in a new browser
 * tab, at `url` when given (the sign-in with its state). Call synchronously inside a click handler
 * to avoid popup blockers. Null where no tab opens.
 */
export function openRemoteMoodleLoginPopup(origin?: string, url?: string): Window | null {
	if (typeof window === 'undefined') return null;
	prewarmRemoteMoodleBrowser(origin);
	const base = origin ?? window.location.origin;
	return openNewTab(url ?? `${base}${MOODLE_REMOTE_PATH}`) ?? null;
}
