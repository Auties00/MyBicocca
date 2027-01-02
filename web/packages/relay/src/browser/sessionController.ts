import { CdpMux } from './cdp.ts';
import {
	PS_CONTROL,
	PS_STREAM,
	rewriteCssUrls,
	stripUrlFragment,
	transformPhantomStreamMessage
} from './domMirrorTransform.ts';
import { verifyAndParseLaunchToken } from './md5.ts';
import { PHANTOM_STREAM_CAPTURE_SCRIPT } from './phantomStreamCaptureBundle.ts';
import {
	BLOCKED_ASSET_PATTERNS,
	UNIMIB_LOGIN_HOSTS,
	clampViewport,
	packAssetFrame,
	parseClientMessage,
	type BrowserErrorCode,
	type ClientBrowserMessage,
	type MoodleLoginMode,
	type ServerBrowserMessage,
	type ViewportSpec
} from './protocol.ts';

const MOODLE_SITE_URL = 'https://elearning.unimib.it';
const CUSTOM_SCHEME = 'mybicocca';
const LAUNCH_URL_PREFIX = `${MOODLE_SITE_URL}/admin/tool/mobile/launch.php`;
const CALLBACK_PREFIX = `${CUSTOM_SCHEME}://token=`;

const MIRROR_WORLD_NAME = '__mb_mirror__';
const MAX_SINGLE_ASSET_BYTES = 900_000;
const MAX_SESSION_ASSET_BYTES = 12_000_000;
const MAX_CANVAS_DATA_URL_LEN = 500_000;
const MAX_WS_TEXT_CHUNK_CHARS = 512_000;

/** Minimal client WebSocket surface (works with Cloudflare `CfWebSocket` and Node `ws`). */
export interface ClientSocket {
	readonly readyState: number;
	send(data: string | Uint8Array): void;
	close(code?: number, reason?: string): void;
	addEventListener(type: 'message', listener: (ev: { data: unknown }) => void): void;
	addEventListener(type: 'close', listener: () => void): void;
	addEventListener(type: 'error', listener: (ev: unknown) => void): void;
}

export interface MoodleRemoteSessionOptions {
	cdp: CdpMux;
	/** Connected client WebSocket, or omitted to boot in pre-navigated standby mode until `attachClient()` is called. */
	client?: ClientSocket;
	viewport: ViewportSpec;
	mode: MoodleLoginMode;
	sessionTtlMs?: number;
	idleTimeoutMs?: number;
	standbyTtlMs?: number;
	onClosed: () => void;
}

const DEFAULT_SESSION_TTL_MS = 240_000;
const DEFAULT_IDLE_TIMEOUT_MS = 75_000;
const DEFAULT_STANDBY_TTL_MS = 90_000;
const READY_FALLBACK_MS = 3_000;
const MAX_STANDBY_MUTATIONS = 64;
/** The longest a repeated launch takes, and a page of it stays: past that it waits for the student. */
const REPEAT_LIMIT_MS = 15_000;
const REPEAT_PAGE_MS = 3_000;

/**
 * Injected into the page's main world so SPID/CIE/IDEM popups (`window.open` and
 * `target="_blank"`) stay inside the mirrored tab instead of opening unreachable targets.
 */
const PAGE_BOOTSTRAP_SCRIPT = `(() => {
	const origOpen = window.open;
	window.open = function(url) {
		if (typeof url === 'string' && url && /^https?:/i.test(url)) {
			window.location.assign(url);
			return window;
		}
		return origOpen ? origOpen.apply(this, arguments) : null;
	};
	document.addEventListener('click', (e) => {
		const a = e.target && e.target.closest ? e.target.closest('a[target="_blank"]') : null;
		if (a && a.href && /^https?:/i.test(a.href)) {
			a.removeAttribute('target');
		}
	}, true);
})();`;

/**
 * Builds the isolated-world DOM mirror agent powered by PhantomStream (`createCapture` in
 * `styleMode: 'cssom'`):
 * - Shadows `HTMLLinkElement.prototype.sheet` inside the isolated world ONLY so external
 *   `<link rel="stylesheet">` bundles (e.g. Moodle's 1.87 MB `styles.php`) emit lightweight
 *   ordered placeholders while CDP `CSS.styleSheetAdded` streams raw CSS out-of-band without
 *   blowing PhantomStream's snapshot wire budget; inline `<style>` & `adoptedStyleSheets` still
 *   use full live CSSOM capture.
 * - Streams PhantomStream snapshots & incremental diffs via CDP `Runtime.addBinding` (`__mbPsEmit`).
 * - Periodically snapshots dynamic `<canvas>` elements (e.g. SPID/CIE QR codes) via `__mbCanvas`.
 * - Exposes `globalThis.__mbBridge` inside the isolated world so the session controller resolves
 *   PhantomStream `nid`s to viewport coordinates for trusted CDP `Input.*` dispatch.
 */
