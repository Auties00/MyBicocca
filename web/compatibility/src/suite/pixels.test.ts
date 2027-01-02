import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PNG } from 'pngjs';
import { asWide, movedAside, movedBehind, pictured, restored, restoredNear } from './pixels.ts';

const png = (width: number, height: number, mark = 0) => {
	const p = new PNG({ width, height });
	p.data.fill(255);
	for (let i = 0; i < mark; i++) {
		p.data[4 * i] = 0;
		p.data[4 * i + 1] = 0;
	}
	return PNG.sync.write(p);
};
test('a picture as wide as the page: to a pixel, or in whole CSS pixels, never the other side up', () => {
	const of = (width: number, shown = 1280 / 3, ratio = 3.375) => asWide(png(width, 1), shown, ratio);
	for (const width of [1439, 1440, 1441, 1442]) assert.equal(of(width).fits, true, String(width));
	for (const width of [1438, 1443, 1448, 2560]) assert.equal(of(width).fits, false, String(width));
	assert.equal(of(1442).scale, 3.375);
	assert.equal(of(1440).scale, 3.375);
	// An iPhone's page is whole: nothing but its own width, to a pixel.
	assert.equal(of(1171, 390, 3).fits, true);
	assert.equal(of(1172, 390, 3).fits, false);
});

