import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PNG } from 'pngjs';
import { movedAside, restored } from './pixels.ts';

const png = (width: number, height: number, mark = 0) => {
	const p = new PNG({ width, height });
	p.data.fill(255);
	for (let i = 0; i < mark; i++) {
		p.data[4 * i] = 0;
		p.data[4 * i + 1] = 0;
	}
	return PNG.sync.write(p);
};
describe('restored after turning (pixelmatch)', () => {
	test('the same page is restored, a changed one is not, another size is not', () => {
		assert.equal(restored(png(50, 50), png(50, 50)).same, true);
		const changed = restored(png(50, 50), png(50, 50, 50));
		assert.equal(changed.same, false);
		assert.equal(changed.share, 50 / 2500);
		assert.deepEqual(restored(png(50, 50), png(40, 50)), { same: false, share: 1, otherSize: true });
	});

	/** A white 100×100 picture with dark squares: [left, top, size] each. */
	const squares = (...boxes: [number, number, number][]) => {
		const p = new PNG({ width: 100, height: 100 });
		p.data.fill(255);
		for (const [left, top, size] of boxes)
			for (let y = top; y < top + size; y++)
				for (let x = left; x < left + size; x++) p.data.fill(30, 4 * (y * 100 + x), 4 * (y * 100 + x) + 3);
		return PNG.sync.write(p);
	};

	test('iOS 15: an edge drawn again a pixel aside does not count, with `redrawn` only', () => {
		const before = squares([40, 40, 20], [10, 10, 6]);
		const after = squares([41, 40, 20], [10, 10, 6]);
		assert.equal(restored(before, after).same, false, 'counted as now: 40 pixels, 0.4%');
		const edge = restored(before, after, { redrawn: true });
		assert.equal(edge.share, 0);
		assert.equal(edge.same, true);
	});

	test('iOS 15: a part moved 2 px, or an icon gone, still counts', () => {
		const before = squares([40, 40, 20], [10, 10, 6]);
		const shifted = squares([42, 40, 20], [10, 10, 6]);
		const moved = restored(before, shifted, { redrawn: true });
		assert.equal(moved.same, false);
		// Only the corners, whose two colours both lie within a pixel, are left out of a 2 px move.
		assert.ok(moved.share >= 0.9 * restored(before, shifted).share, `${moved.share}`);
		const lost = squares([40, 40, 20]);
		const gone = restored(before, lost, { redrawn: true });
		assert.equal(gone.same, false);
		assert.equal(gone.share, restored(before, lost).share, 'not a pixel of the gone icon left out');
	});

	test('iOS 15: a dialog drawn one CSS pixel (2 px) aside, whatever its parts and way, is one move', () => {
		const before = squares([40, 40, 20], [10, 10, 6]);
		assert.deepEqual(movedAside(before, squares([40, 38, 20], [10, 8, 6]), 2), { dx: 0, dy: -2 });
		assert.deepEqual(movedAside(before, squares([42, 40, 20], [12, 10, 6]), 2), { dx: 2, dy: 0 });
		assert.deepEqual(movedAside(before, squares([40, 41, 20], [10, 11, 6]), 2), { dx: 0, dy: 1 });
		assert.deepEqual(movedAside(before, squares([40, 38, 20], [10, 10, 6]), 2), { dx: 0, dy: -2 }, 'the dialog alone, the page beneath in place');
	});

	test('iOS 15: further, aslant, two ways, or anything gone, come or grown is no such move', () => {
		const before = squares([40, 40, 20], [10, 10, 6]);
		for (const [what, after] of Object.entries({
			further: squares([40, 37, 20], [10, 7, 6]),
			aslant: squares([42, 42, 20], [12, 12, 6]),
			'two ways': squares([40, 38, 20], [12, 10, 6]),
			gone: squares([40, 38, 20]),
			come: squares([40, 38, 20], [10, 8, 6], [80, 80, 3]),
			grown: squares([40, 38, 22], [10, 8, 6]),
			'a thin line gone': squares([40, 38, 20], [10, 8, 5])
		}))
			assert.equal(movedAside(before, after, 2), undefined, what);
		assert.equal(movedAside(before, png(90, 100), 2), undefined, 'another size');
	});
});
