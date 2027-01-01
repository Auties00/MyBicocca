import type { Grid, Item, Recording } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { mounting, recorded, walkable } from './facts.ts';

const lasting = (...minutes: (number | null)[]) =>
	minutes.map((m) => ({ durationMs: m && m * 60_000 }) as Recording);

test('how much was recorded', () => {
	expect(recorded([])).toBeNull();
	expect(recorded(lasting(null))).toBeNull();
	expect(recorded(lasting(0.2))).toBe('1 min');
	expect(recorded(lasting(12, null, 30))).toBe('42 min');
	expect(recorded(lasting(1000, 104))).toBe('18.4 h');
});

test('how the beacons do', () => {
	const beacons = (...status: string[]) =>
		status.map((s) => ({ fields: { status: s } }) as Item<'beacon'>);
	expect(mounting(beacons('mounted', 'mounted'), 0)).toEqual({
		text: 'All mounted, none to check',
		bad: false
	});
	expect(mounting(beacons('mounted', 'planned'), 1)).toEqual({
		text: '1 mounted, 1 to check',
		bad: true
	});
});

test('whether the walkable areas fit the plan', () => {
	const grids = (...stale: boolean[]) => stale.map((s, i) => ({ floor: `${i}`, stale: s }) as Grid);
	expect(walkable([])).toBe('No walkable areas yet');
	expect(walkable(grids(false, false))).toBe('Walkable areas up to date');
	expect(walkable(grids(false, true))).toBe('Walkable areas out of date on floor 1');
	expect(walkable(grids(true, true))).toBe('Walkable areas out of date on 2 floors');
});
