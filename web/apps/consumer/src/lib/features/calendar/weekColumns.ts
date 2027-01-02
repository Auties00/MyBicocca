import { weekdayIndex, type IsoDate } from '#lib/format/days.ts';
import type { CalendarEvent } from './model.ts';

/** The share of a weekday's width that Saturday and Sunday each take while both are empty. */
export const EMPTY_WEEKEND = 0.5;

/**
 * The width of Saturday and of Sunday, in weekday columns, over `days`: half of one while neither
 * has an event on any of them, else a full one for both, as the two belong together. A week passes
 * its seven days, a month its weeks.
 */
export function weekendWeight(
	days: Iterable<IsoDate>,
	byDay: ReadonlyMap<IsoDate, readonly CalendarEvent[]>
): number {
	for (const day of days) if (weekdayIndex(day) >= 5 && (byDay.get(day)?.length ?? 0) > 0) return 1;
	return EMPTY_WEEKEND;
}
