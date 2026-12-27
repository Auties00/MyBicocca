import { describe, expect, it, vi } from 'vitest';
import {
	afterTaking,
	acknowledges,
	elearningErrorCode,
	failureAddress,
	finishSignIn,
	giveUpSignIn,
	onePerKey,
	readSignInQuery,
	remoteLoginUrl,
	resumePath,
	routeSignInMessage,
	safeReturnPath,
	type GivingUp,
	type SignInDelivery
} from './moodleSignInProtocol.ts';

const ORIGIN = 'https://mybicocca.example';
const tokens = { wsToken: 'ws-token', privateToken: 'private-token' };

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

describe('onePerKey', () => {
	it('runs no second work beside the first under the same key, and answers both by its end', async () => {
		const once = onePerKey<string>();
		let runs = 0;
		let finish: (result: string) => void = () => {};
		const work = () => {
			runs += 1;
			return new Promise<string>((resolve) => (finish = resolve));
		};
		const first = once('state-1', work);
		const second = once('state-1', work);
		const other = once('state-2', () => Promise.resolve('apart'));
		finish('taken');
		expect(await first).toEqual({ joined: false, result: 'taken' });
		expect(await second).toEqual({ joined: true, result: 'taken' });
		expect(await other).toEqual({ joined: false, result: 'apart' });
		expect(runs).toBe(1);
		/* Ended: asked again, it runs anew. */
		const again = once('state-1', work);
		finish('none');
		expect(await again).toEqual({ joined: false, result: 'none' });
		expect(runs).toBe(2);
	});
});

describe('afterTaking', () => {
	it('answers once the tokens are taken, or were already, and says it left otherwise', () => {
		expect(afterTaking(tokens, false)).toBe('complete');
		expect(afterTaking(undefined, true)).toBe('ack');
		/* A taking that failed, or found nothing: the sign-in told `taking` stops waiting at once. */
		expect(afterTaking('failed', false)).toBe('left');
		expect(afterTaking('failed', true)).toBe('left');
		expect(afterTaking(undefined, false)).toBe('left');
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
		expect(stateless.toOpener).toHaveBeenCalledWith(tokens, null, 1_500);

		const unsealed = delivery(false, true, true);
		expect(await finishSignIn(tokens, handoff, unsealed)).toEqual({ kind: 'close' });
		expect(unsealed.acknowledged).not.toHaveBeenCalled();
		expect(unsealed.toOpener).toHaveBeenCalledWith(tokens, 'abc', 1_500);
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

describe('giveUpSignIn', () => {
	const page = (answered: boolean, open: boolean) => {
		const done: string[] = [];
		const fake: GivingUp = {
			told: async () => {
				done.push('told');
				return answered;
			},
			openerOpen: () => open,
			close: async () => void done.push('close')
		};
		return { done, fake };
	};
	const handoff = { state: 'abc', returnPath: '/login?moodle_state=abc', sameTab: false };

	it('tells the tab waiting for it, then closes', async () => {
		const { done, fake } = page(true, true);
		await giveUpSignIn(handoff, '/calendar', fake);
		expect(done).toEqual(['told', 'close']);
	});

	it('opens no second MyBicocca where it does not close and the first is there, awake or not', async () => {
		for (const [answered, open] of [
			[true, true],
			[true, false],
			[false, true]
		] as const) {
			expect(await giveUpSignIn(handoff, '/calendar', page(answered, open).fake)).toEqual({
				kind: 'given_up'
			});
		}
	});

	it('goes to the app in this tab where it does not close and no other is there', async () => {
		expect(await giveUpSignIn(handoff, '/calendar', page(false, false).fake)).toEqual({
			kind: 'return',
			to: '/login?moodle_state=abc'
		});
		expect(
			await giveUpSignIn({ ...handoff, returnPath: null }, '/calendar', page(false, false).fake)
		).toEqual({ kind: 'return', to: '/calendar' });
	});

	it('goes back in this tab when it came from there, telling and closing nothing', async () => {
		const { done, fake } = page(false, false);
		expect(await giveUpSignIn({ ...handoff, sameTab: true }, '/calendar', fake)).toEqual({
			kind: 'back',
			to: '/login?moodle_state=abc'
		});
		expect(done).toEqual([]);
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

	it('takes tokens in a message only from the window this tab opened, under its own state', () => {
		const message = { type: 'tokens', tokens };
		expect(routeSignInMessage(message, mine, false)).toEqual({ kind: 'ignore' });
		expect(routeSignInMessage(message, mine, true)).toEqual({ kind: 'tokens', tokens });
		expect(routeSignInMessage({ ...message, state: 'mine' }, mine, true)).toEqual({
			kind: 'tokens',
			tokens,
			state: 'mine'
		});
		expect(routeSignInMessage({ ...message, state: 'mine' }, mine, false)).toEqual({
			kind: 'ignore'
		});
		expect(routeSignInMessage({ ...message, state: 'other' }, mine, true)).toEqual({
			kind: 'ignore'
		});
	});

	it('takes a failure for its own state, or from its own window, only ever as a code', () => {
		const failed = { type: 'error', code: 'signin_failed' };
		expect(routeSignInMessage({ ...failed, state: 'mine' }, mine, false)).toEqual({
			kind: 'error',
			code: 'signin_failed',
			state: 'mine'
		});
		expect(routeSignInMessage({ ...failed, state: 'other' }, mine, true)).toEqual({
			kind: 'ignore'
		});
		expect(routeSignInMessage(failed, mine, false)).toEqual({ kind: 'ignore' });
		expect(routeSignInMessage(failed, mine, true)).toEqual({
			kind: 'error',
			code: 'signin_failed',
			state: undefined
		});
		for (const told of [{ code: 'Call +39 02 … to unlock your account' }, { message: 'x' }]) {
			expect(routeSignInMessage({ type: 'error', ...told }, mine, true)).toEqual({
				kind: 'error',
				code: 'unknown',
				state: undefined
			});
		}
	});

	it('takes a sign-in as given up for its own state, or from its own window, and says which', () => {
		const left = { type: 'given_up' };
		for (const own of [true, false]) {
			expect(routeSignInMessage({ ...left, state: 'mine' }, mine, own)).toEqual({
				kind: 'given_up',
				own,
				state: 'mine'
			});
			expect(routeSignInMessage({ ...left, state: 'other' }, mine, own)).toEqual({
				kind: 'ignore'
			});
		}
		expect(routeSignInMessage(left, mine, true)).toEqual({ kind: 'given_up', own: true });
		expect(routeSignInMessage(left, mine, false)).toEqual({ kind: 'ignore' });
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
