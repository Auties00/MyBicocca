import { cache, policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { SessionScope } from '#lib/data/session.svelte.ts';
import { examFromBooking } from '#lib/features/calendar/mappers.ts';
import { mergeEvents, type ExamEvent, type LessonEvent } from '#lib/features/calendar/model.ts';
import { lessonsQuery } from '#lib/features/calendar/queries.ts';
import { bookingsQuery } from '#lib/features/exams/queries.ts';
import type { IsoDate, YearMonth } from '#lib/format/days.ts';
import { monthsBetween } from './exporter.ts';

/*
 * Lessons and booked exams over a stretch of months, read through the query cache the calendar
 * uses: what it holds fresh is not asked again, and what loads here is there for the calendar.
 */

export interface UniversityEvents {
	events: (LessonEvent | ExamEvent)[];
	/** The months whose lessons could not be read. */
	failedMonths: YearMonth[];
	/** Whether the exams could not be read. */
	examsFailed: boolean;
}

/** How many months load at once, so a semester doesn't flood EasyStaff. */
const PARALLEL = 3;

const read = <T>(options: QueryOptions<T>) =>
	cache.fetch(options.key, options.load, options.policy ?? policies.live);

/** The lessons and exams of `scope` from `first` to `last`, those asked for. */
export async function universityEvents(
	scope: SessionScope,
	first: IsoDate,
	last: IsoDate,
	wanted: { lessons: boolean; exams: boolean }
): Promise<UniversityEvents> {
	const within = (event: { date: IsoDate }) => event.date >= first && event.date <= last;
	const lessons: LessonEvent[] = [];
	const failedMonths: YearMonth[] = [];
	if (wanted.lessons) {
		const months = monthsBetween(first, last);
		for (let start = 0; start < months.length; start += PARALLEL) {
			const batch = months.slice(start, start + PARALLEL);
			const results = await Promise.allSettled(
				batch.map((month) => read(lessonsQuery(scope, month)))
			);
			results.forEach((result, index) => {
				if (result.status === 'fulfilled') lessons.push(...result.value.filter(within));
				else failedMonths.push(batch[index]);
			});
		}
	}
	let exams: ExamEvent[] = [];
	let examsFailed = false;
	if (wanted.exams) {
		try {
			const bookings = await read(bookingsQuery(scope));
			exams = bookings.flatMap((booking) => examFromBooking(booking) ?? []).filter(within);
		} catch {
			examsFailed = true;
		}
	}
	return {
		events: mergeEvents<LessonEvent | ExamEvent>(lessons, exams),
		failedMonths,
		examsFailed
	};
}
