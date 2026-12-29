import { describe, expect, it } from 'vitest';
import { CdpMux } from './cdp.ts';
import type {
	CfContainer,
	CfDurableObjectState,
	CfWebSocket,
	CfWebSocketResponse,
	WorkerEnv
} from './cfTypes.ts';
import {
	MoodleBrowserWorker,
	MoodlePoolCoordinator,
	handleMoodleBrowserWorker
} from './durableObjects.ts';
import {
	PS_CONTROL,
	PS_DIFF_OP,
	PS_STREAM,
	rewriteCssUrls,
	rewriteSrcset,
	transformPhantomStreamMessage
} from './domMirrorTransform.ts';
import { md5Hex, verifyAndParseLaunchToken } from './md5.ts';
import { BrowserPoolState, DEFAULT_POOL_CONFIG } from './pool.ts';
import {
	MIRROR_ASSET_PREFIX,
	MOODLE_BROWSER_PREWARM_PATH,
	MOODLE_BROWSER_SESSION_PATH,
	clampViewport,
	packAssetFrame,
	parseClientMessage,
	unpackAssetFrame
} from './protocol.ts';
import { MoodleRemoteSession } from './sessionController.ts';

describe('md5Hex & verifyAndParseLaunchToken', () => {
	it('computes standard RFC 1321 MD5 digests', () => {
		expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
		expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
		expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0');
	});

	it('verifies a valid Moodle launch.php callback token against siteUrl + passport', () => {
		const siteUrl = 'https://elearning.unimib.it';
		const passport = 'a1b2c3d4e5f6';
		const sig = md5Hex(`${siteUrl}${passport}`);
		const encoded = btoa(`${sig}:::ws_token_123:::priv_token_456`);
		expect(verifyAndParseLaunchToken(encoded, siteUrl, passport)).toEqual({
			wsToken: 'ws_token_123',
			privateToken: 'priv_token_456'
		});
	});

	it('rejects tokens whose passport signature does not match', () => {
		const encoded = btoa(`${md5Hex('https://elearning.unimib.itwrong')}:::ws_123:::priv_456`);
		expect(verifyAndParseLaunchToken(encoded, 'https://elearning.unimib.it', 'right')).toBeNull();
	});
});

describe('protocol validation & binary asset framing', () => {
	it('clamps viewport dimensions and DPR to safe bounds', () => {
		expect(clampViewport({ width: 4000, height: 100, dpr: 4 })).toEqual({
			width: 1920,
			height: 360,
			dpr: 3
		});
	});

	it('accepts whitelisted DOM interactions and PhantomStream controls while rejecting raw CDP or oversized payloads', () => {
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_click', docSeq: 2, nodeId: '42', rx: 0.25, ry: 0.75 })
			)
		).toEqual({
			type: 'dom_click',
			docSeq: 2,
			nodeId: '42',
			rx: 0.25,
			ry: 0.75,
			button: 'left',
			clickCount: 1
		});
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_input', docSeq: 2, nodeId: '7', value: 'hello' })
			)
		).toEqual({
			type: 'dom_input',
			docSeq: 2,
			nodeId: '7',
			value: 'hello'
		});
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_check', docSeq: 2, nodeId: '8', checked: true })
			)
		).toEqual({
			type: 'dom_check',
			docSeq: 2,
			nodeId: '8',
			checked: true
		});
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_select', docSeq: 2, nodeId: '9', indices: [0, 2] })
			)
		).toEqual({
			type: 'dom_select',
			docSeq: 2,
			nodeId: '9',
			indices: [0, 2]
		});
		expect(
			parseClientMessage(
				JSON.stringify({
					type: 'dom_scroll',
					docSeq: 2,
					nodeId: '0',
					top: 240,
					left: 0
				})
			)
		).toEqual({
			type: 'dom_scroll',
			docSeq: 2,
			nodeId: '0',
			top: 240,
			left: 0
		});
		expect(
			parseClientMessage(
				JSON.stringify({
					type: 'ps_control',
					docSeq: 2,
					psType: PS_CONTROL.START,
					payload: { reason: 'stale-mutation-parent' }
				})
			)
		).toEqual({
			type: 'ps_control',
			docSeq: 2,
			psType: PS_CONTROL.START,
			payload: { trigger: 'preview-resync', reason: 'stale-mutation-parent' }
		});
		expect(
			parseClientMessage(
				JSON.stringify({
					type: 'ps_control',
					docSeq: 2,
					psType: PS_CONTROL.SUBTREE_REQUEST,
					payload: {
						requestId: 'subtree_1',
						nid: '15',
						streamSessionId: 'stream_abc',
						snapshotId: 12345
					}
				})
			)
		).toEqual({
			type: 'ps_control',
			docSeq: 2,
			psType: PS_CONTROL.SUBTREE_REQUEST,
			payload: {
				requestId: 'subtree_1',
				nid: '15',
				streamSessionId: 'stream_abc',
				snapshotId: 12345
			}
		});
		expect(
			parseClientMessage(
				JSON.stringify({
					type: 'ps_control',
					docSeq: 2,
					psType: 'dash:dom-stream-stop',
					payload: {}
				})
			)
		).toBeNull();
		expect(
			parseClientMessage(JSON.stringify({ type: 'dom_key', docSeq: 2, key: 'Enter' }))
		).toMatchObject({ type: 'dom_key', docSeq: 2, key: 'Enter' });
		expect(
			parseClientMessage(JSON.stringify({ type: 'dom_key', docSeq: 2, key: 'F12' }))
		).toBeNull();
		expect(
			parseClientMessage(JSON.stringify({ type: 'cdp', method: 'Target.getTargets' }))
		).toBeNull();
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_input', docSeq: 2, nodeId: '7', value: 'x'.repeat(600) })
			)
		).toBeNull();
	});

	it('packs and unpacks binary asset frames losslessly', () => {
		const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const frame = packAssetFrame(
			{
				urls: [
					'https://idp-idm.unimib.it/idp/spid/button-img/poste.svg',
					'https://idp-idm.unimib.it/spid/button-img/poste.svg'
				],
				mime: 'image/svg+xml'
			},
			payload
		);
		const decoded = unpackAssetFrame(frame);
		expect(decoded).not.toBeNull();
		expect(decoded?.header.mime).toBe('image/svg+xml');
		expect(decoded?.header.urls).toHaveLength(2);
		expect([...(decoded?.bytes ?? [])]).toEqual([...payload]);
	});
});