function buildMirrorAgentScript(): string {
	return `(() => {
	if (globalThis.__mbMirrorInstalled) return;
	globalThis.__mbMirrorInstalled = true;
	if (!/^https?:$/i.test(location.protocol)) return;
	if (window.top !== window) return;

	// Isolated-world only: defer external <link> CSS text strictly to CDP CSS.getStyleSheetText
	// so large same-origin stylesheets never bloat PhantomStream's 800 KB snapshot budget.
	try {
		Object.defineProperty(HTMLLinkElement.prototype, 'sheet', {
			configurable: true,
			get() { return null; }
		});
	} catch {}

	const emitCanvas = (payload) => {
		try {
			if (typeof globalThis.__mbCanvas === 'function') {
				globalThis.__mbCanvas(JSON.stringify(payload));
			}
		} catch {}
	};

	window.__phantomStreamBridge = function(msg) {
		try {
			if (typeof globalThis.__mbPsEmit === 'function') {
				globalThis.__mbPsEmit(JSON.stringify(msg));
			}
		} catch {}
	};

	const nidCache = new Map();

	const getTrackedNid = (el) => {
		try {
			return typeof window.__phantomStreamGetNodeId === 'function'
				? window.__phantomStreamGetNodeId(el)
				: null;
		} catch {
			return null;
		}
	};

	const indexRoot = (root) => {
		if (!root || typeof root.querySelectorAll !== 'function') return;
		const els = root.querySelectorAll('*');
		for (let i = 0; i < els.length; i++) {
			const el = els[i];
			const nid = getTrackedNid(el);
			if (nid) nidCache.set(nid, el);
			if (el.shadowRoot && el.shadowRoot.mode === 'open') {
				indexRoot(el.shadowRoot);
			}
		}
	};

	const rebuildNidCache = () => {
		nidCache.clear();
		if (document.body) indexRoot(document.body);
		try {
			const frames = window.__phantomStreamCapture?.getObservedFrameDocuments?.();
			if (Array.isArray(frames)) {
				for (const f of frames) {
					if (f?.document?.body) indexRoot(f.document.body);
				}
			}
		} catch {}
	};

	const getElement = (nodeId) => {
		const key = String(nodeId ?? '');
		if (!key) return null;
		const cached = nidCache.get(key);
		if (cached && cached.isConnected && getTrackedNid(cached) === key) {
			return cached;
		}
		rebuildNidCache();
		return nidCache.get(key) || null;
	};

	const canvasCache = new Map();
	const scanCanvases = () => {
		const canvases = document.querySelectorAll('canvas');
		if (canvases.length === 0) return;
		const seen = new Set();
		for (const canvas of canvases) {
			if (!canvas.width || !canvas.height) continue;
			const rect = canvas.getBoundingClientRect();
			if (rect.width < 4 || rect.height < 4) continue;
			const nodeId = getTrackedNid(canvas);
			if (!nodeId) continue;
			seen.add(nodeId);
			try {
				const dataUrl = canvas.toDataURL('image/png');
				if (!dataUrl || dataUrl.length > ${MAX_CANVAS_DATA_URL_LEN}) continue;
				if (canvasCache.get(nodeId) !== dataUrl) {
					canvasCache.set(nodeId, dataUrl);
					emitCanvas({ nodeId, dataUrl });
				}
			} catch {
				// Tainted cross-origin canvas; skip silently.
			}
		}
		for (const key of canvasCache.keys()) {
			if (!seen.has(key)) canvasCache.delete(key);
		}
	};

	let captureBooted = false;
	const bootCapture = () => {
		if (captureBooted) return;
		captureBooted = true;
		${PHANTOM_STREAM_CAPTURE_SCRIPT}
		setTimeout(scanCanvases, 150);
	};

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', bootCapture, { once: true });
	} else {
		bootCapture();
	}

	window.addEventListener('load', () => setTimeout(scanCanvases, 150));
	setInterval(scanCanvases, 700);

	const setNativeValue = (el, val) => {
		const proto = el.tagName === 'TEXTAREA'
			? HTMLTextAreaElement.prototype
			: HTMLInputElement.prototype;
		const desc = Object.getOwnPropertyDescriptor(proto, 'value');
		if (desc && typeof desc.set === 'function') {
			desc.set.call(el, val);
		} else {
			el.value = val;
		}
		el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
		el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
	};

	const DIRECT_INPUT_TYPES = new Set(['date', 'time', 'datetime-local', 'month', 'week', 'range', 'color']);

	const pointInElement = (el, rx, ry) => {
		const r = el.getBoundingClientRect();
		if (r.width <= 0 || r.height <= 0) return null;
		const ownerDoc = el.ownerDocument || document;
		let offsetX = 0;
		let offsetY = 0;
		if (ownerDoc !== document && ownerDoc.defaultView && ownerDoc.defaultView.frameElement) {
			const fr = ownerDoc.defaultView.frameElement.getBoundingClientRect();
			offsetX = fr.left;
			offsetY = fr.top;
		}
		const localX = r.left + r.width * rx;
		const localY = r.top + r.height * ry;
		const x = Math.max(1, Math.min(window.innerWidth - 1, offsetX + localX));
		const y = Math.max(1, Math.min(window.innerHeight - 1, offsetY + localY));
		const hit = ownerDoc.elementFromPoint(localX, localY);
		const hitMatches = !hit || hit === el || el.contains(hit) || hit.contains(el);
		return { x: Math.round(x), y: Math.round(y), width: r.width, height: r.height, hitMatches };
	};

	globalThis.__mbBridge = {
		resolveRect(nodeId, rx, ry) {
			const el = getElement(nodeId);
			if (!el) return { ok: false };
			try {
				el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
			} catch {}
			let pt = pointInElement(el, rx, ry);
			if (pt && !pt.hitMatches) {
				try {
					el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
				} catch {}
				pt = pointInElement(el, rx, ry);
			}
			if (!pt) return { ok: true, visible: false, tag: el.tagName };
			return {
				ok: true,
				visible: true,
				hitMatches: pt.hitMatches,
				x: pt.x,
				y: pt.y,
				tag: el.tagName,
				type: typeof el.type === 'string' ? el.type : ''
			};
		},

		clickFallback(nodeId) {
			const el = getElement(nodeId);
			if (!el) return false;
			try {
				el.click();
				return true;
			} catch {
				return false;
			}
		},

		focusNode(nodeId) {
			const el = getElement(nodeId);
			if (!el) return false;
			try {
				el.focus({ preventScroll: true });
				return true;
			} catch {
				return false;
			}
		},

		blurNode(nodeId) {
			const el = getElement(nodeId);
			if (!el) return false;
			try {
				el.blur();
				return true;
			} catch {
				return false;
			}
		},

		prepareInput(nodeId) {
			const el = getElement(nodeId);
			if (!el) return { ok: false };
			try {
				el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
				el.focus({ preventScroll: true });
			} catch {}
			const tag = el.tagName;
			const inputType = typeof el.type === 'string' ? el.type.toLowerCase() : '';
			if (tag === 'INPUT' && DIRECT_INPUT_TYPES.has(inputType)) {
				return { ok: true, useDirectSetter: true, hadValue: false };
			}
			const hadValue = el.isContentEditable
				? (el.textContent || '').length > 0
				: typeof el.value === 'string' && el.value.length > 0;
			if (hadValue) {
				try {
					(el.ownerDocument || document).execCommand('selectAll', false);
				} catch {}
			}
			return { ok: true, useDirectSetter: false, hadValue };
		},

		clearIfNotEmpty(nodeId) {
			const el = getElement(nodeId);
			if (!el) return;
			if (el.isContentEditable) {
				if ((el.textContent || '').length > 0) {
					el.textContent = '';
					el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
				}
				return;
			}
			if (typeof el.value === 'string' && el.value.length > 0) {
				setNativeValue(el, '');
			}
		},

		applyDirectValue(nodeId, value) {
			const el = getElement(nodeId);
			if (!el) return false;
			setNativeValue(el, value);
			return true;
		},

		prepareCheck(nodeId, checked) {
			const el = getElement(nodeId);
			if (!el) return { ok: false };
			if (Boolean(el.checked) === checked) return { ok: true, alreadyMatches: true };
			let target = el;
			let pt = pointInElement(target, 0.5, 0.5);
			if (!pt || !pt.hitMatches) {
				const id = el.getAttribute('id');
				const ownerDoc = el.ownerDocument || document;
				const label = (id ? ownerDoc.querySelector('label[for="' + CSS.escape(id) + '"]') : null) || el.closest('label');
				if (label) {
					target = label;
					try { target.scrollIntoView({ block: 'nearest', behavior: 'instant' }); } catch {}
					pt = pointInElement(target, 0.5, 0.5);
				}
			}
			if (pt) return { ok: true, alreadyMatches: false, visible: true, x: pt.x, y: pt.y };
			return { ok: true, alreadyMatches: false, visible: false };
		},

		ensureChecked(nodeId, checked) {
			const el = getElement(nodeId);
			if (!el || Boolean(el.checked) === checked) return;
			const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
			if (desc && typeof desc.set === 'function') {
				desc.set.call(el, checked);
			} else {
				el.checked = checked;
			}
			el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
			el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
		},

		setSelect(nodeId, indices) {
			const el = getElement(nodeId);
			if (!el || el.tagName !== 'SELECT') return false;
			const set = new Set(indices);
			for (let i = 0; i < el.options.length; i++) {
				el.options[i].selected = set.has(i);
			}
			el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
			el.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
			return true;
		},

		prepareSubmit(nodeId, submitterId) {
			if (submitterId) {
				const sub = getElement(submitterId);
				if (sub) {
					try { sub.scrollIntoView({ block: 'nearest', behavior: 'instant' }); } catch {}
					const pt = pointInElement(sub, 0.5, 0.5);
					if (pt) return { ok: true, clickX: pt.x, clickY: pt.y };
				}
			}
			const el = getElement(nodeId);
			if (!el) return { ok: false };
			const form = el.tagName === 'FORM' ? el : el.form || el.closest('form');
			if (!form) return { ok: false };
			const defaultBtn = form.querySelector('button[type="submit"]:not([disabled]), input[type="submit"]:not([disabled]), button:not([type]):not([disabled])');
			if (defaultBtn) {
				try { defaultBtn.scrollIntoView({ block: 'nearest', behavior: 'instant' }); } catch {}
				const pt = pointInElement(defaultBtn, 0.5, 0.5);
				if (pt) return { ok: true, clickX: pt.x, clickY: pt.y };
			}
			try {
				if (typeof form.requestSubmit === 'function') form.requestSubmit();
				else form.submit();
				return { ok: true, submitted: true };
			} catch {
				return { ok: false };
			}
		},

		scrollNode(nodeId, top, left) {
			if (String(nodeId) === '0') {
				window.scrollTo(left, top);
				return true;
			}
			const el = getElement(nodeId);
			if (!el) return false;
			el.scrollTo(left, top);
			return true;
		},

		async fetchAssetBase64(url) {
			try {
				let sameOrigin = false;
				try {
					sameOrigin = new URL(url, location.href).origin === location.origin;
				} catch {}
				let res = null;
				if (sameOrigin) {
					res = await fetch(url, { credentials: 'include' });
				} else {
					try {
						res = await fetch(url, { credentials: 'omit' });
					} catch {
						res = null;
					}
					if (!res || !res.ok) {
						res = await fetch(url, { credentials: 'include' });
					}
				}
				if (!res || !res.ok) return null;
				const buf = await res.arrayBuffer();
				if (buf.byteLength === 0 || buf.byteLength > ${MAX_SINGLE_ASSET_BYTES}) return null;
				const mime = (res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
				const bytes = new Uint8Array(buf);
				let bin = '';
				for (let i = 0; i < bytes.length; i += 0x8000) {
					bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
				}
				return { mime, b64: btoa(bin) };
			} catch {
				return null;
			}
		},

		forceSnapshot() {
			try {
				if (!captureBooted) {
					bootCapture();
				} else if (typeof window.__phantomStreamStart === 'function') {
					nidCache.clear();
					window.__phantomStreamStart();
				}
				setTimeout(scanCanvases, 100);
			} catch {}
		},

		handleControl(psType, payload) {
			try {
				if (psType === ${JSON.stringify(PS_CONTROL.START)}) {
					nidCache.clear();
					if (!captureBooted) bootCapture();
					else if (typeof window.__phantomStreamStart === 'function') window.__phantomStreamStart();
					return true;
				}
				if (typeof window.__phantomStreamHandleControl === 'function') {
					window.__phantomStreamHandleControl(psType, payload || {});
					return true;
				}
				return false;
			} catch {
				return false;
			}
		}
	};
})();`;
}

