/*
 * When the canteen's token counts as ended (link.ts, by the rule of refusal.ts), and what becomes of an
 * order (order.ts). The canteen's answers are made up.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CompassError } from '@mybicocca/data-api/compass';
import { ApiFailure } from '@mybicocca/data-api/runtime';
import { beforeSent, NetworkError } from '#lib/api/errors.ts';
import { accountStore, type Secrets } from '#lib/data/accountStore.ts';
import { toDataError } from '#lib/data/errors.ts';
import { storageAnswered, StorageNotAnswering } from '#lib/data/idb.ts';
import { invalidate, setQueryData } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { memoryLocks, memoryStorage, resetMemoryStorage } from '#lib/testing/memoryStorage.ts';
import { signInMensa, signOutMensa } from './api.ts';
import { refusedOrder } from './errorText.ts';
import { isLinkEnded, withMensaAuth } from './link.ts';
import {
	fatesOf,
	forgetOrders,
	orders,
	placeOrder,
	settleOrders,
	type MensaOrder,
	type OrderSummary
} from './order.ts';

vi.mock('#lib/data/query.svelte.ts', () => ({ invalidate: vi.fn(), setQueryData: vi.fn() }));
vi.mock('#lib/data/idb.ts', async (original) => ({
	...(await original<typeof import('#lib/data/idb.ts')>()),
	...(await import('#lib/testing/memoryStorage.ts')).memoryIdb(),
	storageAnswered: vi.fn(() => new Promise<void>(() => undefined))
}));

const refusal = (status: number, message?: string) =>
	new CompassError(new ApiFailure(status, undefined, message ?? '', message));

let secrets: Secrets;
let scope: SessionScope;
const getUserProfile = vi.fn();
const getMenusFrontend = vi.fn();
const submitTakeawayOrder = vi.fn();
const loginBasic = vi.fn();

afterEach(() => void vi.mocked(Date.now).mockRestore?.());

beforeEach(() => {
	vi.useRealTimers();
	resetMemoryStorage();
	Object.defineProperty(navigator, 'locks', { value: memoryLocks(), configurable: true });
	for (const mock of [getUserProfile, getMenusFrontend, submitTakeawayOrder, loginBasic]) {
		mock.mockReset();
	}
	vi.mocked(setQueryData).mockReset();
	vi.mocked(invalidate).mockReset();
	getMenusFrontend.mockResolvedValue({});
	getUserProfile.mockResolvedValue({ email: 'student@example.org' });
	secrets = {
		password: 'made-up',
		wsToken: 'made-up',
		privateToken: 'made-up',
		compassToken: 'made-up-token'
	};
	vi.spyOn(accountStore, 'secrets').mockImplementation(async () => ({ ...secrets }));
	vi.spyOn(accountStore, 'updateSecrets').mockImplementation(async (_id, update) => {
		secrets = update(secrets);
	});
	scope = {
		account: { id: 'a', username: 'student', displayName: 'Student' },
		api: {
			compass: {
				account: { getUserProfile, loginBasic },
				menu: { getMenusFrontend },
				takeaway: { submitTakeawayOrder }
			}
		}
	} as unknown as SessionScope;
});

/** What a call fails with that the canteen answers with `error`. */
async function failing(error: unknown) {
	const call = vi.fn().mockRejectedValue(error);
	const failure = await withMensaAuth(scope, call).then(
		() => undefined,
		(thrown: unknown) => toDataError(thrown)
	);
	expect(call.mock.calls.length).toBeLessThanOrEqual(1);
	return failure;
}

