import type { DataError } from '#lib/data/errors.ts';
import { untrack } from 'svelte';
import { cache, policies, query, type Query } from '#lib/data/query.svelte.ts';
import { session } from '#lib/data/session.svelte.ts';
import { reservationsQuery, syncReservations } from '#lib/features/appointments/reservations.ts';
import {
	calendarCatalog,
	emptyCatalog,
	type CalendarCatalog
} from '#lib/features/calendars/catalog.ts';
import { calendarsStore } from '#lib/features/calendars/store.svelte.ts';
import { courseDeadlinesQuery, enrolledCoursesQuery } from '#lib/features/elearning/queries.ts';
import { bookingsQuery } from '#lib/features/exams/queries.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { myReservationsQuery } from '#lib/features/library/queries.ts';
import {
	addMonths,
	firstOfMonth,
	lastOfMonth,
	type IsoDate,
	type YearMonth
} from '#lib/format/days.ts';
import {
	appointmentFromStore,
	deadlineFromCourseDeadline,
	examFromBooking,
	libraryFromReservation,
	userEvents
} from './mappers.ts';
import {
	groupByDay,
	mergeEvents,
	type AppointmentEvent,
	type CalendarEvent,
	type DeadlineEvent,
	type ExamEvent,
	type LessonEvent,
	type LibraryEvent,
	type UserEvent
} from './model.ts';
import { staleTimetable } from '#lib/features/courseSelection/queries.ts';
import { lessonsQuery } from './queries.ts';
import { storedEvents } from './stored.ts';
import { filterVisible, isShown } from './visibility.ts';

/**
 * Everything the calendar shows around `month`: the lessons of the month and of the
 * `neighbours`, by offset (by default both, so views crossing a month edge render whole and paging
 * is instant), booked exams, assignment deadlines, the seats of the library account linked on
 * this browser, the desk appointments booked here and the user's own events over the same months.
 * The neighbours load once the month has, so EasyStaff gets the month that is on screen first and
 * alone. Every source loads whatever the user hides; the hidden calendars are left out of
 * `events` only. Create it while a component initializes.
 */
