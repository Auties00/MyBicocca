// How large the marks are drawn (markSize.ts): never smaller than before, big enough on a zoomed-out screen as
// far as the control has room, and inside it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAST_HIGH, LEAST_WIDE, markSize, screenPerCss } from './markSize.ts';

test('the screen px of a CSS px: the lesser of the zoom and the screen over what shows', () => {
	// The desktop site on a 720 px phone (Firefox, Android 9): 1143 CSS px shown at 0.37, two device px each.
	assert.ok(Math.abs(screenPerCss(2, 0.37, 360, 1143) - 0.63) < 0.01);
	// Firefox for Android at its natural size, its zoom given as 0.45: never more than the screen says.
	assert.equal(screenPerCss(4.5, 0.45, 320, 320), 2.025);
	// A desktop's window narrower than its screen: the zoom's 1, not the screen's 1.5.
	assert.equal(screenPerCss(1, 1, 1920, 1280), 1);
	assert.equal(screenPerCss(2, undefined, 390, undefined), 2);
});

test('wherever a CSS px is a screen px or more the marks are as they were: 10 CSS px wide, 6 high, 4 from the edges', () => {
	// A phone, a desktop at 1 and 1.25, a turned iPad whose screen width stays the upright one (1024 over 1180 shown).
	for (const k of [3, 1, 1.25, screenPerCss(2, 1, 820, 1180)])
		assert.deepEqual(markSize({ width: 200, height: 48 }, k, { tall: false }), { width: 10, height: 6, inset: 4, usual: true }, String(k));
	assert.deepEqual(markSize({ width: 300, height: 120 }, 3, { tall: true, spread: 22 }), { width: 10, height: 12, inset: 4, usual: true });
	// A small field in a taller parent: the usual height is a share of the parent, as before.
	assert.equal(markSize({ width: 20, height: 16 }, 3, { tall: false, holder: 48 }).height, 6);
});

test('zoomed out, the marks keep their least size on the screen, as far as the control has room', () => {
	const k = 0.63;
	const roomy = markSize({ width: 300, height: 120 }, k, { tall: false });
	assert.ok(roomy.width * k >= LEAST_WIDE - 0.01 && roomy.height * k >= LEAST_HIGH - 0.01, JSON.stringify(roomy));
	// The outer two stay inside: half a mark in from the top and the foot.
	assert.equal(roomy.inset, roomy.height / 2);
	// A small control: no wider than it, no higher than a fifth of it, and never smaller than before.
	const small = markSize({ width: 18, height: 30 }, k, { tall: false });
	assert.equal(small.width, 18);
	assert.equal(small.height, 6);
	// In a column at a quarter, no wider than the control is on its narrow side; never under the usual 10.
	assert.equal(markSize({ width: 60, height: 120 }, k, { tall: false, column: 0.25 }).width, LEAST_WIDE / k);
	assert.equal(markSize({ width: 40, height: 120 }, k, { tall: false, column: 0.25 }).width, 20);
	assert.equal(markSize({ width: 16, height: 120 }, k, { tall: false, column: 0.25 }).width, 10);
	// Between two marks in a stretch: most of the space between them.
	assert.ok(markSize({ width: 300, height: 400 }, k, { tall: true, spread: 22 }).height <= 22 * 0.8);
});
