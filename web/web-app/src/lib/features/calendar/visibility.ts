import { calendarIdOf, type CalendarEvent } from './model.ts';

/*
 * Hiding a calendar only changes what the calendar view draws. Every source still loads and
 * refreshes, and an event of a hidden calendar can still be opened from a link or from search.
 */

/** Whether `event` belongs to a calendar the user shows. */
export function isShown(event: CalendarEvent, hidden: ReadonlySet<string>): boolean {
	return hidden.size === 0 || !hidden.has(calendarIdOf(event));
}

/** The events of `events` whose calendar the user shows, in their order. */
export function filterVisible<T extends CalendarEvent>(
	events: readonly T[],
	hidden: ReadonlySet<string>
): T[] {
	return hidden.size === 0 ? [...events] : events.filter((event) => isShown(event, hidden));
}

/** How many of `events` each calendar holds. */
export function countByCalendar(events: readonly CalendarEvent[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const event of events) {
		const id = calendarIdOf(event);
		counts.set(id, (counts.get(id) ?? 0) + 1);
	}
	return counts;
}
