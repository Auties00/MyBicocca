import { cache, policies } from '#lib/data/query.svelte.ts';
import { calendarFeeds, unionFeeds, type FeedContext } from '#lib/features/calendars/feeds.ts';
import { addMonths, type YearMonth } from '#lib/format/days.ts';
import type { CalendarEvent } from './model.ts';

/** Storage slower than this is not waited for: the calendar shows its skeleton instead. */
const STORED_WAIT_MS = 300;

async function read(
	context: FeedContext,
	month: YearMonth,
	neighbours: readonly number[]
): Promise<CalendarEvent[]> {
	const feeds = calendarFeeds(
		context,
		month,
		neighbours.map((offset) => addMonths(month, offset)),
		(entry) => entry.visible
	);
	const answers = await Promise.all(
		feeds.map((feed) =>
			cache
				.peekStored(feed.options.key, feed.options.policy ?? policies.live)
				.catch(() => undefined)
		)
	);
	const byFeed = new Map<string, CalendarEvent[]>();
	feeds.forEach((feed, index) => {
		const data = answers[index];
		if (data === undefined) return;
		for (const [entry, events] of feed.split(data)) {
			byFeed.set(entry, [...(byFeed.get(entry) ?? []), ...events]);
		}
	});
	return unionFeeds(byFeed, context.tree.entries).shown;
}

/**
 * The events storage holds for `month` and its neighbours, as the calendar's queries will show
 * them once they hydrate, read without a request and without the feeds the user hid; empty when
 * storage takes longer than a few frames.
 */
export function storedEvents(
	context: FeedContext,
	month: YearMonth,
	neighbours: readonly number[]
): Promise<CalendarEvent[]> {
	return Promise.race([
		read(context, month, neighbours).catch(() => []),
		new Promise<CalendarEvent[]>((resolve) => setTimeout(() => resolve([]), STORED_WAIT_MS))
	]);
}
