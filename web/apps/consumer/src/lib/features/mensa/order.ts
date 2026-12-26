import type {
	CompassTakeawayReservation,
	CompassTakeawaySendData
} from '@mybicocca/data-api/compass';
import { atMost } from '#lib/data/accountWrites.ts';
import { DataFailure, toDataError } from '#lib/data/errors.ts';
import { SendOnce, SentAlreadyError, type Sent } from '#lib/data/sendOnce.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { vault } from '#lib/data/vault.ts';
import { withMensaAuth } from './link.ts';

export interface MensaOrder {
	slotId: number;
	/** yyyy-MM-dd, the day it is picked up. */
	day: string;
	menuId: number;
	/** How many of each dish, by its id. */
	dishes: Record<number, number>;
	mealTypeId: number;
	serviceId: number;
	placeId?: number;
	note?: string;
}

/** What the page says of an order whose answer isn't known. */
export interface OrderSummary {
	day: string;
	/** "Pranzo · 12:30", as the student chose it. */
	when: string;
	place: string;
	dishes: string[];
	/** The orders there were before it; null where the list hadn't come. */
	known: number[] | null;
}

/** An order the canteen took, or no answer that tells: made again, it could be a second one. */
export type OrderOutcome =
	| { state: 'placed'; id: number | null }
	/** `said`: the canteen's own words, where they settle nothing. */
	| { state: 'unclear'; error?: unknown; said?: string };

export const orders = new SendOnce<OrderSummary>('mensa-order');

/** It says no, and why. */
class OrderRefusedError extends Error {}

/**
 * Sends an order, one at a time (sendOnce.ts), though those in `told` were never answered.
 *
 * @throws When the canteen refuses it, or it never left.
 * @throws SentAlreadyError When one is under way, or one not in `told` was never answered.
 */
export async function placeOrder(
	scope: SessionScope,
	order: MensaOrder,
	summary: OrderSummary,
	told: readonly Sent<OrderSummary>[] = []
): Promise<OrderOutcome> {
	if (typeof navigator !== 'undefined' && navigator.onLine === false) {
		throw new DataFailure({ kind: 'offline' });
	}
	let left = false;
	const refused = (error: unknown) => !left || saysNo(error);
	try {
		const outcome = await orders.send(
			scope.account.id,
			{ what: summary, until: dayAfter(order.day), told },
			async () =>
				outcomeOf(
					await withMensaAuth(scope, (auth) => {
						left = true;
						return scope.api.compass.takeaway.submitTakeawayOrder(
							order.slotId,
							order.day,
							order.menuId,
							JSON.stringify(order.dishes),
							auth,
							{
								mealTypeId: order.mealTypeId,
								serviceId: order.serviceId,
								placeId: order.placeId,
								userNote: order.note
							}
						);
					})
				),
			{ answered: ({ state }) => state === 'placed', refused }
		);
		if (outcome.state === 'placed') await give(scope.account.id, outcome.id, order.day);
		return outcome;
	} catch (error) {
		if (error instanceof SentAlreadyError || refused(error)) throw error;
		return { state: 'unclear', error };
	}
}

const NO = new Set([
	'denied',
	'error',
	'errore',
	'fail',
	'failed',
	'failure',
	'false',
	'ko',
	'refused',
	'rejected'
]);

function outcomeOf(result: CompassTakeawaySendData): OrderOutcome {
	const status = result.status?.trim().toLowerCase();
	const id = result.reservationId;
	if (status === 'success' || (!status && id !== null)) return { state: 'placed', id };
	const said = result.messaggio?.trim() || undefined;
	// The API names no words: only one that can't be a yes refuses it. Any other tells nothing.
	if (id === null && said && status && NO.has(status)) throw new OrderRefusedError(said);
	return { state: 'unclear', said };
}

/** Whether the canteen said no: an answer of its own, in the range of refusals. */
function saysNo(error: unknown): boolean {
	if (error instanceof OrderRefusedError) return true;
	const failure = toDataError(error);
	if (failure.kind === 'unavailable') {
		// A token refused on the way in: the order was not looked at.
		return failure.service === 'compass' && (failure.status === 401 || failure.status === 403);
	}
	if (failure.kind === 'rejected') return failure.status !== 408;
	return ['forbidden', 'auth', 'not_found'].includes(failure.kind);
}

