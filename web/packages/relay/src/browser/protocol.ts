import { MOODLE_BROWSER_PREFIX } from '../protocol.ts';

export const MOODLE_BROWSER_CONFIG_PATH = `${MOODLE_BROWSER_PREFIX}/config`;
export const MOODLE_BROWSER_PREWARM_PATH = `${MOODLE_BROWSER_PREFIX}/prewarm`;
export const MOODLE_BROWSER_SESSION_PATH = `${MOODLE_BROWSER_PREFIX}/session`;
export const MOODLE_BROWSER_WS_PATH = `${MOODLE_BROWSER_PREFIX}/ws`;

/** Placeholder scheme rewritten into mirrored CSS `url(...)` until the binary asset arrives. */
export const MIRROR_ASSET_PREFIX = '__mb_asset__:';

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
	/** Moodle gave a token without its private one, twice. */
	| 'no_private_token'
	| 'navigation_failed'
	| 'rate_limited'
	| 'turnstile_failed';

export type PhantomStreamControlType = 'dash:dom-stream-start' | 'dash:ps-subtree-request';

export interface MirrorAssetFrameHeader {
	/** Canonical remote URLs (including redirect aliases) satisfied by this binary asset. */
	urls: string[];
	/** MIME type used when constructing the client `data:` URI. */
	mime: string;
}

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
			canGoBack: boolean;
	  }
	| {
			type: 'ps_message';
			docSeq: number;
			psType: string;
			payload: Record<string, unknown>;
	  }
	| {
			type: 'dom_stylesheet';
			docSeq: number;
			sheetId: string;
			href: string;
			aliases?: string[];
			css: string;
			media?: string;
			disabled?: boolean;
	  }
	| {
			type: 'dom_canvas';
			docSeq: number;
			nodeId: string;
			dataUrl: string;
	  }
	| {
			type: 'chunk';
			id: string;
			index: number;
			total: number;
			data: string;
	  }
	| {
			type: 'auth_success';
			wsToken: string;
			privateToken: string;
	  }
	| {
			type: 'error';
			code: BrowserErrorCode;
			message: string;
	  };

export type ClientBrowserMessage =
	| {
			type: 'dom_click';
			docSeq: number;
			nodeId: string;
			rx: number;
			ry: number;
			button?: 'left' | 'right' | 'middle';
			clickCount?: number;
	  }
	| {
			type: 'dom_input';
			docSeq: number;
			nodeId: string;
			value: string;
	  }
	| {
			type: 'dom_check';
			docSeq: number;
			nodeId: string;
			checked: boolean;
	  }
	| {
			type: 'dom_select';
			docSeq: number;
			nodeId: string;
			indices: number[];
	  }
	| {
			type: 'dom_submit';
			docSeq: number;
			nodeId: string;
			submitterId?: string;
	  }
	| {
			type: 'dom_key';
			docSeq: number;
			nodeId?: string;
			key: string;
			code?: string;
			keyCode?: number;
			modifiers?: number;
	  }
	| {
			type: 'dom_focus';
			docSeq: number;
			nodeId: string;
	  }
	| {
			type: 'dom_blur';
			docSeq: number;
			nodeId: string;
	  }
	| {
			type: 'dom_hover';
			docSeq: number;
			nodeId: string;
	  }
	| {
			type: 'dom_scroll';
			docSeq: number;
			nodeId: string;
			top: number;
			left: number;
	  }
	| {
			type: 'ps_control';
			docSeq: number;
			psType: PhantomStreamControlType;
			payload: Record<string, unknown>;
	  }
	| {
			type: 'nav_back';
	  }
	| {
			type: 'nav_reload';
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
	maxWidth: 1920,
	minHeight: 360,
	maxHeight: 1200,
	minDpr: 1,
	maxDpr: 3
} as const;

/** Clamps a client viewport request to safe bounds. */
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
	' ',
	'ArrowLeft',
	'ArrowRight',
	'ArrowUp',
	'ArrowDown',
	'Home',
	'End',
	'PageUp',
	'PageDown'
]);

const ALLOWED_BUTTONS: ReadonlySet<string> = new Set(['left', 'right', 'middle']);
const ELEMENT_NID_RE = /^[1-9]\d{0,9}$/;

