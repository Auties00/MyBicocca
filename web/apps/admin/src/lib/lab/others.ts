import type { Present, Spot } from '@mybicocca/lab-server/protocol';
import { floorOf, titleOf } from './items.ts';
import type { Venue } from './venue.svelte.ts';

/** Who else has each item open, by the item's key. Nobody can be told of without a connection. */
export function openedBy(
	{ link, people }: Pick<Venue, 'link' | 'people'>,
	me: string
): Map<string, Present[]> {
	const open = new Map<string, Present[]>();
	if (link !== 'live') return open;
	for (const person of people) {
		const item = person.at?.item;
		if (!item || person.id === me) continue;
		const there = open.get(item);
		if (there) there.push(person);
		else open.set(item, [person]);
	}
	return open;
}

/** Where someone is on the map: "On floor 2", or "Has B12 open, on floor 2". */
export function whereabouts(venue: Pick<Venue, 'find'>, at: Spot | null): string {
	if (!at) return 'Not on the map';
	const item = at.item ? venue.find(at.item) : undefined;
	if (!item || item.kind === 'floor') return `On floor ${at.floor}`;
	const floor = floorOf(item);
	return `Has ${titleOf(item)} open${floor ? `, on floor ${floor}` : ''}`;
}

/** "Ada", "Ada and Grace" or "Ada and 2 others", and what goes with it: "has" or "have". */
export function namedTogether(names: readonly string[]): { who: string; have: string } {
	if (names.length < 2) return { who: names[0] ?? '', have: 'has' };
	const others = names.length === 2 ? names[1] : `${names.length - 1} others`;
	return { who: `${names[0]} and ${others}`, have: 'have' };
}