describe('DOM mirror CSS & PhantomStream sanitization', () => {
	it('rewrites relative CSS url(...) and inlines @import while preserving data:/#fragments', () => {
		const css = `
			@import url("sub/reset.css");
			.logo { background-image: url('../img/logo.svg#mark'); }
			.clip { clip-path: url(#clip0); }
			.inline { background: url(data:image/png;base64,AAAA); }
		`;
		const result = rewriteCssUrls(css, 'https://idp-idm.unimib.it/idp/css/app.css', (u) =>
			u === 'https://idp-idm.unimib.it/idp/css/sub/reset.css'
				? '@font-face { src: url("/fonts/icons.woff2"); }'
				: undefined
		);
		expect(result.css).toContain(
			`url("${MIRROR_ASSET_PREFIX}https://idp-idm.unimib.it/idp/img/logo.svg#mark")`
		);
		expect(result.css).toContain(
			`url("${MIRROR_ASSET_PREFIX}https://idp-idm.unimib.it/fonts/icons.woff2")`
		);
		expect(result.css).toContain('clip-path: url(#clip0)');
		expect(result.css).toContain('url(data:image/png;base64,AAAA)');
		expect(result.referencedUrls).toEqual([
			'https://idp-idm.unimib.it/fonts/icons.woff2',
			'https://idp-idm.unimib.it/idp/img/logo.svg'
		]);
	});

	it('rewrites srcset entries to canonical absolute URLs', () => {
		const res = rewriteSrcset(
			'/a.png 1x, https://cdn.example.com/b.png 2x',
			'https://unimib.it/login'
		);
		expect(res.entries).toEqual([
			{ url: 'https://unimib.it/a.png', descriptor: '1x' },
			{ url: 'https://cdn.example.com/b.png', descriptor: '2x' }
		]);
		expect(res.referencedUrls).toEqual([
			'https://unimib.it/a.png',
			'https://cdn.example.com/b.png'
		]);
	});

	it('sanitizes PhantomStream snapshots, preserves 1:1 nodeIds, defers external CSS, and never leaks passwords', () => {
		const passwordIds = new Set<string>();
		const snapshotPayload = {
			streamSessionId: 'stream_1',
			snapshotId: 1000,
			stylesheets: ['https://cdn.idp.it/theme.css'],
			inlineStyles: ['body { background: url(/dup.png); }'],
			styleSources: [
				{
					sourceId: 'document:0:link',
					scope: { kind: 'document' },
					ownerKind: 'link',
					order: 0,
					href: 'https://cdn.idp.it/theme.css',
					media: '',
					disabled: false,
					cssText: ''
				},
				{
					sourceId: 'document:1:style',
					scope: { kind: 'document' },
					ownerKind: 'style',
					order: 1,
					href: null,
					media: '',
					disabled: false,
					cssText: '.hero { background-image: url("/hero.png"); }'
				},
				{
					sourceId: 'document:2:fallback',
					scope: { kind: 'document' },
					ownerKind: 'fallback',
					order: 2,
					href: null,
					media: '',
					disabled: false,
					cssText: '*{width:1280px;height:768px;background-color:rgb(255,255,255);}'
				}
			],
			htmlAttrs: { lang: 'it', onclick: 'evil()' },
			bodyAttrs: { class: 'login' },
			htmlStyle: '',
			bodyStyle: 'background-image: url("/bg.png")',
			html: [
				'<form action="https://idp-idm.unimib.it/post" onsubmit="alert(1)">',
				'<input type="password" name="j_password" value="TOPSECRET" autofocus>',
				'<a href="/spid/login" onclick="hack()" target="_blank">SPID</a>',
				'<img alt="a > b" src="/qr.png?a=1&amp;b=2" onerror="evil()">',
				'<img src="data:image/png;base64,AAAA" width="40" height="40">',
				'</form>'
			].join(''),
			nodeIds: ['10', '11', '12', '13', '14']
		};

		const res = transformPhantomStreamMessage(PS_STREAM.SNAPSHOT, snapshotPayload, {
			baseUrl: 'https://idp-idm.unimib.it/idp/login',
			lookupStylesheet: () => undefined,
			passwordNodeIds: passwordIds
		});

		expect(res.payload).not.toBeNull();
		expect(passwordIds.has('11')).toBe(true);
		expect(res.missingStylesheetHrefs).toEqual(['https://cdn.idp.it/theme.css']);
		expect(res.referencedUrls).toEqual(
			expect.arrayContaining([
				'https://idp-idm.unimib.it/hero.png',
				'https://idp-idm.unimib.it/bg.png',
				'https://idp-idm.unimib.it/qr.png?a=1&b=2'
			])
		);

		const out = res.payload!;
		// External stylesheets cleared; inlineStyles cleared to avoid duplicating styleSources.
		expect(out.stylesheets).toEqual([]);
		expect(out.inlineStyles).toEqual([]);
		const sources = out.styleSources as Array<Record<string, unknown>>;
		expect(sources).toHaveLength(2);
		expect(sources[0].href).toBeNull();
		expect(sources[0].mbSheetHref).toBe('https://cdn.idp.it/theme.css');
		expect(sources[1].cssText).toContain(
			`${MIRROR_ASSET_PREFIX}https://idp-idm.unimib.it/hero.png`
		);
		expect(out.bodyStyle).toContain(`${MIRROR_ASSET_PREFIX}https://idp-idm.unimib.it/bg.png`);
		expect((out.htmlAttrs as Record<string, unknown>).onclick).toBeUndefined();

		const html = String(out.html);
		expect(html).not.toContain('action=');
		expect(html).not.toContain('onsubmit=');
		expect(html).not.toContain('TOPSECRET');
		expect(html).not.toContain('autofocus');
		expect(html).not.toContain('onclick=');
		expect(html).not.toContain('onerror=');
		expect(html).toContain('href="#"');
		expect(html).toContain('data-mb-href="https://idp-idm.unimib.it/spid/login"');
		expect(html).toContain('data-mb-img="https://idp-idm.unimib.it/qr.png?a=1&amp;b=2"');
		expect(html).toContain('data-mb-inline-img="data:image/png;base64,AAAA"');
		expect(html).not.toMatch(/\ssrc="/);

		// Subsequent value mutation targeting password input is dropped completely.
		const pwEcho = transformPhantomStreamMessage(
			PS_STREAM.MUTATIONS,
			{
				mutations: [{ op: PS_DIFF_OP.VALUE, nid: '11', value: '*********' }]
			},
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds
			}
		);
		expect(pwEcho.payload).toBeNull();

		// Unused overlay / ready side-channels are dropped.
		const overlay = transformPhantomStreamMessage(
			PS_STREAM.OVERLAY,
			{ glow: null, progress: null },
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds
			}
		);
		expect(overlay.payload).toBeNull();

		// Attribute mutation strips inline handlers & rewrites img `src` to `data-mb-src`.
		const attrMut = transformPhantomStreamMessage(
			PS_STREAM.MUTATIONS,
			{
				mutations: [
					{ op: PS_DIFF_OP.ATTR, nid: '13', attr: 'src', val: '/qr2.png' },
					{ op: PS_DIFF_OP.ATTR, nid: '13', attr: 'onload', val: 'evil()' }
				]
			},
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds
			}
		);
		expect(attrMut.referencedUrls).toEqual(['https://idp-idm.unimib.it/qr2.png']);
		expect(attrMut.payload?.mutations).toEqual([
			{
				op: PS_DIFF_OP.ATTR,
				nid: '13',
				attr: 'data-mb-img',
				val: 'https://idp-idm.unimib.it/qr2.png'
			}
		]);

		// Style-source replacement for external <link> sheets is dropped so CDP stylesheets stay intact.
		const linkStyleMut = transformPhantomStreamMessage(
			PS_STREAM.MUTATIONS,
			{
				mutations: [
					{
						op: PS_DIFF_OP.STYLE_SOURCE,
						action: 'replace',
						sourceId: 'document:0:link',
						scope: { kind: 'document' },
						source: {
							sourceId: 'document:0:link',
							scope: { kind: 'document' },
							ownerKind: 'link',
							order: 0,
							href: 'https://cdn.idp.it/theme.css',
							cssText: ''
						}
					}
				]
			},
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds
			}
		);
		expect(linkStyleMut.payload).toBeNull();
	});
});

