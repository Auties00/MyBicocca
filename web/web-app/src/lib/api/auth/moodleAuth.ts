import { MOODLE_BROWSER_PREWARM_PATH } from '@mybicocca/relay/browser-protocol';

export const MOODLE_URL = 'https://elearning.unimib.it';

const MOODLE_MOBILE_LAUNCH_URL = `${MOODLE_URL}/admin/tool/mobile/launch.php`;
const MOODLE_MOBILE_SERVICE = 'moodle_mobile_app';

/** Custom `web+` scheme registered via `navigator.registerProtocolHandler` and `manifest.webmanifest`. */
export const MOODLE_PROTOCOL_SCHEME = 'web+mybicocca';

/** Same-origin route receiving Moodle's `web+mybicocca://token=...` redirect. */
export const MOODLE_CALLBACK_PATH = '/login/moodle-callback';

/** Same-origin separate tab hosting the live DOM-mirrored remote Moodle sign-in session. */
export const MOODLE_REMOTE_PATH = '/login/moodle-remote';

/** BroadcastChannel used by `/login/moodle-callback` and `/login/moodle-remote` to deliver tokens back to the opener tab. */
export const MOODLE_AUTH_CHANNEL = 'mybicocca-moodle-auth';

const PROTOCOL_CONFIRMED_KEY = 'mybicocca.moodleProtocolReady';

/** The tokens Moodle's mobile launch callback delivers: `wsToken` for API calls, `privateToken` for autologin. */
export interface MoodleTokens {
	wsToken: string;
	privateToken: string | null;
}

export type MoodleAuthChannelMessage = { type: 'tokens'; tokens: MoodleTokens } | { type: 'ack' };

