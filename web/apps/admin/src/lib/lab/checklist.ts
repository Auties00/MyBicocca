import type { Item } from '@mybicocca/lab-server/protocol';
import type { attention, Concern } from './attention.ts';
import { titleOf } from './items.ts';
import type { Venue } from './venue.svelte.ts';
import { fullDay } from '#lib/when.ts';

export type Entry = ReturnType<typeof attention>[number];

/** What there can be to check, most pressing first, and what to call it on a filter. */
export const CONCERNS: [what: Concern['what'], name: string][] = [
	['doubled', 'Same ID'],
	['battery', 'Low battery'],
	['quiet', 'Not heard'],
	['photo', 'No photo'],
	['wall', 'No wall side']
];

const volts = (mv: number) => `${(mv / 1000).toFixed(2)} V`;
const names = (beacons: Item<'beacon'>[]) => beacons.map(titleOf).join(' and ');
const days = (n: number | null) =>
	n === null ? 'never heard' : `not heard for ${n === 1 ? 'a day' : `${n} days`}`;

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);

/** What is wrong: "Low battery, 2.61 V". */
export function wrongWith(c: Concern): string {
	switch (c.what) {
		case 'doubled':
			return `Same ID as ${names(c.others)}`;
		case 'battery':
			return `Low battery, ${volts(c.mv)}`;
		case 'quiet':
			return capital(days(c.days));
		case 'photo':
			return 'No photo';
		case 'wall':
			return 'No wall side';
	}
}

/** What to do about it there: "Change the battery (2.61 V)". */
export function taskFor(c: Concern): string {
	switch (c.what) {
		case 'doubled':
			return `Give it a new ID (same as ${names(c.others)})`;
		case 'battery':
			return `Change the battery (${volts(c.mv)})`;
		case 'quiet':
			return `See if it still works (${days(c.days)})`;
		case 'photo':
			return 'Take a photo';
		case 'wall':
			return 'Note which wall it is on';
	}
}

/** The same beacons floor by floor, from the top, each floor in the order of their names. */
export function byFloor(entries: readonly Entry[], venue: Venue): [title: string, on: Entry[]][] {
	const level = (floor: string) => venue.get('floor', floor)?.fields.level ?? -Infinity;
	const order = new Intl.Collator('en', { numeric: true });
	return [...Map.groupBy(entries, (e) => e.beacon.fields.floor || '')]
		.sort(([a], [b]) => level(b) - level(a))
		.map(([floor, on]) => [
			floor ? `Floor ${floor}` : 'No floor noted',
			on.toSorted((a, b) => order.compare(titleOf(a.beacon), titleOf(b.beacon)))
		]);
}

/** Where to look for it, as far as anyone wrote it down. */
export const whereabouts = ({ fields }: Item<'beacon'>) =>
	[fields.place, fields.wall && `${fields.wall} wall`].filter(Boolean).join(', ');

export const listTitle = (building: string, now = Date.now()) =>
	`Beacons to check in ${building}, ${fullDay(now)}`;

/** The checklist as plain text, for a message or a note. */
export function asText(entries: readonly Entry[], venue: Venue, building: string): string {
	const floors = byFloor(entries, venue).map(([title, on]) => {
		const lines = on.map(({ beacon, concerns }) => {
			const where = whereabouts(beacon);
			return `[ ] ${titleOf(beacon)}${where && ` (${where})`}: ${concerns.map(taskFor).join('; ')}`;
		});
		return [title, ...lines].join('\n');
	});
	return [listTitle(building), ...floors].join('\n\n') + '\n';
}