describe('BrowserPoolState', () => {
	const vp = { width: 420, height: 640, dpr: 1 };

	it('best-fit packs concurrent users onto the fullest warm browser up to maxContextsPerBrowser', () => {
		const pool = new BrowserPoolState({
			maxBrowsers: 2,
			maxContextsPerBrowser: 2,
			rateLimitPerIp: 20
		});
		const t1 = pool.acquire('1.1.1.1', vp, 'unimib', 1000, 't1');
		const t2 = pool.acquire('1.1.1.2', vp, 'unimib', 1000, 't2');
		const t3 = pool.acquire('1.1.1.3', vp, 'unimib', 1000, 't3');
		expect(t1.ok && t2.ok && t3.ok).toBe(true);
		if (!t1.ok || !t2.ok || !t3.ok) return;
		expect(t1.ticket.browserId).toBe('browser-1');
		expect(t2.ticket.browserId).toBe('browser-1');
		expect(t3.ticket.browserId).toBe('browser-2');
		expect(pool.activeBrowsers()).toHaveLength(2);
	});

	it('queues users beyond maxBrowsers * maxContextsPerBrowser and promotes FIFO on release', () => {
		const pool = new BrowserPoolState({
			maxBrowsers: 1,
			maxContextsPerBrowser: 1,
			rateLimitPerIp: 20
		});
		const t1 = pool.acquire('1.1.1.1', vp, 'unimib', 1000, 't1');
		const t2 = pool.acquire('1.1.1.2', vp, 'unimib', 1000, 't2');
		expect(t1.ok && t2.ok).toBe(true);
		if (!t1.ok || !t2.ok) return;
		expect(t1.queuePosition).toBe(0);
		expect(t2.queuePosition).toBe(1);
		expect(t2.ticket.browserId).toBeNull();

		const promoted = pool.release('t1', 2000);
		expect(promoted).toHaveLength(1);
		expect(promoted[0].ticket).toBe('t2');
		expect(promoted[0].browserId).toBe('browser-1');
		expect(pool.queueLength()).toBe(0);
	});

	it('enforces per-IP sliding window rate limits', () => {
		const pool = new BrowserPoolState({
			maxBrowsers: 10,
			maxContextsPerBrowser: 8,
			rateLimitPerIp: 2
		});
		expect(pool.acquire('9.9.9.9', vp, 'unimib', 1000, 'a').ok).toBe(true);
		expect(pool.acquire('9.9.9.9', vp, 'unimib', 2000, 'b').ok).toBe(true);
		const third = pool.acquire('9.9.9.9', vp, 'unimib', 3000, 'c');
		expect(third).toEqual({ ok: false, reason: 'rate_limited' });
	});

	it('reuses lowest freed container slot and predicts the exact next target via peekWarmTarget', () => {
		const pool = new BrowserPoolState({
			maxBrowsers: 3,
			maxContextsPerBrowser: 1,
			rateLimitPerIp: 20
		});
		expect(pool.peekWarmTarget()).toBe('browser-1');
		const t1 = pool.acquire('1.1.1.1', vp, 'unimib', 1000, 't1');
		expect(t1.ok && t1.ticket.browserId).toBe('browser-1');
		expect(pool.peekWarmTarget()).toBe('browser-2');
		const t2 = pool.acquire('1.1.1.2', vp, 'unimib', 1000, 't2');
		expect(t2.ok && t2.ticket.browserId).toBe('browser-2');

		pool.release('t1', 2000);
		pool.removeBrowser('browser-1');
		expect(pool.peekWarmTarget()).toBe('browser-1');
		const t3 = pool.acquire('1.1.1.3', vp, 'unimib', 2000, 't3');
		expect(t3.ok && t3.ticket.browserId).toBe('browser-1');
	});

	it('defaults to 10,320 simultaneous capacity across Cloudflare Containers', () => {
		expect(DEFAULT_POOL_CONFIG.maxBrowsers * DEFAULT_POOL_CONFIG.maxContextsPerBrowser).toBe(
			10_320
		);
	});
});

