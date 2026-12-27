import type { Item } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { inside, lineDistance, snap } from './geometry.ts';
import {
	framing,
	fromScreen,
	inView,
	keptInView,
	reveal,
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

test('an item is shown with what is around it, and only moves the map if it has to', () => {
	const view = { width: 1440, height: 800 };
	const margin = { left: 104, right: 400, top: 28, bottom: 76 };
	const across = (scale: number) => (view.width - margin.left - margin.right) / scale;
	const box = [20, 5, 20, 5] as const;
	const far = framing([0, 0, 200, 80], view, margin);

	const near = reveal(far, box, view, margin, false)!;
	expect(across(near.scale)).toBeCloseTo(30);
	expect(inView(near, { x: 20, y: 5 }, view, margin)).toBe(true);
	expect(reveal(near, box, view, margin, false)).toBeNull();

	// Seen well from here: the map stays, however close or far it is.
	expect(reveal(far, box, view, margin, true)).toBeNull();
	const close = zoomed(near, toScreen(near, { x: 20, y: 5 }), 4);
	expect(reveal(close, box, view, margin, true)).toBeNull();

	const elsewhere = [90, 40, 90, 40] as const;
	const zoomedOut = { ...near, scale: near.scale / 1.5 };
	expect(reveal(zoomedOut, elsewhere, view, margin, true)!.scale).toBe(zoomedOut.scale);
	expect(across(reveal(close, elsewhere, view, margin, true)!.scale)).toBeCloseTo(30);
});

test('a spot outside the free part of the view is brought back just inside it', () => {
	const view = { width: 390, height: 400 };
	const margin = { left: 32, right: 12, top: 76, bottom: 76 };
	const camera = { scale: 10, x: 0, y: 0 };
	const spot = { x: 60, y: 20 };
	const kept = keptInView(camera, spot, view, margin);
	expect(inView(kept, spot, view, margin)).toBe(true);
	expect(kept.y).toBe(camera.y);
	expect(keptInView(kept, spot, view, margin)).toEqual(kept);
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
