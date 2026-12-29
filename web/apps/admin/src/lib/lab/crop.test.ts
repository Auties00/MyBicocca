import { expect, it } from 'vitest';
import { atZoom, closer, moved, wholeOf, zoomOf } from './crop.ts';

const wide = { width: 400, height: 200 };

it('starts with the middle of the picture', () => {
	expect(wholeOf(wide)).toEqual({ x: 100, y: 0, size: 200 });
	expect(wholeOf({ width: 30, height: 50 })).toEqual({ x: 0, y: 10, size: 30 });
});

it('never leaves the picture', () => {
	const whole = wholeOf(wide);
	expect(moved(whole, wide, -500, 40)).toEqual({ x: 0, y: 0, size: 200 });
	expect(moved(whole, wide, 500, 0)).toEqual({ x: 200, y: 0, size: 200 });
	const corner = moved(closer(whole, wide, 4), wide, 500, 500);
	expect(corner).toEqual({ x: 350, y: 150, size: 50 });
	expect(closer(corner, wide, 0.25)).toEqual({ x: 200, y: 0, size: 200 });
});

it('zooms around the spot under the pointer', () => {
	const at = { x: 0.25, y: 0.75 };
	const before = wholeOf(wide);
	const after = closer(before, wide, 2, at);
	expect(after.size).toBe(100);
	expect(after.x + at.x * after.size).toBe(before.x + at.x * before.size);
	expect(after.y + at.y * after.size).toBe(before.y + at.y * before.size);
});

it('goes from everything to ten times closer, and no further', () => {
	const whole = wholeOf(wide);
	expect(zoomOf(whole, wide)).toBe(0);
	expect(atZoom(whole, wide, 1).size).toBeCloseTo(20);
	expect(zoomOf(atZoom(whole, wide, 0.4), wide)).toBeCloseTo(0.4);
	expect(closer(whole, wide, 1000).size).toBeCloseTo(20);
});
