import type { Item, Reading } from '@mybicocca/lab-server/protocol';
import { expect, it } from 'vitest';
import { sorted, type Sort } from './items.ts';
import { briefly } from '#lib/when.ts';

const NOW = Date.now();
const DAY = 86_400_000;

it('sorts the beacons, with those that cannot tell last', () => {
	const beacon = (id: string, fields: Partial<Item<'beacon'>['fields']>) =>
		({
			kind: 'beacon',
			id,
			rev: 1,
			fields: { label: id, slots: ['UID'], ...fields }
		}) as Item<'beacon'>;
	const beacons = [
		beacon('B10', { code: 'C3', batteryResetAtMs: NOW }),
		beacon('B2', { code: 'A1', batteryResetAtMs: NOW - 900 * DAY }),
		beacon('B9', {}),
		beacon('B1', { code: 'B2' })
	];
	const readings = new Map<string, Reading>([
		['B10', { beacon: 'B10', rssi: -80, seenAtMs: NOW }],
		['B1', { beacon: 'B1', rssi: -60, battMv: 2600, seenAtMs: NOW - DAY }]
	]);
	const by = (sort: Sort) => sorted(beacons, sort, readings).map((b) => b.id);
	expect(by('name')).toEqual(['B1', 'B2', 'B9', 'B10']);
	expect(by('code')).toEqual(['B2', 'B1', 'B10', 'B9']);
	expect(by('signal')).toEqual(['B1', 'B10', 'B2', 'B9']);
	expect(by('seen')).toEqual(['B10', 'B1', 'B2', 'B9']);
	// A battery measured as flat comes before any estimate.
	expect(by('battery')).toEqual(['B1', 'B2', 'B10', 'B9']);
});

it('says briefly how long ago something was', () => {
	const ago = (ms: number) => briefly(NOW - ms, NOW);
	expect([0, 5 * 60_000, 3 * 3_600_000, 12 * DAY].map(ago)).toEqual([
		'now',
		'5 min ago',
		'3 h ago',
		'12 d ago'
	]);
});
