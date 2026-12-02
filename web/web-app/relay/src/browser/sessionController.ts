import { CdpMux } from './cdp.ts';
import { verifyAndParseLaunchToken } from './md5.ts';
import {
	BLOCKED_ASSET_PATTERNS,
	UNIMIB_LOGIN_HOSTS,
	clampViewport,
	parseClientMessage,
	type BrowserErrorCode,
	type MoodleLoginMode,
	type ServerBrowserMessage,
	type ViewportSpec
} from './protocol.ts';

const MOODLE_SITE_URL = 'https://elearning.unimib.it';
const CUSTOM_SCHEME = 'mybicocca';
const LAUNCH_URL_PREFIX = `${MOODLE_SITE_URL}/admin/tool/mobile/launch.php`;
const CALLBACK_PREFIX = `${CUSTOM_SCHEME}://token=`;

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
const SCREENCAST_FALLBACK_MS = 2_500;

/**
 * Injected into every page inside the isolated BrowserContext:
 * 1. Rewrites `window.open` / `target="_blank"` links into same-tab navigations so SPID/CIE/IDEM
 *    popups stay visible inside the streamed tab.
 * 2. Emits input-focus type notifications via console.debug (NEVER reads or transmits input values)
 *    so mobile SvelteKit clients can trigger the native virtual keyboard reliably.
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
	function emitFocus(focused, el) {
		try {
			const type = el && typeof el.type === 'string' ? el.type : 'text';
			console.debug('__MB_FOCUS__:' + JSON.stringify({ focused, inputType: type }));
		} catch {}
	}
	window.addEventListener('focusin', (e) => {
		const el = e.target;
		if (!el) return;
		const tag = el.tagName;
		if (tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable) {
			emitFocus(true, el);
		}
	}, true);
	window.addEventListener('focusout', () => emitFocus(false, null), true);
})();`;

/**
 * Drives one isolated user's Moodle SSO session inside a dedicated incognito `BrowserContext`
 * over a shared Chromium `CdpMux`. Never exposes CDP URLs, tokens, or other contexts to clients.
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
	#screencastStarted = false;
	#closed = false;
	#lastActivity = Date.now();
	#ttlTimer: ReturnType<typeof setTimeout> | undefined;
	#idleInterval: ReturnType<typeof setInterval> | undefined;
	#screencastFallbackTimer: ReturnType<typeof setTimeout> | undefined;
	#unsubCdpClose: (() => void) | undefined;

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

			// Deny file downloads in this context.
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

			await Promise.all([
				this.#tab('Page.enable'),
				this.#tab('Network.enable'),
				this.#tab('Runtime.enable'),
				this.#applyUserAgent(),
				this.#applyViewport(),
				this.#tab('Network.setBlockedURLs', { urls: [...BLOCKED_ASSET_PATTERNS] }),
				this.#tab('Page.addScriptToEvaluateOnNewDocument', { source: PAGE_BOOTSTRAP_SCRIPT }),
				this.#tab('Fetch.enable', {
					patterns: [{ urlPattern: `${LAUNCH_URL_PREFIX}*`, requestStage: 'Response' }]
				})
			]);

			this.#wireCdpEvents();

			this.#sendJson({ type: 'status', phase: 'navigating' });

			// Fallback timer so even if slow resources delay loadEventFired, screencast opens promptly.
			this.#screencastFallbackTimer = setTimeout(() => {
				void this.#ensureScreencastStarted();
			}, SCREENCAST_FALLBACK_MS);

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
		clearTimeout(this.#screencastFallbackTimer);
		this.#unsubCdpClose?.();

		if (this.#sessionId) {
			if (this.#screencastStarted) {
				await this.#tab('Page.stopScreencast').catch(() => {});
			}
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

		// 3. Track top-frame navigations for trusted domain bar + fast-forwarding
		this.#cdp.onEvent(sid, 'Page.frameNavigated', (ev) => {
			const frame = ev.frame as { parentId?: string; url?: string } | undefined;
			if (!frame || frame.parentId || typeof frame.url !== 'string') return;
			this.#handleTopFrameUrl(frame.url);
		});

		this.#cdp.onEvent(sid, 'Page.loadEventFired', () => {
			void this.#handlePageLoad();
		});

		// 4. Mobile input focus notifications (never carries input values)
		this.#cdp.onEvent(sid, 'Runtime.consoleAPICalled', (ev) => {
			if (ev.type !== 'debug' || !Array.isArray(ev.args) || ev.args.length === 0) return;
			const first = ev.args[0] as { value?: unknown };
			if (typeof first?.value !== 'string' || !first.value.startsWith('__MB_FOCUS__:')) return;
			try {
				const parsed = JSON.parse(first.value.slice('__MB_FOCUS__:'.length)) as {
					focused?: boolean;
					inputType?: string;
				};
				this.#sendJson({
					type: 'input_focus',
					focused: Boolean(parsed.focused),
					...(typeof parsed.inputType === 'string' ? { inputType: parsed.inputType } : {})
				});
			} catch {
				// Ignore malformed focus events.
			}
		});

		// 5. Binary JPEG screencast frames
		this.#cdp.onEvent(sid, 'Page.screencastFrame', (ev) => {
			void this.#handleScreencastFrame(ev);
		});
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

	#handleTopFrameUrl(url: string): void {
		if (url.startsWith(CALLBACK_PREFIX)) {
			void this.#completeFromCallbackUrl(url);
			return;
		}
		try {
			const parsed = new URL(url);
			if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
				this.#sendJson({
					type: 'nav',
					url: parsed.origin + parsed.pathname,
					host: parsed.hostname,
					externalIdp: !UNIMIB_LOGIN_HOSTS.has(parsed.hostname)
				});
			}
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

			// Fallback: if Moodle rendered an HTML page with the mybicocca:// link instead of a 303
			if (info.callbackHref && info.callbackHref.startsWith(CALLBACK_PREFIX)) {
				await this.#completeFromCallbackUrl(info.callbackHref);
				return;
			}

			const href = info.href ?? '';
			// Open elearning.unimib.it/login/index.php directly (and any IdP page) as soon as loaded.
			if (href && !href.startsWith(LAUNCH_URL_PREFIX)) {
				await this.#ensureScreencastStarted();
			}
		} catch {
			// Navigation mid-flight can cancel evaluate; fallback timer still ensures screencast starts.
		}
	}

	async #ensureScreencastStarted(): Promise<void> {
		if (this.#closed || this.#screencastStarted) return;
		this.#screencastStarted = true;
		clearTimeout(this.#screencastFallbackTimer);
		this.#sendJson({ type: 'status', phase: 'ready' });
		await this.#tab('Page.startScreencast', {
			format: 'jpeg',
			quality: 72,
			maxWidth: Math.round(this.#viewport.width * this.#viewport.dpr),
			maxHeight: Math.round(this.#viewport.height * this.#viewport.dpr),
			everyNthFrame: 1
		}).catch(() => {});
	}

	async #handleScreencastFrame(ev: Record<string, unknown>): Promise<void> {
		if (this.#closed) return;
		const frameSessionId = typeof ev.sessionId === 'number' ? ev.sessionId : undefined;
		const data = typeof ev.data === 'string' ? ev.data : '';
		if (frameSessionId !== undefined) {
			await this.#tab('Page.screencastFrameAck', { sessionId: frameSessionId }).catch(() => {});
		}
		if (!data || this.#client.readyState !== 1) return;
		try {
			this.#client.send(base64ToUint8Array(data));
		} catch {
			// Client closed mid-send.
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

		switch (msg.type) {
			case 'ping':
				return;

			case 'mouse':
				await this.#tab('Input.dispatchMouseEvent', {
					type: msg.action,
					x: msg.x,
					y: msg.y,
					button: msg.button ?? 'left',
					clickCount: msg.clickCount ?? 1,
					deltaX: msg.deltaX ?? 0,
					deltaY: msg.deltaY ?? 0
				}).catch(() => {});
				return;

			case 'insertText':
				await this.#tab('Input.insertText', { text: msg.text }).catch(() => {});
				return;

			case 'key': {
				const base = {
					key: msg.key,
					code: msg.code ?? msg.key,
					windowsVirtualKeyCode: msg.keyCode ?? keyCodeFor(msg.key),
					modifiers: msg.modifiers ?? 0
				};
				await this.#tab('Input.dispatchKeyEvent', { ...base, type: 'rawKeyDown' }).catch(() => {});
				await this.#tab('Input.dispatchKeyEvent', { ...base, type: 'keyUp' }).catch(() => {});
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
				if (this.#screencastStarted) {
					await this.#tab('Page.stopScreencast').catch(() => {});
					await this.#tab('Page.startScreencast', {
						format: 'jpeg',
						quality: 72,
						maxWidth: Math.round(next.width * next.dpr),
						maxHeight: Math.round(next.height * next.dpr),
						everyNthFrame: 1
					}).catch(() => {});
				}
				return;
			}

			case 'navigate_mode': {
				this.#sendJson({ type: 'status', phase: 'navigating' });
				await this.#navigateLaunch().catch(() => {});
				return;
			}
		}
	}

	#tab<T = Record<string, unknown>>(
		method: string,
		params: Record<string, unknown> = {}
	): Promise<T> {
		return this.#cdp.send<T>(method, params, this.#sessionId);
	}

	#sendJson(payload: ServerBrowserMessage): void {
		if (this.#client.readyState !== 1) return;
		try {
			this.#client.send(JSON.stringify(payload));
		} catch {
			// Ignore send races on closing socket.
		}
	}

	#sendError(code: BrowserErrorCode, message: string): void {
		this.#sendJson({ type: 'error', code, message });
	}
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