/** Generates a cryptographically random 128-bit hex passport for Moodle's `launch.php`. */
export function generateMoodlePassport(): string {
	const bytes = new Uint8Array(16);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Builds Moodle's mobile SSO launch URL targeting our custom `web+mybicocca` protocol handler. */
export function createMoodleBrowserLoginUrl(
	passport: string = generateMoodlePassport(),
	urlScheme: string = MOODLE_PROTOCOL_SCHEME
): string {
	const url = new URL(MOODLE_MOBILE_LAUNCH_URL);
	url.searchParams.set('service', MOODLE_MOBILE_SERVICE);
	url.searchParams.set('passport', passport);
	url.searchParams.set('urlscheme', urlScheme);
	return url.toString();
}

/**
 * Decodes the Base64 `token=` payload from Moodle's `launch.php` callback (`signature:::wsToken:::privateToken`).
 * Returns `null` if the payload is malformed or missing a valid `wsToken`.
 */
export function parseMoodleCallbackToken(encoded: string): MoodleTokens | null {
	try {
		const raw = encoded.trim();
		if (raw === '') return null;
		const normalized = decodeURIComponent(raw).replace(/-/g, '+').replace(/_/g, '/');
		const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
		const parts = atob(padded).split(':::');
		const wsToken = parts[1]?.trim() ?? '';
		if (!wsToken) return null;
		const privateToken = parts[2]?.trim() || null;
		return { wsToken, privateToken };
	} catch {
		return null;
	}
}

/**
 * Extracts and decodes Moodle tokens from a custom-scheme callback URL such as
 * `web+mybicocca://token=<base64>` or `web+mybicocca:token=<base64>`.
 */
export function parseMoodleCallbackUrl(
	callbackUrl: string,
	expectedScheme: string = MOODLE_PROTOCOL_SCHEME
): MoodleTokens | null {
	const trimmed = callbackUrl.trim();
	const prefix = `${expectedScheme.toLowerCase()}:`;
	if (!trimmed.toLowerCase().startsWith(prefix)) return null;
	const rest = trimmed.slice(prefix.length).replace(/^\/\//, '');
	const match = /(?:^|[?&])token=([^&#]+)/.exec(rest);
	if (!match?.[1]) return null;
	return parseMoodleCallbackToken(match[1]);
}

export interface ProtocolSupportEnv {
	isSecureContext?: boolean;
	registerProtocolHandler?: unknown;
	broadcastChannel?: unknown;
	userAgent?: string;
}

/**
 * Whether this browser reliably supports registering and handling a custom `web+` protocol handler
 * for local Moodle SSO login. Excludes insecure contexts, Safari (no API), and Android mobile
 * browsers (where GeckoView/Fenix exposes the API but OS intent routing does not reliably dispatch
 * `web+` redirects back to browser tabs).
 */
export function supportsLocalMoodleProtocolHandler(env?: ProtocolSupportEnv): boolean {
	if (env === undefined && (typeof window === 'undefined' || typeof navigator === 'undefined')) {
		return false;
	}
	const secure = env ? env.isSecureContext === true : window.isSecureContext === true;
	const hasRegister = env
		? typeof env.registerProtocolHandler === 'function'
		: typeof navigator.registerProtocolHandler === 'function';
	const hasBroadcast = env
		? typeof env.broadcastChannel === 'function'
		: typeof BroadcastChannel === 'function';
	const ua = env ? (env.userAgent ?? '') : navigator.userAgent;
	if (!secure || !hasRegister || !hasBroadcast) return false;
	// Android mobile browsers either lack the API (Chrome) or do not reliably dispatch `web+` redirects (Firefox).
	if (/\bAndroid\b/i.test(ua)) return false;
	return true;
}

/**
 * Registers `web+mybicocca` to open `/login/moodle-callback?url=%s` on the current origin.
 * Must be called from a user gesture so Chromium/Firefox display the browser permission prompt.
 */
export function registerMoodleProtocolHandler(origin?: string): boolean {
	if (!supportsLocalMoodleProtocolHandler()) return false;
	try {
		const base = origin ?? window.location.origin;
		navigator.registerProtocolHandler(
			MOODLE_PROTOCOL_SCHEME,
			`${base}${MOODLE_CALLBACK_PATH}?url=%s`
		);
		return true;
	} catch {
		return false;
	}
}

/**
 * Whether we have already observed a working `web+mybicocca` callback on this browser, or the app
 * is running as an installed desktop PWA (where `manifest.webmanifest` registers `protocol_handlers`).
 */
export function isMoodleProtocolHandlerConfirmed(): boolean {
	if (typeof window === 'undefined') return false;
	try {
		if (window.localStorage.getItem(PROTOCOL_CONFIRMED_KEY) === '1') return true;
	} catch {
		// Ignore restricted storage access.
	}
	try {
		return (
			window.matchMedia('(display-mode: standalone)').matches ||
			window.matchMedia('(display-mode: window-controls-overlay)').matches
		);
	} catch {
		return false;
	}
}

/** Records that a real `web+mybicocca://` redirect completed on this browser origin. */
export function markMoodleProtocolHandlerConfirmed(): void {
	if (typeof window === 'undefined') return;
	try {
		window.localStorage.setItem(PROTOCOL_CONFIRMED_KEY, '1');
	} catch {
		// Ignore restricted storage access.
	}
}

/**
 * Opens Moodle's mobile SSO launch URL in a centered popup window (falling back to a new tab if
 * popups are constrained). Call synchronously inside a click handler to avoid popup blockers.
 */
export function openLocalMoodleLoginPopup(
	url: string = createMoodleBrowserLoginUrl()
): Window | null {
	if (typeof window === 'undefined') return null;
	const width = 560;
	const height = 720;
	const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
	const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
	const features = `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;
	return window.open(url, 'mybicocca-moodle-login', features) ?? window.open(url, '_blank');
}

const PREWARM_THROTTLE_MS = 10_000;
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
 * Opens our dedicated remote DOM-mirroring sign-in tab (`/login/moodle-remote`) in a separate
 * popup window (or new tab on mobile). Call synchronously inside a click handler to avoid popup blockers.
 */
export function openRemoteMoodleLoginPopup(origin?: string): Window | null {
	if (typeof window === 'undefined') return null;
	prewarmRemoteMoodleBrowser(origin);
	const base = origin ?? window.location.origin;
	const url = `${base}${MOODLE_REMOTE_PATH}`;
	const isCompact = window.innerWidth < 600;
	if (isCompact) {
		return window.open(url, '_blank');
	}
	const width = 620;
	const height = 780;
	const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
	const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));
	const features = `popup=yes,width=${width},height=${height},left=${left},top=${top},resizable=yes,scrollbars=yes`;
	return window.open(url, 'mybicocca-moodle-remote', features) ?? window.open(url, '_blank');
}
