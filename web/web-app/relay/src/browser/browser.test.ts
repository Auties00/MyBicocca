import { describe, expect, it } from 'vitest';
import { md5Hex, verifyAndParseLaunchToken } from './md5.ts';
import { BrowserPoolState } from './pool.ts';
import { clampViewport, parseClientMessage } from './protocol.ts';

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

describe('protocol validation', () => {
	it('clamps viewport dimensions and DPR to safe bounds', () => {
		expect(clampViewport({ width: 4000, height: 100, dpr: 4 })).toEqual({
			width: 1280,
			height: 360,
			dpr: 1.5
		});
	});

	it('accepts whitelisted UI inputs and rejects arbitrary commands', () => {
		expect(
			parseClientMessage(JSON.stringify({ type: 'mouse', action: 'mousePressed', x: 120, y: 240 }))
		).toEqual({
			type: 'mouse',
			action: 'mousePressed',
			x: 120,
			y: 240,
			button: 'left',
			clickCount: 1,
			deltaX: 0,
			deltaY: 0
		});
		expect(parseClientMessage(JSON.stringify({ type: 'insertText', text: 'hello' }))).toEqual({
			type: 'insertText',
			text: 'hello'
		});
		expect(parseClientMessage(JSON.stringify({ type: 'key', key: 'Backspace' }))).toMatchObject({
			type: 'key',
			key: 'Backspace'
		});
		expect(parseClientMessage(JSON.stringify({ type: 'key', key: 'F12' }))).toBeNull();
		expect(
			parseClientMessage(JSON.stringify({ type: 'cdp', method: 'Target.getTargets' }))
		).toBeNull();
		expect(
			parseClientMessage(JSON.stringify({ type: 'insertText', text: 'x'.repeat(200) }))
		).toBeNull();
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
		expect(t2.ticket.browserId).toBe('browser-1'); // Packed into browser-1!
		expect(t3.ticket.browserId).toBe('browser-2'); // Spilled to browser-2 only when browser-1 is full.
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
