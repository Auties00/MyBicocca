import { describe, expect, it } from 'vitest';
import { crowdedItems } from './demo.ts';
import { MARKS, markSize, placeNames, spacingOf, type Named } from './marks.ts';
import type { Item } from '@mybicocca/lab-server/protocol';

const beacons = crowdedItems().filter((i): i is Item<'beacon'> => i.kind === 'beacon');

const named = (key: string, x: number, y: number, reach = 12): Named => ({
	key,
	at: { x, y },
	text: key,
	width: 24,
	height: 14,
	reach
});

describe('the size of the marks', () => {
	it('comes from how close beacons stand on their floor', () => {
		const at = (id: string, floor: string, x: number) =>
			({ kind: 'beacon', id, rev: 1, fields: { label: id, floor, x, y: 0 } }) as Item<'beacon'>;
		expect(spacingOf([at('a', '1', 0), at('b', '1', 4), at('c', '2', 0), at('d', '2', 4)])).toBe(4);
		expect(spacingOf([at('a', '1', 0)])).toBe(Infinity);
	});

	it('is a dot for a crowded building as a whole, and grows when closer', () => {
		const spacing = spacingOf(beacons);
		expect(markSize(spacing, 8.5)).toBe(MARKS.dot);
		expect(markSize(spacing, 16)).toBe(MARKS.small);
		expect(markSize(spacing, 60)).toBe(MARKS.whole);
	});

	it('never covers much of the plan, however few beacons there are', () => {
		expect(markSize(Infinity, 8.5)).toBe(MARKS.small);
		expect(markSize(Infinity, 3)).toBe(MARKS.dot);
	});
});

describe('names', () => {
	it('go below their mark, or elsewhere if that is taken', () => {
		const placed = placeNames([named('a', 0, 0), named('b', 0, 2.4)], 10);
		expect(placed.get('a')!.y).toBeLessThan(0);
		expect(placed.get('b')!.y).toBeGreaterThan(0);
	});

	it('leave the faces beside a mark alone', () => {
		const [with2, without] = [2, 0].map((faces) =>
			placeNames([{ ...named('a', 0, 0), faces }, named('b', 0, 1.1)], 20).get('a')
		);
		expect(without!.y).toBeLessThan(0);
		// Above is where the faces reach, and below is another beacon.
		expect(with2).toEqual({ x: 27, y: 0 });
	});

	it('leave the place above for the code, which never takes that of a name', () => {
		const code = (key: string, x: number, y: number) => ({
			...named(`code ${key}`, x, y),
			above: true
		});
		const alone = placeNames([named('a', 0, 0), code('a', 0, 0)], 20);
		expect([alone.get('a')!.y > 0, alone.get('code a')!.y < 0]).toEqual([true, true]);
		// The mark below pushes the name up, and its code to the side.
		const close = [named('a', 0, 0), named('b', 0, 1.2), code('a', 0, 0), code('b', 0, 1.2)];
		const placed = placeNames(close, 20);
		expect(placed.get('a')!.y).toBeLessThan(0);
		expect(placed.get('code a')).toEqual({ x: 27, y: 0 });
	});

	it('leave the warning on a mark alone', () => {
		const below = named('b', 0, 1.2);
		const flagged = { ...named('a', 0, 0), flagged: true };
		// It is on the upper right, and the other beacon below.
		expect(placeNames([flagged, below], 20).get('a')).toEqual({ x: -27, y: 0 });
	});

	it('are left out where there is no room', () => {
		const crowd = Array.from({ length: 81 }, (_, i) => named(`${i}`, i % 9, Math.floor(i / 9)));
		const placed = placeNames(crowd, 20);
		expect(placed.has('80')).toBe(true);
		expect(placed.has('40')).toBe(false);
	});

	it.each([16, 20, 40])('never overlap at %d pixels a metre', (scale) => {
		const names = beacons
			.filter((b) => b.fields.floor === '1')
			.map((b) => named(b.id, b.fields.x!, b.fields.y!));
		const placed = placeNames(names, scale);
		const boxes = names.flatMap((n) => {
			const p = placed.get(n.key);
			return p ? [{ x: n.at.x * scale + p.x, y: n.at.y * scale + p.y }] : [];
		});
		expect(boxes.length).toBeGreaterThan(0);
		for (const [i, a] of boxes.entries())
			for (const b of boxes.slice(i + 1))
				expect(Math.abs(a.x - b.x) >= 23.99 || Math.abs(a.y - b.y) >= 13.99).toBe(true);
	});
});
