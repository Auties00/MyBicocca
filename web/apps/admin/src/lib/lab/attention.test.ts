import type { Item, ItemFields, Reading } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { attention, isPressing, type Concern } from './attention.ts';

const DAY = 86_400_000;
const NOW = 100 * DAY;

const beacon = (id: string, fields: Partial<ItemFields['beacon']> = {}): Item<'beacon'> => ({
	kind: 'beacon',
	id,
	rev: 1,
	fields: { label: id, floor: '1', status: 'mounted', photo: 'p', wall: 'north', ...fields }
});
const heard = (id: string, daysAgo: number, battMv = 3300): [string, Reading] => [
	id,
	{ beacon: id, battMv, seenAtMs: NOW - daysAgo * DAY }
];
const concernsOf = (beacons: Item<'beacon'>[], ...readings: [string, Reading][]) =>
	attention(beacons, new Map(readings)).map(({ beacon, concerns }) => [
		beacon.id,
		...concerns.map((c) => ('days' in c ? `${c.what} ${c.days}` : c.what))
	]);

test('a complete beacon that was just heard needs nothing', () => {
	expect(concernsOf([beacon('a')], heard('a', 0))).toEqual([]);
});

test('missing details count for mounted beacons only', () => {
	expect(
		concernsOf([
			beacon('a', { photo: null }),
			beacon('b', { wall: '' }),
			beacon('c', { status: 'spare', photo: null, wall: null })
		])
	).toEqual([
		['a', 'photo'],
		['b', 'wall']
	]);
});

test('a beacon is quiet only when others on its own floor were heard later', () => {
	const beacons = [
		beacon('a'),
		beacon('b'),
		beacon('never'),
		beacon('upstairs', { floor: '2' }),
		beacon('unwalked', { floor: '3' })
	];
	expect(concernsOf(beacons, heard('a', 0), heard('b', 5), heard('upstairs', 40))).toEqual([
		['b', 'quiet 5'],
		['never', 'quiet null']
	]);
});

test('a beacon added after the last walk is not quiet yet', () => {
	const added = (id: string, daysAgo: number) => beacon(id, { createdAtMs: NOW - daysAgo * DAY });
	expect(concernsOf([beacon('a'), added('new', 0.5), added('old', 3)], heard('a', 0))).toEqual([
		['old', 'quiet null']
	]);
});

test('a low battery counts until it is changed', () => {
	const readings = [heard('a', 1, 2600), heard('b', 1, 2600), heard('c', 1, 2700)];
	const changed = beacon('b', { batteryResetAtMs: NOW });
	expect(concernsOf([beacon('a'), changed, beacon('c')], ...readings)).toEqual([['a', 'battery']]);
});

test('shared IDs come first, then batteries, silence and missing details', () => {
	const same = { broadcastId: 'ed:1' };
	expect(
		concernsOf(
			[
				beacon('d', { wall: null }),
				beacon('c'),
				beacon('b'),
				beacon('a2', same),
				beacon('a10', same)
			],
			heard('a2', 0),
			heard('a10', 0),
			heard('b', 0, 2500),
			heard('c', 3),
			heard('d', 0)
		)
	).toEqual([
		['a2', 'doubled'],
		['a10', 'doubled'],
		['b', 'battery'],
		['c', 'quiet 3'],
		['d', 'wall']
	]);
});

test('a missing photo or wall side is not pressing', () => {
	const kinds: Concern[] = [
		{ what: 'doubled', others: [] },
		{ what: 'battery', mv: 2600 },
		{ what: 'quiet', days: null },
		{ what: 'photo' },
		{ what: 'wall' }
	];
	expect(kinds.filter(isPressing).map((c) => c.what)).toEqual(['doubled', 'battery', 'quiet']);
});
