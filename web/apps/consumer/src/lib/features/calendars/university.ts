import { cache, policies } from '#lib/data/query.svelte.ts';
import type { ExamEvent, LessonEvent } from '#lib/features/calendar/model.ts';
import type { IsoDate, YearMonth } from '#lib/format/days.ts';
import { monthsBetween } from './exporter.ts';
import { calendarFeeds, unionFeeds, type FeedContext } from './feeds.ts';

/*
 * The lessons and exams of the feeds an export takes, over a stretch of months, read through the
 * query cache the calendar uses: what it holds fresh is not asked again, and what loads here is
 * there for the calendar.
 */

export interface ExportedEvents {
	/** The events of each feed, by feed id. */
	byFeed: Map<string, (LessonEvent | ExamEvent)[]>;
	/** The months whose lessons could not be read. */
	failedMonths: YearMonth[];
	/** Whether some exams could not be read. */
	examsFailed: boolean;
}

/** How many months load at once, so a semester doesn't flood EasyStaff. */
const PARALLEL = 3;

/** The lessons and exams of the feeds `ids` from `first` to `last`. */
export async function exportedEvents(
	context: FeedContext,
	ids: readonly string[],
	first: IsoDate,
	last: IsoDate
): Promise<ExportedEvents> {
	const wanted = new Set(ids);
	const months = monthsBetween(first, last);
	const feeds = calendarFeeds(context, months[0], months.slice(1), (entry) => wanted.has(entry.id));
	const exported = feeds.filter((feed) => feed.source === 'lesson' || feed.source === 'exam');
	const failedMonths = new Set<YearMonth>();
	let examsFailed = false;
	const byFeed = new Map<string, (LessonEvent | ExamEvent)[]>();
	const within = (event: { date: IsoDate }) => event.date >= first && event.date <= last;
	for (let start = 0; start < exported.length; start += PARALLEL) {
		const batch = exported.slice(start, start + PARALLEL);
		const results = await Promise.allSettled(
			batch.map((feed) =>
				cache.fetch(feed.options.key, feed.options.load, feed.options.policy ?? policies.live)
			)
		);
		results.forEach((result, index) => {
			const feed = batch[index];
			if (result.status === 'rejected') {
				const month = feed.options.key.find(
					(part): part is string => typeof part === 'string' && /^\d{4}-\d{2}$/.test(part)
				);
				if (feed.source === 'lesson' && month) failedMonths.add(month);
				else examsFailed = true;
				return;
			}
			for (const [entry, events] of feed.split(result.value)) {
				if (!wanted.has(entry)) continue;
				const list = events.filter(
					(event): event is LessonEvent | ExamEvent =>
						(event.source === 'lesson' || event.source === 'exam') && within(event)
				);
				byFeed.set(entry, [...(byFeed.get(entry) ?? []), ...list]);
			}
		});
	}
	/* A booked exam replaces the public date of the same sitting, as on the calendar. */
	const union = unionFeeds(
		byFeed,
		ids.map((id) => ({ id, visible: true }))
	);
	const kept = new Set(union.all.map((event) => event.id));
	for (const [entry, events] of byFeed) {
		byFeed.set(
			entry,
			events.filter((event) => kept.has(event.id))
		);
	}
	return { byFeed, failedMonths: [...failedMonths].sort(), examsFailed };
}