describe("the canteen's token", () => {
	it('ends once refused twice, with the canteen found up in between, and stays saved', async () => {
		getUserProfile.mockRejectedValue(refusal(401));
		const failure = await failing(refusal(401));
		expect(isLinkEnded(failure)).toBe(true);
		expect(getUserProfile).toHaveBeenCalledTimes(2);
		expect(getMenusFrontend).toHaveBeenCalledOnce();
		expect(getMenusFrontend.mock.invocationCallOrder[0]).toBeGreaterThan(
			getUserProfile.mock.invocationCallOrder[0]!
		);
		expect(secrets.compassToken).toBe('made-up-token');
		// Never sent again.
		const call = vi.fn();
		await expect(withMensaAuth(scope, call)).rejects.toSatisfy((error) =>
			isLinkEnded(toDataError(error))
		);
		expect(call).not.toHaveBeenCalled();
		expect(getUserProfile).toHaveBeenCalledTimes(2);
	});

	it.each([
		['down', refusal(503)],
		['not reached', new NetworkError('made up')]
	])('stays while the canteen is %s, asked once a minute at most', async (_, health) => {
		getUserProfile.mockRejectedValue(refusal(401));
		getMenusFrontend.mockRejectedValue(health);
		for (let i = 0; i < 4; i++) {
			expect((await failing(refusal(401)))?.kind).toBe('unavailable');
		}
		expect(getUserProfile).toHaveBeenCalledOnce();
		expect(getMenusFrontend).toHaveBeenCalledOnce();
		expect(secrets.compassRefusal).toMatchObject({ tries: 1 });
		expect(secrets.compassRefusal?.ended).toBeUndefined();
	});

	it('stays when it works the second time', async () => {
		getUserProfile.mockRejectedValueOnce(refusal(401));
		expect((await failing(refusal(401)))?.kind).toBe('unavailable');
		expect(secrets.compassRefusal).toBeUndefined();
	});

	it('leaves a new link alone that was made during the check', async () => {
		getUserProfile.mockRejectedValue(refusal(401));
		getMenusFrontend.mockImplementation(async () => {
			secrets = { ...secrets, compassToken: 'made-up-new' };
			return {};
		});
		expect((await failing(refusal(401)))?.kind).toBe('unavailable');
		expect(secrets).toMatchObject({ compassToken: 'made-up-new' });
		expect(secrets.compassRefusal).toBeUndefined();
	});

	it('is asked about once for calls refused together', async () => {
		getUserProfile.mockRejectedValue(refusal(401));
		const failures = await Promise.all([1, 2, 3].map(() => failing(refusal(401))));
		expect(failures.every((failure) => isLinkEnded(failure))).toBe(true);
		expect(getUserProfile).toHaveBeenCalledTimes(2);
	});

	it('is not asked about for a 403: without a word it is unclear, with one it is the answer', async () => {
		expect((await failing(refusal(403)))?.kind).toBe('unavailable');
		expect(await failing(refusal(403, 'Ordini chiusi'))).toMatchObject({
			kind: 'forbidden',
			message: 'Ordini chiusi'
		});
		expect(getUserProfile).not.toHaveBeenCalled();
		expect(secrets.compassToken).toBe('made-up-token');
	});
});

describe('signing in to the canteen again', () => {
	beforeEach(() => {
		secrets.compassRefusal = { at: 1, tries: 2, ended: true };
	});

	it('gives nothing up before the new sign-in works', async () => {
		loginBasic.mockResolvedValue({ token: 'made-up-new' });
		getUserProfile.mockRejectedValue(refusal(503));
		await expect(signInMensa(scope, 'student', 'made-up')).rejects.toThrow();
		expect(secrets).toMatchObject({ compassToken: 'made-up-token', compassRefusal: { tries: 2 } });
	});

	it.each([
		['the same account', 'STUDENT@example.org', 0],
		['another account', 'other@example.org', 2]
	])('as %s, %s: clears %i lists', async (_, shown, cleared) => {
		let lists = 0;
		vi.mocked(setQueryData).mockImplementation(((
			key: unknown,
			update: (old: unknown) => unknown
		) => {
			if (JSON.stringify(key).includes('account"')) update({ email: shown });
			else lists++;
		}) as never);
		loginBasic.mockResolvedValue({ token: 'made-up-new' });
		await signInMensa(scope, 'student', 'made-up');
		expect(secrets.compassToken).toBe('made-up-new');
		expect(secrets.compassRefusal).toBeUndefined();
		expect(lists).toBe(cleared);
	});
});

const day = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const order: MensaOrder = {
	slotId: 1,
	day,
	menuId: 2,
	dishes: { 3: 1 },
	mealTypeId: 4,
	serviceId: 5
};
const summary: OrderSummary = { day, when: '12:30', place: 'U6', dishes: ['Pasta'], known: [7] };
const answer = (said: object) => ({
	status: null,
	reservationId: null,
	messaggio: null,
	reservationCode: null,
	executionTime: null,
	...said
});

