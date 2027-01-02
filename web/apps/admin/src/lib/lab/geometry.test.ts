import type { Item } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { inside, lineDistance, snap } from './geometry.ts';
import {
	framing,
	fromScreen,
	stack,
	stripAt,
	toDrawing,
	toPlan,
	toScreen,
	zoomed
} from './stack.ts';

const floor = (id: string, level: number, h = 10): Item<'floor'> => ({
	kind: 'floor',
	id,
	rev: 1,
	fields: { level, bounds: [0, -1, 50, h - 1] }
});

test('higher floors are drawn above, and a point goes to the drawing and back', () => {
	const strips = stack([floor('T', 0), floor('2', 2), floor('1i', -1)]);
	expect(strips.map((s) => s.floor)).toEqual(['2', 'T', '1i']);
	for (const s of strips) {
		const at = toDrawing(s, { x: 3, y: 4 });
		expect(stripAt(strips, at.y)).toBe(s);
		expect(toPlan(s, at)).toEqual({ x: 3, y: 4 });
	}
	expect(stripAt(strips, -100)?.floor).toBe('2');
});

test('zooming keeps the spot under the mouse', () => {
	const camera = framing(
		[0, 0, 50, 10],
		{ width: 800, height: 600 },
		{ left: 0, right: 0, top: 0, bottom: 0 }
	);
	const mouse = { x: 123, y: 456 };
	const spot = fromScreen(camera, mouse);
	const after = toScreen(zoomed(camera, mouse, 3), spot);
	expect(after.x).toBeCloseTo(mouse.x);
	expect(after.y).toBeCloseTo(mouse.y);
});

test('drawing snaps to a corner, then a line, then square to the last point', () => {
	const lines = [[0, 0, 10, 0]];
	expect(snap({ x: 9.9, y: 0.1 }, lines, 0.3)).toEqual({ x: 10, y: 0, kind: 'corner' });
	expect(snap({ x: 5, y: 0.1 }, lines, 0.3)).toEqual({ x: 5, y: 0, kind: 'line' });
	expect(snap({ x: 5.1, y: 4 }, lines, 0.3, { x: 5, y: 2 })).toEqual({
		x: 5,
		y: 4,
		kind: 'aligned'
	});
	expect(snap({ x: 7, y: 4 }, lines, 0.3, { x: 5, y: 2 })).toEqual({ x: 7, y: 4, kind: null });
});

test('a point on a line keeps the wall being drawn square if it can', () => {
	const wall = [[10, -5, 10, 5]];
	expect(snap({ x: 9.9, y: 1.1 }, wall, 0.3, { x: 0, y: 1 })).toEqual({
		x: 10,
		y: 1,
		kind: 'line'
	});
	expect(snap({ x: 9.9, y: 2 }, wall, 0.3, { x: 0, y: 1 })).toEqual({ x: 10, y: 2, kind: 'line' });
});

test('distance to a line and being inside a shape', () => {
	expect(lineDistance({ x: 5, y: 1 }, [0, 0, 10, 0], 2)).toBe(1);
	expect(lineDistance({ x: 5, y: 9 }, [0, 0, 10, 0], 2)).toBe(Infinity);
	expect(inside({ x: 1, y: 1 }, [0, 0, 4, 0, 4, 4, 0, 4])).toBe(true);
	expect(inside({ x: 5, y: 1 }, [0, 0, 4, 0, 4, 4, 0, 4])).toBe(false);
});
