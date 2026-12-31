import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { NetworkError } from '#lib/api/errors.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import { storageAnswered, StorageNotAnswering } from '#lib/data/idb.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { vault } from '#lib/data/vault.ts';
import { m } from '#lib/paraglide/messages.js';
import { memoryLocks, memoryStorage } from '#lib/testing/memoryStorage.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import { toldUntil, topUps, unansweredNow } from './payments.ts';
import type { E164 } from './phone.ts';
import { forgetSession, signInCoffeecApp } from './session.ts';
import { topUpOf } from './topUp.svelte.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn(), setQueryData: vi.fn() }));
vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb(),
	storageAnswered: vi.fn(() => new Promise<void>(() => undefined))
}));
/** Settles once no press is under way: at once, unless a test holds one. */
const pressOver = vi.hoisted(() => vi.fn(() => Promise.resolve()));
vi.mock('#lib/ui/steady.svelte.ts', async (original) => ({
	...(await original<typeof import('#lib/ui/steady.svelte.ts')>()),
	pressOver
}));

const CARD = { uid: 'u1', cardId: 'card', walletId: 'wallet', amount: 5_000, locale: 'it' };
const VERIFY = {
	status: 'not_verified',
	nextOperation: 'retry',
	transactionId: 't1',
	url: 'https://bank.example/'
};

const LINKED = {
	password: 'p',
	wsToken: 'made-up',
	privateToken: 'made-up',
	coffeecApp: { uid: 'u1', accessToken: 'token', refreshToken: 'refresh' }
};

let accounts = 0;
let scope: SessionScope;
let pay: ReturnType<typeof vi.fn>;
let confirm: ReturnType<typeof vi.fn>;
/** The payment's answer, given when the test says so. */
let answer: (value: unknown) => void;
let fail: (error: Error) => void;

beforeEach(() => {
	toast.items = [];
	vi.mocked(invalidate).mockClear();
	vi.spyOn(accountStore, 'secrets').mockResolvedValue(LINKED);
	const later = () =>
		new Promise((resolve, reject) => {
			answer = resolve;
			fail = reject;
		});
	pay = vi.fn(later);
	confirm = vi.fn(later);
	const payments = { rechargeWithCard: pay, confirmCardRecharge: confirm };
	const oauth = {
		signIn: async () => ({ code: 'code' }),
		exchangeCode: async () => ({ uid: 'u2', accessToken: 'other', refreshToken: null }),
		revokeToken: async () => undefined
	};
	scope = {
		account: { id: `acct-${++accounts}` },
		api: { coffeecApp: { payments, oauth } }
	} as unknown as SessionScope;
});

const messages = () => toast.items.map((item) => item.message);

