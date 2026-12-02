import { CdpMux } from './cdp.ts';
import {
	RR_EVENT_FULL_SNAPSHOT,
	rewriteCssUrls,
	sanitizeAndRewriteRrwebEvent,
	stripUrlFragment
} from './domMirrorTransform.ts';
import { verifyAndParseLaunchToken } from './md5.ts';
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
import { RRWEB_RECORD_SCRIPT } from './rrwebRecordBundle.ts';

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
	client: ClientSocket;
	viewport: ViewportSpec;
	mode: MoodleLoginMode;
	sessionTtlMs?: number;
	idleTimeoutMs?: number;
	onClosed: () => void;
}

const DEFAULT_SESSION_TTL_MS = 240_000;
const DEFAULT_IDLE_TIMEOUT_MS = 75_000;
const READY_FALLBACK_MS = 3_000;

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
 * Builds the isolated-world DOM mirror agent powered by `@rrweb/record`:
 * - Wraps `RRWEB_RECORD_SCRIPT` with `define/exports/module` shadowed so Moodle's RequireJS
 *   or third-party AMD loaders can never hijack the UMD export.
 * - Streams sanitized DOM snapshots & incremental mutations via CDP `Runtime.addBinding` (`__mbEmit`).
 * - Periodically snapshots dynamic `<canvas>` elements (e.g. SPID/CIE QR codes) via `__mbCanvas`.
 * - Exposes `globalThis.__mbBridge` inside the isolated world so the DO can resolve rrweb node IDs
 *   to viewport coordinates for trusted CDP `Input.*` dispatch.
 */
