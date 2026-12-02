import { describe, expect, it } from 'vitest';
import { parseMoodleCallbackToken } from './moodleAuth.ts';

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