describe('a top-up by card', () => {
	it('left while it is out: under way on return, and no other starts', async () => {
		const leave = topUpOf(scope).show(scope);
		const first = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		leave();

		const topUp = topUpOf(scope);
		topUp.show(scope);
		expect([topUp.out, topUp.cardId]).toEqual([true, 'card']);
		await topUp.pay(scope, { ...CARD, cardId: 'other' });
		expect(pay).toHaveBeenCalledOnce();

		fail(new NetworkError('gone'));
		await first;
		expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear());
		expect(messages()).toEqual([]);
		expect(invalidate).toHaveBeenCalledOnce();
		expect(topUp.out).toBe(false);
	});

	it.each([
		['no clear answer', new NetworkError('gone'), () => m.coffeecapp_top_up_unclear()],
		[
			'a refusal',
			new CoffeecAppError(new ApiFailure(402, 'NoMoney', 'NoMoney')),
			() => m.coffeecapp_top_up_failed()
		]
	])('left for good: %s is told in a toast that stays', async (_name, error, message) => {
		const topUp = topUpOf(scope);
		const leave = topUp.show(scope);
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		leave();
		fail(error);
		await paid;
		expect(messages()).toEqual([message()]);
		expect(toast.items[0]).toMatchObject({ duration: 0, afterLock: 'same-account' });
		expect(!!toast.items[0].first).toBe(message() === m.coffeecapp_top_up_unclear());
		expect(topUp.failure).toBe('');
	});

	it('left for good: the bank’s check still waits on return', async () => {
		const topUp = topUpOf(scope);
		const leave = topUp.show(scope);
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		leave();
		answer(VERIFY);
		await paid;
		expect(topUpOf(scope).pending).toMatchObject({ transactionId: 't1', amount: 5_000 });
	});

	it('is confirmed once, and not given up meanwhile', async () => {
		const topUp = topUpOf(scope);
		topUp.show(scope);
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		const confirmed = topUp.confirm(scope, 'it');
		void topUp.confirm(scope, 'it');
		topUp.abandon(scope);
		await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		expect(topUp.pending).not.toBeNull();
		answer(undefined);
		await confirmed;
		expect(confirm).toHaveBeenCalledOnce();
		expect(topUp.pending).toBeNull();
		expect(toast.items[0].tone).toBe('success');
	});

	it('waits for the bank’s check wherever the student goes: no second one is sent', async () => {
		const leave = topUpOf(scope).show(scope, 'u1');
		const paid = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		leave();

		const topUp = topUpOf(scope);
		topUp.show(scope, 'u1');
		expect(topUp.pending).toMatchObject({ transactionId: 't1' });
		await topUp.pay(scope, CARD);
		expect(pay).toHaveBeenCalledOnce();
	});

	it('that waits for the bank’s check is not another CoffeecApp account’s', async () => {
		const leave = topUpOf(scope).show(scope, 'u1');
		const paid = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		leave();
		topUpOf(scope).show(scope, 'u2');
		expect(topUpOf(scope).pending).toBeNull();
	});

	it('refused after a confirmation without a clear answer: still not said to have failed', async () => {
		const topUp = topUpOf(scope);
		topUp.show(scope, 'u1');
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		for (const error of [
			new NetworkError('gone'),
			new CoffeecAppError(new ApiFailure(400, 'AlreadyDone', 'AlreadyDone'))
		]) {
			const confirmed = topUp.confirm(scope, 'it');
			await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
			fail(error);
			await confirmed;
			expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear());
			confirm.mockClear();
		}
	});

	/** The page loaded anew: nothing of this tab is left but what is kept. */
	async function reloaded() {
		vi.resetModules();
		const anew = (await import('#lib/data/accountStore.ts')).accountStore;
		vi.spyOn(anew, 'secrets').mockResolvedValue(LINKED);
		return (await import('./topUp.svelte.ts')).topUpOf(scope);
	}

	it('never answered, and the page loaded anew: said, and sent again only then', async () => {
		const first = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;

		const unaware = await reloaded();
		await unaware.pay(scope, CARD);
		expect(pay).toHaveBeenCalledOnce();

		const topUp = await reloaded();
		topUp.show(scope, 'u1');
		await vi.waitFor(() => expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear()));
		topUp.dismiss(scope);
		void topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
	});

	it.each([
		['is said only once that is over', false],
		['is not said over the one that press starts', true]
	])('never answered, with a press under way: %s', async (_, pays) => {
		const first = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;

		const topUp = await reloaded();
		let lift!: () => void;
		pressOver.mockClear();
		pressOver.mockReturnValueOnce(new Promise<void>((resolve) => (lift = resolve)));
		topUp.show(scope, 'u1');
		await vi.waitFor(() => expect(pressOver).toHaveBeenCalled());
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(topUp.failure).toBe('');
		if (pays) topUp.cardId = 'card';
		lift();
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(topUp.failure).toBe(pays ? '' : m.coffeecapp_top_up_unclear());
	});

	it('never answered, and not put away: no other goes out, and it is still said', async () => {
		const topUp = topUpOf(scope);
		topUp.show(scope, 'u1');
		const first = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;
		void topUp.pay(scope, CARD);
		await new Promise((resolve) => setTimeout(resolve, 200));
		expect(pay).toHaveBeenCalledOnce();
		expect([topUp.failure, topUp.unclear]).toEqual([m.coffeecapp_top_up_unclear(), true]);
		expect(await topUps.unanswered(scope.account.id)).toHaveLength(1);
	});

	it('never answered, the page left, and paid on return before storage said so: not sent', async () => {
		const topUp = topUpOf(scope);
		const leave = topUp.show(scope, 'u1');
		const first = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;
		leave();
		topUp.show(scope, 'u1');
		void topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear()));
		expect(pay).toHaveBeenCalledOnce();
	});

	/** One the bank checks, whose confirmation got no answer. */
	async function confirmationLost() {
		const topUp = topUpOf(scope);
		const leave = topUp.show(scope, 'u1');
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		const confirmed = topUp.confirm(scope, 'it');
		await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await confirmed;
		return { topUp, leave };
	}

	it('a confirmation never answered, then given up: said until put away, over a reload too', async () => {
		const { topUp } = await confirmationLost();
		topUp.abandon(scope);
		expect(topUp.pending).toBeNull();
		expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear());
		void topUp.pay(scope, CARD);
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(pay).toHaveBeenCalledOnce();

		const next = await reloaded();
		next.show(scope, 'u1');
		await vi.waitFor(() => expect(next.failure).toBe(m.coffeecapp_top_up_unclear()));

		topUp.dismiss(scope);
		await vi.waitFor(async () => expect(await topUps.unanswered(scope.account.id)).toEqual([]));
		void topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
	});

	it('a confirmation never answered, and the page left: still said on return, until put away', async () => {
		const { topUp, leave } = await confirmationLost();
		leave();
		const again = topUp.show(scope, 'u1');
		expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear());
		topUp.dismiss(scope);
		again();
		topUp.show(scope, 'u1');
		expect(topUp.failure).toBe('');
		expect(topUp.pending).not.toBeNull();
	});

	/** One the bank checks, of which another tab told, and the student closed that. */
	async function toldElsewhere() {
		const topUp = topUpOf(scope);
		topUp.show(scope, 'u1');
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		const other = await reloaded();
		other.show(scope, 'u1');
		await vi.waitFor(() => expect(other.unclear).toBe(true));
		other.dismiss(scope);
		const kept = `acct/${scope.account.id}/sent/coffeecapp-topup`;
		await vi.waitFor(async () => expect(await vault.get(kept)).toBeUndefined());
		const confirmed = topUp.confirm(scope, 'it');
		await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		return { topUp, other, confirmed };
	}

	it('confirmed after another tab told of it: that tab sends none meanwhile, however often its message is closed, nor once the answer is lost', async () => {
		const { other, confirmed } = await toldElsewhere();
		for (let press = 0; press < 2; press++) {
			await other.pay(scope, CARD);
			expect([pay.mock.calls.length, other.unclear]).toEqual([1, true]);
			other.dismiss(scope);
		}
		fail(new NetworkError('gone'));
		await confirmed;
		await other.pay(scope, CARD);
		expect([pay.mock.calls.length, other.unclear]).toEqual([1, true]);

		const next = await reloaded();
		next.show(scope, 'u1');
		await vi.waitFor(() => expect(next.failure).toBe(m.coffeecapp_top_up_unclear()));
		next.dismiss(scope);
		await vi.waitFor(async () => expect(await topUps.unanswered(scope.account.id)).toEqual([]));
		void next.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
	}, 30_000);

	it.each(['confirmed', 'refused'])(
		'the bank checked, told of elsewhere, and %s: the other tab may pay again',
		async (how) => {
			const { topUp, other, confirmed } = await toldElsewhere();
			if (how === 'confirmed') answer(undefined);
			else fail(new CoffeecAppError(new ApiFailure(400, 'NotYet', 'NotYet')));
			await confirmed;
			expect([topUp.pending === null, topUp.unclear]).toEqual([how === 'confirmed', false]);
			void other.pay(scope, CARD);
			await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
		}
	);

	it('a confirmation whose tab is gone holds the others back until they were told, and no longer', async () => {
		vi.stubGlobal('navigator', { onLine: true, locks: memoryLocks() });
		try {
			const { other } = await toldElsewhere();
			// The browser gives back the locks of a tab that is gone.
			vi.stubGlobal('navigator', { onLine: true, locks: memoryLocks() });
			await other.pay(scope, CARD);
			expect([pay.mock.calls.length, other.unclear]).toEqual([1, true]);
			other.dismiss(scope);
			void other.pay(scope, CARD);
			await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it('never answered, and the clock set back since: told once, then it goes out', async () => {
		const first = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;

		const earlier = Date.now() - 60 * 60_000;
		const clock = vi.spyOn(Date, 'now').mockImplementation(() => earlier);
		try {
			const topUp = await reloaded();
			topUp.show(scope, 'u1');
			await vi.waitFor(() => expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear()));
			await topUp.pay(scope, CARD);
			expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear());
			expect(pay).toHaveBeenCalledOnce();
			topUp.dismiss(scope);
			void topUp.pay(scope, CARD);
			await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
		} finally {
			clock.mockRestore();
		}
	});

	it('read and put away: not said again', async () => {
		const topUp = topUpOf(scope);
		const leave = topUp.show(scope, 'u1');
		const first = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;
		await new Promise((resolve) => setTimeout(resolve, 50));
		topUp.dismiss(scope);
		leave();
		topUp.show(scope, 'u1');
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(topUp.failure).toBe('');
	});

	it.each(['confirmed', 'given up'])(
		'the bank checked, and %s: nothing is left of it',
		async (how) => {
			const topUp = topUpOf(scope);
			topUp.show(scope, 'u1');
			const paid = topUp.pay(scope, CARD);
			await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
			answer(VERIFY);
			await paid;
			if (how === 'confirmed') {
				const confirmed = topUp.confirm(scope, 'it');
				await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
				answer(undefined);
				await confirmed;
			} else topUp.abandon(scope);
			const kept = `acct/${scope.account.id}/sent/coffeecapp-topup`;
			await vi.waitFor(async () => {
				const left = await vault.get<{ open: unknown[] }>(kept);
				// One that went through is noted for a tab that waits to send its own, as after every payment.
				expect(how === 'confirmed' ? left?.open : left).toEqual(
					how === 'confirmed' ? [] : undefined
				);
			});
			const next = await reloaded();
			next.show(scope, 'u1');
			await new Promise((resolve) => setTimeout(resolve, 50));
			expect(next.failure).toBe('');
		}
	);

	it.each([
		['signed out of', 0],
		['signed out of', 60_000],
		['another one linked', 0],
		['another one linked', 60_000]
	])('CoffeecApp %s, the clock set back by %i ms: not said', async (how, back) => {
		vi.spyOn(accountStore, 'updateSecrets').mockResolvedValue(undefined);
		const first = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		fail(new NetworkError('gone'));
		await first;
		const earlier = Date.now() - back;
		const clock = back ? vi.spyOn(Date, 'now').mockImplementation(() => earlier) : undefined;
		if (how === 'signed out of') await forgetSession(scope);
		else await signInCoffeecApp(scope, '+393330000000' as E164, 'made-up');
		clock?.mockRestore();
		await new Promise((resolve) => setTimeout(resolve, 50));
		const next = await reloaded();
		next.show(scope, 'u2');
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(next.failure).toBe('');
	});

	it('the bank still checks, and the page loaded anew: told that it may have gone through', async () => {
		const paid = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		const topUp = await reloaded();
		topUp.show(scope, 'u1');
		await vi.waitFor(() => expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear()));
	});

	it('another CoffeecApp account linked while storage is slow: it never pays', async () => {
		let answers!: () => void;
		memoryStorage().gate = { 'get:vault': new Promise((done) => (answers = done)) };
		const topUp = topUpOf(scope);
		topUp.show(scope, 'u1');
		const paid = topUp.pay(scope, CARD);
		await new Promise((resolve) => setTimeout(resolve, 100));
		expect(topUp.cardId).toBe('card');
		vi.mocked(accountStore.secrets).mockResolvedValue({
			...LINKED,
			coffeecApp: { uid: 'u2', accessToken: 'other', refreshToken: 'refresh' }
		});
		memoryStorage().gate = {};
		answers();
		await paid;
		expect(pay).not.toHaveBeenCalled();
		expect(topUp.failure).toBe(m.coffeecapp_top_up_failed());
		// Nor does it count as one without an answer.
		expect(await topUps.unanswered(scope.account.id)).toEqual([]);
	});

	it('of the next CoffeecApp account is not forgotten with one that slow storage tells of late', async () => {
		vi.spyOn(accountStore, 'updateSecrets').mockResolvedValue(undefined);
		const send = (amount: number, told: Awaited<ReturnType<typeof topUps.unanswered>> = []) =>
			topUps.send(
				scope.account.id,
				{ what: { amount }, until: toldUntil(), told },
				async () => 'lost',
				{ answered: () => false, refused: () => false }
			);
		await send(5_000);
		let answers!: () => void;
		vi.mocked(storageAnswered).mockReturnValue(new Promise((done) => (answers = done)));
		memoryStorage().fail = { 'get:vault': () => new StorageNotAnswering() };
		await forgetSession(scope);
		memoryStorage().fail = {};
		await send(20_000, await topUps.unanswered(scope.account.id));
		answers();
		await vi.waitFor(async () =>
			expect((await topUps.unanswered(scope.account.id)).map(({ what }) => what.amount)).toEqual([
				20_000
			])
		);
	});

	it('put away before slow storage said which it was: the next one goes out', async () => {
		const topUp = topUpOf(scope);
		topUp.show(scope, 'u1');
		const first = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		let answers!: () => void;
		memoryStorage().gate = { 'get:vault': new Promise((done) => (answers = done)) };
		fail(new NetworkError('gone'));
		await first;
		expect(topUp.failure).toBe(m.coffeecapp_top_up_unclear());
		topUp.dismiss(scope);
		const second = topUp.pay(scope, CARD);
		await new Promise((resolve) => setTimeout(resolve, 500));
		expect(pay).toHaveBeenCalledOnce();
		memoryStorage().gate = {};
		answers();
		await vi.waitFor(() => expect(pay).toHaveBeenCalledTimes(2));
		answer({ status: 'OK' });
		await second;
		expect(topUp.failure).toBe('');
	});

	it('sent from another tab after the student was told of one: news to this one', async () => {
		const seen = unansweredNow(topUps, scope);
		await new Promise((resolve) => setTimeout(resolve, 5));
		const what = { what: { amount: 5_000 }, until: toldUntil() };
		const unclear = { answered: () => false, refused: () => false };
		await topUps.send(scope.account.id, what, async () => 'lost', unclear);
		expect(await seen).toEqual([]);
		expect(await unansweredNow(topUps, scope)).toHaveLength(1);
	});

	it('is of one account', async () => {
		void topUpOf(scope).pay(scope, CARD);
		expect(topUpOf({ ...scope, account: { id: 'another' } } as SessionScope).out).toBe(false);
	});
});