interface MockSocket extends CfWebSocket {
	readonly sent: Array<string | ArrayBuffer | ArrayBufferView>;
	emitMessage(data: string | ArrayBuffer | ArrayBufferView): void;
	emitClose(code?: number, reason?: string): void;
}

function createMockSocketPair(): [MockSocket, MockSocket] {
	const makeEnd = (): MockSocket & { peer?: MockSocket } => {
		let readyState = 1;
		const listeners: Record<string, Array<(ev: unknown) => void>> = {
			message: [],
			close: [],
			error: []
		};
		const end: MockSocket & { peer?: MockSocket } = {
			sent: [],
			get readyState() {
				return readyState;
			},
			accept() {},
			send(msg) {
				this.sent.push(msg);
				this.peer?.emitMessage(msg);
			},
			close(code = 1000, reason = '') {
				if (readyState === 3) return;
				readyState = 3;
				for (const fn of listeners.close) fn({ code, reason });
				this.peer?.emitClose(code, reason);
			},
			addEventListener(type, listener) {
				listeners[type]?.push(listener as (ev: unknown) => void);
			},
			emitMessage(data) {
				if (readyState !== 1) return;
				for (const fn of listeners.message) fn({ data });
			},
			emitClose(code = 1000, reason = '') {
				if (readyState === 3) return;
				readyState = 3;
				for (const fn of listeners.close) fn({ code, reason });
			}
		};
		return end;
	};

	const a = makeEnd();
	const b = makeEnd();
	a.peer = b;
	b.peer = a;
	return [a, b];
}

