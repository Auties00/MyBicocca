import { describe, expect, it } from 'vitest';
import type {
	CfContainer,
	CfDurableObjectState,
	CfWebSocket,
	CfWebSocketResponse,
	WorkerEnv
} from './cfTypes.ts';
import { MoodleBrowserWorker } from './durableObjects.ts';
import {
	RR_EVENT_FULL_SNAPSHOT,
	RR_EVENT_INCREMENTAL_SNAPSHOT,
	RR_INC_INPUT,
	RR_INC_MOUSE_MOVE,
	RR_INC_MUTATION,
	rewriteCssUrls,
	rewriteSrcset,
	sanitizeAndRewriteRrwebEvent
} from './domMirrorTransform.ts';
import { md5Hex, verifyAndParseLaunchToken } from './md5.ts';
import { BrowserPoolState, DEFAULT_POOL_CONFIG } from './pool.ts';
import {
	MIRROR_ASSET_PREFIX,
	clampViewport,
	packAssetFrame,
	parseClientMessage,
	unpackAssetFrame
} from './protocol.ts';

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

	it('accepts whitelisted DOM interactions and rejects raw CDP or oversized payloads', () => {
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_click', docSeq: 2, nodeId: 42, rx: 0.25, ry: 0.75 })
			)
		).toEqual({
			type: 'dom_click',
			docSeq: 2,
			nodeId: 42,
			rx: 0.25,
			ry: 0.75,
			button: 'left',
			clickCount: 1
		});
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_input', docSeq: 2, nodeId: 7, value: 'hello' })
			)
		).toEqual({
			type: 'dom_input',
			docSeq: 2,
			nodeId: 7,
			value: 'hello'
		});
		expect(
			parseClientMessage(JSON.stringify({ type: 'dom_check', docSeq: 2, nodeId: 8, checked: true }))
		).toEqual({
			type: 'dom_check',
			docSeq: 2,
			nodeId: 8,
			checked: true
		});
		expect(
			parseClientMessage(
				JSON.stringify({ type: 'dom_select', docSeq: 2, nodeId: 9, indices: [0, 2] })
			)
		).toEqual({
			type: 'dom_select',
			docSeq: 2,
			nodeId: 9,
			indices: [0, 2]
		});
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
				JSON.stringify({ type: 'dom_input', docSeq: 2, nodeId: 7, value: 'x'.repeat(600) })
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

