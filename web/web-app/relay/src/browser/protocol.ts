import { MOODLE_BROWSER_PREFIX } from '../protocol.ts';

export const MOODLE_BROWSER_CONFIG_PATH = `${MOODLE_BROWSER_PREFIX}/config`;
export const MOODLE_BROWSER_SESSION_PATH = `${MOODLE_BROWSER_PREFIX}/session`;
export const MOODLE_BROWSER_WS_PATH = `${MOODLE_BROWSER_PREFIX}/ws`;

export interface BrowserConfigResponse {
	/** Cloudflare Turnstile public site key when bot protection is enabled on this Worker. */
	turnstileSiteKey: string | null;
}

export type MoodleLoginMode = 'unimib' | 'idem' | 'local';

export interface ViewportSpec {
	width: number;
	height: number;
	dpr: number;
}

export interface CreateBrowserSessionRequest {
	viewport: ViewportSpec;
	mode?: MoodleLoginMode;
	turnstileToken?: string;
}

export interface CreateBrowserSessionResponse {
	ticket: string;
	wsPath: string;
	queuePosition: number;
	estimatedWaitSec: number;
}

export type BrowserSessionPhase = 'queued' | 'starting' | 'navigating' | 'ready' | 'completing';

export type BrowserErrorCode =
	| 'session_timeout'
	| 'idle_timeout'
	| 'browser_unavailable'
	| 'pool_full'
	| 'invalid_ticket'
	| 'invalid_token'
	| 'navigation_failed'
	| 'rate_limited'
	| 'turnstile_failed';

export type ServerBrowserMessage =
	| {
			type: 'status';
			phase: BrowserSessionPhase;
			position?: number;
			estimatedWaitSec?: number;
	  }
	| {
			type: 'nav';
			url: string;
			host: string;
			externalIdp: boolean;
	  }
	| {
			type: 'input_focus';
			focused: boolean;
			inputType?: string;
	  }
	| {
			type: 'auth_success';
			wsToken: string;
			privateToken: string | null;
	  }
	| {
			type: 'error';
			code: BrowserErrorCode;
			message: string;
	  };

export type ClientBrowserMessage =
	| {
			type: 'mouse';
			action: 'mousePressed' | 'mouseReleased' | 'mouseWheel';
			x: number;
			y: number;
			button?: 'left' | 'right' | 'middle';
			clickCount?: number;
			deltaX?: number;
			deltaY?: number;
	  }
	| {
			type: 'insertText';
			text: string;
	  }
	| {
			type: 'key';
			key: string;
			code?: string;
			keyCode?: number;
			modifiers?: number;
	  }
	| {
			type: 'resize';
			width: number;
			height: number;
			dpr: number;
	  }
	| {
			type: 'navigate_mode';
			mode: MoodleLoginMode;
	  }
	| {
			type: 'ping';
	  };

export const VIEWPORT_BOUNDS = {
	minWidth: 320,
	maxWidth: 1280,
	minHeight: 360,
	maxHeight: 1080,
	minDpr: 1,
	maxDpr: 1.5
} as const;

/** Clamps a client viewport request to safe bounds so no session can request huge frames. */
export function clampViewport(input: Partial<ViewportSpec> | undefined): ViewportSpec {
	const rawW = typeof input?.width === 'number' && Number.isFinite(input.width) ? input.width : 420;
	const rawH =
		typeof input?.height === 'number' && Number.isFinite(input.height) ? input.height : 640;
	const rawDpr = typeof input?.dpr === 'number' && Number.isFinite(input.dpr) ? input.dpr : 1;
	return {
		width: Math.round(Math.min(VIEWPORT_BOUNDS.maxWidth, Math.max(VIEWPORT_BOUNDS.minWidth, rawW))),
		height: Math.round(
			Math.min(VIEWPORT_BOUNDS.maxHeight, Math.max(VIEWPORT_BOUNDS.minHeight, rawH))
		),
		dpr: Math.min(VIEWPORT_BOUNDS.maxDpr, Math.max(VIEWPORT_BOUNDS.minDpr, rawDpr))
	};
}

export function normalizeLoginMode(mode: unknown): MoodleLoginMode {
	return mode === 'idem' || mode === 'local' ? mode : 'unimib';
}

export const ALLOWED_CONTROL_KEYS: ReadonlySet<string> = new Set([
	'Backspace',
	'Delete',
	'Enter',
	'Tab',
	'Escape',
	'ArrowLeft',
	'ArrowRight',
	'ArrowUp',
	'ArrowDown',
	'Home',
	'End',
	'PageUp',
	'PageDown'
]);

const ALLOWED_MOUSE_ACTIONS: ReadonlySet<string> = new Set([
	'mousePressed',
	'mouseReleased',
	'mouseWheel'
]);