describe('MoodleBrowserWorker (Cloudflare Containers lifecycle)', () => {
	it('cold-starts container with internet enabled, buffers pre-connect frames, bridges WS, and destroys on idle alarm', async () => {
		const prevPair = globalThis.WebSocketPair;
		const createdPairs: Array<[MockSocket, MockSocket]> = [];
		globalThis.WebSocketPair = class {
			0: CfWebSocket;
			1: CfWebSocket;
			constructor() {
				const pair = createMockSocketPair();
				createdPairs.push(pair);
				this[0] = pair[0];
				this[1] = pair[1];
			}
		} as typeof globalThis.WebSocketPair;

		let running = false;
		let startCalls = 0;
		let lastStartOpts: Record<string, unknown> | undefined;
		let destroyCalls = 0;
		let healthAttempts = 0;
		let inactivityTimeoutMs = 0;
		let alarmTime: number | null = null;
		const coordinatorReleases: Array<Record<string, unknown>> = [];
		const waitUntilPromises: Array<Promise<unknown>> = [];
		let resolveMonitor!: () => void;
		const monitorPromise = new Promise<void>((r) => {
			resolveMonitor = r;
		});

		const [upstreamClient, upstreamServer] = createMockSocketPair();
		const upstreamUrls: string[] = [];

		const container: CfContainer = {
			get running() {
				return running;
			},
			start(opts) {
				startCalls++;
				lastStartOpts = opts as Record<string, unknown>;
				running = true;
			},
			async setInactivityTimeout(ms) {
				inactivityTimeoutMs = ms;
			},
			async destroy() {
				destroyCalls++;
				running = false;
				resolveMonitor();
			},
			monitor() {
				return monitorPromise;
			},
			getTcpPort(port) {
				expect(port).toBe(8080);
				return {
					async fetch(input) {
						const url =
							typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
						if (url.endsWith('/health')) {
							healthAttempts++;
							if (healthAttempts === 1) throw new Error('ECONNREFUSED');
							return new Response(JSON.stringify({ ok: true }), {
								status: 200
							}) as CfWebSocketResponse;
						}
						upstreamUrls.push(url);
						return {
							ok: true,
							status: 101,
							webSocket: upstreamClient
						} as unknown as CfWebSocketResponse;
					}
				};
			}
		};

		const state: CfDurableObjectState = {
			id: { toString: () => 'browser-1' },
			container,
			storage: {
				async setAlarm(t) {
					alarmTime = typeof t === 'number' ? t : t.getTime();
				},
				async deleteAlarm() {
					alarmTime = null;
				}
			},
			waitUntil(p) {
				waitUntilPromises.push(p);
			}
		};

		const env: WorkerEnv = {
			MOODLE_IDLE_BROWSER_CLOSE_MS: '30000',
			MOODLE_SESSION_TTL_MS: '180000',
			MOODLE_POOL: {
				idFromName: (name) => ({ toString: () => name }),
				get: () => ({
					async fetch(req) {
						const body = (await (req as Request).json()) as Record<string, unknown>;
						coordinatorReleases.push(body);
						return new Response('ok');
					}
				})
			}
		};

		try {
			const worker = new MoodleBrowserWorker(state, env);
			const req = new Request(
				'https://web.mybicocca.it/relay/x/moodle-browser/ws?ticket=tk-1&browserId=browser-1&w=1280&h=800&dpr=2&mode=unimib',
				{ headers: { Upgrade: 'websocket' } }
			);
			// Node's global `Response` rejects status 101, so assert via WebSocketPair side-effects
			// after stubbing `Response` or catching the Node-only 101 constructor check.
			const OrigResponse = globalThis.Response;
			globalThis.Response = class extends OrigResponse {
				constructor(body?: BodyInit | null, init?: ResponseInit) {
					super(body, init?.status === 101 ? { ...init, status: 200 } : init);
				}
			} as typeof Response;
			try {
				await worker.fetch(req);
			} finally {
				globalThis.Response = OrigResponse;
			}

			const [clientEnd] = createdPairs[0];
			// Immediately sends `starting` before container health finishes.
			expect(clientEnd.sent.length).toBe(0);
			// Client sends a resize before container finishes booting -> buffered and flushed!
			clientEnd.send(JSON.stringify({ type: 'resize', width: 1024, height: 768, dpr: 2 }));

			// Wait for the container health poll (~250ms) and WS bridge setup.
			await new Promise((r) => setTimeout(r, 350));

			expect(startCalls).toBe(1);
			expect(lastStartOpts).toMatchObject({
				enableInternet: true,
				env: { SESSION_TTL_MS: '180000' }
			});
			expect(inactivityTimeoutMs).toBeGreaterThanOrEqual(90_000);
			expect(healthAttempts).toBeGreaterThanOrEqual(2);
			expect(upstreamUrls).toHaveLength(1);
			expect(upstreamUrls[0]).toContain('http://container/session?w=1280&h=800&dpr=2&mode=unimib');

			// Pre-connect resize message was flushed to upstream container socket!
			const upstreamReceived: Array<unknown> = [];
			upstreamServer.addEventListener('message', (ev) => upstreamReceived.push(ev.data));
			clientEnd.send(JSON.stringify({ type: 'ping' }));
			expect(upstreamReceived).toContain(JSON.stringify({ type: 'ping' }));

			// Binary asset frames stream cleanly from container -> client (both ArrayBuffer and Blob
			// frames from Cloudflare Workers compatibility_date >= 2026-03-17).
			expect(upstreamClient.binaryType).toBe('arraybuffer');
			const clientReceived: Array<unknown> = [];
			clientEnd.addEventListener('message', (ev) => clientReceived.push(ev.data));
			const bin = new Uint8Array([1, 2, 3, 4]).buffer;
			upstreamServer.send(bin);
			expect(clientReceived).toContain(bin);

			const blobBytes = new Uint8Array([9, 8, 7, 6]);
			upstreamClient.emitMessage(new Blob([blobBytes]) as unknown as ArrayBuffer);
			await new Promise((r) => setTimeout(r, 20));
			const forwardedBlob = clientReceived.find(
				(x) =>
					x instanceof ArrayBuffer &&
					x.byteLength === 4 &&
					new Uint8Array(x)[0] === 9 &&
					new Uint8Array(x)[3] === 6
			);
			expect(forwardedBlob).toBeDefined();

			// Client disconnects -> releases ticket and schedules idle alarm.
			clientEnd.close(1000, 'done');
			await new Promise((r) => setTimeout(r, 20));
			expect(alarmTime).not.toBeNull();
			expect(coordinatorReleases).toContainEqual({ ticket: 'tk-1', browserClosed: undefined });

			// Idle alarm fires -> destroys container and notifies coordinator `browserClosed`.
			await worker.alarm();
			expect(destroyCalls).toBe(1);
			expect(running).toBe(false);
			expect(coordinatorReleases).toContainEqual({ ticket: undefined, browserClosed: 'browser-1' });
			await Promise.allSettled(waitUntilPromises);
		} finally {
			globalThis.WebSocketPair = prevPair;
		}
	});

	it('pre-warms stopped container on POST /wake, is idempotent while running, and shuts down via idle alarm if unused', async () => {
		let running = false;
		let startCalls = 0;
		let destroyCalls = 0;
		let alarmTime: number | null = null;
		const waitUntilPromises: Array<Promise<unknown>> = [];
		let resolveMonitor!: () => void;
		const monitorPromise = new Promise<void>((r) => {
			resolveMonitor = r;
		});

		const prewarmFetches: string[] = [];
		const container: CfContainer = {
			get running() {
				return running;
			},
			start() {
				startCalls++;
				running = true;
			},
			async setInactivityTimeout() {},
			async destroy() {
				destroyCalls++;
				running = false;
				resolveMonitor();
			},
			monitor() {
				return monitorPromise;
			},
			getTcpPort(port) {
				expect(port).toBe(8080);
				return {
					async fetch(input) {
						const u =
							typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
						prewarmFetches.push(u);
						return new Response(null, { status: 204 }) as CfWebSocketResponse;
					}
				};
			}
		};

		const state: CfDurableObjectState = {
			id: { toString: () => 'browser-1' },
			container,
			storage: {
				async setAlarm(t) {
					alarmTime = typeof t === 'number' ? t : t.getTime();
				},
				async deleteAlarm() {
					alarmTime = null;
				}
			},
			waitUntil(p) {
				waitUntilPromises.push(p);
			}
		};

		const worker = new MoodleBrowserWorker(state, { MOODLE_IDLE_BROWSER_CLOSE_MS: '60000' });
		const res1 = await worker.fetch(
			new Request('https://worker.internal/wake?browserId=browser-1', { method: 'POST' })
		);
		expect(res1.status).toBe(200);
		expect(startCalls).toBe(1);
		expect(prewarmFetches).toEqual([]);
		expect(alarmTime).not.toBeNull();

		// Repeated wake while running does not restart the container, forwards POST /prewarm to
		// replenish standby navigation, and refreshes the idle alarm.
		const firstAlarm = alarmTime;
		await new Promise((r) => setTimeout(r, 10));
		const res2 = await worker.fetch(
			new Request('https://worker.internal/wake?browserId=browser-1', { method: 'POST' })
		);
		expect(res2.status).toBe(200);
		expect(startCalls).toBe(1);
		expect(alarmTime).not.toBeNull();
		expect(alarmTime!).toBeGreaterThanOrEqual(firstAlarm!);

		// Unused pre-warmed container scales cleanly back to zero on idle alarm.
		await worker.alarm();
		expect(destroyCalls).toBe(1);
		expect(running).toBe(false);
		await Promise.allSettled(waitUntilPromises);
		expect(prewarmFetches).toEqual(['http://container/prewarm']);
	});
});