interface PendingAssetRequest {
	urls: Set<string>;
	mime: string;
	isAsset: boolean;
}

interface TrackedStylesheet {
	id: string;
	href: string;
	media?: string;
	disabled?: boolean;
	rawCss: string;
}

/**
 * Drives one isolated user's Moodle SSO session inside a dedicated incognito `BrowserContext`
 * over a shared Chromium `CdpMux`. Streams sanitized DOM snapshots & incremental diffs
 * (powered by PhantomStream `createCapture`), CDP-extracted CSS stylesheets, and binary
 * image/font assets to the client, while relaying whitelisted DOM interactions back via
 * trusted CDP `Input.*`.
 */
export class MoodleRemoteSession {
	readonly #cdp: CdpMux;
	readonly #onClosed: () => void;
	/** One per launch: an answer to an earlier one is no answer. */
	#passport: string;
	readonly #sessionTtlMs: number;
	readonly #idleTimeoutMs: number;
	readonly #standbyTtlMs: number;

	#client: ClientSocket | undefined;
	#onAttachedClosed: (() => void) | undefined;
	#viewport: ViewportSpec;
	#cdpReady = false;
	#browserContextId: string | undefined;
	#targetId: string | undefined;
	#sessionId: string | undefined;
	#topFrameId: string | undefined;
	#mirrorContextId: number | undefined;
	#currentUrl = LAUNCH_URL_PREFIX;
	#docSeq = 1;
	#readySent = false;
	#closed = false;
	/** The launch is being repeated, out of the student's sight. */
	#repeating = false;
	#repeatTimer: ReturnType<typeof setTimeout> | undefined;
	#repeatPageTimer: ReturnType<typeof setTimeout> | undefined;
	readonly #answers = new Set<string>();
	#lastActivity = Date.now();
	#ttlTimer: ReturnType<typeof setTimeout> | undefined;
	#idleInterval: ReturnType<typeof setInterval> | undefined;
	#standbyTimer: ReturnType<typeof setTimeout> | undefined;
	#readyFallbackTimer: ReturnType<typeof setTimeout> | undefined;
	#unsubCdpClose: (() => void) | undefined;

	// Per-session asset streaming state (server never retains binary buffers after send).
	readonly #pendingRequests = new Map<string, PendingAssetRequest>();
	readonly #sentAssetUrls = new Set<string>();
	readonly #fetchingAssetUrls = new Set<string>();
	#totalAssetBytes = 0;

	// Standby pre-navigation buffers (flushed once and cleared immediately when a client attaches).
	#standbyStatus: Extract<ServerBrowserMessage, { type: 'status' }>['phase'] = 'starting';
	#standbyNav: Extract<ServerBrowserMessage, { type: 'nav' }> | null = null;
	readonly #standbyStylesheets = new Map<
		string,
		Extract<ServerBrowserMessage, { type: 'dom_stylesheet' }>
	>();
	readonly #standbyCanvases = new Map<
		string,
		Extract<ServerBrowserMessage, { type: 'dom_canvas' }>
	>();
	readonly #standbyAssets: Uint8Array[] = [];
	#standbySnapshot: Extract<ServerBrowserMessage, { type: 'ps_message' }> | null = null;
	readonly #standbyPostSnapshot: Array<Extract<ServerBrowserMessage, { type: 'ps_message' }>> = [];

	// Per-document stylesheet & password-node sanitization state.
	readonly #sheetsById = new Map<string, TrackedStylesheet>();
	readonly #sheetsByHref = new Map<string, string>();
	readonly #urlRedirectAliases = new Map<string, Set<string>>();
	readonly #passwordNodeIds = new Set<string>();

	// Attached cross-origin iframe (OOPIF) child session IDs.
	readonly #childSessionIds = new Set<string>();

	// Strict FIFO chain for remote actions so typing + submit never races.
	#actionChain: Promise<void> = Promise.resolve();

	constructor(options: MoodleRemoteSessionOptions) {
		this.#cdp = options.cdp;
		this.#client = options.client;
		this.#viewport = clampViewport(options.viewport);
		this.#sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
		this.#idleTimeoutMs = options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS;
		this.#standbyTtlMs = options.standbyTtlMs ?? DEFAULT_STANDBY_TTL_MS;
		this.#onClosed = options.onClosed;
		this.#passport = randomHex(16);
	}

	get closed(): boolean {
		return this.#closed;
	}

	get claimed(): boolean {
		return this.#client !== undefined;
	}

	get ready(): boolean {
		return this.#readySent;
	}

