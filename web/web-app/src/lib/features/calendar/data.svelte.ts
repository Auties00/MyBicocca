import type { DataError } from '#lib/data/errors.ts';
import { untrack } from 'svelte';
import { QueryGroup } from '#lib/data/queryGroup.svelte.ts';
import { session } from '#lib/data/session.svelte.ts';
import { syncReservations } from '#lib/features/appointments/reservations.ts';
import { calendarFeeds, unionFeeds, type Feed } from '#lib/features/calendars/feeds.ts';
import type { CalendarsManager } from '#lib/features/calendars/manager.svelte.ts';
import { eventColors } from '#lib/features/calendars/tree.ts';
import { staleTimetable } from '#lib/features/courseSelection/queries.ts';
import { enrolledCoursesQuery } from '#lib/features/elearning/queries.ts';
import { libraryLinks } from '#lib/features/library/account.svelte.ts';
import { query } from '#lib/data/query.svelte.ts';
import { addMonths, type IsoDate, type YearMonth } from '#lib/format/days.ts';
import { groupByDay, type CalendarEvent } from './model.ts';
import type { CalendarColors } from './palette.ts';
import { storedEvents } from './stored.ts';

/**
 * Everything the calendar shows around `month`: every feed of every calendar group the user shows,
 * at once. Lessons load for the month and its `neighbours` (by offset, both by default, so views
 * crossing a month edge render whole and paging is instant); the neighbours wait for the month on
 * screen, so EasyStaff gets it first and alone. The feeds of hidden careers and external calendars
 * aren't read; the account's always are. Create it while a component initializes.
 */
export class CalendarData {
	readonly #calendars: CalendarsManager;
	readonly #group: QueryGroup<unknown>;
	readonly #courses = query(() => session.current && enrolledCoursesQuery(session.current));
	/** The best-effort sources had their time: the calendar shows without them. */
	#late = $state(false);
	/** What storage held for the first month shown, until its queries settle. */
	#stored = $state.raw<{ month: YearMonth; events: CalendarEvent[] }>();

