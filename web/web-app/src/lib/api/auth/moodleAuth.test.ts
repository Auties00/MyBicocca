import { describe, expect, it } from 'vitest';
import {
	MOODLE_PROTOCOL_SCHEME,
	createMoodleBrowserLoginUrl,
	generateMoodlePassport,
	parseMoodleCallbackToken,
	parseMoodleCallbackUrl,
	supportsLocalMoodleProtocolHandler
} from './moodleAuth.ts';

describe('parseMoodleCallbackToken', () => {
	it('decodes signature, wsToken, and privateToken', () => {
		const encoded = btoa('sig123:::ws_abc_123:::priv_xyz_456');
		expect(parseMoodleCallbackToken(encoded)).toEqual({
			wsToken: 'ws_abc_123',
			privateToken: 'priv_xyz_456'
		});
	});

	it('accepts payloads without a privateToken', () => {
		const encoded = btoa('sig123:::ws_only');
		expect(parseMoodleCallbackToken(encoded)).toEqual({
			wsToken: 'ws_only',
			privateToken: null
		});
	});

	it('accepts URL-encoded and base64url payloads', () => {
		const encoded = encodeURIComponent(btoa('sig:::token+1/2:::priv'));
		expect(parseMoodleCallbackToken(encoded)).toEqual({
			wsToken: 'token+1/2',
			privateToken: 'priv'
		});
	});

	it('rejects empty or malformed payloads', () => {
		expect(parseMoodleCallbackToken('')).toBeNull();
		expect(parseMoodleCallbackToken('not-valid-base64!!!')).toBeNull();
		expect(parseMoodleCallbackToken(btoa('only-signature'))).toBeNull();
		expect(parseMoodleCallbackToken(btoa('sig:::   '))).toBeNull();
	});
});

describe('createMoodleBrowserLoginUrl', () => {
	it('builds the launch.php URL with percent-encoded web+mybicocca scheme and random passport', () => {
		const passport = generateMoodlePassport();
		expect(passport).toMatch(/^[0-9a-f]{32}$/);

		const url = createMoodleBrowserLoginUrl(passport);
		expect(url).toContain('https://elearning.unimib.it/admin/tool/mobile/launch.php?');
		expect(url).toContain('urlscheme=web%2Bmybicocca');

		const parsed = new URL(url);
		expect(parsed.searchParams.get('service')).toBe('moodle_mobile_app');
		expect(parsed.searchParams.get('passport')).toBe(passport);
		expect(parsed.searchParams.get('urlscheme')).toBe(MOODLE_PROTOCOL_SCHEME);
	});
});

describe('parseMoodleCallbackUrl', () => {
	const encoded = btoa('sig123:::ws_local_1:::priv_local_2');

	it('parses web+mybicocca://token=... and web+mybicocca:token=... URLs', () => {
		expect(parseMoodleCallbackUrl(`web+mybicocca://token=${encoded}`)).toEqual({
			wsToken: 'ws_local_1',
			privateToken: 'priv_local_2'
		});
		expect(parseMoodleCallbackUrl(`WEB+MYBICOCCA:token=${encoded}&extra=1#frag`)).toEqual({
			wsToken: 'ws_local_1',
			privateToken: 'priv_local_2'
		});
	});

	it('rejects unexpected schemes or missing token parameters', () => {
		expect(parseMoodleCallbackUrl(`moodlemobile://token=${encoded}`)).toBeNull();
		expect(parseMoodleCallbackUrl(`https://evil.example/?token=${encoded}`)).toBeNull();
		expect(parseMoodleCallbackUrl('web+mybicocca://other=123')).toBeNull();
		expect(parseMoodleCallbackUrl('')).toBeNull();
	});
});

describe('supportsLocalMoodleProtocolHandler', () => {
	const fn = () => undefined;

	it('returns true on desktop secure contexts with registerProtocolHandler and BroadcastChannel', () => {
		expect(
			supportsLocalMoodleProtocolHandler({
				isSecureContext: true,
				registerProtocolHandler: fn,
				broadcastChannel: fn,
				userAgent:
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/148.0.0.0 Safari/537.36'
			})
		).toBe(true);
		expect(
			supportsLocalMoodleProtocolHandler({
				isSecureContext: true,
				registerProtocolHandler: fn,
				broadcastChannel: fn,
				userAgent:
					'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:136.0) Gecko/20100101 Firefox/136.0'
			})
		).toBe(true);
	});

	it('returns false on insecure contexts, Safari without the API, and Android browsers', () => {
		expect(
			supportsLocalMoodleProtocolHandler({
				isSecureContext: false,
				registerProtocolHandler: fn,
				broadcastChannel: fn,
				userAgent: 'Chrome/148'
			})
		).toBe(false);
		expect(
			supportsLocalMoodleProtocolHandler({
				isSecureContext: true,
				registerProtocolHandler: undefined,
				broadcastChannel: fn,
				userAgent: 'Safari/605.1.15'
			})
		).toBe(false);
		expect(
			supportsLocalMoodleProtocolHandler({
				isSecureContext: true,
				registerProtocolHandler: fn,
				broadcastChannel: fn,
				userAgent: 'Mozilla/5.0 (Android 15; Mobile; rv:136.0) Gecko/136.0 Firefox/136.0'
			})
		).toBe(false);
	});
});
