import { MOODLE_BROWSER_PREWARM_PATH } from '@mybicocca/relay/browser-protocol';

export const MOODLE_URL = 'https://elearning.unimib.it';

/** Same-origin separate tab hosting the live DOM-mirrored remote Moodle sign-in session. */
export const MOODLE_REMOTE_PATH = '/login/moodle-remote';

/** BroadcastChannel `/login/moodle-remote` wakes the tab waiting for its sign-in on (see `MoodleAuthChannelMessage`). */
export const MOODLE_AUTH_CHANNEL = 'mybicocca-moodle-auth';

/** The tokens Moodle's mobile launch callback delivers: `wsToken` for API calls, `privateToken` for autologin. */
export interface MoodleTokens {
	wsToken: string;
	privateToken: string | null;
}

/** Whether a value read back or received is usable tokens: a web-service token, and a private one or none. */
export function isMoodleTokens(value: unknown): value is MoodleTokens {
	if (typeof value !== 'object' || value === null) return false;
	const { wsToken, privateToken } = value as Partial<Record<keyof MoodleTokens, unknown>>;
	return (
		typeof wsToken === 'string' &&
		wsToken !== '' &&
		(typeof privateToken === 'string' || privateToken === null)
	);
}

/**
 * What the sign-in tabs and the tab waiting for them say. `state` is the one-time value the sign-in
 * was opened with (see `moodleHandoffStore.ts`): `ready` only wakes the tab holding it, which takes the
 * sealed tokens and answers (`ack`) naming it. `tokens` is a sign-in opened without a state, taken
 * only by the tab that opened it.
 */
export type MoodleAuthChannelMessage =
	| { type: 'ready'; state: string }
	| { type: 'tokens'; tokens: MoodleTokens }
	| { type: 'error'; message: string; state?: string }
	| { type: 'ack'; state?: string };

const PREWARM_THROTTLE_MS = 25_000;
let lastPrewarmAt = 0;

/**
 * Fires a non-blocking, throttled wake hint so the remote Chromium container starts booting
 * before the user opens or connects to `/login/moodle-remote`.
 */
export function prewarmRemoteMoodleBrowser(origin?: string): void {
	if (typeof window === 'undefined' || typeof fetch !== 'function') return;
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
	return window.open(url ?? `${base}${MOODLE_REMOTE_PATH}`, '_blank');
}