	async start(): Promise<void> {
		if (this.#client) {
			this.#bindClientLifecycle(this.#client);
		} else {
			this.#standbyTimer = setTimeout(() => {
				void this.dispose();
			}, this.#standbyTtlMs);
		}
		this.#unsubCdpClose = this.#cdp.onClose(() => {
			this.#sendError('browser_unavailable', 'The remote browser disconnected.');
			void this.dispose();
		});

		try {
			this.#sendJson({ type: 'status', phase: 'starting' });

			const ctx = await this.#cdp.send<{ browserContextId: string }>(
				'Target.createBrowserContext',
				{
					disposeOnDetach: true
				}
			);
			this.#browserContextId = ctx.browserContextId;

			await this.#cdp
				.send('Browser.setDownloadBehavior', {
					behavior: 'deny',
					browserContextId: this.#browserContextId
				})
				.catch(() => {});

			const target = await this.#cdp.send<{ targetId: string }>('Target.createTarget', {
				url: 'about:blank',
				browserContextId: this.#browserContextId,
				width: this.#viewport.width,
				height: this.#viewport.height
			});
			this.#targetId = target.targetId;

			const attached = await this.#cdp.send<{ sessionId: string }>('Target.attachToTarget', {
				targetId: this.#targetId,
				flatten: true
			});
			this.#sessionId = attached.sessionId;

			const mirrorScript = buildMirrorAgentScript();

			await Promise.all([
				this.#tab('Page.enable'),
				this.#tab('Network.enable'),
				this.#tab('Runtime.enable'),
				this.#tab('DOM.enable'),
				this.#tab('CSS.enable'),
				this.#applyUserAgent(),
				this.#applyViewport(),
				this.#tab('Network.setBlockedURLs', { urls: [...BLOCKED_ASSET_PATTERNS] }),
				this.#tab('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_BOOTSTRAP_SCRIPT }),
				this.#tab('Runtime.addBinding', {
					name: '__mbPsEmit',
					executionContextName: MIRROR_WORLD_NAME
				}),
				this.#tab('Runtime.addBinding', {
					name: '__mbCanvas',
					executionContextName: MIRROR_WORLD_NAME
				}),
				this.#tab('Page.addScriptToEvaluateOnNewDocument', {
					source: mirrorScript,
					worldName: MIRROR_WORLD_NAME
				}),
				this.#tab('Target.setAutoAttach', {
					autoAttach: true,
					waitForDebuggerOnStart: false,
					flatten: true
				}).catch(() => {}),
				this.#tab('Fetch.enable', {
					patterns: [{ urlPattern: `${LAUNCH_URL_PREFIX}*`, requestStage: 'Response' }]
				})
			]);
			this.#cdpReady = true;

			const frameTree = await this.#tab<{ frameTree?: { frame?: { id?: string } } }>(
				'Page.getFrameTree'
			);
			this.#topFrameId = frameTree.frameTree?.frame?.id;

			this.#wireCdpEvents();

			this.#sendJson({ type: 'status', phase: 'navigating' });

			this.#readyFallbackTimer = setTimeout(() => {
				if (!this.#readySent && !this.#closed) {
					void this.#evalInMirror('globalThis.__mbBridge?.forceSnapshot()');
				}
			}, READY_FALLBACK_MS);

			await this.#navigateLaunch();
		} catch (err) {
			if (!this.#closed) {
				this.#sendError(
					'navigation_failed',
					err instanceof Error ? err.message : 'Could not open UniMiB sign-in.'
				);
				await this.dispose();
			}
		}
	}

	/**
	 * Exclusively claims a pre-navigated standby session for one connecting user, immediately
	 * flushing all buffered assets, stylesheets, and DOM snapshot over the WebSocket while
	 * adapting the remote tab's viewport to match the client.
	 */
	attachClient(client: ClientSocket, viewport: ViewportSpec, onClosed?: () => void): boolean {
		if (this.#closed || this.#client !== undefined) return false;
		if (client.readyState !== 1) return false;

		clearTimeout(this.#standbyTimer);
		this.#standbyTimer = undefined;
		this.#client = client;
		this.#onAttachedClosed = onClosed;
		this.#bindClientLifecycle(client);

		const nextViewport = clampViewport(viewport);
		const crossedMobileBreakpoint = nextViewport.width < 600 !== this.#viewport.width < 600;
		const needsResize =
			nextViewport.width !== this.#viewport.width ||
			nextViewport.height !== this.#viewport.height ||
			nextViewport.dpr !== this.#viewport.dpr;
		// Update immediately so an in-flight `start()` applies the real client viewport/UA if not yet set.
		this.#viewport = nextViewport;

		// Flush buffered standby state immediately and release buffers so zero extra RAM is retained.
		const nav = this.#standbyNav;
		const assets = this.#standbyAssets.splice(0);
		const sheets = [...this.#standbyStylesheets.values()];
		const snapshot = this.#standbySnapshot;
		const postMutations = this.#standbyPostSnapshot.splice(0);
		const canvases = [...this.#standbyCanvases.values()];
		this.#clearStandbyBuffers();

		if (nav) this.#sendJson(nav);
		for (const frame of assets) {
			if (this.#client?.readyState === 1) {
				try {
					this.#client.send(frame);
				} catch {
					// Ignore closing socket.
				}
			}
		}
		for (const sheet of sheets) this.#sendJson(sheet);

		if (snapshot) {
			this.#sendJson({ type: 'status', phase: 'ready' });
			const patchedSnapshot: Extract<ServerBrowserMessage, { type: 'ps_message' }> = {
				...snapshot,
				payload: {
					...snapshot.payload,
					viewportWidth: nextViewport.width,
					viewportHeight: nextViewport.height
				}
			};
			this.#sendJson(patchedSnapshot);
			for (const mut of postMutations) this.#sendJson(mut);
			for (const canvas of canvases) this.#sendJson(canvas);
		} else {
			this.#sendJson({ type: 'status', phase: this.#standbyStatus });
		}

		if (needsResize && this.#cdpReady) {
			this.#enqueueAction(async () => {
				if (!this.#sessionId || this.#closed) return;
				if (crossedMobileBreakpoint) {
					await this.#applyUserAgent().catch(() => {});
				}
				await this.#applyViewport().catch(() => {});
				await this.#tab('Runtime.evaluate', {
					expression: 'window.dispatchEvent(new Event("resize"))'
				}).catch(() => {});
			});
		}

		return true;
	}

	async dispose(): Promise<void> {
		if (this.#closed) return;
		this.#closed = true;
		clearTimeout(this.#ttlTimer);
		clearInterval(this.#idleInterval);
		clearTimeout(this.#standbyTimer);
		clearTimeout(this.#readyFallbackTimer);
		clearTimeout(this.#repeatTimer);
		clearTimeout(this.#repeatPageTimer);
		this.#unsubCdpClose?.();
		this.#clearStandbyBuffers();

		for (const childSid of this.#childSessionIds) {
			this.#cdp.clearSession(childSid);
		}
		this.#childSessionIds.clear();

		if (this.#sessionId) {
			this.#cdp.clearSession(this.#sessionId);
		}
		if (this.#targetId) {
			await this.#cdp.send('Target.closeTarget', { targetId: this.#targetId }).catch(() => {});
		}
		if (this.#browserContextId) {
			await this.#cdp
				.send('Target.disposeBrowserContext', { browserContextId: this.#browserContextId })
				.catch(() => {});
		}
		try {
			this.#client?.close(1000, 'session_closed');
		} catch {
			// Ignore close errors.
		}
		this.#onClosed();
		this.#onAttachedClosed?.();
	}

	#bindClientLifecycle(client: ClientSocket): void {
		this.#lastActivity = Date.now();
		client.addEventListener('message', (ev) => void this.#onClientMessage(ev.data));
		client.addEventListener('close', () => void this.dispose());
		client.addEventListener('error', () => void this.dispose());

		this.#ttlTimer = setTimeout(() => {
			this.#sendError('session_timeout', 'The sign-in session timed out.');
			void this.dispose();
		}, this.#sessionTtlMs);

		this.#idleInterval = setInterval(() => {
			if (Date.now() - this.#lastActivity > this.#idleTimeoutMs) {
				this.#sendError('idle_timeout', 'The sign-in session closed due to inactivity.');
				void this.dispose();
			}
		}, 10_000);
	}

	#clearStandbyBuffers(): void {
		this.#standbyNav = null;
		this.#standbyStylesheets.clear();
		this.#standbyCanvases.clear();
		this.#standbyAssets.length = 0;
		this.#standbySnapshot = null;
		this.#standbyPostSnapshot.length = 0;
	}

	#wireCdpEvents(): void {
		const sid = this.#sessionId!;

		// 1. Intercept HTTP 302/303 Location: mybicocca://token=... on launch.php
		this.#cdp.onEvent(sid, 'Fetch.requestPaused', (ev) => {
			void this.#handleFetchPaused(ev);
		});

		// 2. Fallback interception if launch.php triggers client-side navigation to mybicocca://
		this.#cdp.onEvent(sid, 'Page.frameRequestedNavigation', (ev) => {
			const url = typeof ev.url === 'string' ? ev.url : '';
			if (url.startsWith(CALLBACK_PREFIX)) {
				void this.#completeFromCallbackUrl(url);
			}
		});

		// 3. Track top-frame navigations for trusted domain bar + document generation resets
		this.#cdp.onEvent(sid, 'Page.frameNavigated', (ev) => {
			const frame = ev.frame as { id?: string; parentId?: string; url?: string } | undefined;
			if (!frame || frame.parentId || typeof frame.url !== 'string') return;
			if (frame.id) this.#topFrameId = frame.id;
			void this.#handleTopFrameNavigated(frame.url);
		});

		this.#cdp.onEvent(sid, 'Page.loadEventFired', () => {
			void this.#handlePageLoad();
		});

		// 4. Track our isolated mirror execution context
		this.#cdp.onEvent(sid, 'Runtime.executionContextCreated', (ev) => {
			const ctx = ev.context as
				| { id?: number; name?: string; auxData?: { frameId?: string; isDefault?: boolean } }
				| undefined;
			if (
				ctx &&
				typeof ctx.id === 'number' &&
				ctx.name === MIRROR_WORLD_NAME &&
				ctx.auxData?.isDefault === false &&
				(!this.#topFrameId || ctx.auxData?.frameId === this.#topFrameId)
			) {
				this.#mirrorContextId = ctx.id;
			}
		});

		this.#cdp.onEvent(sid, 'Runtime.executionContextDestroyed', (ev) => {
			if (ev.executionContextId === this.#mirrorContextId) {
				this.#mirrorContextId = undefined;
			}
		});

		this.#cdp.onEvent(sid, 'Runtime.executionContextsCleared', () => {
			this.#mirrorContextId = undefined;
		});

		// 5. Receive PhantomStream snapshots/mutations and live <canvas> QR snapshots via Runtime.bindingCalled
		this.#cdp.onEvent(sid, 'Runtime.bindingCalled', (ev) => {
			const name = ev.name;
			const payload = ev.payload;
			if (typeof payload !== 'string') return;
			if (name === '__mbPsEmit') {
				this.#handlePhantomStreamPayload(payload);
			} else if (name === '__mbCanvas') {
				this.#handleCanvasPayload(payload);
			}
		});

		// 6. CDP CSS stylesheet extraction (bypasses CORS `cssRules` restriction on external stylesheets)
		this.#cdp.onEvent(sid, 'CSS.styleSheetAdded', (ev) => {
			void this.#handleStyleSheetAdded(ev);
		});

		this.#cdp.onEvent(sid, 'CSS.styleSheetChanged', (ev) => {
			const styleSheetId = typeof ev.styleSheetId === 'string' ? ev.styleSheetId : '';
			if (styleSheetId) void this.#handleStyleSheetChanged(styleSheetId);
		});

		// 7. CDP Network capture for images & fonts (including cookie-gated QR codes & 301 redirects)
		this.#wireAssetNetworkListeners(sid);

		// 8. Auto-attach cross-origin iframes (OOPIFs) so asset & CSS capture cover them too
		this.#cdp.onEvent(sid, 'Target.attachedToTarget', (ev) => {
			const childSid = typeof ev.sessionId === 'string' ? ev.sessionId : '';
			const info = ev.targetInfo as { type?: string } | undefined;
			if (!childSid || info?.type !== 'iframe') return;
			this.#childSessionIds.add(childSid);
			void this.#setupChildIframeSession(childSid);
		});

		this.#cdp.onEvent(sid, 'Target.detachedFromTarget', (ev) => {
			const childSid = typeof ev.sessionId === 'string' ? ev.sessionId : '';
			if (childSid && this.#childSessionIds.delete(childSid)) {
				this.#cdp.clearSession(childSid);
			}
		});
	}

	async #setupChildIframeSession(childSid: string): Promise<void> {
		try {
			await Promise.all([
				this.#cdp.send('Page.enable', {}, childSid),
				this.#cdp.send('Network.enable', {}, childSid),
				this.#cdp.send('DOM.enable', {}, childSid),
				this.#cdp.send('CSS.enable', {}, childSid),
				this.#cdp.send('Network.setBlockedURLs', { urls: [...BLOCKED_ASSET_PATTERNS] }, childSid)
			]);
			this.#wireAssetNetworkListeners(childSid);
			this.#cdp.onEvent(childSid, 'CSS.styleSheetAdded', (ev) => {
				void this.#handleStyleSheetAdded(ev, childSid);
			});
		} catch {
			// Child iframe may close mid-attach.
		}
	}

	#wireAssetNetworkListeners(sessionId: string): void {
		this.#cdp.onEvent(sessionId, 'Network.requestWillBeSent', (ev) => {
			const requestId = typeof ev.requestId === 'string' ? ev.requestId : '';
			if (!requestId) return;
			const req = ev.request as { url?: string } | undefined;
			const redirect = ev.redirectResponse as { url?: string } | undefined;
			let entry = this.#pendingRequests.get(requestId);
			if (!entry) {
				entry = { urls: new Set(), mime: '', isAsset: false };
				this.#pendingRequests.set(requestId, entry);
			}
			if (typeof redirect?.url === 'string') {
				const fromUrl = stripUrlFragment(redirect.url).clean;
				entry.urls.add(fromUrl);
				if (typeof req?.url === 'string' && /^https?:/i.test(req.url)) {
					const toUrl = stripUrlFragment(req.url).clean;
					let aliases = this.#urlRedirectAliases.get(toUrl);
					if (!aliases) {
						aliases = new Set();
						this.#urlRedirectAliases.set(toUrl, aliases);
					}
					aliases.add(fromUrl);
					// Propagate multi-hop redirect chains cleanly.
					const prior = this.#urlRedirectAliases.get(fromUrl);
					if (prior) {
						for (const p of prior) aliases.add(p);
					}
				}
			}
			if (typeof req?.url === 'string' && /^https?:/i.test(req.url)) {
				entry.urls.add(stripUrlFragment(req.url).clean);
			}
		});

		this.#cdp.onEvent(sessionId, 'Network.responseReceived', (ev) => {
			const requestId = typeof ev.requestId === 'string' ? ev.requestId : '';
			const res = ev.response as { url?: string; mimeType?: string; status?: number } | undefined;
			const resType = typeof ev.type === 'string' ? ev.type : '';
			if (!requestId || !res) return;
			const status = typeof res.status === 'number' ? res.status : 0;
			if (status < 200 || status >= 400) {
				this.#pendingRequests.delete(requestId);
				return;
			}
			const mime = (res.mimeType ?? '').split(';')[0].trim().toLowerCase();
			const url = typeof res.url === 'string' ? res.url : '';
			if (!isStreamableAsset(resType, mime, url)) {
				this.#pendingRequests.delete(requestId);
				return;
			}
			let entry = this.#pendingRequests.get(requestId);
			if (!entry) {
				entry = { urls: new Set(), mime, isAsset: true };
				this.#pendingRequests.set(requestId, entry);
			}
			if (url && /^https?:/i.test(url)) entry.urls.add(stripUrlFragment(url).clean);
			entry.mime = mime || guessMimeFromUrl(url);
			entry.isAsset = true;
		});

		this.#cdp.onEvent(sessionId, 'Network.loadingFinished', (ev) => {
			const requestId = typeof ev.requestId === 'string' ? ev.requestId : '';
			const entry = this.#pendingRequests.get(requestId);
			if (!requestId || !entry) return;
			this.#pendingRequests.delete(requestId);
			if (!entry.isAsset || entry.urls.size === 0) return;

			const unsent = [...entry.urls].filter((u) => !this.#sentAssetUrls.has(u));
			if (unsent.length === 0) return;
			void this.#streamNetworkAsset(sessionId, requestId, [...entry.urls], entry.mime);
		});

		this.#cdp.onEvent(sessionId, 'Network.loadingFailed', (ev) => {
			const requestId = typeof ev.requestId === 'string' ? ev.requestId : '';
			if (requestId) this.#pendingRequests.delete(requestId);
		});
	}

	async #streamNetworkAsset(
		sessionId: string,
		requestId: string,
		urls: string[],
		mime: string
	): Promise<void> {
		if (this.#closed || this.#totalAssetBytes >= MAX_SESSION_ASSET_BYTES) return;
		try {
			const res = await this.#cdp.send<{ body?: string; base64Encoded?: boolean }>(
				'Network.getResponseBody',
				{ requestId },
				sessionId
			);
			if (res.body) {
				const bytes = res.base64Encoded
					? base64ToUint8Array(res.body)
					: new TextEncoder().encode(res.body);
				this.#sendAssetBytes(urls, mime, bytes);
				return;
			}
		} catch {
			// Chromium frequently evicts Font/cached response buffers before `Network.getResponseBody`.
		}
		// Fallback to in-page `fetch()` (hits browser cache) for resources Chromium actually loaded.
		const fetchUrl = urls[urls.length - 1];
		if (!fetchUrl || this.#fetchingAssetUrls.has(fetchUrl)) return;
		this.#fetchingAssetUrls.add(fetchUrl);
		try {
			const result = await this.#evalInMirror<{ mime?: string; b64?: string } | null>(
				`globalThis.__mbBridge?.fetchAssetBase64(${JSON.stringify(fetchUrl)})`,
				true
			);
			if (result?.b64) {
				this.#sendAssetBytes(
					urls,
					result.mime || mime || guessMimeFromUrl(fetchUrl),
					base64ToUint8Array(result.b64)
				);
			}
		} finally {
			this.#fetchingAssetUrls.delete(fetchUrl);
		}
	}

	#sendAssetBytes(urls: string[], mime: string, bytes: Uint8Array): void {
		if (this.#closed || this.#repeating) return;
		if (this.#client && this.#client.readyState !== 1) return;
		if (bytes.byteLength === 0 || bytes.byteLength > MAX_SINGLE_ASSET_BYTES) return;
		if (this.#totalAssetBytes + bytes.byteLength > MAX_SESSION_ASSET_BYTES) return;
		const freshUrls = urls.filter((u) => !this.#sentAssetUrls.has(u));
		if (freshUrls.length === 0) return;
		this.#totalAssetBytes += bytes.byteLength;
		for (const u of urls) this.#sentAssetUrls.add(u);
		const frame = packAssetFrame({ urls, mime: mime || 'application/octet-stream' }, bytes);
		if (!this.#client) {
			this.#standbyAssets.push(frame);
			return;
		}
		try {
			this.#client.send(frame);
		} catch {
			// Ignore closing socket.
		}
	}

	#ensureAssetsSent(urls: string[]): void {
		for (const rawUrl of urls) {
			const clean = stripUrlFragment(rawUrl).clean;
			if (
				!clean ||
				this.#sentAssetUrls.has(clean) ||
				this.#fetchingAssetUrls.has(clean) ||
				this.#totalAssetBytes >= MAX_SESSION_ASSET_BYTES
			) {
				continue;
			}
			this.#fetchingAssetUrls.add(clean);
			void this.#fetchAssetViaPage(clean).finally(() => {
				this.#fetchingAssetUrls.delete(clean);
			});
		}
	}

	async #fetchAssetViaPage(url: string): Promise<void> {
		if (this.#closed || this.#sentAssetUrls.has(url)) return;
		// Brief yield so an in-flight `Network.loadingFinished` delivers the body first if active.
		await new Promise((r) => setTimeout(r, 120));
		if (this.#closed || this.#sentAssetUrls.has(url)) return;
		const result = await this.#evalInMirror<{ mime?: string; b64?: string } | null>(
			`globalThis.__mbBridge?.fetchAssetBase64(${JSON.stringify(url)})`,
			true
		);
		if (!result?.b64) return;
		this.#sendAssetBytes(
			[url],
			result.mime || guessMimeFromUrl(url),
			base64ToUint8Array(result.b64)
		);
	}

	async #handleStyleSheetAdded(
		ev: Record<string, unknown>,
		sessionId: string = this.#sessionId!
	): Promise<void> {
		if (this.#closed) return;
		const header = ev.header as
			| {
					styleSheetId?: string;
					origin?: string;
					sourceURL?: string;
					disabled?: boolean;
					isInline?: boolean;
					title?: string;
			  }
			| undefined;
		if (!header || header.origin !== 'regular' || !header.styleSheetId) return;
		const href = typeof header.sourceURL === 'string' ? header.sourceURL : '';
		// Only fetch external stylesheets (or dynamic non-inline sheets); inline <style> travels in PhantomStream CSSOM.
		if (header.isInline && !href) return;

		try {
			const textRes = await this.#cdp.send<{ text?: string }>(
				'CSS.getStyleSheetText',
				{ styleSheetId: header.styleSheetId },
				sessionId
			);
			const rawCss = typeof textRes.text === 'string' ? textRes.text : '';
			if (!rawCss) return;

			if (href) this.#sheetsByHref.set(href, rawCss);
			this.#sheetsById.set(header.styleSheetId, {
				id: header.styleSheetId,
				href,
				disabled: Boolean(header.disabled),
				rawCss
			});

			const rewritten = rewriteCssUrls(rawCss, href || this.#currentUrl, (u) =>
				this.#sheetsByHref.get(u)
			);

			// Push stylesheet to client so external <link> sheets mount into PhantomStream's ordered
			// `<style data-ps-style-source-id>` slots with zero external client fetches.
			const aliasSet = href
				? this.#urlRedirectAliases.get(stripUrlFragment(href).clean)
				: undefined;
			const aliases = aliasSet && aliasSet.size > 0 ? [...aliasSet] : undefined;
			this.#sendJson({
				type: 'dom_stylesheet',
				docSeq: this.#docSeq,
				sheetId: header.styleSheetId,
				href,
				...(aliases ? { aliases } : {}),
				css: rewritten.css,
				disabled: Boolean(header.disabled)
			});
		} catch {
			// Stylesheet may be disposed mid-navigation.
		}
	}

	async #handleStyleSheetChanged(styleSheetId: string): Promise<void> {
		if (this.#closed) return;
		const tracked = this.#sheetsById.get(styleSheetId);
		if (!tracked) return;
		try {
			const textRes = await this.#tab<{ text?: string }>('CSS.getStyleSheetText', {
				styleSheetId
			});
			const rawCss = typeof textRes.text === 'string' ? textRes.text : '';
			const href = tracked.href || this.#currentUrl;
			tracked.rawCss = rawCss;
			if (tracked.href) this.#sheetsByHref.set(tracked.href, rawCss);

			const rewritten = rewriteCssUrls(rawCss, href, (u) => this.#sheetsByHref.get(u));

			this.#sendJson({
				type: 'dom_stylesheet',
				docSeq: this.#docSeq,
				sheetId: styleSheetId,
				href,
				css: rewritten.css,
				disabled: tracked.disabled ?? false
			});
		} catch {
			// Ignore disposed stylesheets.
		}
	}

	#handlePhantomStreamPayload(rawPayload: string): void {
		if (this.#closed) return;
		let parsed: { type?: unknown; payload?: unknown };
		try {
			parsed = JSON.parse(rawPayload) as { type?: unknown; payload?: unknown };
		} catch {
			return;
		}
		const psType = typeof parsed.type === 'string' ? parsed.type : '';
		const payload =
			parsed.payload && typeof parsed.payload === 'object'
				? (parsed.payload as Record<string, unknown>)
				: null;
		if (!psType || !payload) return;

		if (psType === PS_STREAM.SNAPSHOT) {
			this.#passwordNodeIds.clear();
		}

		const transformed = transformPhantomStreamMessage(psType, payload, {
			baseUrl: this.#currentUrl,
			lookupStylesheet: (href) => this.#sheetsByHref.get(href),
			passwordNodeIds: this.#passwordNodeIds
		});
		if (!transformed.payload) return;

		this.#ensureAssetsSent(transformed.referencedUrls);

		if (
			psType === PS_STREAM.SNAPSHOT &&
			!this.#readySent &&
			!this.#currentUrl.startsWith(LAUNCH_URL_PREFIX)
		) {
			this.#readySent = true;
			clearTimeout(this.#readyFallbackTimer);
			this.#sendJson({ type: 'status', phase: 'ready' });
		}

		this.#sendJson({
			type: 'ps_message',
			docSeq: this.#docSeq,
			psType: transformed.psType,
			payload: transformed.payload
		});
	}

	#handleCanvasPayload(rawPayload: string): void {
		if (this.#closed) return;
		try {
			const parsed = JSON.parse(rawPayload) as { nodeId?: unknown; dataUrl?: unknown };
			const nodeId = typeof parsed.nodeId === 'string' ? parsed.nodeId : '';
			if (
				nodeId &&
				typeof parsed.dataUrl === 'string' &&
				parsed.dataUrl.startsWith('data:image/png;base64,') &&
				parsed.dataUrl.length <= MAX_CANVAS_DATA_URL_LEN
			) {
				this.#sendJson({
					type: 'dom_canvas',
					docSeq: this.#docSeq,
					nodeId,
					dataUrl: parsed.dataUrl
				});
			}
		} catch {
			// Ignore malformed canvas payload.
		}
	}

	async #handleFetchPaused(ev: Record<string, unknown>): Promise<void> {
		const requestId = typeof ev.requestId === 'string' ? ev.requestId : '';
		if (!requestId) return;
		const headers = Array.isArray(ev.responseHeaders)
			? (ev.responseHeaders as Array<{ name?: string; value?: string }>)
			: [];
		const loc = headers.find((h) => h.name?.toLowerCase() === 'location')?.value ?? '';

		if (loc.startsWith(CALLBACK_PREFIX)) {
			await this.#tab('Fetch.failRequest', { requestId, errorReason: 'Aborted' }).catch(() => {});
			await this.#completeFromCallbackUrl(loc);
			return;
		}
		await this.#tab('Fetch.continueResponse', { requestId }).catch(() => {});
	}

	async #handleTopFrameNavigated(url: string): Promise<void> {
		clearTimeout(this.#repeatPageTimer);
		if (url.startsWith(CALLBACK_PREFIX)) {
			await this.#completeFromCallbackUrl(url);
			return;
		}
		try {
			const parsed = new URL(url);
			if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
			this.#currentUrl = url;
			this.#docSeq++;
			this.#sheetsById.clear();
			this.#sheetsByHref.clear();
			this.#passwordNodeIds.clear();
			if (!this.#client) {
				this.#standbyStylesheets.clear();
				this.#standbyCanvases.clear();
				this.#standbySnapshot = null;
				this.#standbyPostSnapshot.length = 0;
			}

			let canGoBack = false;
			try {
				const hist = await this.#tab<{
					currentIndex?: number;
					entries?: Array<{ url?: string }>;
				}>('Page.getNavigationHistory');
				const idx = typeof hist.currentIndex === 'number' ? hist.currentIndex : 0;
				const prevUrl = idx > 0 ? (hist.entries?.[idx - 1]?.url ?? '') : '';
				canGoBack = idx > 0 && prevUrl.startsWith('http') && !prevUrl.startsWith(LAUNCH_URL_PREFIX);
			} catch {
				// Ignore history lookup failures mid-navigation.
			}

			this.#sendJson({
				type: 'nav',
				url: parsed.origin + parsed.pathname,
				host: parsed.hostname,
				externalIdp: !UNIMIB_LOGIN_HOSTS.has(parsed.hostname),
				canGoBack
			});
		} catch {
			// Ignore about:blank or non-URL frames.
		}
	}

	async #handlePageLoad(): Promise<void> {
		if (this.#closed) return;
		try {
			const res = await this.#tab<{ result?: { value?: string } }>('Runtime.evaluate', {
				expression: `JSON.stringify({
					href: location.href,
					callbackHref: document.querySelector('a[href^="${CALLBACK_PREFIX}"]')?.getAttribute('href') || ''
				})`,
				returnByValue: true
			});
			const info = JSON.parse(res.result?.value ?? '{}') as {
				href?: string;
				callbackHref?: string;
			};

			if (info.callbackHref && info.callbackHref.startsWith(CALLBACK_PREFIX)) {
				await this.#completeFromCallbackUrl(info.callbackHref);
				return;
			}

			const href = info.href ?? '';
			// One of a sign-in's pages goes on by itself: one that stays is a form to fill in.
			if (this.#repeating && !this.#closed) {
				clearTimeout(this.#repeatPageTimer);
				this.#repeatPageTimer = setTimeout(() => void this.#failRepeat(), REPEAT_PAGE_MS);
				return;
			}
			if (href && !href.startsWith(LAUNCH_URL_PREFIX) && !this.#readySent) {
				await this.#evalInMirror('globalThis.__mbBridge?.forceSnapshot()');
			}
		} catch {
			// Navigation mid-flight can cancel evaluate.
		}
	}

	async #completeFromCallbackUrl(url: string): Promise<void> {
		// Heard of in more ways than one, each is taken once.
		if (this.#closed || this.#answers.has(url)) return;
		this.#answers.add(url);
		this.#sendJson({ type: 'status', phase: 'completing' });
		const encoded = url.slice(CALLBACK_PREFIX.length);
		const verified = verifyAndParseLaunchToken(encoded, MOODLE_SITE_URL, this.#passport);
		if (!verified) {
			this.#sendError('invalid_token', 'Moodle returned an invalid or unverifiable sign-in token.');
			await this.dispose();
			return;
		}
		const { wsToken, privateToken } = verified;
		if (privateToken === null) return this.#repeatLaunch();
		this.#sendJson({ type: 'auth_success', wsToken, privateToken });
		await this.dispose();
	}

	/**
	 * Moodle gives the private token only right after a sign-in to itself. So its session is dropped, and
	 * only its own, and the launch made again: the university's, still open, signs in to it anew without
	 * the student. Once; a page that waits for them ends it, and nobody is asked twice.
	 */
	async #repeatLaunch(): Promise<void> {
		if (this.#repeating) return this.#failRepeat();
		this.#repeating = true;
		this.#repeatTimer = setTimeout(() => void this.#failRepeat(), REPEAT_LIMIT_MS);
		try {
			const { cookies = [] } = await this.#tab<{
				cookies?: Array<{ name: string; domain: string; path: string }>;
			}>('Network.getCookies', { urls: [MOODLE_SITE_URL] });
			const host = new URL(MOODLE_SITE_URL).hostname;
			for (const { name, domain, path } of cookies) {
				if (domain.replace(/^\./, '') !== host) continue;
				await this.#tab('Network.deleteCookies', { name, domain, path });
			}
			this.#passport = randomHex(16);
			await this.#navigateLaunch();
		} catch {
			await this.#failRepeat();
		}
	}

	async #failRepeat(): Promise<void> {
		if (this.#closed) return;
		this.#sendError('no_private_token', 'Moodle gave no private token.');
		await this.dispose();
	}

	async #navigateLaunch(): Promise<void> {
		const url = `${LAUNCH_URL_PREFIX}?service=moodle_mobile_app&passport=${this.#passport}&urlscheme=${CUSTOM_SCHEME}`;
		await this.#tab('Page.navigate', { url });
	}

	async #applyUserAgent(): Promise<void> {
		const mobile = this.#viewport.width < 600;
		const userAgent = mobile
			? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'
			: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';
		await this.#tab('Emulation.setUserAgentOverride', {
			userAgent,
			acceptLanguage: 'it-IT,it;q=0.9,en-US;q=0.8,en;q=0.7',
			platform: mobile ? 'Linux armv8l' : 'Win32'
		});
	}

	async #applyViewport(): Promise<void> {
		await this.#tab('Emulation.setDeviceMetricsOverride', {
			width: this.#viewport.width,
			height: this.#viewport.height,
			deviceScaleFactor: this.#viewport.dpr,
			mobile: this.#viewport.width < 600
		});
	}

	async #onClientMessage(raw: unknown): Promise<void> {
		if (this.#closed || typeof raw !== 'string') return;
		this.#lastActivity = Date.now();
		const msg = parseClientMessage(raw);
		if (!msg) return;
		if (msg.type === 'ping' || this.#repeating) return;

		this.#enqueueAction(() => this.#executeClientAction(msg));
	}

	#enqueueAction(task: () => Promise<void>): void {
		this.#actionChain = this.#actionChain
			.then(() => (this.#closed ? undefined : task()))
			.catch(() => {});
	}

	async #executeClientAction(msg: ClientBrowserMessage): Promise<void> {
		switch (msg.type) {
			case 'dom_click': {
				if (msg.docSeq !== this.#docSeq) return;
				const nidArg = JSON.stringify(msg.nodeId);
				const res = await this.#evalInMirror<{
					ok?: boolean;
					visible?: boolean;
					hitMatches?: boolean;
					x?: number;
					y?: number;
				}>(`globalThis.__mbBridge?.resolveRect(${nidArg}, ${msg.rx}, ${msg.ry})`);
				if (!res?.ok) return;
				if (res.visible && typeof res.x === 'number' && typeof res.y === 'number') {
					await this.#dispatchTrustedClick(res.x, res.y, msg.button ?? 'left', msg.clickCount ?? 1);
				} else {
					await this.#evalInMirror(`globalThis.__mbBridge?.clickFallback(${nidArg})`);
				}
				return;
			}

			case 'dom_input': {
				if (msg.docSeq !== this.#docSeq) return;
				const nidArg = JSON.stringify(msg.nodeId);
				const prep = await this.#evalInMirror<{
					ok?: boolean;
					useDirectSetter?: boolean;
					hadValue?: boolean;
				}>(`globalThis.__mbBridge?.prepareInput(${nidArg})`);
				if (!prep?.ok) return;
				if (prep.useDirectSetter) {
					await this.#callMirrorBridge('applyDirectValue', [msg.nodeId, msg.value]);
					return;
				}
				if (prep.hadValue) {
					await this.#dispatchKey('Backspace', 'Backspace', 8, 0);
					await this.#evalInMirror(`globalThis.__mbBridge?.clearIfNotEmpty(${nidArg})`);
				}
				if (msg.value.length > 0) {
					await this.#tab('Input.insertText', { text: msg.value }).catch(() => {});
				}
				return;
			}

			case 'dom_check': {
				if (msg.docSeq !== this.#docSeq) return;
				const nidArg = JSON.stringify(msg.nodeId);
				const prep = await this.#evalInMirror<{
					ok?: boolean;
					alreadyMatches?: boolean;
					visible?: boolean;
					x?: number;
					y?: number;
				}>(`globalThis.__mbBridge?.prepareCheck(${nidArg}, ${msg.checked})`);
				if (!prep?.ok || prep.alreadyMatches) return;
				if (prep.visible && typeof prep.x === 'number' && typeof prep.y === 'number') {
					await this.#dispatchTrustedClick(prep.x, prep.y, 'left', 1);
				}
				await this.#evalInMirror(`globalThis.__mbBridge?.ensureChecked(${nidArg}, ${msg.checked})`);
				return;
			}

			case 'dom_select': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#evalInMirror(
					`globalThis.__mbBridge?.setSelect(${JSON.stringify(msg.nodeId)}, ${JSON.stringify(msg.indices)})`
				);
				return;
			}

			case 'dom_submit': {
				if (msg.docSeq !== this.#docSeq) return;
				const nidArg = JSON.stringify(msg.nodeId);
				const subArg = JSON.stringify(msg.submitterId ?? '');
				const res = await this.#evalInMirror<{
					ok?: boolean;
					clickX?: number;
					clickY?: number;
				}>(`globalThis.__mbBridge?.prepareSubmit(${nidArg}, ${subArg})`);
				if (res?.ok && typeof res.clickX === 'number' && typeof res.clickY === 'number') {
					await this.#dispatchTrustedClick(res.clickX, res.clickY, 'left', 1);
				}
				return;
			}

			case 'dom_key': {
				if (msg.docSeq !== this.#docSeq) return;
				if (msg.nodeId) {
					await this.#evalInMirror(
						`globalThis.__mbBridge?.focusNode(${JSON.stringify(msg.nodeId)})`
					);
				}
				await this.#dispatchKey(
					msg.key,
					msg.code ?? msg.key,
					msg.keyCode ?? keyCodeFor(msg.key),
					msg.modifiers ?? 0
				);
				return;
			}

			case 'dom_focus': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#evalInMirror(`globalThis.__mbBridge?.focusNode(${JSON.stringify(msg.nodeId)})`);
				return;
			}

			case 'dom_blur': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#evalInMirror(`globalThis.__mbBridge?.blurNode(${JSON.stringify(msg.nodeId)})`);
				return;
			}

			case 'dom_hover': {
				if (msg.docSeq !== this.#docSeq) return;
				const res = await this.#evalInMirror<{
					ok?: boolean;
					visible?: boolean;
					x?: number;
					y?: number;
				}>(`globalThis.__mbBridge?.resolveRect(${JSON.stringify(msg.nodeId)}, 0.5, 0.5)`);
				if (res?.ok && res.visible && typeof res.x === 'number' && typeof res.y === 'number') {
					await this.#tab('Input.dispatchMouseEvent', {
						type: 'mouseMoved',
						x: res.x,
						y: res.y
					}).catch(() => {});
				}
				return;
			}

			case 'dom_scroll': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#evalInMirror(
					`globalThis.__mbBridge?.scrollNode(${JSON.stringify(msg.nodeId)}, ${msg.top}, ${msg.left})`
				);
				return;
			}

			case 'ps_control': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#callMirrorBridge('handleControl', [msg.psType, msg.payload]);
				return;
			}

			case 'nav_back': {
				const hist = await this.#tab<{
					currentIndex?: number;
					entries?: Array<{ id?: number; url?: string }>;
				}>('Page.getNavigationHistory').catch(() => null);
				const idx = typeof hist?.currentIndex === 'number' ? hist.currentIndex : 0;
				const prev = idx > 0 ? hist?.entries?.[idx - 1] : undefined;
				if (
					prev &&
					typeof prev.id === 'number' &&
					typeof prev.url === 'string' &&
					!prev.url.startsWith(LAUNCH_URL_PREFIX)
				) {
					await this.#tab('Page.navigateToHistoryEntry', { entryId: prev.id }).catch(() => {});
				}
				return;
			}

			case 'nav_reload': {
				await this.#tab('Page.reload').catch(() => {});
				return;
			}

			case 'resize': {
				const next = clampViewport(msg);
				if (
					next.width === this.#viewport.width &&
					next.height === this.#viewport.height &&
					next.dpr === this.#viewport.dpr
				) {
					return;
				}
				const crossedMobileBreakpoint = next.width < 600 !== this.#viewport.width < 600;
				this.#viewport = next;
				if (crossedMobileBreakpoint) {
					await this.#applyUserAgent().catch(() => {});
				}
				await this.#applyViewport().catch(() => {});
				await this.#tab('Runtime.evaluate', {
					expression: 'window.dispatchEvent(new Event("resize"))'
				}).catch(() => {});
				return;
			}

			case 'navigate_mode': {
				this.#sendJson({ type: 'status', phase: 'navigating' });
				await this.#navigateLaunch().catch(() => {});
				return;
			}
		}
	}

	async #dispatchTrustedClick(
		x: number,
		y: number,
		button: 'left' | 'right' | 'middle',
		clickCount: number
	): Promise<void> {
		await this.#tab('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }).catch(() => {});
		await this.#tab('Input.dispatchMouseEvent', {
			type: 'mousePressed',
			x,
			y,
			button,
			clickCount
		}).catch(() => {});
		await this.#tab('Input.dispatchMouseEvent', {
			type: 'mouseReleased',
			x,
			y,
			button,
			clickCount
		}).catch(() => {});
	}

	async #dispatchKey(key: string, code: string, keyCode: number, modifiers: number): Promise<void> {
		const base = { key, code, windowsVirtualKeyCode: keyCode, modifiers };
		await this.#tab('Input.dispatchKeyEvent', { ...base, type: 'rawKeyDown' }).catch(() => {});
		if (key === 'Enter') {
			await this.#tab('Input.dispatchKeyEvent', { ...base, type: 'char', text: '\r' }).catch(
				() => {}
			);
		}
		await this.#tab('Input.dispatchKeyEvent', { ...base, type: 'keyUp' }).catch(() => {});
	}

	async #evalInMirror<T = unknown>(expression: string, awaitPromise = false): Promise<T | null> {
		if (this.#closed || this.#mirrorContextId === undefined) return null;
		try {
			const res = await this.#tab<{ result?: { value?: T } }>('Runtime.evaluate', {
				contextId: this.#mirrorContextId,
				expression,
				returnByValue: true,
				awaitPromise
			});
			return res.result?.value ?? null;
		} catch {
			return null;
		}
	}

	async #callMirrorBridge(method: string, args: unknown[]): Promise<void> {
		if (this.#closed || this.#mirrorContextId === undefined) return;
		try {
			const bridgeRef = await this.#tab<{ result?: { objectId?: string } }>('Runtime.evaluate', {
				contextId: this.#mirrorContextId,
				expression: 'globalThis.__mbBridge',
				returnByValue: false
			});
			const objectId = bridgeRef.result?.objectId;
			if (!objectId) return;
			await this.#tab('Runtime.callFunctionOn', {
				objectId,
				functionDeclaration: `function(m, a) { return this && typeof this[m] === 'function' ? this[m].apply(this, a) : null; }`,
				arguments: [{ value: method }, { value: args }],
				returnByValue: true
			});
			await this.#tab('Runtime.releaseObject', { objectId }).catch(() => {});
		} catch {
			// Ignore mid-navigation races.
		}
	}

	#tab<T = Record<string, unknown>>(
		method: string,
		params: Record<string, unknown> = {}
	): Promise<T> {
		return this.#cdp.send<T>(method, params, this.#sessionId);
	}

	#chunkSeq = 0;

	#sendJson(payload: ServerBrowserMessage): void {
		// Nothing of a launch being repeated is shown, only how it ends.
		if (this.#repeating && payload.type !== 'auth_success' && payload.type !== 'error') return;
		if (!this.#client) {
			this.#bufferStandbyMessage(payload);
			return;
		}
		if (this.#client.readyState !== 1) return;
		try {
			const encoded = JSON.stringify(payload);
			if (encoded.length <= MAX_WS_TEXT_CHUNK_CHARS) {
				this.#client.send(encoded);
				return;
			}
			const id = `c${++this.#chunkSeq}`;
			const total = Math.ceil(encoded.length / MAX_WS_TEXT_CHUNK_CHARS);
			for (let index = 0; index < total; index++) {
				const data = encoded.slice(
					index * MAX_WS_TEXT_CHUNK_CHARS,
					(index + 1) * MAX_WS_TEXT_CHUNK_CHARS
				);
				this.#client.send(JSON.stringify({ type: 'chunk', id, index, total, data }));
			}
		} catch {
			// Ignore send races on closing socket.
		}
	}

	#bufferStandbyMessage(payload: ServerBrowserMessage): void {
		switch (payload.type) {
			case 'status':
				this.#standbyStatus = payload.phase;
				break;
			case 'nav':
				this.#standbyNav = payload;
				break;
			case 'dom_stylesheet':
				this.#standbyStylesheets.set(payload.sheetId, payload);
				break;
			case 'dom_canvas':
				this.#standbyCanvases.set(payload.nodeId, payload);
				break;
			case 'ps_message':
				if (payload.psType === PS_STREAM.SNAPSHOT) {
					this.#standbySnapshot = payload;
					this.#standbyPostSnapshot.length = 0;
				} else if (
					this.#standbySnapshot &&
					payload.docSeq === this.#standbySnapshot.docSeq &&
					this.#standbyPostSnapshot.length < MAX_STANDBY_MUTATIONS
				) {
					this.#standbyPostSnapshot.push(payload);
				}
				break;
		}
	}

	#sendError(code: BrowserErrorCode, message: string): void {
		this.#sendJson({ type: 'error', code, message });
	}
}

