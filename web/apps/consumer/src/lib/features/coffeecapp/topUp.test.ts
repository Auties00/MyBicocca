import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CoffeecAppError } from '@mybicocca/data-api/coffeecapp';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { NetworkError } from '#lib/api/errors.ts';
import { accountStore } from '#lib/data/accountStore.ts';
import { invalidate } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { toast } from '#lib/ui/toast.svelte.ts';
import { topUpOf } from './topUp.svelte.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn() }));

const CARD = { cardId: 'card', walletId: 'wallet', amount: 5_000, locale: 'it' };
const VERIFY = {
	status: 'not_verified',
	nextOperation: 'retry',
	transactionId: 't1',
	url: 'https://bank.example/'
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
	vi.spyOn(accountStore, 'secrets').mockResolvedValue({
		password: 'p',
		wsToken: 'made-up',
		privateToken: 'made-up',
		coffeecApp: { uid: 'u1', accessToken: 'token', refreshToken: 'refresh' }
	});
	const later = () =>
		new Promise((resolve, reject) => {
			answer = resolve;
			fail = reject;
		});
	pay = vi.fn(later);
	confirm = vi.fn(later);
	const payments = { rechargeWithCard: pay, confirmCardRecharge: confirm };
	scope = {
		account: { id: `acct-${++accounts}` },
		api: { coffeecApp: { payments } }
	} as unknown as SessionScope;
});

const messages = () => toast.items.map((item) => item.message);

describe('a top-up by card', () => {
	it('left while it is out: under way on return, and no other starts', async () => {
		const leave = topUpOf(scope).show();
		const first = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		leave();

		const topUp = topUpOf(scope);
		topUp.show();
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
		const leave = topUp.show();
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		leave();
		fail(error);
		await paid;
		expect(messages()).toEqual([message()]);
		expect(toast.items[0]).toMatchObject({ duration: 0, afterLock: 'same-account' });
		expect(topUp.failure).toBe('');
	});

	it('left for good: the bank’s check still waits on return', async () => {
		const topUp = topUpOf(scope);
		const leave = topUp.show();
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		leave();
		answer(VERIFY);
		await paid;
		expect(topUpOf(scope).pending).toMatchObject({ transactionId: 't1', amount: 5_000 });
	});

	it('is confirmed once, and not given up meanwhile', async () => {
		const topUp = topUpOf(scope);
		topUp.show();
		const paid = topUp.pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		const confirmed = topUp.confirm(scope, 'it');
		void topUp.confirm(scope, 'it');
		topUp.abandon();
		await vi.waitFor(() => expect(confirm).toHaveBeenCalledOnce());
		expect(topUp.pending).not.toBeNull();
		answer(undefined);
		await confirmed;
		expect(confirm).toHaveBeenCalledOnce();
		expect(topUp.pending).toBeNull();
		expect(toast.items[0].tone).toBe('success');
	});

	it('waits for the bank’s check wherever the student goes: no second one is sent', async () => {
		const leave = topUpOf(scope).show('u1');
		const paid = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		leave();

		const topUp = topUpOf(scope);
		topUp.show('u1');
		expect(topUp.pending).toMatchObject({ transactionId: 't1' });
		await topUp.pay(scope, CARD);
		expect(pay).toHaveBeenCalledOnce();
	});

	it('that waits for the bank’s check is not another CoffeecApp account’s', async () => {
		const leave = topUpOf(scope).show('u1');
		const paid = topUpOf(scope).pay(scope, CARD);
		await vi.waitFor(() => expect(pay).toHaveBeenCalledOnce());
		answer(VERIFY);
		await paid;
		leave();
		topUpOf(scope).show('u2');
		expect(topUpOf(scope).pending).toBeNull();
	});

	it('refused after a confirmation without a clear answer: still not said to have failed', async () => {
		const topUp = topUpOf(scope);
		topUp.show('u1');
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

	it('is of one account', async () => {
		void topUpOf(scope).pay(scope, CARD);
		expect(topUpOf({ ...scope, account: { id: 'another' } } as SessionScope).out).toBe(false);
	});
});