describe('DOM mirror CSS & rrweb sanitization', () => {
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

	it('strips scripts, inline handlers, form actions, password values, and defers external CSS to dom_stylesheet', () => {
		const passwordIds = new Set<number>();
		const styleTextIds = new Set<number>();
		const fullSnapshot = {
			type: RR_EVENT_FULL_SNAPSHOT,
			timestamp: 1000,
			data: {
				node: {
					id: 1,
					type: 0,
					childNodes: [
						{
							id: 2,
							type: 2,
							tagName: 'html',
							attributes: {},
							childNodes: [
								{
									id: 3,
									type: 2,
									tagName: 'head',
									attributes: {},
									childNodes: [
										{ id: 4, type: 2, tagName: 'script', attributes: { src: '/evil.js' } },
										{
											id: 5,
											type: 2,
											tagName: 'link',
											attributes: { rel: 'stylesheet', href: 'https://cdn.idp.it/theme.css' }
										},
										{
											id: 6,
											type: 2,
											tagName: 'meta',
											attributes: { 'http-equiv': 'refresh', content: '0;url=https://evil.test' }
										}
									]
								},
								{
									id: 7,
									type: 2,
									tagName: 'body',
									attributes: {},
									childNodes: [
										{
											id: 8,
											type: 2,
											tagName: 'form',
											attributes: {
												action: 'https://idp-idm.unimib.it/post',
												onsubmit: 'alert(1)'
											},
											childNodes: [
												{
													id: 9,
													type: 2,
													tagName: 'input',
													attributes: { type: 'password', name: 'j_password', value: 'TOPSECRET' }
												},
												{
													id: 10,
													type: 2,
													tagName: 'a',
													attributes: { href: '/spid/login', onclick: 'hack()' }
												},
												{
													id: 11,
													type: 2,
													tagName: 'img',
													attributes: { src: '/qr.png', onerror: 'evil()' }
												}
											]
										}
									]
								}
							]
						}
					]
				}
			}
		};

		const res = sanitizeAndRewriteRrwebEvent(fullSnapshot, {
			baseUrl: 'https://idp-idm.unimib.it/idp/login',
			lookupStylesheet: (href) =>
				href === 'https://cdn.idp.it/theme.css' ? 'body { background: url(bg.png); }' : undefined,
			passwordNodeIds: passwordIds,
			styleTextNodeIds: styleTextIds
		});

		expect(res.event).not.toBeNull();
		expect(passwordIds.has(9)).toBe(true);
		expect(res.referencedUrls).toEqual(['https://idp-idm.unimib.it/qr.png']);
		expect(res.missingStylesheetHrefs).toEqual(['https://cdn.idp.it/theme.css']);

		const html = (
			res.event!.data as {
				node: {
					childNodes: Array<{ childNodes: Array<{ childNodes: Array<Record<string, unknown>> }> }>;
				};
			}
		).node.childNodes[0];
		const headKids = html.childNodes[0].childNodes;
		// Script and meta-refresh removed; external stylesheet link has `data-mb-sheet-href` and no `href`.
		expect(headKids).toHaveLength(1);
		expect((headKids[0].attributes as Record<string, unknown>)['data-mb-sheet-href']).toBe(
			'https://cdn.idp.it/theme.css'
		);
		expect((headKids[0].attributes as Record<string, unknown>).href).toBeUndefined();

		const form = html.childNodes[1].childNodes[0];
		const formAttrs = form.attributes as Record<string, unknown>;
		expect(formAttrs.action).toBeUndefined();
		expect(formAttrs.onsubmit).toBeUndefined();

		const formKids = form.childNodes as Array<{ attributes: Record<string, unknown> }>;
		// Password value stripped
		expect(formKids[0].attributes.value).toBeUndefined();
		// Link delegated to remote
		expect(formKids[1].attributes.href).toBe('#');
		expect(formKids[1].attributes['data-mb-href']).toBe('https://idp-idm.unimib.it/spid/login');
		expect(formKids[1].attributes.onclick).toBeUndefined();
		// Image rewritten to `data-mb-src` and `onerror` stripped
		expect(formKids[2].attributes.src).toBeUndefined();
		expect(formKids[2].attributes['data-mb-src']).toBe('https://idp-idm.unimib.it/qr.png');
		expect(formKids[2].attributes.onerror).toBeUndefined();

		// Subsequent incremental input mutation for password node is dropped completely.
		const pwEcho = sanitizeAndRewriteRrwebEvent(
			{
				type: RR_EVENT_INCREMENTAL_SNAPSHOT,
				timestamp: 1001,
				data: { source: RR_INC_INPUT, id: 9, text: 'secret' }
			},
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds,
				styleTextNodeIds: styleTextIds
			}
		);
		expect(pwEcho.event).toBeNull();

		// Mouse move noise is dropped.
		const mouseNoise = sanitizeAndRewriteRrwebEvent(
			{
				type: RR_EVENT_INCREMENTAL_SNAPSHOT,
				timestamp: 1002,
				data: { source: RR_INC_MOUSE_MOVE, positions: [] }
			},
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds,
				styleTextNodeIds: styleTextIds
			}
		);
		expect(mouseNoise.event).toBeNull();

		// Attribute mutation strips inline handlers & rewrites img `src` to `data-mb-src`.
		const attrMut = sanitizeAndRewriteRrwebEvent(
			{
				type: RR_EVENT_INCREMENTAL_SNAPSHOT,
				timestamp: 1003,
				data: {
					source: RR_INC_MUTATION,
					attributes: [{ id: 11, attributes: { src: '/qr2.png', onload: 'evil()' } }]
				}
			},
			{
				baseUrl: 'https://idp-idm.unimib.it/idp/login',
				lookupStylesheet: () => undefined,
				passwordNodeIds: passwordIds,
				styleTextNodeIds: styleTextIds
			}
		);
		expect(attrMut.referencedUrls).toEqual(['https://idp-idm.unimib.it/qr2.png']);
		const attrs = (
			attrMut.event!.data as { attributes: Array<{ attributes: Record<string, unknown> }> }
		).attributes[0].attributes;
		expect(attrs.src).toBeUndefined();
		expect(attrs.onload).toBeUndefined();
		expect(attrs['data-mb-src']).toBe('https://idp-idm.unimib.it/qr2.png');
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

	it('defaults to 10,240 simultaneous capacity across Cloudflare Containers', () => {
		expect(DEFAULT_POOL_CONFIG.maxBrowsers * DEFAULT_POOL_CONFIG.maxContextsPerBrowser).toBe(
			10_240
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

			// Binary asset frames stream cleanly from container -> client.
			const clientReceived: Array<unknown> = [];
			clientEnd.addEventListener('message', (ev) => clientReceived.push(ev.data));
			const bin = new Uint8Array([1, 2, 3, 4]).buffer;
			upstreamServer.send(bin);
			expect(clientReceived).toContain(bin);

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
});