	/**
	 * Whether this browser has a library account linked, whose seats the calendar shows; undefined
	 * while the link is read from storage.
	 */
	readonly libraryLinked: boolean | undefined = $derived.by(() => {
		const link = session.current && libraryLinks.of(session.current.account);
		return link && link.auth !== undefined;
	});
	/** Every loaded event, hidden feeds included, sorted by day and time: what links open. */
	readonly all: CalendarEvent[];
	/** What the calendar shows: the events of the feeds shown. */
	readonly events: CalendarEvent[];
	readonly byDay: Map<IsoDate, CalendarEvent[]>;
	/** The feed each loaded event belongs to, by event id. */
	readonly owners: ReadonlyMap<string, string>;
	/** The colours the user gave the feeds, by event id. */
	readonly colors: CalendarColors;
	/** Whether the month's lessons loaded once. */
	readonly hydrated: boolean;
	/** Whether an event missing from `all` is really gone: the lessons and the calendars are read. */
	readonly complete: boolean;
	/**
	 * Storage was read for the first month shown: render from then on, so the grid takes the
	 * shape of the cached events before it paints.
	 */
	readonly primed: boolean = $derived(this.#stored !== undefined);
	/**
	 * Every source answered once, or failed; the library and the desk get a moment more, not a
	 * veto. Until then the calendar shows its skeleton, so it lays out once.
	 */
	readonly settled: boolean;
	/** The month never loaded and its last try failed: nothing to show but the error. */
	readonly failed: boolean;
	readonly refreshing: boolean;
	/** The first failure of a source the calendar needs; the library and the desk are best effort. */
	readonly error: DataError | undefined;
	/** When the month on screen was loaded. */
	readonly updatedAt: number | undefined;

	constructor(
		month: () => YearMonth,
		calendars: CalendarsManager,
		neighbours: readonly number[] = [-1, 1]
	) {
		this.#calendars = calendars;
		const feeds = $derived.by(() => {
			const context = calendars.context;
			if (!context) return [];
			const shown = month();
			return calendarFeeds(
				context,
				shown,
				neighbours.map((offset) => addMonths(shown, offset)),
				(entry) => entry.visible
			);
		});
		const group = new QueryGroup(() => feeds.map((item) => item.options));
		this.#group = group;
		const snapshot = (item: Feed) => group.get(item.key);
		const answered = (item: Feed) => snapshot(item).status !== 'pending';

		const byFeed = $derived.by(() => {
			// eslint-disable-next-line svelte/prefer-svelte-reactivity -- built anew on each run
			const map = new Map<string, CalendarEvent[]>();
			for (const item of feeds) {
				const data = snapshot(item).data;
				if (data === undefined) continue;
				for (const [entry, events] of item.split(data)) {
					const list = map.get(entry);
					if (list) list.push(...events);
					else map.set(entry, [...events]);
				}
			}
			return map;
		});
		const union = $derived(unionFeeds(byFeed, calendars.tree.entries));
		this.all = $derived(union.all);
		this.owners = $derived(union.owners);
		this.colors = $derived(eventColors(union.owners, calendars.tree));

		const focus = $derived(feeds.filter((item) => item.focus));
		this.hydrated = $derived(
			calendars.context !== undefined &&
				focus.every(
					(item) => snapshot(item).data !== undefined || snapshot(item).status === 'error'
				)
		);
		this.complete = $derived(this.hydrated && calendars.loaded);
		const required = $derived(
			calendars.context !== undefined &&
				calendars.loaded &&
				feeds.filter((item) => item.required).every(answered)
		);
		const optional = $derived.by(() => {
			const link = session.current && libraryLinks.of(session.current.account);
			return link !== undefined && feeds.filter((item) => !item.required).every(answered);
		});
		this.settled = $derived(required && (optional || this.#late));
		this.failed = $derived(
			focus.length > 0 &&
				focus.every((item) => snapshot(item).data === undefined) &&
				focus.some((item) => snapshot(item).status === 'error')
		);
		this.events = $derived(
			!this.settled && !this.failed && this.#stored?.month === month()
				? this.#stored.events
				: union.shown
		);
		this.byDay = $derived(groupByDay(this.events));
		$effect(() => {
			this.#late = false;
			if (!required || optional) return;
			const timer = setTimeout(() => (this.#late = true), 1500);
			return () => clearTimeout(timer);
		});
		this.refreshing = $derived(feeds.some((item) => item.required && snapshot(item).refreshing));
		this.error = $derived(
			feeds
				.filter((item) => item.required)
				.map((item) => snapshot(item).error)
				.find((error) => error !== undefined)
		);
		this.updatedAt = $derived(
			focus
				.map((item) => snapshot(item).updatedAt)
				.filter((value) => value !== undefined)
				.reduce<number | undefined>((least, value) => Math.min(least ?? value, value), undefined)
		);

		$effect(() => {
			const scope = session.current;
			if (scope) void syncReservations(scope);
		});

		const first = untrack(month);
		void calendars
			.ready()
			.then((context) => (context ? storedEvents(context, first, neighbours) : []))
			.then((events) => (this.#stored = { month: first, events }));
	}

	/** The e-learning courses, for "Open course"; undefined until loaded. */
	get courses() {
		return this.#courses.data;
	}

	/** Asks every source again, the timetable included, as pull-to-refresh does on Android. */
	refresh = async (): Promise<void> => {
		staleTimetable();
		if (session.current) void syncReservations(session.current);
		await this.#group.refresh();
	};

	/** The event `id` names, hidden or not. */
	find(id: string): CalendarEvent | undefined {
		return this.all.find((event) => event.id === id);
	}

	/** Whether `event` belongs to a feed the user shows. */
	shows(event: CalendarEvent): boolean {
		const owner = this.owners.get(event.id);
		return owner === undefined || this.#calendars.tree.byId.get(owner)?.visible !== false;
	}
}
