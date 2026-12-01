import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { md5 } from './md5.ts';
import {
	attemptFor,
	beginAttempt,
	endAttempt,
	launchUrl,
	readLink,
	supportsHandoff
} from './moodleHandoff.ts';

const nodeMd5 = (text: string) => createHash('md5').update(text).digest('hex');
const sign = (passport: string) => nodeMd5(`https://elearning.unimib.it${passport}`);
const link = (payload: string) => `web+mybicocca://token=${btoa(payload)}`;

function memoryStore() {
	const values = new Map<string, string>();
	return {
		getItem: (key: string) => values.get(key) ?? null,
		setItem: (key: string, value: string) => void values.set(key, value),
		removeItem: (key: string) => void values.delete(key)
	};
}

describe('md5', () => {
	it('agrees with Node across block boundaries and non-ASCII text', () => {
		const samples = ['', 'abc', 'é€', ...[55, 56, 63, 64, 65, 200].map((n) => 'x'.repeat(n))];
		expect(samples.map(md5)).toEqual(samples.map(nodeMd5));
	});
});

describe('supportsHandoff', () => {
	const register = () => undefined;

	it('needs protocol handlers on a desktop browser', () => {
		const userAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158.0';
		expect(supportsHandoff({ registerProtocolHandler: register, userAgent })).toBe(true);
		expect(supportsHandoff({ userAgent })).toBe(false);
	});

	it('leaves phones out even when they expose the call', () => {
		const userAgent = 'Mozilla/5.0 (Android 15; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0';
		expect(supportsHandoff({ registerProtocolHandler: register, userAgent })).toBe(false);
	});
});

describe('attempts', () => {
	it('matches only the signature of a pending attempt, once', () => {
		const store = memoryStore();
		const passport = beginAttempt('account', store, 0);
		expect(attemptFor(sign('another'), store, 1)).toBeUndefined();
		expect(attemptFor(sign(passport), store, 1)?.accountId).toBe('account');
		endAttempt(passport, store, 1);
		expect(attemptFor(sign(passport), store, 1)).toBeUndefined();
	});

	it('expires after fifteen minutes', () => {
		const store = memoryStore();
		const passport = beginAttempt('account', store, 0);
		expect(attemptFor(sign(passport), store, 15 * 60_000 - 1)).toBeDefined();
		expect(attemptFor(sign(passport), store, 15 * 60_000)).toBeUndefined();
	});

	it('keeps the latest five', () => {
		const store = memoryStore();
		const passports = Array.from({ length: 6 }, () => beginAttempt('account', store, 0));
		expect(passports.map((passport) => attemptFor(sign(passport), store, 1) !== undefined)).toEqual(
			[false, true, true, true, true, true]
		);
	});

	it('survives a damaged record', () => {
		const store = memoryStore();
		store.setItem('mybicocca:moodle-handoff', '{');
		expect(attemptFor(sign('x'), store, 0)).toBeUndefined();
	});
});

describe('launchUrl', () => {
	it('encodes the plus of the scheme, which Moodle would otherwise read as a space', () => {
		const url = launchUrl('passport-1');
		expect(url).toContain('urlscheme=web%2Bmybicocca');
		expect(url).toContain('passport=passport-1');
		expect(url).not.toContain('confirmed');
		expect(launchUrl('p', { confirmed: true })).toContain('confirmed=1');
	});
});

describe('readLink', () => {
	const payload = `signature:::${'a'.repeat(32)}:::private`;

	it('reads the tokens, as received or percent-encoded', () => {
		const expected = {
			signature: 'signature',
			tokens: { wsToken: 'a'.repeat(32), privateToken: 'private' }
		};
		expect(readLink(link(payload))).toEqual(expected);
		expect(readLink(`  ${encodeURIComponent(link(payload))}\n`)).toEqual(expected);
	});

	it('has no private token when Moodle withheld it', () => {
		expect(readLink(link(`signature:::${'b'.repeat(32)}`))?.tokens.privateToken).toBeNull();
	});

	it('rejects anything else', () => {
		for (const text of ['', 'https://elearning.unimib.it', 'x://token=!!', link('only'), '%E0']) {
			expect(readLink(text)).toBeUndefined();
		}
	});
});