/** Orders in the canteen's list whose sending is known: they answer for no other one. */
export interface GivenOrders {
	ids: number[];
	/** Days of orders it took without saying which. */
	days: string[];
}

const givenKey = (accountId: string) => `acct/${accountId}/mensa-given`;

async function givenOrders(accountId: string): Promise<GivenOrders> {
	return (await vault.get<GivenOrders>(givenKey(accountId))) ?? { ids: [], days: [] };
}

/** Never the order's own failure: where it can't be kept, a later one is only told of for longer. */
async function give(accountId: string, id: number | null, day: string): Promise<void> {
	const giving = givenOrders(accountId).then(({ ids, days }) =>
		vault.set(
			givenKey(accountId),
			id === null
				? { ids, days: [...days, day].slice(-GIVEN) }
				: { ids: [...ids, id].slice(-GIVEN), days }
		)
	);
	await atMost(giving, STORAGE_MS).catch(() => undefined);
}

const GIVEN = 50;
const STORAGE_MS = 2_000;

/** Forgets the orders of a canteen account that is linked no more; one under way as soon as it is known. */
export async function forgetOrders(accountId: string): Promise<void> {
	const asked = Date.now();
	const forgetting = orders.unanswered(accountId).then(async (sent) => {
		// Slow storage may tell of them long after: one sent since is the next canteen account's.
		for (const one of sent) if (one.at <= asked) await orders.settle(accountId, one);
		await vault.delete(givenKey(accountId));
	});
	await atMost(forgetting, STORAGE_MS).catch(() => undefined);
}

/** An order the canteen took is in its list well before this. */
const LISTED_MS = 2 * 60_000;

export interface Fate {
	sent: Sent<OrderSummary>;
	/** The order it became; none: it never went through. */
	order?: CompassTakeawayReservation;
}

/**
 * What the canteen's list, as it was at `loadedAt`, tells of orders that got no answer: the order, for one
 * whose day has one that wasn't there before and is no other's (the last sent first, as earlier lists had
 * nothing for those before it); or that it never went through, where nothing is there long after it was
 * sent. It tells nothing of the rest.
 */
export function fatesOf(
	open: readonly Sent<OrderSummary>[],
	list: readonly CompassTakeawayReservation[],
	loadedAt: number,
	dayOf: (raw: string | null) => string,
	given: GivenOrders = { ids: [], days: [] }
): Fate[] {
	const fates: Fate[] = [];
	const taken = new Set(given.ids);
	for (const sent of [...open].sort((a, b) => b.at - a.at)) {
		const { what, at } = sent;
		if (loadedAt <= at) continue;
		const others = list.filter(({ id }) => !taken.has(id) && !what.known?.includes(id));
		const order = others.find(({ date }) => dayOf(date) === what.day);
		if (order) {
			// Not whose it is: before the list was known, or beside one taken without a number.
			if (!what.known || given.days.includes(what.day)) continue;
			taken.add(order.id);
			fates.push({ sent, order });
		} else if (loadedAt - at >= LISTED_MS && others.every(({ date }) => isDay(dayOf(date)))) {
			fates.push({ sent });
		}
	}
	return fates;
}

const isDay = (day: string) => /^\d{4}-\d\d-\d\d$/.test(day);

/** Settles what the list tells ({@link fatesOf}), and returns what it told. */
export async function settleOrders(
	accountId: string,
	open: readonly Sent<OrderSummary>[],
	list: readonly CompassTakeawayReservation[],
	loadedAt: number,
	dayOf: (raw: string | null) => string
): Promise<Fate[]> {
	if (open.length === 0) return [];
	const fates = fatesOf(open, list, loadedAt, dayOf, await givenOrders(accountId));
	for (const { sent, order } of fates) {
		if (order) await give(accountId, order.id, sent.what.day);
		await orders.settle(accountId, sent);
	}
	return fates;
}

/** The end of that day, wherever the device is: a day more than the date says. */
function dayAfter(day: string): number {
	return Date.parse(`${day}T00:00:00Z`) + 2 * 86_400_000;
}
