import { expect, it } from 'vitest';
import { spring } from './spring.ts';
import { sunOutline } from './sun.ts';

it('draws the sun as one outline with eight points', () => {
	const all = sunOutline();
	const turn = 2 * Math.PI;
	const angles = all.map(({ x, y }) => (Math.atan2(y, x) + turn + 0.8) % turn);
	const first = angles.indexOf(Math.min(...angles));
	const ordered = [...angles.slice(first), ...angles.slice(0, first)];
	expect(ordered).toEqual(ordered.toSorted((a, b) => a - b));
	const radii = all.map(({ x, y }) => Math.hypot(x, y));
	expect(Math.max(...radii)).toBeCloseTo(1);
	expect(Math.min(...radii)).toBeCloseTo(0.8479, 3);
	expect(radii.filter((r) => r > 0.9999)).toHaveLength(8);
});

it('swings past the end and settles there, as long as Compose takes', () => {
	const { duration, easing } = spring(0.5, 400, 0.8);
	const values = easing.slice('linear('.length, -1).split(', ').map(Number);
	expect(values[0]).toBe(0);
	expect(Math.max(...values)).toBeCloseTo(1.163, 2);
	expect(values.at(-1)).toBe(1);
	expect(duration).toBeCloseTo(453, 0);
});