describe('MoodleRemoteSession standby pre-navigation & exclusive claim', () => {
	it('buffers nav, assets, stylesheets, and snapshot in standby and flushes them exclusively on attachClient', async () => {
		const [cdpClient, cdpServer] = createMockSocketPair();
		const cdpCommands: Array<{ method: string; params?: Record<string, unknown> }> = [];
		cdpServer.addEventListener('message', (ev) => {
			const msg = JSON.parse(String(ev.data)) as {
				id: number;
				method: string;
				params?: Record<string, unknown>;
			};
			cdpCommands.push({ method: msg.method, params: msg.params });
			let result: Record<string, unknown> = {};
			if (msg.method === 'Target.createBrowserContext') result = { browserContextId: 'ctx-1' };
			else if (msg.method === 'Target.createTarget') result = { targetId: 'tgt-1' };
			else if (msg.method === 'Target.attachToTarget') result = { sessionId: 'sid-1' };
			else if (msg.method === 'Page.getFrameTree') result = { frameTree: { frame: { id: 'f-1' } } };
			else if (msg.method === 'Page.getNavigationHistory')
				result = { currentIndex: 0, entries: [] };
			else if (msg.method === 'CSS.getStyleSheetText') {
				result = { text: 'body { background: url("/logo.png"); }' };
			} else if (msg.method === 'Network.getResponseBody') {
				result = { body: btoa('PNGDATA'), base64Encoded: true };
			}
			cdpServer.send(JSON.stringify({ id: msg.id, result }));
		});

		const mux = new CdpMux(cdpClient);
		let ctorClosed = 0;
		let attachedClosed = 0;
		const session = new MoodleRemoteSession({
			cdp: mux,
			viewport: { width: 420, height: 740, dpr: 2 },
			mode: 'unimib',
			standbyTtlMs: 60_000,
			onClosed: () => {
				ctorClosed++;
			}
		});

		await session.start();
		expect(session.claimed).toBe(false);
		expect(session.closed).toBe(false);

		// Simulate UniMiB redirect, stylesheet load, binary image load, and PhantomStream snapshot while in standby.
		const emitCdp = (method: string, params: Record<string, unknown>) => {
			cdpServer.send(JSON.stringify({ method, params, sessionId: 'sid-1' }));
		};
		emitCdp('Page.frameNavigated', {
			frame: { id: 'f-1', url: 'https://elearning.unimib.it/login/index.php' }
		});
		await new Promise((r) => setTimeout(r, 15));

		emitCdp('CSS.styleSheetAdded', {
			header: {
				styleSheetId: 'sh-1',
				origin: 'regular',
				sourceURL: 'https://elearning.unimib.it/styles.css',
				isInline: false
			}
		});
		emitCdp('Network.requestWillBeSent', {
			requestId: 'r-1',
			request: { url: 'https://elearning.unimib.it/logo.png' }
		});
		emitCdp('Network.responseReceived', {
			requestId: 'r-1',
			type: 'Image',
			response: {
				url: 'https://elearning.unimib.it/logo.png',
				mimeType: 'image/png',
				status: 200
			}
		});
		emitCdp('Network.loadingFinished', { requestId: 'r-1' });
		emitCdp('Runtime.bindingCalled', {
			name: '__mbPsEmit',
			payload: JSON.stringify({
				type: PS_STREAM.SNAPSHOT,
				payload: {
					streamSessionId: 'st-1',
					snapshotId: 1,
					viewportWidth: 420,
					viewportHeight: 740,
					html: '<img src="/logo.png">',
					nodeIds: ['1']
				}
			})
		});
		await new Promise((r) => setTimeout(r, 25));
		expect(session.ready).toBe(true);

		// Claim exclusively with desktop client 1; a second client must be rejected.
		const [client1Peer, client1Server] = createMockSocketPair();
		const [client2Peer, client2Server] = createMockSocketPair();
		const received1: Array<string | ArrayBuffer | ArrayBufferView> = [];
		client1Peer.addEventListener('message', (ev) =>
			received1.push(ev.data as string | ArrayBuffer | ArrayBufferView)
		);

		expect(
			session.attachClient(client1Server, { width: 1280, height: 800, dpr: 1 }, () => {
				attachedClosed++;
			})
		).toBe(true);
		expect(session.claimed).toBe(true);
		expect(session.attachClient(client2Server, { width: 420, height: 740, dpr: 2 })).toBe(false);

		const textMsgs = received1
			.filter((x): x is string => typeof x === 'string')
			.map((s) => JSON.parse(s) as Record<string, unknown>);
		const binaryFrames = received1.filter((x) => x instanceof Uint8Array);

		expect(binaryFrames).toHaveLength(1);
		expect(unpackAssetFrame(binaryFrames[0] as Uint8Array)?.header.urls).toEqual([
			'https://elearning.unimib.it/logo.png'
		]);
		expect(textMsgs.some((m) => m.type === 'nav' && m.host === 'elearning.unimib.it')).toBe(true);
		expect(textMsgs.some((m) => m.type === 'dom_stylesheet' && m.sheetId === 'sh-1')).toBe(true);
		expect(textMsgs.some((m) => m.type === 'status' && m.phase === 'ready')).toBe(true);
		const snap = textMsgs.find(
			(m) => m.type === 'ps_message' && m.psType === PS_STREAM.SNAPSHOT
		) as { payload: { viewportWidth: number; viewportHeight: number } } | undefined;
		expect(snap?.payload.viewportWidth).toBe(1280);
		expect(snap?.payload.viewportHeight).toBe(800);

		// Wait for queued viewport resize CDP command to fire.
		await new Promise((r) => setTimeout(r, 25));
		expect(
			cdpCommands.some(
				(c) =>
					c.method === 'Emulation.setDeviceMetricsOverride' &&
					c.params?.width === 1280 &&
					c.params?.height === 800
			)
		).toBe(true);

		// Closing client 1 disposes the BrowserContext and triggers both close hooks.
		client1Peer.close(1000, 'done');
		await new Promise((r) => setTimeout(r, 25));
		expect(session.closed).toBe(true);
		expect(ctorClosed).toBe(1);
		expect(attachedClosed).toBe(1);
		expect(cdpCommands.some((c) => c.method === 'Target.disposeBrowserContext')).toBe(true);
		client2Peer.close();
		mux.close();
	});
});

