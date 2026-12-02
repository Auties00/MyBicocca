import { describe, expect, it } from 'vitest';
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
import { BrowserPoolState } from './pool.ts';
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
});
