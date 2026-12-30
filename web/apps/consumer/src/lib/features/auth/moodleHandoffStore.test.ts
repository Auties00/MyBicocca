import { v4 as randomUUID } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { idbGet } from '#lib/data/idb.ts';
import { vault, type Sealed } from '#lib/data/vault.ts';
import {
	MOODLE_HANDOFF_TTL_MS,
	MOODLE_TAKEN_TTL_MS,
	MOODLE_TOKENS_TTL_MS,
	dropHandoff,
	failureOf,
	handoffOpen,
	holdReturn,
	leaveFailure,
	leaveTokens,
	openHandoff,
	sweepHandoffs,
	takeProgress,
	takeTokens
} from './moodleHandoffStore.ts';

/* Node has no IndexedDB: the app's stores run in memory, which here stands for the browser's. */
vi.mock('#lib/data/idb.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/data/idb.ts')>()),
	idbVolatile: async () => false
}));

const tokens = { wsToken: 'ws-token', privateToken: 'private-token' };
const progress = { esse3: { username: 'm.rossi', password: 'secret-password' } };

describe('the page that comes back', () => {
	it('still hears an answer that waits behind a page busy past the limit, and none after it', async () => {
		vi.useFakeTimers();
		const before = navigator.locks;
		let give: ((lock: object | null) => unknown) | undefined;
		const request = (_name: string, _options: object, run: typeof give) => {
			give = run;
			return new Promise(() => {});
		};
		Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
		try {
			const heard = holdReturn(randomUUID());
			/* Eight seconds' limit, the page busy for eleven: the timer runs late, the answer behind it. */
			vi.setSystemTime(Date.now() + 3_000);
			await vi.advanceTimersByTimeAsync(8_000);
			void give!({});
			expect(await heard).toBeTypeOf('function');

			const never = holdReturn(randomUUID());
			await vi.advanceTimersByTimeAsync(8_000);
			expect(await never).toBe('unanswered');
			/* Given after all: let go at once, for the page loaded again. */
			expect(give!({})).toBeUndefined();
		} finally {
			vi.useRealTimers();
			Object.defineProperty(navigator, 'locks', { value: before, configurable: true });
		}
	});
});

