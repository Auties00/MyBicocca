import { getContext, setContext } from 'svelte';
import type { CalendarEvent } from './model.ts';

/** How many of `events` each feed holds, by the feed that shows each. */
export function countByFeed(
	events: readonly CalendarEvent[],
	owners: ReadonlyMap<string, string>
): Map<string, number> {
	const counts = new Map<string, number>();
	for (const event of events) {
		const owner = owners.get(event.id);
		if (owner !== undefined) counts.set(owner, (counts.get(owner) ?? 0) + 1);
	}
	return counts;
}

/** Whether an opened event's feed is hidden, and how to show it: the calendar provides it. */
export interface EventVisibility {
	hidden(event: CalendarEvent): boolean;
	show(event: CalendarEvent): void;
}

const KEY = Symbol('event-visibility');

export function provideEventVisibility(visibility: EventVisibility): void {
	setContext(KEY, visibility);
}

/** The calendar's; undefined outside it, where an event has no feed to show. */
export function eventVisibility(): EventVisibility | undefined {
	return getContext<EventVisibility | undefined>(KEY);
}
