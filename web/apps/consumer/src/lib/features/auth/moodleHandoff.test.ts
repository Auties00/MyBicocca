import { describe, expect, it } from 'vitest';
import { memoryStorage } from '#lib/testing/storage.ts';
import {
	MOODLE_PROGRESS_TTL_MS,
	MOODLE_TOKENS_TTL_MS,
	acknowledges,
	afterDelivery,
	dropProgress,
	leaveTokens,
	peekProgress,
	remoteLoginUrl,
	resumePath,
	safeReturnPath,
	saveProgress,
	savedStates,
	sweep,
	takeTokens,
	type HandoffStorage
} from './moodleHandoff.ts';

const tokens = { wsToken: 'ws', privateToken: 'private' };
const ORIGIN = 'https://mybicocca.example';

describe('the progress kept over the sign-in', () => {
	it('is kept under its state until it expires, then gone', () => {
		const storage = memoryStorage();
		expect(saveProgress(storage, 'one', { step: 'elearning' }, 0)).toBe(true);
		expect(peekProgress(storage, 'one', MOODLE_PROGRESS_TTL_MS - 1)).toEqual({
			step: 'elearning'
		});
		expect(peekProgress(storage, 'other', 0)).toBeUndefined();
		expect(savedStates(storage, 0)).toEqual(['one']);

		expect(peekProgress(storage, 'one', MOODLE_PROGRESS_TTL_MS)).toBeUndefined();
		expect(storage.size).toBe(0);
	});

	it('is dropped once used, and swept once expired', () => {
		const storage = memoryStorage();
		saveProgress(storage, 'one', {}, 0);
		saveProgress(storage, 'two', {}, 0);
		dropProgress(storage, 'one');
		expect(savedStates(storage, 0)).toEqual(['two']);
		sweep(storage, MOODLE_PROGRESS_TTL_MS);
		expect(storage.size).toBe(0);
	});

	it('is not kept where storage refuses it', () => {
		const full: HandoffStorage = {
			...memoryStorage(),
			setItem: () => {
				throw new DOMException('Quota exceeded', 'QuotaExceededError');
			}
		};
		expect(saveProgress(full, 'one', {}, 0)).toBe(false);
	});
});

describe('the tokens left for the onboarding', () => {
	it('are taken once', () => {
		const storage = memoryStorage();
		expect(leaveTokens(storage, 'one', tokens, 0)).toBe(true);
		expect(takeTokens(storage, 'other', 0)).toBeUndefined();
		expect(takeTokens(storage, 'one', 1)).toEqual(tokens);
		expect(takeTokens(storage, 'one', 2)).toBeUndefined();
		expect(storage.size).toBe(0);
	});

	it('are gone once expired, and never taken malformed', () => {
		const storage = memoryStorage();
		leaveTokens(storage, 'one', tokens, 0);
		expect(takeTokens(storage, 'one', MOODLE_TOKENS_TTL_MS)).toBeUndefined();
		expect(storage.size).toBe(0);

		storage.setItem('mybicocca:moodle-tokens:two', '{"expiresAt":10,"value":{"wsToken":""}}');
		expect(takeTokens(storage, 'two', 0)).toBeUndefined();
		storage.setItem('mybicocca:moodle-tokens:three', 'not json');
		expect(takeTokens(storage, 'three', 0)).toBeUndefined();
		expect(storage.size).toBe(0);
	});
});

describe('safeReturnPath', () => {
	it("keeps the origin's own paths, with their query", () => {
		expect(safeReturnPath('/login?step=elearning&moodle_state=a', ORIGIN, '/login')).toBe(
			'/login?step=elearning&moodle_state=a'
		);
	});

	it('refuses anything that could leave the origin', () => {
		for (const raw of [
			null,
			'',
			'login',
			'https://evil.example/login',
			`${ORIGIN}/login`,
			'//evil.example/login',
			'/\\evil.example',
			'javascript:alert(1)'
		]) {
			expect(safeReturnPath(raw, ORIGIN, '/login')).toBe('/login');
		}
	});
});

describe('the addresses', () => {
	it('opens the sign-in with its state and the onboarding to go back to', () => {
		const back = resumePath({ pathname: '/login', search: '?step=elearning' }, 'abc');
		expect(back).toBe('/login?step=elearning&moodle_state=abc');
		const url = new URL(remoteLoginUrl(ORIGIN, '/login/moodle-remote', 'abc', back));
		expect(url.origin + url.pathname).toBe(`${ORIGIN}/login/moodle-remote`);
		expect(url.searchParams.get('state')).toBe('abc');
		expect(url.searchParams.get('return')).toBe(back);
	});
});

describe('after delivering the tokens', () => {
	it('closes once answered, goes back with a state, and says it cannot without one', () => {
		expect(afterDelivery(true, 'abc')).toBe('close');
		expect(afterDelivery(true, null)).toBe('close');
		expect(afterDelivery(false, 'abc')).toBe('return');
		expect(afterDelivery(false, null)).toBe('no_opener');
	});

	it('takes only the answer of the onboarding holding its state', () => {
		expect(acknowledges('abc', { state: 'abc' })).toBe(true);
		expect(acknowledges('abc', { state: 'other' })).toBe(false);
		expect(acknowledges('abc', {})).toBe(false);
		expect(acknowledges(null, {})).toBe(true);
		expect(acknowledges(null, { state: 'abc' })).toBe(true);
	});
});