function asPositiveInt(v: unknown): number | null {
	return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10_000_000 ? v : null;
}

function asNodeId(v: unknown, allowZero = false): string | null {
	if (typeof v === 'string') {
		if (allowZero && v === '0') return '0';
		return ELEMENT_NID_RE.test(v) ? v : null;
	}
	if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10_000_000) {
		if (v === 0 && !allowZero) return null;
		return String(v);
	}
	return null;
}

function asRatio(v: unknown, fallback = 0.5): number {
	if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
	return Math.max(0, Math.min(1, v));
}

function sanitizeControlPayload(
	psType: PhantomStreamControlType,
	raw: unknown
): Record<string, unknown> | null {
	if (typeof raw !== 'object' || raw === null) return null;
	const obj = raw as Record<string, unknown>;
	if (psType === 'dash:dom-stream-start') {
		const reason = typeof obj.reason === 'string' ? obj.reason.slice(0, 64) : 'preview-resync';
		return { trigger: 'preview-resync', reason };
	}
	const requestId =
		typeof obj.requestId === 'string' && obj.requestId.length > 0 && obj.requestId.length <= 64
			? obj.requestId
			: null;
	const nid = asNodeId(obj.nid);
	const streamSessionId =
		typeof obj.streamSessionId === 'string' && obj.streamSessionId.length <= 64
			? obj.streamSessionId
			: '';
	const snapshotId =
		typeof obj.snapshotId === 'number' &&
		Number.isSafeInteger(obj.snapshotId) &&
		obj.snapshotId >= 0
			? obj.snapshotId
			: 0;
	if (!requestId || !nid) return null;
	return {
		requestId,
		nid,
		streamSessionId,
		snapshotId,
		...(typeof obj.reason === 'string' ? { reason: obj.reason.slice(0, 64) } : {})
	};
}

/**
 * Parses and strictly validates an incoming client WebSocket command.
 * Clients never send raw CDP or arbitrary JavaScript; only whitelisted DOM interactions
 * and PhantomStream stream-control requests are accepted.
 */