export class CalendarData {
	readonly #lessons: Query<LessonEvent[]>[];
	readonly #bookings = query(() => session.current && bookingsQuery(session.current));
	readonly #deadlines = query(() => session.current && courseDeadlinesQuery(session.current));
	readonly #courses = query(() => session.current && enrolledCoursesQuery(session.current));
	readonly #library = query(() => {
		const scope = session.current;
		const link = scope && libraryLinks.of(scope.account);
		return scope && link && myReservationsQuery(scope, link);
	});
	readonly #appointments = query(() => session.current && reservationsQuery(session.current));
	readonly #store = $derived(session.current && calendarsStore(session.current.account.id));
	/** The best-effort sources had their time: the calendar shows without them. */
	#late = $state(false);
	/** What storage held for the first month shown, until its queries settle. */
	#stored = $state.raw<{ month: YearMonth; events: CalendarEvent[] }>();

	readonly exams: ExamEvent[];
	readonly deadlines: DeadlineEvent[];
	readonly library: LibraryEvent[] = $derived(
		(this.#library.data ?? []).flatMap((reservation) => libraryFromReservation(reservation) ?? [])
	);
	readonly appointments: AppointmentEvent[] = $derived(
		(this.#appointments.data ?? []).map(appointmentFromStore)
	);
	/**
	 * Whether this browser has a library account linked, whose seats the calendar shows; undefined
	 * while the link is read from storage.
	 */
	readonly libraryLinked: boolean | undefined = $derived.by(() => {
		const link = session.current && libraryLinks.of(session.current.account);
		return link && link.auth !== undefined;
	});
	/** The user's calendars, folders and how they show them. */
	readonly catalog: CalendarCatalog = $derived(
		this.#store ? calendarCatalog(this.#store.state) : emptyCatalog
	);
	/** The user's own events over the months loaded, hidden calendars included. */
	readonly user: UserEvent[];
	/** Every loaded event, hidden calendars included, sorted by day and time: what links open. */
	readonly all: CalendarEvent[];
	/** What the calendar shows: the loaded events of the calendars not hidden. */
	readonly events: CalendarEvent[];
	readonly byDay: Map<IsoDate, CalendarEvent[]>;
	/** Whether the month's lessons loaded once. */
	readonly hydrated: boolean;
	/** Whether an event missing from `all` is really gone: the lessons and the user's calendars are read. */
	readonly complete: boolean;
	/**
	 * Storage was read for the first month shown: render from then on, so the grid takes the
	 * shape of the cached events (an early lesson, a Saturday seat) before it paints.
	 */
	readonly primed: boolean = $derived(this.#stored !== undefined);
	/**
	 * Every source answered once, or failed; the library and the desk get a moment more, not a
	 * veto. Until then the calendar shows its skeleton, so it lays out once instead of growing as
	 * each source arrives.
	 */
	readonly settled: boolean;
	/** The month never loaded and its last try failed: nothing to show but the error. */
	readonly failed: boolean;
	readonly refreshing: boolean;
	/** The first failure of a source the calendar needs; the library and the desk are best effort. */
	readonly error: DataError | undefined;
	/** When the month on screen was loaded. */
	readonly updatedAt: number | undefined;

	constructor(month: () => YearMonth, neighbours: readonly number[] = [-1, 1]) {
		const focus = query(() => {
			const scope = session.current;
			return scope && lessonsQuery(scope, month());
		});
		/* A neighbour waits for the month on screen, reloads included, so it never competes with it. */
		const neighbour = (offset: number) =>
			query(() => {
				const scope = session.current;
				if (!scope || focus.data === undefined) return undefined;
				const shown = lessonsQuery(scope, month());
				const lessons = lessonsQuery(scope, addMonths(month(), offset));
				return {
					...lessons,
					load: async () => {
						await cache
							.fetch(shown.key, shown.load, shown.policy ?? policies.live)
							.catch(() => undefined);
						return lessons.load();
					}
				};
			});
		this.#lessons = [focus, ...neighbours.map(neighbour)];

		this.exams = $derived(
			mergeEvents((this.#bookings.data ?? []).flatMap((booking) => examFromBooking(booking) ?? []))
		);
		this.deadlines = $derived(
			(this.#deadlines.data ?? []).flatMap((deadline) => deadlineFromCourseDeadline(deadline) ?? [])
		);
		this.hydrated = $derived(focus.data !== undefined);
		const own = $derived(this.#store?.loaded ?? true);
		this.complete = $derived(this.hydrated && own);
		const answered = (source: Query<unknown>) => source.status !== 'pending';
		const required = $derived(
			answered(focus) &&
				(focus.data === undefined || this.#lessons.every(answered)) &&
				answered(this.#bookings) &&
				answered(this.#deadlines) &&
				own
		);
		/* The library link is read from storage first: unknown is not the same as unlinked. */
		const link = $derived(session.current && libraryLinks.of(session.current.account));
		const optional = $derived(
			answered(this.#appointments) &&
				link !== undefined &&
				(link.auth === undefined || answered(this.#library))
		);
		this.settled = $derived(required && (optional || this.#late));
		this.failed = $derived(!this.hydrated && focus.status === 'error');
		const offsets = [0, ...neighbours];
		this.user = $derived.by(() => {
			const store = this.#store;
			if (!store) return [];
			const shown = month();
			return userEvents(
				store.events,
				this.catalog,
				firstOfMonth(addMonths(shown, Math.min(...offsets))),
				lastOfMonth(addMonths(shown, Math.max(...offsets)))
			);
		});
		this.all = $derived(
			mergeEvents<CalendarEvent>(
				...this.#lessons.map((lessons) => lessons.data ?? []),
				this.exams,
				this.deadlines,
				this.library,
				this.appointments,
				this.user
			)
		);
		this.events = $derived(
			!this.settled && !this.failed && this.#stored?.month === month()
				? filterVisible(this.#stored.events, this.catalog.hidden)
				: filterVisible(this.all, this.catalog.hidden)
		);
		this.byDay = $derived(groupByDay(this.events));
		$effect(() => {
			this.#late = false;
			if (!required || optional) return;
			const timer = setTimeout(() => (this.#late = true), 1500);
			return () => clearTimeout(timer);
		});
		this.refreshing = $derived(
			focus.refreshing || this.#bookings.refreshing || this.#deadlines.refreshing
		);
		this.error = $derived(focus.error ?? this.#bookings.error ?? this.#deadlines.error);
		this.updatedAt = $derived(focus.updatedAt);

		$effect(() => {
			const scope = session.current;
			if (scope) void syncReservations(scope);
		});

		$effect(() => {
			void this.#store?.load();
		});

		const [scope, first] = untrack(() => [session.current, month()] as const);
		if (scope === undefined) this.#stored = { month: first, events: [] };
		else
			void storedEvents(scope, [
				first,
				...neighbours.map((offset) => addMonths(first, offset))
			]).then((events) => (this.#stored = { month: first, events }));
	}

	/** The e-learning courses, for "Open course"; undefined until loaded. */
	get courses() {
		return this.#courses.data;
	}

	/** Asks every source again, the timetable included, as pull-to-refresh does on Android. */
	refresh = async (): Promise<void> => {
		staleTimetable();
		if (session.current) void syncReservations(session.current);
		await Promise.all([
			this.#lessons[0].refresh(),
			this.#bookings.refresh(),
			this.#deadlines.refresh(),
			this.#library.refresh(),
			this.#appointments.refresh()
		]);
	};

	/** The event `id` names, hidden or not. */
	find(id: string): CalendarEvent | undefined {
		return (
			this.all.find((event) => event.id === id) ?? this.events.find((event) => event.id === id)
		);
	}

	/** Whether `event` belongs to a calendar the user shows. */
	shows(event: CalendarEvent): boolean {
		return isShown(event, this.catalog.hidden);
	}
}
