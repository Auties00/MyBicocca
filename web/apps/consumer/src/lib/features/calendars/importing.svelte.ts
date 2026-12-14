import { cache, policies } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import type { CalendarEvent, LessonEvent } from '#lib/features/calendar/model.ts';
import { addDays, monthOf, startOfWeek, type IsoDate } from '#lib/format/days.ts';
import { nextFreeColorKey, type ColorKey } from './colors.ts';
import { calendarLessonsQuery } from './feeds.ts';
import {
	calendarName,
	decodeCalendarFragment,
	type CalendarLinkError,
	type SharedCalendar
} from './link.ts';
import type { ExternalCalendar } from './model.ts';
import { programmeQuery } from './programmes.ts';
import type { ExternalCalendarsStore } from './store.svelte.ts';

/** Whether two lessons of the same day share some minutes. */
function overlaps(a: CalendarEvent, b: CalendarEvent): boolean {
	return a.date === b.date && a.start < b.end && b.start < a.end;
}

/**
 * A calendar a link brought, before it is added: what it holds, the name and colour it will take,
 * and how its lessons of this week sit against the ones the calendar shows.
 */
export class CalendarImport {
	readonly fragment: string;
	calendar = $state.raw<SharedCalendar | null>(null);
	error = $state<CalendarLinkError | null>(null);
	/** The programme's name, from the public offer; null until read, or when it can't be. */
	programName = $state<string | null>(null);
	name = $state('');
	colorKey = $state<ColorKey | null>(null);
	/** The calendar's lessons this week; null while they load or when they can't. */
	week = $state.raw<LessonEvent[] | null>(null);
	adding = $state(false);

	/** @param used The colours other feeds have: the calendar takes one they don't. */
	constructor(
		fragment: string,
		scope: SessionScope,
		used: readonly (ColorKey | null)[],
		today: IsoDate
	) {
		this.fragment = fragment;
		this.colorKey = nextFreeColorKey(used);
		void decodeCalendarFragment(fragment).then((decoded) => {
			if (!decoded.ok) {
				this.error = decoded.error;
				return;
			}
			const calendar = decoded.calendar;
			this.calendar = calendar;
			this.name = calendar.name;
			const offer = programmeQuery(scope, calendar.academicYear, calendar.programCode);
			void cache
				.fetch(offer.key, offer.load, offer.policy ?? policies.live)
				.then((programme) => (this.programName = programme?.name ?? null))
				.catch(() => undefined);
			const monday = startOfWeek(today);
			const sunday = addDays(monday, 6);
			const preview = previewCalendar(calendar, fragment);
			const months =
				monthOf(monday) === monthOf(sunday)
					? [monthOf(monday)]
					: [monthOf(monday), monthOf(sunday)];
			void Promise.all(
				months.map((month) => {
					const options = calendarLessonsQuery(scope, preview, month);
					return cache.fetch(options.key, options.load, policies.memory(10));
				})
			)
				.then((lists) => {
					this.week = lists
						.flat()
						.filter((lesson) => lesson.date >= monday && lesson.date <= sunday);
				})
				.catch(() => (this.week = null));
		});
	}

	/** How many of the calendar's lessons this week overlap `shown`, the user's. */
	clashes(shown: readonly CalendarEvent[]): number {
		const week = this.week ?? [];
		return week.filter((lesson) =>
			shown.some(
				(event) => event.source === 'lesson' && event.id !== lesson.id && overlaps(event, lesson)
			)
		).length;
	}

	/** The calendar's lessons this week by course, for the rows' days. */
	lessonsOf(adCod: string): LessonEvent[] {
		return (this.week ?? []).filter((lesson) => lesson.activityCode === adCod);
	}

	/** Adds the calendar; false when it could not be saved. */
	async add(store: ExternalCalendarsStore): Promise<boolean> {
		const calendar = this.calendar;
		if (!calendar || this.adding) return false;
		this.adding = true;
		try {
			await store.createCalendar(
				'imported',
				{ ...calendar, name: calendarName(this.name) || calendar.name },
				{ programName: this.programName, colorKey: this.colorKey }
			);
			return true;
		} catch {
			return false;
		} finally {
			this.adding = false;
		}
	}
}

/** The calendar as a stored one would be, to read its lessons before it is added. */
function previewCalendar(calendar: SharedCalendar, fragment: string): ExternalCalendar {
	let hash = 0;
	for (const char of fragment) hash = (Math.imul(31, hash) + char.charCodeAt(0)) | 0;
	return {
		...calendar,
		id: `preview-${(hash >>> 0).toString(36)}`,
		kind: 'imported',
		programName: null,
		sortOrder: 0,
		createdAt: '',
		updatedAt: '',
		deletedAt: null
	};
}