describe('an order', () => {
	it('of another that was answered is never taken for one that was not, after a reload either', async () => {
		const now = Date.now();
		const read = async (...ids: number[]) =>
			settleOrders(
				'a',
				await orders.unanswered('a'),
				ids.map((id) => ({ id, date: day })) as never,
				now + 60_000,
				String
			);
		submitTakeawayOrder.mockRejectedValueOnce(new NetworkError('made up'));
		await placeOrder(scope, order, summary);
		submitTakeawayOrder.mockResolvedValue(answer({ status: 'success', reservationId: 8 }));
		await placeOrder(scope, order, summary, await orders.unanswered('a'));
		expect(await read(7, 8)).toEqual([]);
		expect(await read(7, 8, 9)).toMatchObject([{ order: { id: 9 } }]);
		expect(await orders.unanswered('a')).toEqual([]);
		// Nor is one that settled another.
		submitTakeawayOrder.mockRejectedValueOnce(new NetworkError('made up'));
		await placeOrder(scope, order, summary);
		expect(await read(7, 8, 9)).toEqual([]);
		// One taken without its number: any new one may be that.
		submitTakeawayOrder.mockResolvedValue(answer({ status: 'success' }));
		await placeOrder(scope, order, summary, await orders.unanswered('a'));
		expect(await read(7, 8, 9, 10)).toEqual([]);
	});

	it.each([
		['', undefined],
		[', all in one millisecond', () => 0],
		[', the clock being set back', (looks: number) => -looks]
	])(
		'that got no answer is forgotten with its canteen account, not with a new link to the same%s',
		async (_, moved) => {
			const start = Date.now();
			let looks = 0;
			if (moved) vi.spyOn(Date, 'now').mockImplementation(() => start + moved(++looks));
			const showing = (email: string) =>
				vi.mocked(setQueryData).mockImplementation(((
					key: unknown,
					update: (old: unknown) => unknown
				) => {
					if (JSON.stringify(key).includes('account"')) update({ email });
				}) as never);
			const unanswered = async () => (await orders.unanswered('a')).length;
			loginBasic.mockResolvedValue({ token: 'made-up-new' });
			submitTakeawayOrder.mockRejectedValue(new NetworkError('made up'));
			await placeOrder(scope, order, summary);
			showing('student@example.org');
			await signInMensa(scope, 'student', 'made-up');
			expect(await unanswered()).toBe(1);
			showing('other@example.org');
			await signInMensa(scope, 'student', 'made-up');
			expect(await unanswered()).toBe(0);
			await placeOrder(scope, order, summary);
			expect(await unanswered()).toBe(1);
			vi.mocked(setQueryData).mockClear();
			await signOutMensa(scope);
			expect(await unanswered()).toBe(0);
			// What it showed goes, too: the account, the orders and the services.
			expect(setQueryData).toHaveBeenCalledTimes(3);
		}
	);

	it('of the next canteen account is not forgotten with one that slow storage tells of late', async () => {
		submitTakeawayOrder.mockRejectedValue(new NetworkError('made up'));
		await placeOrder(scope, order, summary);
		let answers!: () => void;
		vi.mocked(storageAnswered).mockReturnValueOnce(new Promise((done) => (answers = done)));
		memoryStorage().fail = { 'get:vault': () => new StorageNotAnswering() };
		await forgetOrders('a');
		memoryStorage().fail = {};
		const next = { ...summary, place: 'Bar U6' };
		await placeOrder(scope, order, next, await orders.unanswered('a'));
		answers();
		await vi.waitFor(async () =>
			expect((await orders.unanswered('a')).map(({ what }) => what.place)).toEqual(['Bar U6'])
		);
	});

	it.each([
		[
			{ status: 'success', reservationId: 8 },
			{ state: 'placed', id: 8 }
		],
		[{ reservationId: 8 }, { state: 'placed', id: 8 }],
		[{ status: 'Success' }, { state: 'placed', id: null }],
		[{ status: 'pending', reservationId: 8 }, { state: 'unclear' }],
		[{ status: 'pending' }, { state: 'unclear' }],
		[
			{ status: 'ok', messaggio: 'Ordine inviato' },
			{ state: 'unclear', said: 'Ordine inviato' }
		],
		[{ messaggio: 'Ordine inviato' }, { state: 'unclear', said: 'Ordine inviato' }],
		[{}, { state: 'unclear' }]
	])('answered with %j is %j', async (said, outcome) => {
		submitTakeawayOrder.mockResolvedValue(answer(said));
		expect(await placeOrder(scope, order, summary)).toEqual(outcome);
		expect(await orders.unanswered('a')).toHaveLength(outcome.state === 'unclear' ? 1 : 0);
	});

	it.each([
		['no network', new NetworkError('made up')],
		['a 502', refusal(502)],
		['a 408', refusal(408)]
	])('with %s for an answer may have arrived, and goes again only anyway', async (_, error) => {
		submitTakeawayOrder
			.mockRejectedValueOnce(error)
			.mockResolvedValue(answer({ reservationId: 9 }));
		expect(await placeOrder(scope, order, summary)).toMatchObject({ state: 'unclear' });
		const told = await orders.unanswered('a');
		expect(told).toMatchObject([{ what: summary }]);
		await expect(placeOrder(scope, order, summary)).rejects.toMatchObject({
			name: 'SentAlreadyError',
			underway: false
		});
		expect(submitTakeawayOrder).toHaveBeenCalledOnce();
		expect(await placeOrder(scope, order, summary, told)).toEqual({ state: 'placed', id: 9 });
		expect(await orders.unanswered('a')).toHaveLength(1);
	});

	it.each([
		[
			'a reason',
			() => submitTakeawayOrder.mockResolvedValue(answer({ status: 'error', messaggio: 'Chiuso' }))
		],
		['a 422', () => submitTakeawayOrder.mockRejectedValue(refusal(422, 'Chiuso'))],
		['a 401', () => submitTakeawayOrder.mockRejectedValue(refusal(401))]
	])('refused with %s leaves nothing behind, and is sent once', async (_, refuse) => {
		refuse();
		await expect(placeOrder(scope, order, summary)).rejects.toThrow();
		expect(submitTakeawayOrder).toHaveBeenCalledOnce();
		expect(await orders.unanswered('a')).toEqual([]);
	});

	it('refused in an answer of its own, tells the reason', async () => {
		submitTakeawayOrder.mockResolvedValue(
			answer({ status: 'error', messaggio: 'Il turno è chiuso.' })
		);
		await expect(placeOrder(scope, order, summary)).rejects.toSatisfy(
			(error) => refusedOrder(error).reason === 'Il turno è chiuso.'
		);
	});

	it('that never left can be sent again at once', async () => {
		const never = beforeSent(new NetworkError('Offline', { offline: true }));
		submitTakeawayOrder.mockRejectedValueOnce(never);
		await expect(placeOrder(scope, order, summary)).rejects.toSatisfy(
			(error) => toDataError(error).kind === 'offline'
		);
		expect(await orders.unanswered('a')).toEqual([]);
	});

	describe('in the list', () => {
		const AT = 1_000_000;
		const listed = (id: number, date = day) => ({ id, date }) as never;
		const open = (at: number, known: number[] | null = [7]) => ({
			what: { ...summary, known },
			at,
			until: Infinity
		});
		const fate = (list: never[], after: number, known: number[] | null = [7]) => {
			const [found] = fatesOf([open(AT, known)], list, AT + after, String);
			return found && (found.order ?? 'never');
		};

		it('is a new one for its day', () => {
			expect(fate([listed(7), listed(8, '2020-01-01'), listed(9)], 1000)).toMatchObject({ id: 9 });
		});

		it('is not one that was there before, or that nobody can tell from it', () => {
			expect(fate([listed(7)], 1000)).toBeUndefined();
			expect(fate([listed(9)], 1000, null)).toBeUndefined();
			expect(fate([listed(9)], 3_600_000, null)).toBeUndefined();
		});

		it('never went through once a list of two minutes later has none, not one of before', () => {
			expect(fate([listed(9)], 0)).toBeUndefined();
			expect(fate([], -3_600_000)).toBeUndefined();
			expect(fate([listed(7)], 119_000)).toBeUndefined();
			expect(fate([listed(7)], 120_000)).toBe('never');
			expect(fate([], 120_000, null)).toBe('never');
		});

		it('tells nothing while there is a new one whose day cannot be read', () => {
			expect(fate([listed(9, null as never)], 3_600_000)).toBeUndefined();
			expect(fate([listed(9, 'x')], 3_600_000)).toBeUndefined();
		});

		it('answers for one of two that got no answer, the last', () => {
			const [first, second] = [open(AT), open(AT + 60_000)];
			expect(fatesOf([first, second], [listed(7), listed(9)], AT + 70_000, String)).toEqual([
				{ sent: second, order: listed(9) }
			]);
			const both = fatesOf([first, second], [listed(8), listed(9)], AT + 70_000, String);
			expect(both).toHaveLength(2);
		});
	});
});
