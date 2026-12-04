import { reservationsQuery } from '#lib/features/appointments/reservations.ts';
import { calendarCatalog } from '#lib/features/calendars/catalog.ts';
import { calendarsStore } from '#lib/features/calendars/store.svelte.ts';
import { courseDeadlinesQuery } from '#lib/features/elearning/queries.ts';
import { bookingsQuery } from '#lib/features/exams/queries.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { myReservationsQuery } from '#lib/features/library/queries.ts';
import { cache, policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { firstOfMonth, lastOfMonth, type YearMonth } from '#lib/format/days.ts';
import {
	appointmentFromStore,
	deadlineFromCourseDeadline,
	examFromBooking,
	libraryFromReservation,
	userEvents
} from './mappers.ts';
import { mergeEvents, type CalendarEvent } from './model.ts';
import { lessonsQuery } from './queries.ts';
import { filterVisible } from './visibility.ts';

/** Storage slower than this is not waited for: the calendar shows its skeleton instead. */
const STORED_WAIT_MS = 300;

function peek<T>(options: QueryOptions<T> | undefined): Promise<T | undefined> {
	return options
		? cache.peekStored(options.key, options.policy ?? policies.live)
		: Promise.resolve(undefined);
}

async function read(scope: SessionScope, months: readonly YearMonth[]): Promise<CalendarEvent[]> {
	const link = libraryLinks.of(scope.account);
	const store = calendarsStore(scope.account.id);
	const [bookings, deadlines, library, appointments, , ...lessons] = await Promise.all([
		peek(bookingsQuery(scope)),
		peek(courseDeadlinesQuery(scope)),
		peek(link && myReservationsQuery(scope, link)),
		peek(reservationsQuery(scope)),
		store.load(),
		...months.map((month) => peek(lessonsQuery(scope, month)))
	]);
	const catalog = calendarCatalog(store.state);
	const sorted = [...months].sort();
	const all = mergeEvents<CalendarEvent>(
		...lessons.map((list) => list ?? []),
		mergeEvents((bookings ?? []).flatMap((booking) => examFromBooking(booking) ?? [])),
		(deadlines ?? []).flatMap((deadline) => deadlineFromCourseDeadline(deadline) ?? []),
		(library ?? []).flatMap((reservation) => libraryFromReservation(reservation) ?? []),
		(appointments ?? []).map(appointmentFromStore),
		userEvents(
			store.events,
			catalog,
			firstOfMonth(sorted[0]),
			lastOfMonth(sorted[sorted.length - 1])
		)
	);
	return filterVisible(all, catalog.hidden);
}

/**
 * The events storage holds for `months`, as the calendar's queries will show them once they
 * hydrate, read without a request and without the calendars the user hid; empty when storage
 * takes longer than a few frames.
 */
export function storedEvents(
	scope: SessionScope,
	months: readonly YearMonth[]
): Promise<CalendarEvent[]> {
	return Promise.race([
		read(scope, months).catch(() => []),
		new Promise<CalendarEvent[]>((resolve) => setTimeout(() => resolve([]), STORED_WAIT_MS))
	]);
}