const ALLOWED_BUTTONS: ReadonlySet<string> = new Set(['left', 'right', 'middle']);

/**
 * Parses and strictly validates an incoming client WebSocket command.
 * Clients never send raw CDP; only whitelisted UI interactions are accepted.
 */
export function parseClientMessage(raw: string): ClientBrowserMessage | null {
	if (raw.length > 4096) return null;
	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		return null;
	}
	if (typeof parsed !== 'object' || parsed === null) return null;
	const msg = parsed as Record<string, unknown>;

	switch (msg.type) {
		case 'ping':
			return { type: 'ping' };

		case 'mouse': {
			if (typeof msg.action !== 'string' || !ALLOWED_MOUSE_ACTIONS.has(msg.action)) return null;
			if (typeof msg.x !== 'number' || !Number.isFinite(msg.x)) return null;
			if (typeof msg.y !== 'number' || !Number.isFinite(msg.y)) return null;
			const button =
				typeof msg.button === 'string' && ALLOWED_BUTTONS.has(msg.button)
					? (msg.button as 'left' | 'right' | 'middle')
					: 'left';
			const clickCount =
				typeof msg.clickCount === 'number' && Number.isFinite(msg.clickCount)
					? Math.max(1, Math.min(3, Math.round(msg.clickCount)))
					: 1;
			const deltaX =
				typeof msg.deltaX === 'number' && Number.isFinite(msg.deltaX)
					? Math.max(-2000, Math.min(2000, msg.deltaX))
					: 0;
			const deltaY =
				typeof msg.deltaY === 'number' && Number.isFinite(msg.deltaY)
					? Math.max(-2000, Math.min(2000, msg.deltaY))
					: 0;
			return {
				type: 'mouse',
				action: msg.action as 'mousePressed' | 'mouseReleased' | 'mouseWheel',
				x: Math.max(0, Math.min(VIEWPORT_BOUNDS.maxWidth, Math.round(msg.x))),
				y: Math.max(0, Math.min(VIEWPORT_BOUNDS.maxHeight, Math.round(msg.y))),
				button,
				clickCount,
				deltaX,
				deltaY
			};
		}

		case 'insertText': {
			if (typeof msg.text !== 'string' || msg.text.length === 0 || msg.text.length > 128) {
				return null;
			}
			return { type: 'insertText', text: msg.text };
		}

		case 'key': {
			if (typeof msg.key !== 'string' || !ALLOWED_CONTROL_KEYS.has(msg.key)) return null;
			const code = typeof msg.code === 'string' && msg.code.length <= 32 ? msg.code : undefined;
			const keyCode =
				typeof msg.keyCode === 'number' && Number.isInteger(msg.keyCode) && msg.keyCode >= 0
					? msg.keyCode
					: undefined;
			const modifiers =
				typeof msg.modifiers === 'number' && Number.isInteger(msg.modifiers)
					? msg.modifiers & 0x0f
					: 0;
			return { type: 'key', key: msg.key, code, keyCode, modifiers };
		}

		case 'resize': {
			const clamped = clampViewport({
				width: typeof msg.width === 'number' ? msg.width : undefined,
				height: typeof msg.height === 'number' ? msg.height : undefined,
				dpr: typeof msg.dpr === 'number' ? msg.dpr : undefined
			});
			return { type: 'resize', ...clamped };
		}

		case 'navigate_mode': {
			if (msg.mode !== 'unimib' && msg.mode !== 'idem' && msg.mode !== 'local') return null;
			return { type: 'navigate_mode', mode: msg.mode };
		}

		default:
			return null;
	}
}

/**
 * Assets blocked via CDP `Network.setBlockedURLs` during login to cut ~90% of UniMiB/IdP bloat
 * while keeping University, SPID, CIE, and IDEM/EduGAIN flows completely functional.
 */
export const BLOCKED_ASSET_PATTERNS: readonly string[] = [
	'*://www.googletagmanager.com/*',
	'*://*.google-analytics.com/*',
	'*://cdn-eu.readspeaker.com/*',
	'*://cdn.jsdelivr.net/npm/mathjax*',
	'https://idp-idm.unimib.it/idp/css/main.css',
	'https://idp-idm.unimib.it/images/favicon.ico',
	'https://static.cineca.it/gf/*',
	'*.mp4',
	'*.webm'
];

/** Known UniMiB first-party login hosts (everything else is surfaced as an external SPID/CIE/IDEM IdP). */
export const UNIMIB_LOGIN_HOSTS: ReadonlySet<string> = new Set([
	'elearning.unimib.it',
	'idp-idm.unimib.it',
	'sp.elearning.unimib.it'
]);
