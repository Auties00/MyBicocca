// Where the part of the window that shows starts (dom.ts `visibleOffset`): by the visual viewport's
// page position less the window's scroll, which Safari on iOS gives right where its offsetTop is not.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { visibleOffset } from './dom.ts';

// A browser's visual viewport has its values on its prototype, not as own properties (only a fake keyboard sets those).
const vv = (offsetTop: number, pageTop: number, offsetLeft = 0, pageLeft = 0) =>
	Object.create({ offsetTop, pageTop, offsetLeft, pageLeft }) as { offsetTop: number; pageTop: number; offsetLeft: number; pageLeft: number };

test("Safari on iOS: client rects count from the visible part, whatever offsetTop says", () => {
	// iOS 26.0, a phone turned, the keys up: offsetTop 135 and 205, pageTop equal to scrollY.
	assert.deepEqual(visibleOffset(vv(135, 376), { x: 0, y: 376 }), { left: 0, top: 0 });
	assert.deepEqual(visibleOffset(vv(205, 314), { x: 0, y: 314 }), { left: 0, top: 0 });
	// iOS 15.5 upright: offsetTop 202, pageTop 202, scrollY 202.
	assert.deepEqual(visibleOffset(vv(202, 202), { x: 0, y: 202 }), { left: 0, top: 0 });
});

test('a browser that follows the standard: the same as offsetTop and offsetLeft', () => {
	assert.deepEqual(visibleOffset(vv(50, 450, 12, 112), { x: 100, y: 400 }), { left: 12, top: 50 });
	assert.deepEqual(visibleOffset(null, { x: 5, y: 5 }), { left: 0, top: 0 });
});

test("a fake keyboard's own offset is taken as it is set", () => {
	const fake = vv(0, 300);
	Object.defineProperty(fake, 'offsetTop', { configurable: true, value: 120 });
	assert.deepEqual(visibleOffset(fake, { x: 0, y: 300 }), { left: 0, top: 120 });
});
