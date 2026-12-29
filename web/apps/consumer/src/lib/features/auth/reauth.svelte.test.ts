/*
 * The window that asks for a sign-in again (reauth.svelte.ts): Esse3 and E-Learning one after the other in
 * one window, put off until the next start, a bar meanwhile.
 */
import { flushSync } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SignInNeed } from '#lib/data/accountStore.ts';
import type { SignInResult } from '#lib/data/session.svelte.ts';

class FakeSession {
	accounts = [{ id: 'a' }, { id: 'b' }];
	activeId = $state('a');
	needs = $state.raw<Record<string, SignInNeed[]>>({});
	active = $derived(this.accounts.find(({ id }) => id === this.activeId));
	answer: SignInResult | Error = { ok: true } as SignInResult;

	#sign = async (id: string, need: SignInNeed) => {
		if (this.answer instanceof Error) throw this.answer;
		if (this.answer.ok) {
			this.needs = { ...this.needs, [id]: this.needs[id].filter((item) => item !== need) };
		}
		return this.answer;
	};
	reauthenticate = vi.fn<(id: string, password: string) => Promise<SignInResult>>((id) =>
		this.#sign(id, 'esse3')
	);
	reauthenticateMoodle = vi.fn<(id: string, tokens: object) => Promise<SignInResult>>((id) =>
		this.#sign(id, 'moodle')
	);
}
let session: FakeSession;
vi.mock('#lib/data/session.svelte.ts', () => ({
	get session() {
		return session;
	}
}));
vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn() }));
const success = vi.hoisted(() => vi.fn());
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast: { success } }));

const { Reauth } = await import('./reauth.svelte.ts');
const TOKENS = { wsToken: 'made-up', privateToken: 'made-up' };

let end = () => {};
function open(needs: Record<string, SignInNeed[]>) {
	session.needs = needs;
	let reauth!: InstanceType<typeof Reauth>;
	end = $effect.root(() => {
		reauth = new Reauth();
	});
	flushSync();
	return reauth;
}
async function type(reauth: InstanceType<typeof Reauth>, password: string) {
	reauth.password = password;
	await reauth.submit();
	flushSync();
}

beforeEach(() => {
	session = new FakeSession();
	success.mockClear();
});
afterEach(() => end());

describe('the window that asks for a sign-in again', () => {
	it('leads through both in one window, Esse3 first, and says once that it is done', async () => {
		const reauth = open({ a: ['esse3', 'moodle'] });
		expect(reauth.account?.id).toBe('a');
		expect([reauth.isMoodle, reauth.step, reauth.steps]).toEqual([false, 1, 2]);

		await type(reauth, 'typed');
		expect(session.reauthenticate.mock.calls).toEqual([['a', 'typed']]);
		expect(reauth.account?.id).toBe('a');
		expect([reauth.isMoodle, reauth.step, reauth.steps]).toEqual([true, 2, 2]);
		expect(reauth.password).toBe('');
		expect(success).not.toHaveBeenCalled();

		await reauth.completeMoodle(TOKENS);
		flushSync();
		expect(reauth.account).toBeUndefined();
		expect(reauth.postponed).toBe(false);
		expect(success).toHaveBeenCalledOnce();
	});

	it('counts no steps where only one is needed', () => {
		expect(open({ a: ['moodle'] }).steps).toBe(1);
	});

	it('stays with its step after a wrong password or a failure, and sends nothing by itself', async () => {
		const reauth = open({ a: ['esse3', 'moodle'] });
		session.answer = { ok: false, reason: 'bad_credentials' };
		await type(reauth, 'wrong');
		expect([reauth.failure, reauth.step, reauth.isMoodle]).toEqual(['bad_credentials', 1, false]);
		session.answer = new Error('x');
		await type(reauth, 'typed');
		expect([reauth.failure, reauth.pending]).toEqual(['unknown', false]);
		expect(session.reauthenticate).toHaveBeenCalledTimes(2);
	});

	it('gives way to the bar when put off, and comes back from it', () => {
		const reauth = open({ a: ['esse3', 'moodle'] });
		expect(reauth.postponed).toBe(false);
		reauth.later();
		flushSync();
		expect(reauth.account).toBeUndefined();
		expect(reauth.postponed).toBe(true);
		reauth.resume();
		flushSync();
		expect(reauth.account?.id).toBe('a');
		expect(reauth.postponed).toBe(false);
	});

	it('asks again for a sign-in that ends after another was put off', () => {
		const reauth = open({ a: ['moodle'] });
		reauth.later();
		session.needs = { a: ['esse3', 'moodle'] };
		flushSync();
		expect(reauth.account?.id).toBe('a');
		expect([reauth.isMoodle, reauth.steps]).toEqual([false, 2]);
	});

	it('asks nothing for an account that is not the active one, and once it is, for that one', () => {
		const reauth = open({ b: ['esse3'] });
		expect(reauth.account).toBeUndefined();
		expect(reauth.postponed).toBe(false);
		session.activeId = 'b';
		flushSync();
		expect(reauth.account?.id).toBe('b');
		// Put off for one account, not for the other.
		reauth.later();
		session.needs = { a: ['esse3'], b: ['esse3'] };
		flushSync();
		expect(reauth.postponed).toBe(true);
		session.activeId = 'a';
		flushSync();
		expect(reauth.account?.id).toBe('a');
	});
});