describe('the sealed hand-off', () => {
	it('seals the progress and the tokens at rest, nothing secret in the clear', async () => {
		const state = randomUUID();
		expect(await openHandoff(state, progress, 0)).toBe(true);
		expect(await leaveTokens(state, tokens, 0)).toBe(true);
		for (const part of ['progress', 'tokens']) {
			const sealed = await idbGet<Sealed>('vault', `handoff/${state}/${part}`);
			expect(sealed?.data).toBeInstanceOf(ArrayBuffer);
			const bytes = new TextDecoder().decode(sealed?.data);
			expect(bytes).not.toContain('secret-password');
			expect(bytes).not.toContain('ws-token');
		}
		expect(JSON.stringify(await idbGet('meta', `handoff/${state}`))).not.toMatch(/secret|token"/);
		await dropHandoff(state);
	});

	it('gives the progress and the tokens once each', async () => {
		const state = randomUUID();
		await openHandoff(state, progress, 0);
		await leaveTokens(state, tokens, 0);
		expect(await takeProgress(state, 1)).toEqual(progress);
		expect(await takeTokens(state, 1)).toEqual(tokens);
		expect(await takeTokens(state, 1)).toBeUndefined();
		// Used: no second sign-in leaves tokens under it.
		expect(await leaveTokens(state, tokens, 2)).toBe(false);
	});

	it('takes the tokens once when two takes race', async () => {
		const state = randomUUID();
		await openHandoff(state, undefined, 0);
		await leaveTokens(state, tokens, 0);
		const taken = await Promise.all([
			takeTokens(state, 1),
			takeTokens(state, 1),
			takeTokens(state, 1)
		]);
		expect(taken.filter((item) => item !== undefined)).toEqual([tokens]);
	});

	it('leaves tokens only under a state some tab opened, and only once', async () => {
		expect(await leaveTokens(randomUUID(), tokens, 0)).toBe(false);
		const state = randomUUID();
		await openHandoff(state, undefined, 0);
		expect(await leaveTokens(state, tokens, 0)).toBe(true);
		expect(await leaveTokens(state, { ...tokens, wsToken: 'other' }, 0)).toBe(false);
		expect(await takeTokens(state, 0)).toEqual(tokens);
	});

	it('lets the tokens and the state expire', async () => {
		const late = randomUUID();
		await openHandoff(late, undefined, 0);
		await leaveTokens(late, tokens, 0);
		expect(await takeTokens(late, MOODLE_TOKENS_TTL_MS)).toBeUndefined();
		expect(await idbGet('vault', `handoff/${late}/tokens`)).toBeUndefined();

		const gone = randomUUID();
		await openHandoff(gone, progress, 0);
		expect(await leaveTokens(gone, tokens, MOODLE_HANDOFF_TTL_MS)).toBe(false);
		expect(await takeProgress(gone, MOODLE_HANDOFF_TTL_MS)).toBeUndefined();
		expect(await idbGet('vault', `handoff/${gone}/progress`)).toBeUndefined();
	});

	it('sweeps the expired states and what is sealed under unknown ones', async () => {
		const expired = randomUUID();
		const live = randomUUID();
		const orphan = randomUUID();
		await openHandoff(expired, progress, 0);
		await openHandoff(live, progress, MOODLE_HANDOFF_TTL_MS);
		await vault.set(`handoff/${orphan}/tokens`, tokens);
		await sweepHandoffs(MOODLE_HANDOFF_TTL_MS + 1);
		expect(await idbGet('meta', `handoff/${expired}`)).toBeUndefined();
		expect(await idbGet('vault', `handoff/${expired}/progress`)).toBeUndefined();
		expect(await idbGet('vault', `handoff/${orphan}/tokens`)).toBeUndefined();
		expect(await takeProgress(live, MOODLE_HANDOFF_TTL_MS + 1)).toEqual(progress);
	});

	it('keeps the progress a moment more once taken, for the page replacing the one that took it', async () => {
		const state = randomUUID();
		await openHandoff(state, progress, 0);
		expect(await takeProgress(state, 10)).toEqual(progress);
		expect(await takeProgress(state, 20_000)).toEqual(progress);
		/* Its own time from the first take, however often taken. */
		expect(await takeProgress(state, 10 + MOODLE_TAKEN_TTL_MS)).toBeUndefined();
		expect(await idbGet('vault', `handoff/${state}/progress`)).toBeUndefined();

		const late = randomUUID();
		await openHandoff(late, progress, 0);
		expect(await takeProgress(late, MOODLE_HANDOFF_TTL_MS - 1)).toEqual(progress);
		expect(await takeProgress(late, MOODLE_HANDOFF_TTL_MS)).toBeUndefined();
	});

	it('sweeps what a page took and went with, as its time ends', async () => {
		vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: 0 });
		try {
			const state = randomUUID();
			await openHandoff(state, progress, 0);
			await takeProgress(state, 0);
			await sweepHandoffs(Date.now());
			await vi.advanceTimersByTimeAsync(MOODLE_TAKEN_TTL_MS - 1);
			expect(await idbGet('vault', `handoff/${state}/progress`)).toBeDefined();
			await vi.advanceTimersByTimeAsync(1);
			await vi.waitFor(async () =>
				expect(await idbGet('vault', `handoff/${state}/progress`)).toBeUndefined()
			);
		} finally {
			vi.useRealTimers();
		}
	});

	it('lets no sign-in go on under a state whose progress was taken', async () => {
		const state = randomUUID();
		await openHandoff(state, progress, 0);
		await takeProgress(state, 1);
		expect(await handoffOpen(state, 2)).toBe(false);
		expect(await leaveTokens(state, tokens, 2)).toBe(false);
		expect(await leaveFailure(state, 'signin_failed', 2)).toBe(false);
		expect(await openHandoff(state, { step: 2 }, 2)).toBe(false);
		expect(await takeProgress(state, 3)).toEqual(progress);
	});

	it('seals the progress again when the same state opens another sign-in, never once used', async () => {
		const state = randomUUID();
		await openHandoff(state, { step: 1 }, 0);
		expect(await leaveTokens(state, tokens, 0)).toBe(true);
		// Opened again before the tokens are taken: they stay, with the progress as it is now.
		expect(await openHandoff(state, { step: 2 }, 1)).toBe(true);
		expect(await takeProgress(state, 1)).toEqual({ step: 2 });
		expect(await takeTokens(state, 1)).toEqual(tokens);
		expect(await openHandoff(state, { step: 3 }, 2)).toBe(false);
	});

	it('keeps the failure of a sign-in for the onboarding coming back', async () => {
		expect(await leaveFailure(randomUUID(), 'signin_failed', 0)).toBe(false);
		const state = randomUUID();
		await openHandoff(state, progress, 0);
		expect(await failureOf(state, 0)).toBeUndefined();
		expect(await leaveFailure(state, 'signin_failed', 0)).toBe(true);
		expect(await failureOf(state, 1)).toBe('signin_failed');
		expect(JSON.stringify(await idbGet('meta', `handoff/${state}`))).toContain('signin_failed');
		expect(await failureOf(state, MOODLE_HANDOFF_TTL_MS)).toBeUndefined();
	});

	it('knows whether anything can be kept only once IndexedDB has answered', async () => {
		vi.resetModules();
		const fresh = await import('./moodleHandoffStore.ts');
		expect(fresh.canKeepHandoffs()).toBeUndefined();
		await vi.waitFor(() => expect(fresh.canKeepHandoffs()).toBe(true));
	});

	it('clears a noted failure when the same state opens another sign-in', async () => {
		const state = randomUUID();
		await openHandoff(state, progress, 0);
		await leaveFailure(state, 'signin_failed', 0);
		await openHandoff(state, progress, 1);
		expect(await failureOf(state, 1)).toBeUndefined();
	});

	it('takes unusable tokens as none, and the state as used', async () => {
		const state = randomUUID();
		await openHandoff(state, undefined, 0);
		await leaveTokens(state, { wsToken: '', privateToken: 'private' }, 0);
		expect(await takeTokens(state, 1)).toBeUndefined();
		expect(await leaveTokens(state, tokens, 1)).toBe(false);
		// Nor is one of the two without the other.
		for (const privateToken of ['', null]) {
			const next = randomUUID();
			await openHandoff(next, undefined, 0);
			await leaveTokens(next, { wsToken: 'ws', privateToken } as never, 0);
			expect(await takeTokens(next, 1)).toBeUndefined();
		}
	});

	it('tells tokens that could not be read from none left, and says why', async () => {
		const state = randomUUID();
		await openHandoff(state, undefined, 0);
		await leaveTokens(state, tokens, 0);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		vi.spyOn(vault, 'get').mockRejectedValueOnce(new Error('The vault key is gone'));
		expect(await takeTokens(state, 1)).toBe('failed');
		expect(warn).toHaveBeenCalledWith(
			'E-Learning hand-off: taking the tokens failed',
			expect.any(Error)
		);
		vi.restoreAllMocks();
	});

	it('keeps nothing where IndexedDB is refused', async () => {
		const idb = await import('#lib/data/idb.ts');
		vi.spyOn(idb, 'idbVolatile').mockResolvedValueOnce(true);
		expect(await openHandoff(randomUUID(), progress, 0)).toBe(false);
	});
});