test("a desktop's scroll bar beside the page is in the picture, its rounding and a phone's page are not", () => {
	const page = (innerWidth: number, width: number, scale = 1) => ({ innerWidth, visual: { offsetLeft: 0, offsetTop: 0, width, height: 844, scale } });
	assert.equal(pictured(page(390, 373), true), 390);
	assert.equal(asWide(png(390, 1), 390, 1).fits, true);
	// The window still as wide as before the turn, or the page without its bar: not yet the picture.
	for (const width of [844, 373]) assert.equal(asWide(png(width, 1), 390, 1).fits, false, String(width));
	// A bar laid over the page takes no room; `innerWidth` is rounded.
	assert.equal(pictured(page(390, 390), true), 390);
	assert.equal(pictured(page(392, 391.33), true), 391.33);
	// Phones: the page wider than the screen, or enlarged, is no bar.
	assert.equal(pictured(page(393, 392.7), false), 392.7);
	assert.equal(pictured(page(390, 373), false), 373);
	assert.equal(pictured(page(390, 260, 1.5), true), 390);
	assert.equal(pictured(page(390, 200, 1.5), true), 300);
});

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

	test('a part alone in a picture of another height: only where that is asked for and the part is whole in both', () => {
		const tall = (height: number, top: number, size = 20) => {
			const p = new PNG({ width: 100, height });
			p.data.fill(255);
			for (let y = top; y < top + size; y++) for (let x = 40; x < 60; x++) p.data.fill(30, 4 * (y * 100 + x), 4 * (y * 100 + x) + 3);
			return PNG.sync.write(p);
		};
		const [within, shift] = [
			{ left: 30, top: 30, width: 40, height: 40, corner: 0 },
			{ x: 0, y: -5 }
		];
		assert.equal(restored(tall(100, 40), tall(90, 35), { within, shift }).otherSize, true);
		assert.equal(restored(tall(100, 40), tall(90, 35), { within, shift, anyHeight: true }).share, 0);
		assert.equal(restored(tall(90, 35), tall(100, 40), { within: { ...within, top: 25 }, shift: { x: 0, y: 5 }, anyHeight: true }).share, 0);
		// The part itself changed, or did not move as far as its box.
		assert.equal(restored(tall(100, 40), tall(90, 35, 18), { within, shift, anyHeight: true }).same, false);
		assert.equal(restored(tall(100, 40), tall(90, 38), { within, shift, anyHeight: true }).same, false);
		assert.equal(restored(tall(100, 40), tall(60, 35), { within, shift, anyHeight: true }).otherSize, true);
	});

	test('a part alone: what changed behind it and in its round corners is not counted, in it all is', () => {
		const within = { left: 20, top: 20, width: 60, height: 60, corner: 8 };
		const before = squares([40, 40, 20], [2, 2, 10], [20, 20, 6]);
		assert.equal(restored(before, squares([40, 40, 20], [2, 6, 10]), { within }).share, 0);
		assert.equal(restored(before, squares([40, 40, 20], [2, 6, 10])).same, false);
		const changed = restored(before, squares([40, 44, 20], [2, 2, 10]), { within });
		assert.equal(changed.same, false);
		assert.equal(changed.share, 160 / (60 * 60 - 4 * 64));
		assert.throws(() => restored(before, before, { within: { ...within, left: 200 } }), /Nothing of the part/);
	});

	test('a part set aside as a whole is compared where it stands now', () => {
		const within = { left: 20, top: 20, width: 60, height: 60, corner: 0 };
		const before = squares([40, 40, 20]);
		const after = squares([41, 38, 20]);
		assert.equal(restored(before, after, { within }).same, false);
		assert.equal(restored(before, after, { within, shift: { x: 1, y: -2 } }).share, 0);
		assert.equal(restored(before, squares([41, 38, 19]), { within, shift: { x: 1, y: -2 } }).same, false);
	});

	test('a part whose place is known to a pixel is compared a pixel higher and lower too, and no further', () => {
		const within = { left: 20, top: 20, width: 60, height: 60, corner: 0 };
		const before = squares([40, 40, 20]);
		const near = (top: number, size = 20) => restoredNear(before, squares([40, top, size]), { x: 0, y: -2 }, { within }).same;
		assert.deepEqual([36, 37, 38, 39, 40].map((top) => near(top)), [false, true, true, true, false]);
		assert.equal(near(38, 18), false);
	});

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

	// The dialog: the square at 40,40; a bar: the one at 0,80. The page behind: the small ones at 10.
	const over = [
		{ left: 38, top: 38, right: 62, bottom: 62, radius: 4 },
		{ left: 0, top: 78, right: 100, bottom: 100, radius: 0 }
	];
	const page = squares([40, 40, 20], [10, 10, 6], [80, 10, 6], [0, 80, 15]);

	test('iOS 26.5: the page behind a dialog and the bars drawn one screen pixel higher or lower is that move', () => {
		assert.equal(movedBehind(page, squares([40, 40, 20], [10, 9, 6], [80, 9, 6], [0, 80, 15]), over), -1);
		assert.equal(movedBehind(page, squares([40, 40, 20], [10, 11, 6], [80, 11, 6], [0, 80, 15]), over), 1);
	});

	test('iOS 26.5: a dialog or a bar moved, a page moved further or sideways, or anything else changed is not', () => {
		for (const [what, after] of Object.entries({
			'the dialog too': squares([40, 39, 20], [10, 9, 6], [80, 9, 6], [0, 80, 15]),
			'the dialog alone': squares([40, 39, 20], [10, 10, 6], [80, 10, 6], [0, 80, 15]),
			'a bar too': squares([40, 40, 20], [10, 9, 6], [80, 9, 6], [0, 79, 15]),
			'two pixels': squares([40, 40, 20], [10, 8, 6], [80, 8, 6], [0, 80, 15]),
			sideways: squares([40, 40, 20], [11, 10, 6], [81, 10, 6], [0, 80, 15]),
			'two ways': squares([40, 40, 20], [10, 9, 6], [80, 11, 6], [0, 80, 15]),
			gone: squares([40, 40, 20], [10, 9, 6], [0, 80, 15]),
			'a change in the dialog': squares([40, 40, 20], [10, 9, 6], [80, 9, 6], [0, 80, 15], [60, 50, 1])
		}))
			assert.equal(movedBehind(page, after, over), undefined, what);
		const higher = squares([40, 40, 20], [10, 9, 6], [80, 9, 6], [0, 80, 15]);
		assert.equal(movedBehind(page, higher, []), undefined, 'with nothing known to stand over the page');
	});

	test('iOS 26.5: behind the round corner of a dialog the page may move, within the corner nothing may', () => {
		const round = [{ left: 38, top: 38, right: 62, bottom: 62, radius: 12 }];
		assert.equal(movedBehind(squares([38, 38, 3]), squares([38, 37, 3]), round), -1);
		assert.equal(movedBehind(squares([48, 48, 3]), squares([48, 47, 3]), round), undefined);
	});
});