function buildMirrorAgentScript(): string {
	return `(() => {
	if (globalThis.__mbMirrorInstalled) return;
	globalThis.__mbMirrorInstalled = true;
	if (!/^https?:$/i.test(location.protocol)) return;

	let isTop = true;
	let isCrossOriginChild = false;
	try {
		isTop = window === window.top;
		if (!isTop) {
			void window.top.document;
		}
	} catch {
		isTop = false;
		isCrossOriginChild = true;
	}
	// Top-level rrweb already mirrors same-origin iframes automatically.
	if (!isTop && !isCrossOriginChild) return;

	const exports = undefined;
	const module = undefined;
	const define = undefined;
	const holder = {};
	(function() {
		${RRWEB_RECORD_SCRIPT}
	}).call(holder);

	const rr = holder.rrwebRecord;
	if (!rr || typeof rr.record !== 'function') return;

	const emitEvent = (ev) => {
		try {
			if (typeof globalThis.__mbEmit === 'function') {
				globalThis.__mbEmit(JSON.stringify(ev));
			}
		} catch {}
	};

	const emitCanvas = (payload) => {
		try {
			if (typeof globalThis.__mbCanvas === 'function') {
				globalThis.__mbCanvas(JSON.stringify(payload));
			}
		} catch {}
	};

	const startRecord = () => {
		rr.record({
			emit: isTop ? emitEvent : undefined,
			inlineStylesheet: false,
			inlineImages: false,
			collectFonts: false,
			recordCanvas: false,
			recordCrossOriginIframes: true,
			maskInputOptions: { password: true },
			maskInputFn: (text, el) => (el && el.type === 'password' ? '' : text),
			sampling: {
				mousemove: false,
				mouseInteraction: false,
				scroll: 150,
				media: 800,
				input: 'last'
			},
			recordAfter: 'DOMContentLoaded'
		});
	};

	startRecord();

	if (!isTop) return;

	const canvasCache = new Map();
	const scanCanvases = () => {
		const canvases = document.querySelectorAll('canvas');
		if (canvases.length === 0) return;
		const seen = new Set();
		for (const canvas of canvases) {
			if (!canvas.width || !canvas.height) continue;
			const rect = canvas.getBoundingClientRect();
			if (rect.width < 4 || rect.height < 4) continue;
			const nodeId = rr.record.mirror.getId(canvas);
			if (typeof nodeId !== 'number' || nodeId <= 0) continue;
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

	window.addEventListener('load', () => setTimeout(scanCanvases, 150));
	setInterval(scanCanvases, 700);

	const getElement = (nodeId) => {
		const node = rr.record.mirror.getNode(nodeId);
		if (!node) return null;
		if (node.nodeType === 1) return node;
		return node.parentElement || null;
	};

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
		const x = Math.max(1, Math.min(window.innerWidth - 1, r.left + r.width * rx));
		const y = Math.max(1, Math.min(window.innerHeight - 1, r.top + r.height * ry));
		const hit = document.elementFromPoint(x, y);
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
					document.execCommand('selectAll', false);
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
				const label = (id ? document.querySelector('label[for="' + CSS.escape(id) + '"]') : null) || el.closest('label');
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
			if (nodeId === 0) {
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
				rr.record.takeFullSnapshot(true);
				setTimeout(scanCanvases, 100);
			} catch {}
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
 * over a shared Chromium `CdpMux`. Streams sanitized DOM snapshots & incremental mutations
 * (powered by `@rrweb/record`), CDP-extracted CSS stylesheets, and binary image/font blobs to
 * the client, while relaying whitelisted DOM interactions back via trusted CDP `Input.*`.
 */
export class MoodleRemoteSession {
	readonly #cdp: CdpMux;
	readonly #client: ClientSocket;
	readonly #onClosed: () => void;
	readonly #passport: string;
	readonly #sessionTtlMs: number;
	readonly #idleTimeoutMs: number;

	#viewport: ViewportSpec;
	#browserContextId: string | undefined;
	#targetId: string | undefined;
	#sessionId: string | undefined;
	#topFrameId: string | undefined;
	#mirrorContextId: number | undefined;
	#currentUrl = LAUNCH_URL_PREFIX;
	#docSeq = 1;
	#readySent = false;
	#closed = false;
	#lastActivity = Date.now();
	#ttlTimer: ReturnType<typeof setTimeout> | undefined;
	#idleInterval: ReturnType<typeof setInterval> | undefined;
	#readyFallbackTimer: ReturnType<typeof setTimeout> | undefined;
	#unsubCdpClose: (() => void) | undefined;

	// Per-session asset streaming state (DO never retains binary buffers after send).
	readonly #pendingRequests = new Map<string, PendingAssetRequest>();
	readonly #sentAssetUrls = new Set<string>();
	readonly #fetchingAssetUrls = new Set<string>();
	#totalAssetBytes = 0;

	// Per-document stylesheet & node-sanitization state.
	readonly #sheetsById = new Map<string, TrackedStylesheet>();
	readonly #sheetsByHref = new Map<string, string>();
	readonly #urlRedirectAliases = new Map<string, Set<string>>();
	readonly #passwordNodeIds = new Set<number>();
	readonly #styleTextNodeIds = new Set<number>();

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
		this.#onClosed = options.onClosed;
		this.#passport = randomHex(16);
	}

	async start(): Promise<void> {
		this.#client.addEventListener('message', (ev) => void this.#onClientMessage(ev.data));
		this.#client.addEventListener('close', () => void this.dispose());
		this.#client.addEventListener('error', () => void this.dispose());
		this.#unsubCdpClose = this.#cdp.onClose(() => {
			this.#sendError('browser_unavailable', 'The remote browser disconnected.');
			void this.dispose();
		});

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
					name: '__mbEmit',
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

			const frameTree = await this.#tab<{ frameTree?: { frame?: { id?: string } } }>(
				'Page.getFrameTree'
			);
			this.#topFrameId = frameTree.frameTree?.frame?.id;

			this.#wireCdpEvents(mirrorScript);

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

	async dispose(): Promise<void> {
		if (this.#closed) return;
		this.#closed = true;
		clearTimeout(this.#ttlTimer);
		clearInterval(this.#idleInterval);
		clearTimeout(this.#readyFallbackTimer);
		this.#unsubCdpClose?.();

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
			this.#client.close(1000, 'session_closed');
		} catch {
			// Ignore close errors.
		}
		this.#onClosed();
	}

	#wireCdpEvents(mirrorScript: string): void {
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

		// 5. Receive rrweb snapshots/mutations and live <canvas> QR snapshots via Runtime.bindingCalled
		this.#cdp.onEvent(sid, 'Runtime.bindingCalled', (ev) => {
			const name = ev.name;
			const payload = ev.payload;
			if (typeof payload !== 'string') return;
			if (name === '__mbEmit') {
				this.#handleRrwebPayload(payload);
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

		// 8. Auto-attach cross-origin iframes (OOPIFs) so rrweb & asset capture cover them too
		this.#cdp.onEvent(sid, 'Target.attachedToTarget', (ev) => {
			const childSid = typeof ev.sessionId === 'string' ? ev.sessionId : '';
			const info = ev.targetInfo as { type?: string } | undefined;
			if (!childSid || info?.type !== 'iframe') return;
			this.#childSessionIds.add(childSid);
			void this.#setupChildIframeSession(childSid, mirrorScript);
		});

		this.#cdp.onEvent(sid, 'Target.detachedFromTarget', (ev) => {
			const childSid = typeof ev.sessionId === 'string' ? ev.sessionId : '';
			if (childSid && this.#childSessionIds.delete(childSid)) {
				this.#cdp.clearSession(childSid);
			}
		});
	}

	async #setupChildIframeSession(childSid: string, mirrorScript: string): Promise<void> {
		try {
			await Promise.all([
				this.#cdp.send('Page.enable', {}, childSid),
				this.#cdp.send('Network.enable', {}, childSid),
				this.#cdp.send('Runtime.enable', {}, childSid),
				this.#cdp.send('DOM.enable', {}, childSid),
				this.#cdp.send('CSS.enable', {}, childSid),
				this.#cdp.send('Network.setBlockedURLs', { urls: [...BLOCKED_ASSET_PATTERNS] }, childSid),
				this.#cdp.send(
					'Page.addScriptToEvaluateOnNewDocument',
					{ source: mirrorScript, worldName: MIRROR_WORLD_NAME },
					childSid
				)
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
		if (this.#closed || this.#client.readyState !== 1) return;
		if (bytes.byteLength === 0 || bytes.byteLength > MAX_SINGLE_ASSET_BYTES) return;
		if (this.#totalAssetBytes + bytes.byteLength > MAX_SESSION_ASSET_BYTES) return;
		const freshUrls = urls.filter((u) => !this.#sentAssetUrls.has(u));
		if (freshUrls.length === 0) return;
		this.#totalAssetBytes += bytes.byteLength;
		for (const u of urls) this.#sentAssetUrls.add(u);
		try {
			this.#client.send(packAssetFrame({ urls, mime: mime || 'application/octet-stream' }, bytes));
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
		// Only fetch external stylesheets (or dynamic non-inline sheets); inline <style> is already in rrweb.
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

			// Push stylesheet to client so cross-origin <link> sheets apply immediately even if rrweb skipped them.
			// Note: we intentionally rely on passive `Network.loadingFinished` to stream only the CSS fonts
			// and background images Chromium actually uses, rather than fetching every unused rule in huge bundles.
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
		try {
			const textRes = await this.#tab<{ text?: string }>('CSS.getStyleSheetText', {
				styleSheetId
			});
			const rawCss = typeof textRes.text === 'string' ? textRes.text : '';
			const href = tracked?.href ?? this.#currentUrl;
			if (tracked) tracked.rawCss = rawCss;
			if (tracked?.href) this.#sheetsByHref.set(tracked.href, rawCss);

			const rewritten = rewriteCssUrls(rawCss, href, (u) => this.#sheetsByHref.get(u));

			this.#sendJson({
				type: 'dom_stylesheet',
				docSeq: this.#docSeq,
				sheetId: styleSheetId,
				href,
				css: rewritten.css,
				disabled: tracked?.disabled ?? false
			});
		} catch {
			// Ignore disposed stylesheets.
		}
	}

	#handleRrwebPayload(rawPayload: string): void {
		if (this.#closed) return;
		let parsed: Record<string, unknown>;
		try {
			parsed = JSON.parse(rawPayload) as Record<string, unknown>;
		} catch {
			return;
		}
		if (parsed.type === RR_EVENT_FULL_SNAPSHOT) {
			this.#passwordNodeIds.clear();
			this.#styleTextNodeIds.clear();
		}

		const transformed = sanitizeAndRewriteRrwebEvent(parsed, {
			baseUrl: this.#currentUrl,
			lookupStylesheet: (href) => this.#sheetsByHref.get(href),
			passwordNodeIds: this.#passwordNodeIds,
			styleTextNodeIds: this.#styleTextNodeIds
		});
		if (!transformed.event) return;

		this.#ensureAssetsSent(transformed.referencedUrls);

		if (
			parsed.type === RR_EVENT_FULL_SNAPSHOT &&
			!this.#readySent &&
			!this.#currentUrl.startsWith(LAUNCH_URL_PREFIX)
		) {
			this.#readySent = true;
			clearTimeout(this.#readyFallbackTimer);
			this.#sendJson({ type: 'status', phase: 'ready' });
		}

		this.#sendJson({
			type: 'rrweb_event',
			docSeq: this.#docSeq,
			event: transformed.event
		});
	}

	#handleCanvasPayload(rawPayload: string): void {
		if (this.#closed) return;
		try {
			const parsed = JSON.parse(rawPayload) as { nodeId?: unknown; dataUrl?: unknown };
			if (
				typeof parsed.nodeId === 'number' &&
				parsed.nodeId > 0 &&
				typeof parsed.dataUrl === 'string' &&
				parsed.dataUrl.startsWith('data:image/png;base64,') &&
				parsed.dataUrl.length <= MAX_CANVAS_DATA_URL_LEN
			) {
				this.#sendJson({
					type: 'dom_canvas',
					docSeq: this.#docSeq,
					nodeId: parsed.nodeId,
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
			this.#styleTextNodeIds.clear();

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
			if (href && !href.startsWith(LAUNCH_URL_PREFIX) && !this.#readySent) {
				await this.#evalInMirror('globalThis.__mbBridge?.forceSnapshot()');
			}
		} catch {
			// Navigation mid-flight can cancel evaluate.
		}
	}

	async #completeFromCallbackUrl(url: string): Promise<void> {
		if (this.#closed) return;
		this.#sendJson({ type: 'status', phase: 'completing' });
		const encoded = url.slice(CALLBACK_PREFIX.length);
		const verified = verifyAndParseLaunchToken(encoded, MOODLE_SITE_URL, this.#passport);
		if (!verified) {
			this.#sendError('invalid_token', 'Moodle returned an invalid or unverifiable sign-in token.');
			await this.dispose();
			return;
		}
		this.#sendJson({
			type: 'auth_success',
			wsToken: verified.wsToken,
			privateToken: verified.privateToken
		});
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
		if (msg.type === 'ping') return;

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
				const res = await this.#evalInMirror<{
					ok?: boolean;
					visible?: boolean;
					hitMatches?: boolean;
					x?: number;
					y?: number;
				}>(`globalThis.__mbBridge?.resolveRect(${msg.nodeId}, ${msg.rx}, ${msg.ry})`);
				if (!res?.ok) return;
				if (res.visible && typeof res.x === 'number' && typeof res.y === 'number') {
					await this.#dispatchTrustedClick(res.x, res.y, msg.button ?? 'left', msg.clickCount ?? 1);
				} else {
					await this.#evalInMirror(`globalThis.__mbBridge?.clickFallback(${msg.nodeId})`);
				}
				return;
			}

			case 'dom_input': {
				if (msg.docSeq !== this.#docSeq) return;
				const prep = await this.#evalInMirror<{
					ok?: boolean;
					useDirectSetter?: boolean;
					hadValue?: boolean;
				}>(`globalThis.__mbBridge?.prepareInput(${msg.nodeId})`);
				if (!prep?.ok) return;
				if (prep.useDirectSetter) {
					await this.#callMirrorBridge('applyDirectValue', [msg.nodeId, msg.value]);
					return;
				}
				if (prep.hadValue) {
					await this.#dispatchKey('Backspace', 'Backspace', 8, 0);
					await this.#evalInMirror(`globalThis.__mbBridge?.clearIfNotEmpty(${msg.nodeId})`);
				}
				if (msg.value.length > 0) {
					await this.#tab('Input.insertText', { text: msg.value }).catch(() => {});
				}
				return;
			}

			case 'dom_check': {
				if (msg.docSeq !== this.#docSeq) return;
				const prep = await this.#evalInMirror<{
					ok?: boolean;
					alreadyMatches?: boolean;
					visible?: boolean;
					x?: number;
					y?: number;
				}>(`globalThis.__mbBridge?.prepareCheck(${msg.nodeId}, ${msg.checked})`);
				if (!prep?.ok || prep.alreadyMatches) return;
				if (prep.visible && typeof prep.x === 'number' && typeof prep.y === 'number') {
					await this.#dispatchTrustedClick(prep.x, prep.y, 'left', 1);
				}
				await this.#evalInMirror(
					`globalThis.__mbBridge?.ensureChecked(${msg.nodeId}, ${msg.checked})`
				);
				return;
			}

			case 'dom_select': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#evalInMirror(
					`globalThis.__mbBridge?.setSelect(${msg.nodeId}, ${JSON.stringify(msg.indices)})`
				);
				return;
			}

			case 'dom_submit': {
				if (msg.docSeq !== this.#docSeq) return;
				const subArg = msg.submitterId ? String(msg.submitterId) : '0';
				const res = await this.#evalInMirror<{
					ok?: boolean;
					clickX?: number;
					clickY?: number;
				}>(`globalThis.__mbBridge?.prepareSubmit(${msg.nodeId}, ${subArg})`);
				if (res?.ok && typeof res.clickX === 'number' && typeof res.clickY === 'number') {
					await this.#dispatchTrustedClick(res.clickX, res.clickY, 'left', 1);
				}
				return;
			}

			case 'dom_key': {
				if (msg.docSeq !== this.#docSeq) return;
				if (msg.nodeId) {
					await this.#evalInMirror(`globalThis.__mbBridge?.focusNode(${msg.nodeId})`);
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
				await this.#evalInMirror(`globalThis.__mbBridge?.focusNode(${msg.nodeId})`);
				return;
			}

			case 'dom_blur': {
				if (msg.docSeq !== this.#docSeq) return;
				await this.#evalInMirror(`globalThis.__mbBridge?.blurNode(${msg.nodeId})`);
				return;
			}

			case 'dom_hover': {
				if (msg.docSeq !== this.#docSeq) return;
				const res = await this.#evalInMirror<{
					ok?: boolean;
					visible?: boolean;
					x?: number;
					y?: number;
				}>(`globalThis.__mbBridge?.resolveRect(${msg.nodeId}, 0.5, 0.5)`);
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
					`globalThis.__mbBridge?.scrollNode(${msg.nodeId}, ${msg.top}, ${msg.left})`
				);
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
