import { v4 as randomUUID } from 'uuid';
import { describe, expect, it, vi } from 'vitest';
import { idbGet } from '#lib/data/idb.ts';
import { vault, type Sealed } from '#lib/data/vault.ts';
import {
	MOODLE_HANDOFF_TTL_MS,
	MOODLE_TOKENS_TTL_MS,
	acknowledges,
	canKeepHandoffs,
	dropHandoff,
	elearningErrorCode,
	failureOf,
	failureAddress,
	finishSignIn,
	leaveFailure,
	leaveTokens,
	openHandoff,
	readSignInQuery,
	remoteLoginUrl,
	resumePath,
	routeSignInMessage,
	safeReturnPath,
	sweepHandoffs,
	takeProgress,
	takeTokens,
	type SignInDelivery
} from './moodleHandoff.ts';

/* Node has no IndexedDB: the app's stores run in memory, which here stands for the browser's. */
vi.mock('#lib/data/idb.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/data/idb.ts')>()),
	idbVolatile: async () => false
}));

const ORIGIN = 'https://mybicocca.example';
const tokens = { wsToken: 'ws-token', privateToken: 'private-token' };
const progress = { esse3: { username: 'm.rossi', password: 'secret-password' } };

describe('safeReturnPath', () => {
	it('keeps the onboarding with its query', () => {
		expect(safeReturnPath('/login?step=elearning&moodle_state=a', ORIGIN, '/login')).toBe(
			'/login?step=elearning&moodle_state=a'
		);
		expect(safeReturnPath('/login', ORIGIN, '/login')).toBe('/login');
	});

	it('refuses anything else, also once normalised', () => {
		for (const raw of [
			null,
			'',
			'login',
			'/.//evil.com',
			'/a/..//evil.com',
			'/%2e//evil.com',
			'/%2E%2E//evil.com',
			'/login/..//evil.com',
			'/login/../calendar',
			'/./login/..//evil.com/login',
			'//evil.com/login',
			'/\\evil.com/login',
			'/\\/evil.com',
			'https://evil.com/login',
			`${ORIGIN}/login`,
			'/login@evil.com',
			'/calendar',
			'javascript:alert(1)'
		]) {
			const result = safeReturnPath(raw, ORIGIN, '/login');
			expect(result, String(raw)).toBe('/login');
			expect(new URL(result, ORIGIN).origin).toBe(ORIGIN);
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
		expect(await takeProgress(state, 1)).toBeUndefined();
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

	it('knows whether anything can be kept, once IndexedDB has answered', async () => {
		canKeepHandoffs();
		await new Promise((resolve) => setTimeout(resolve));
		expect(canKeepHandoffs()).toBe(true);
	});

	it('keeps nothing where IndexedDB is refused', async () => {
		const idb = await import('#lib/data/idb.ts');
		vi.spyOn(idb, 'idbVolatile').mockResolvedValueOnce(true);
		expect(await openHandoff(randomUUID(), progress, 0)).toBe(false);
	});
});

describe('the addresses', () => {
	it('opens the sign-in with its state, the onboarding to go back to, and this tab', () => {
		const back = resumePath(
			{ pathname: '/login', search: '?step=elearning&elearning_error=old' },
			'abc'
		);
		expect(back).toBe('/login?step=elearning&moodle_state=abc');
		const url = new URL(remoteLoginUrl(ORIGIN, '/login/moodle-remote', 'abc', back, true));
		expect(url.pathname).toBe('/login/moodle-remote');
		expect(readSignInQuery(url.search, ORIGIN, '/login')).toEqual({
			state: 'abc',
			returnPath: back,
			sameTab: true
		});
		const own = new URL(remoteLoginUrl(ORIGIN, '/login/moodle-remote', 'abc'));
		expect(readSignInQuery(own.search, ORIGIN, '/login')).toEqual({
			state: 'abc',
			returnPath: null,
			sameTab: false
		});
	});

	it('reads a return path that leaves the site as the onboarding', () => {
		const query = `?state=abc&return=${encodeURIComponent('/.//evil.com')}`;
		expect(readSignInQuery(query, ORIGIN, '/login').returnPath).toBe('/login');
	});

	it('shows a failure on the onboarding it came from', () => {
		const handoff = { state: 'abc', returnPath: '/login?moodle_state=abc', sameTab: true };
		expect(failureAddress(handoff, '/login', 'signin_failed')).toBe(
			'/login?moodle_state=abc&elearning_error=signin_failed'
		);
		expect(failureAddress({ ...handoff, returnPath: null }, '/login', 'no_window')).toBe(
			'/login?elearning_error=no_window'
		);
	});

	it('reads a failure only as one of its codes', () => {
		expect(elearningErrorCode(null)).toBeNull();
		expect(elearningErrorCode('signin_failed')).toBe('signin_failed');
		expect(elearningErrorCode('no_window')).toBe('no_window');
		expect(elearningErrorCode('Call +39 02 … to unlock your account')).toBe('unknown');
		expect(elearningErrorCode('')).toBe('unknown');
	});
});

describe('finishSignIn', () => {
	const delivery = (left: boolean, answered: boolean, opener = false) => {
		const fake = {
			leave: vi.fn<SignInDelivery['leave']>(async () => left),
			acknowledged: vi.fn<SignInDelivery['acknowledged']>(async () => answered),
			toOpener: vi.fn<SignInDelivery['toOpener']>(async () => opener)
		};
		return fake;
	};
	const handoff = { state: 'abc', returnPath: '/login?moodle_state=abc', sameTab: false };

	it('closes once the tab holding the state answers', async () => {
		const fake = delivery(true, true);
		expect(await finishSignIn(tokens, handoff, fake)).toEqual({ kind: 'close' });
		expect(fake.leave).toHaveBeenCalledWith('abc', tokens);
		expect(fake.acknowledged).toHaveBeenCalledWith('abc', 1_500);
	});

	it('goes back to the onboarding when nobody answers, or says it cannot', async () => {
		expect(await finishSignIn(tokens, handoff, delivery(true, false))).toEqual({
			kind: 'return',
			to: '/login?moodle_state=abc'
		});
		expect(
			await finishSignIn(tokens, { ...handoff, returnPath: null }, delivery(true, false))
		).toEqual({ kind: 'no_opener' });
	});

	it('goes straight back when it came from this tab, waiting for nobody', async () => {
		const fake = delivery(true, true);
		expect(await finishSignIn(tokens, { ...handoff, sameTab: true }, fake)).toEqual({
			kind: 'back',
			to: '/login?moodle_state=abc'
		});
		expect(fake.acknowledged).not.toHaveBeenCalled();
		expect(fake.toOpener).not.toHaveBeenCalled();
	});

	it('hands the tokens to the window that opened it where no state is kept', async () => {
		const stateless = delivery(true, true, true);
		expect(await finishSignIn(tokens, { ...handoff, state: null }, stateless)).toEqual({
			kind: 'close'
		});
		expect(stateless.leave).not.toHaveBeenCalled();
		expect(stateless.acknowledged).not.toHaveBeenCalled();
		expect(stateless.toOpener).toHaveBeenCalledWith(tokens, 1_500);

		const unsealed = delivery(false, true, true);
		expect(await finishSignIn(tokens, handoff, unsealed)).toEqual({ kind: 'close' });
		expect(unsealed.acknowledged).not.toHaveBeenCalled();
	});

	it('says it could not deliver when nobody took the tokens', async () => {
		expect(await finishSignIn(tokens, { ...handoff, state: null }, delivery(true, true))).toEqual({
			kind: 'no_opener'
		});
		expect(await finishSignIn(tokens, handoff, delivery(false, true))).toEqual({
			kind: 'no_opener'
		});
	});
});

describe('the messages of a sign-in', () => {
	const mine = (state: string) => state === 'mine';

	it('wakes only the tab holding the state, which takes the tokens itself', () => {
		expect(routeSignInMessage({ type: 'ready', state: 'mine' }, mine, false)).toEqual({
			kind: 'take',
			state: 'mine'
		});
		expect(routeSignInMessage({ type: 'ready', state: 'other' }, mine, true)).toEqual({
			kind: 'ignore'
		});
		expect(routeSignInMessage({ type: 'ready' }, mine, true)).toEqual({ kind: 'ignore' });
	});

	it('takes tokens without a state only from the window this tab opened', () => {
		const message = { type: 'tokens', tokens };
		expect(routeSignInMessage(message, mine, false)).toEqual({ kind: 'ignore' });
		expect(routeSignInMessage(message, mine, true)).toEqual({ kind: 'tokens', tokens });
		expect(routeSignInMessage({ ...message, state: 'mine' }, mine, true)).toEqual({
			kind: 'ignore'
		});
	});

	it('takes a failure for its own state, or from its own window', () => {
		expect(routeSignInMessage({ type: 'error', message: 'x', state: 'mine' }, mine, false)).toEqual(
			{ kind: 'error', message: 'x', state: 'mine' }
		);
		expect(routeSignInMessage({ type: 'error', message: 'x', state: 'other' }, mine, true)).toEqual(
			{ kind: 'ignore' }
		);
		expect(routeSignInMessage({ type: 'error', message: 'x' }, mine, false)).toEqual({
			kind: 'ignore'
		});
		expect(routeSignInMessage({ type: 'error', message: 'x' }, mine, true)).toEqual({
			kind: 'error',
			message: 'x',
			state: undefined
		});
	});

	it('ignores answers and anything else', () => {
		for (const message of [null, 'ready', { type: 'ack', state: 'mine' }, { type: 'what' }]) {
			expect(routeSignInMessage(message, mine, true)).toEqual({ kind: 'ignore' });
		}
	});

	it('closes the sign-in only on the answer naming its state', () => {
		expect(acknowledges('abc', { state: 'abc' })).toBe(true);
		expect(acknowledges('abc', { state: 'other' })).toBe(false);
		expect(acknowledges('abc', {})).toBe(false);
		expect(acknowledges(null, {})).toBe(true);
	});
});