describe('MoodleRemoteSession completing a sign-in', () => {
	const LAUNCH = 'https://elearning.unimib.it/admin/tool/mobile/launch.php';

	/** A session with its client, over a browser that says what it is told. */
	async function signingIn() {
		const [cdpClient, cdpServer] = createMockSocketPair();
		const [peer, client] = createMockSocketPair();
		const commands: Array<{ method: string; params: Record<string, unknown> }> = [];
		cdpServer.addEventListener('message', (ev) => {
			const {
				id,
				method,
				params = {}
			} = JSON.parse(String(ev.data)) as {
				id: number;
				method: string;
				params?: Record<string, unknown>;
			};
			commands.push({ method, params });
			const results: Record<string, Record<string, unknown>> = {
				'Target.createBrowserContext': { browserContextId: 'ctx-1' },
				'Target.createTarget': { targetId: 'tgt-1' },
				'Target.attachToTarget': { sessionId: 'sid-1' },
				'Page.getFrameTree': { frameTree: { frame: { id: 'f-1' } } },
				'Page.getNavigationHistory': { currentIndex: 0, entries: [] },
				'Runtime.evaluate': {
					result: { value: JSON.stringify({ href: 'https://idp.example/form', callbackHref: '' }) }
				},
				'Network.getCookies': {
					cookies: [
						{ name: 'MoodleSession', domain: 'elearning.unimib.it', path: '/' },
						{ name: 'university', domain: '.unimib.it', path: '/' }
					]
				}
			};
			cdpServer.send(JSON.stringify({ id, result: results[method] ?? {} }));
		});
		const told: Array<Record<string, unknown>> = [];
		peer.addEventListener('message', (ev) => {
			if (typeof ev.data === 'string') told.push(JSON.parse(ev.data) as Record<string, unknown>);
		});
		const mux = new CdpMux(cdpClient);
		const session = new MoodleRemoteSession({
			cdp: mux,
			client,
			viewport: { width: 420, height: 740, dpr: 2 },
			mode: 'unimib',
			onClosed: () => {}
		});
		await session.start();
		const emit = (method: string, params: Record<string, unknown>) =>
			cdpServer.send(JSON.stringify({ method, params, sessionId: 'sid-1' }));
		const launches = () =>
			commands
				.filter(
					({ method, params }) =>
						method === 'Page.navigate' && String(params.url).startsWith(LAUNCH)
				)
				.map(({ params }) => new URL(String(params.url)).searchParams.get('passport') ?? '');
		/** Moodle's answer to the last launch, with these tokens. */
		const answer = async (tokens: string, passport = launches().at(-1)!) => {
			const signature = md5Hex(`https://elearning.unimib.it${passport}`);
			emit('Fetch.requestPaused', {
				requestId: 'r',
				responseHeaders: [
					{ name: 'Location', value: `mybicocca://token=${btoa(`${signature}:::${tokens}`)}` }
				]
			});
			await new Promise((done) => setTimeout(done, 25));
		};
		const outcome = () => told.filter(({ type }) => type === 'auth_success' || type === 'error');
		return { session, commands, told, emit, launches, answer, outcome, mux };
	}

	it('hands over both tokens at once, and launches once', async () => {
		const { answer, launches, outcome, session, mux } = await signingIn();
		await answer('key:::private');
		expect(outcome()).toEqual([{ type: 'auth_success', wsToken: 'key', privateToken: 'private' }]);
		expect(launches()).toHaveLength(1);
		expect(session.closed).toBe(true);
		mux.close();
	});

	it('launches once more without the private token, signed out of Moodle alone, and shows none of it', async () => {
		const { answer, launches, outcome, commands, told, emit, mux } = await signingIn();
		await answer('key');
		expect(outcome()).toEqual([]);
		expect(launches()).toHaveLength(2);
		expect(launches()[1]).not.toBe(launches()[0]);
		expect(commands.filter(({ method }) => method === 'Network.deleteCookies')).toEqual([
			{
				method: 'Network.deleteCookies',
				params: { name: 'MoodleSession', domain: 'elearning.unimib.it', path: '/' }
			}
		]);
		const shown = told.length;
		emit('Page.frameNavigated', { frame: { id: 'f-1', url: 'https://idp.example/continue' } });
		await new Promise((done) => setTimeout(done, 25));
		expect(told).toHaveLength(shown);
		await answer('key2:::private2');
		expect(outcome()).toEqual([
			{ type: 'auth_success', wsToken: 'key2', privateToken: 'private2' }
		]);
		mux.close();
	});

	it('fails when the second launch brings none either, and takes no first answer for it', async () => {
		const { answer, launches, outcome, session, mux } = await signingIn();
		await answer('key');
		// Told of the first once more, in another way: the same answer counts once.
		await answer('key', launches()[0]);
		expect(outcome()).toEqual([]);
		await answer('key');
		expect(outcome()).toMatchObject([{ type: 'error', code: 'no_private_token' }]);
		expect(launches()).toHaveLength(2);
		expect(session.closed).toBe(true);
		mux.close();
	});

	it('fails when a page of the second launch waits for the student, who sees none of it', async () => {
		const { answer, launches, outcome, told, emit, mux } = await signingIn();
		await answer('key');
		const shown = told.length;
		emit('Page.frameNavigated', { frame: { id: 'f-1', url: 'https://idp.example/form' } });
		emit('Page.loadEventFired', {});
		await new Promise((done) => setTimeout(done, 1_000));
		expect(told).toHaveLength(shown);
		await new Promise((done) => setTimeout(done, 2_500));
		expect(outcome()).toMatchObject([{ type: 'error', code: 'no_private_token' }]);
		expect(launches()).toHaveLength(2);
		mux.close();
	}, 10_000);
});

