import { network } from '#lib/data/network.svelte.ts';
import { query } from '#lib/data/query.svelte.ts';
import { session } from '#lib/data/session.svelte.ts';
import type { Sent } from '#lib/data/sendOnce.ts';
import { pressOver } from '#lib/ui/steady.svelte.ts';
import { libraryLinks } from './account.svelte.ts';
import { bookings, isSettled, type BookedSeat } from './bookings.ts';
import { keptReservationsQuery, myReservationsQuery } from './queries.ts';

/** Reloads volatile data (occupancy) on a timer, only while the tab is seen and online. */
export function refreshWhileVisible(refresh: () => unknown, everyMs = 60_000): void {
	$effect(() => {
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible' && network.online) void refresh();
		}, everyMs);
		return () => clearInterval(timer);
	});
}

/** The active account's library link and its bookings, for a component. */
export function linkedReservations() {
	const link = $derived(session.current && libraryLinks.of(session.current.account));
	const reservations = query(() => {
		const scope = session.current;
		if (!scope || !link) return undefined;
		return link.expired ? keptReservationsQuery(scope) : myReservationsQuery(scope, link);
	});
	return {
		get link() {
			return link;
		},
		/** The storage gives no answer about the link (`LinkUnanswered` says so). */
		get unanswered() {
			return session.current && libraryLinks.unanswered(session.current.account);
		},
		reservations
	};
}

/**
 * The active account's bookings that got no answer, for a component: until the list of its bookings
 * (`own`) tells what became of them, or their time is over.
 */
export function unclearBookings(own: ReturnType<typeof linkedReservations>) {
	let sent = $state.raw<readonly Sent<BookedSeat>[]>([]);
	const accountId = $derived(session.current?.account.id);

	$effect(() => {
		const id = accountId;
		sent = [];
		if (id === undefined) return;
		let live = true;
		void bookings
			.unanswered(id)
			.then(async (found) => {
				await pressOver();
				if (live) sent = found;
			})
			.catch(() => undefined);
		return () => {
			live = false;
		};
	});

	$effect(() => {
		const { data, updatedAt } = own.reservations;
		const email = own.link?.email ?? null;
		const id = accountId;
		if (id === undefined || !data || updatedAt === undefined) return;
		const over = sent.filter((one) => isSettled(one, data, updatedAt, email));
		if (over.length === 0) return;
		sent = sent.filter((one) => !over.includes(one));
		for (const one of over) void bookings.settle(id, one).catch(() => undefined);
	});

	return {
		get sent() {
			return sent;
		}
	};
}