function isStreamableAsset(resourceType: string, mime: string, url: string): boolean {
	if (resourceType === 'Image' || resourceType === 'Font') return true;
	if (
		mime.startsWith('image/') ||
		mime.startsWith('font/') ||
		mime.includes('font') ||
		mime === 'image/svg+xml'
	) {
		return true;
	}
	return /\.(woff2?|ttf|otf|svg|png|jpe?g|gif|webp|avif|ico)(\?|$)/i.test(url);
}

function guessMimeFromUrl(url: string): string {
	const clean = url.split(/[?#]/, 1)[0].toLowerCase();
	if (clean.endsWith('.svg')) return 'image/svg+xml';
	if (clean.endsWith('.png')) return 'image/png';
	if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg';
	if (clean.endsWith('.gif')) return 'image/gif';
	if (clean.endsWith('.webp')) return 'image/webp';
	if (clean.endsWith('.avif')) return 'image/avif';
	if (clean.endsWith('.ico')) return 'image/x-icon';
	if (clean.endsWith('.woff2')) return 'font/woff2';
	if (clean.endsWith('.woff')) return 'font/woff';
	if (clean.endsWith('.ttf')) return 'font/ttf';
	if (clean.endsWith('.otf')) return 'font/otf';
	return 'application/octet-stream';
}

function randomHex(bytes: number): string {
	const arr = new Uint8Array(bytes);
	crypto.getRandomValues(arr);
	return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64ToUint8Array(b64: string): Uint8Array {
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

function keyCodeFor(key: string): number {
	switch (key) {
		case 'Backspace':
			return 8;
		case 'Tab':
			return 9;
		case 'Enter':
			return 13;
		case 'Escape':
			return 27;
		case ' ':
			return 32;
		case 'PageUp':
			return 33;
		case 'PageDown':
			return 34;
		case 'End':
			return 35;
		case 'Home':
			return 36;
		case 'ArrowLeft':
			return 37;
		case 'ArrowUp':
			return 38;
		case 'ArrowRight':
			return 39;
		case 'ArrowDown':
			return 40;
		case 'Delete':
			return 46;
		default:
			return 0;
	}
}