describe('MoodlePoolCoordinator pre-warming & Turnstile single-RTT flow', () => {
	it('wakes the predicted container on /prewarm, /session, and turnstile_required responses', async () => {
		const woken: string[] = [];
		const waitUntilPromises: Array<Promise<unknown>> = [];
		const state: CfDurableObjectState = {
			id: { toString: () => 'global' },
			storage: {
				async setAlarm() {},
				async deleteAlarm() {}
			},
			waitUntil(p) {
				waitUntilPromises.push(p);
			}
		};

		const env: WorkerEnv = {
			MOODLE_MAX_BROWSERS: '4',
			MOODLE_MAX_CONTEXTS_PER_BROWSER: '2',
			MOODLE_BROWSER: {
				idFromName: (name) => ({ toString: () => name }),
				get: (id) => ({
					async fetch(req) {
						const url = new URL(typeof req === 'string' ? req : (req as Request).url);
						if (url.pathname === '/wake') woken.push(id.toString());
						return new Response('ok');
					}
				})
			}
		};

		const coordinator = new MoodlePoolCoordinator(state, env);
		env.MOODLE_POOL = {
			idFromName: (name) => ({ toString: () => name }),
			get: () => ({ fetch: (req) => coordinator.fetch(req as Request) })
		};

		// 1. Worker /prewarm returns 204 immediately and wakes browser-1.
		const ctxPromises: Array<Promise<unknown>> = [];
		const prewarmRes = await handleMoodleBrowserWorker(
			new Request(`https://web.mybicocca.it${MOODLE_BROWSER_PREWARM_PATH}`, {
				method: 'POST',
				headers: { 'sec-fetch-site': 'same-origin' }
			}),
			env,
			{
				waitUntil(p) {
					ctxPromises.push(p);
				}
			}
		);
		expect(prewarmRes.status).toBe(204);
		await Promise.allSettled([...ctxPromises, ...waitUntilPromises]);
		expect(woken).toEqual(['browser-1']);

		// 2. Direct /session wakes the assigned container immediately before returning ticket.
		const sessionRes = await handleMoodleBrowserWorker(
			new Request(`https://web.mybicocca.it${MOODLE_BROWSER_SESSION_PATH}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
				body: JSON.stringify({ viewport: { width: 420, height: 640, dpr: 2 } })
			}),
			env
		);
		expect(sessionRes.status).toBe(200);
		await Promise.allSettled(waitUntilPromises);
		expect(woken).toEqual(['browser-1', 'browser-1']);

		// 3. With Turnstile enabled and no token yet, returns 403 turnstile_required + site key and pre-wakes target.
		const tsWoken: string[] = [];
		const tsWaitUntil: Array<Promise<unknown>> = [];
		const tsCoordinator = new MoodlePoolCoordinator(
			{
				...state,
				waitUntil(p) {
					tsWaitUntil.push(p);
				}
			},
			{
				...env,
				TURNSTILE_SECRET: 'secret-key',
				TURNSTILE_SITE_KEY: 'site-key-123',
				MOODLE_BROWSER: {
					idFromName: (name) => ({ toString: () => name }),
					get: (id) => ({
						async fetch() {
							tsWoken.push(id.toString());
							return new Response('ok');
						}
					})
				}
			}
		);
		const challengeRes = await tsCoordinator.fetch(
			new Request(`https://web.mybicocca.it${MOODLE_BROWSER_SESSION_PATH}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify({ viewport: { width: 420, height: 640, dpr: 1 } })
			})
		);
		expect(challengeRes.status).toBe(403);
		expect(await challengeRes.json()).toMatchObject({
			error: 'turnstile_required',
			turnstileSiteKey: 'site-key-123'
		});
		await Promise.allSettled(tsWaitUntil);
		expect(tsWoken).toEqual(['browser-1']);
	});
});
