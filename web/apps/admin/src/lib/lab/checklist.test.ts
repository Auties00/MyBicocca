import type { AnyItem, Item, ItemFields } from '@mybicocca/lab-server/protocol';
import { expect, it } from 'vitest';
import type { Entry } from './checklist.ts';
import { asText, taskFor, wrongWith } from './checklist.ts';
import type { Venue } from './venue.svelte.ts';

const floor = (id: string, level: number): AnyItem => ({
	kind: 'floor',
	id,
	rev: 1,
	fields: { level, bounds: [0, 0, 1, 1] }
});
const floors = new Map([floor('1', 1), floor('2', 2)].map((f) => [f.id, f]));
const venue = { get: (_: string, id: string) => floors.get(id) } as unknown as Venue;

const beacon = (label: string, fields: Partial<ItemFields['beacon']>): Item<'beacon'> => ({
	kind: 'beacon',
	id: label,
	rev: 1,
	fields: { label, status: 'mounted', ...fields }
});

const entries: Entry[] = [
	{ beacon: beacon('B10', { floor: '1' }), concerns: [{ what: 'battery', mv: 2612 }] },
	{
		beacon: beacon('B2', { floor: '1', place: 'Above the door', wall: 'north' }),
		concerns: [{ what: 'quiet', days: 5 }, { what: 'photo' }]
	},
	{ beacon: beacon('B7', { floor: '2' }), concerns: [{ what: 'wall' }] },
	{ beacon: beacon('B9', {}), concerns: [{ what: 'quiet', days: null }] }
];

it('makes a list to take along, floor by floor from the top', () => {
	const [title, ...rest] = asText(entries, venue, 'Demo').split('\n');
	expect(title).toMatch(/^Beacons to check in Demo, \d/);
	expect(rest.join('\n')).toBe(`
Floor 2
[ ] B7: Note which wall it is on

Floor 1
[ ] B2 (Above the door, north wall): See if it still works (not heard for 5 days); Take a photo
[ ] B10: Change the battery (2.61 V)

No floor noted
[ ] B9: See if it still works (never heard)
`);
});

it('says what is wrong and what to do about it', () => {
	const twin = { what: 'doubled', others: [beacon('B3', {})] } as const;
	expect(wrongWith({ ...twin, others: [...twin.others] })).toBe('Same ID as B3');
	expect(taskFor({ ...twin, others: [...twin.others] })).toBe('Give it a new ID (same as B3)');
	expect(wrongWith({ what: 'quiet', days: 1 })).toBe('Not heard for a day');
	expect(wrongWith({ what: 'quiet', days: null })).toBe('Never heard');
});