export function parseClientMessage(raw: string): ClientBrowserMessage | null {
	if (raw.length > 8192) return null;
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

		case 'nav_back':
			return { type: 'nav_back' };

		case 'nav_reload':
			return { type: 'nav_reload' };

		case 'dom_click': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			const button =
				typeof msg.button === 'string' && ALLOWED_BUTTONS.has(msg.button)
					? (msg.button as 'left' | 'right' | 'middle')
					: 'left';
			const clickCount =
				typeof msg.clickCount === 'number' && Number.isFinite(msg.clickCount)
					? Math.max(1, Math.min(3, Math.round(msg.clickCount)))
					: 1;
			return {
				type: 'dom_click',
				docSeq,
				nodeId,
				rx: asRatio(msg.rx, 0.5),
				ry: asRatio(msg.ry, 0.5),
				button,
				clickCount
			};
		}

		case 'dom_input': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			if (typeof msg.value !== 'string' || msg.value.length > 512) return null;
			return { type: 'dom_input', docSeq, nodeId, value: msg.value };
		}

		case 'dom_check': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			if (typeof msg.checked !== 'boolean') return null;
			return { type: 'dom_check', docSeq, nodeId, checked: msg.checked };
		}

		case 'dom_select': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			if (!Array.isArray(msg.indices) || msg.indices.length > 64) return null;
			const indices: number[] = [];
			for (const idx of msg.indices) {
				if (typeof idx !== 'number' || !Number.isInteger(idx) || idx < 0 || idx > 10_000) {
					return null;
				}
				indices.push(idx);
			}
			return { type: 'dom_select', docSeq, nodeId, indices };
		}

		case 'dom_submit': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			const submitterId =
				msg.submitterId === undefined ? undefined : (asNodeId(msg.submitterId) ?? undefined);
			return {
				type: 'dom_submit',
				docSeq,
				nodeId,
				...(submitterId ? { submitterId } : {})
			};
		}

		case 'dom_key': {
			const docSeq = asPositiveInt(msg.docSeq);
			if (docSeq === null) return null;
			if (typeof msg.key !== 'string' || !ALLOWED_CONTROL_KEYS.has(msg.key)) return null;
			const nodeId = msg.nodeId === undefined ? undefined : (asNodeId(msg.nodeId) ?? undefined);
			const code = typeof msg.code === 'string' && msg.code.length <= 32 ? msg.code : undefined;
			const keyCode =
				typeof msg.keyCode === 'number' && Number.isInteger(msg.keyCode) && msg.keyCode >= 0
					? msg.keyCode
					: undefined;
			const modifiers =
				typeof msg.modifiers === 'number' && Number.isInteger(msg.modifiers)
					? msg.modifiers & 0x0f
					: 0;
			return {
				type: 'dom_key',
				docSeq,
				...(nodeId ? { nodeId } : {}),
				key: msg.key,
				code,
				keyCode,
				modifiers
			};
		}

		case 'dom_focus': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			return { type: 'dom_focus', docSeq, nodeId };
		}

		case 'dom_blur': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			return { type: 'dom_blur', docSeq, nodeId };
		}

		case 'dom_hover': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId);
			if (docSeq === null || !nodeId) return null;
			return { type: 'dom_hover', docSeq, nodeId };
		}

		case 'dom_scroll': {
			const docSeq = asPositiveInt(msg.docSeq);
			const nodeId = asNodeId(msg.nodeId, true);
			if (docSeq === null || nodeId === null) return null;
			if (typeof msg.top !== 'number' || !Number.isFinite(msg.top)) return null;
			if (typeof msg.left !== 'number' || !Number.isFinite(msg.left)) return null;
			return {
				type: 'dom_scroll',
				docSeq,
				nodeId,
				top: Math.max(0, Math.min(200_000, Math.round(msg.top))),
				left: Math.max(0, Math.min(50_000, Math.round(msg.left)))
			};
		}

		case 'ps_control': {
			const docSeq = asPositiveInt(msg.docSeq);
			if (docSeq === null) return null;
			if (msg.psType !== 'dash:dom-stream-start' && msg.psType !== 'dash:ps-subtree-request') {
				return null;
			}
			const payload = sanitizeControlPayload(msg.psType, msg.payload);
			if (!payload) return null;
			return { type: 'ps_control', docSeq, psType: msg.psType, payload };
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

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

/**
 * Encodes a binary asset WebSocket frame:
 * `[uint32 big-endian headerLen][utf8 JSON MirrorAssetFrameHeader][raw asset bytes]`
 */
export function packAssetFrame(header: MirrorAssetFrameHeader, bytes: Uint8Array): Uint8Array {
	const headerBytes = textEncoder.encode(JSON.stringify(header));
	const out = new Uint8Array(4 + headerBytes.byteLength + bytes.byteLength);
	const view = new DataView(out.buffer);
	view.setUint32(0, headerBytes.byteLength, false);
	out.set(headerBytes, 4);
	out.set(bytes, 4 + headerBytes.byteLength);
	return out;
}

/** Decodes a binary asset WebSocket frame produced by `packAssetFrame`. */
export function unpackAssetFrame(
	buffer: ArrayBuffer | Uint8Array
): { header: MirrorAssetFrameHeader; bytes: Uint8Array } | null {
	const view =
		buffer instanceof Uint8Array
			? new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
			: new DataView(buffer);
	if (view.byteLength < 6) return null;
	const headerLen = view.getUint32(0, false);
	if (headerLen === 0 || 4 + headerLen > view.byteLength) return null;
	const raw = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
	try {
		const parsed = JSON.parse(
			textDecoder.decode(raw.subarray(4, 4 + headerLen))
		) as Partial<MirrorAssetFrameHeader>;
		if (
			!Array.isArray(parsed.urls) ||
			parsed.urls.length === 0 ||
			!parsed.urls.every((u) => typeof u === 'string') ||
			typeof parsed.mime !== 'string' ||
			parsed.mime.length === 0
		) {
			return null;
		}
		return {
			header: { urls: parsed.urls, mime: parsed.mime },
			bytes: raw.subarray(4 + headerLen)
		};
	} catch {
		return null;
	}
}

/**
 * Assets blocked via CDP `Network.setBlockedURLs` during login to cut UniMiB/IdP bloat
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
