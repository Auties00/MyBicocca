import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Viewport } from '../page/contract.ts';
import type { DialogPlaces } from '../page/layers.ts';
import { barsAstray, placesTold, withTheWindow } from './otherBar.ts';

const seen = (height: number, more: Partial<Viewport> = {}): Viewport => ({
	innerWidth: 402,
	innerHeight: height,
	devicePixelRatio: 3,
	visual: { offsetLeft: 0, offsetTop: 0, width: 402, height, scale: 1 },
	scrollX: 0,
	scrollY: 225,
	...more
});
/** `dialogPlaces` of the PIN dialog on an iPhone with iOS 27.2 (CI run 51976516744), its parts moved down by `down`. */
const places = (down = 0, change: (parts: DialogPlaces['parts']) => void = () => {}, state: DialogPlaces['state'] = [null, false, false, false, 0, 225]): DialogPlaces => {
	const parts = [
		['16.00', '81.30', '370.00', '486.73'],
		['40.00', '105.30', '277.50', '42.25'],
		['329.50', '103.30', '40.50', '40.50'],
		['212.36', '497.03', '149.64', '47.00']
	].map(([x, y, width, height]): DialogPlaces['parts'][number] => [x, (Number(y) + down).toFixed(2), width, height]);
	change(parts);
	return { parts, state, enlarged: false };
};

test('a dialog that moved with the middle of a window of another height is known by how far', () => {
	assert.equal(withTheWindow(places(), places(-4.5), seen(649), seen(640))?.toFixed(2), '-4.50');
	// 651 to 640, on a whole pixel of the screen (CI run 52049749169).
	assert.equal(withTheWindow(places(), places(-5.33), seen(651), seen(640))?.toFixed(2), '-5.33');
	assert.equal(withTheWindow(places(), places(4.5), seen(640), seen(649))?.toFixed(2), '4.50');
});

test('a failure names the places in the same words each time', () => {
	assert.equal(placesTold(places(0, (parts) => parts.splice(1))), '[[["16.00","81.30","370.00","486.73"]],[null,false,false,false,0,225],false]');
});

test('any other move of the dialog is none of the window', () => {
	const none = (moved: DialogPlaces, before = seen(649), after = seen(640)) => assert.equal(withTheWindow(places(), moved, before, after), undefined);
	// It stayed where it was, moved the other way, by all of the change, or a pixel of the page too far.
	for (const down of [0, 4.5, -9, -5.5, -3.5]) none(places(down));
	// The same window: nothing explains a move.
	none(places(-4.5), seen(649), seen(649));
	// One part alone went on, to the side, or has another size.
	none(places(-4.5, (parts) => (parts[3][1] = '491.53')));
	none(places(-4.5, (parts) => (parts[1][0] = '41.00')));
	none(places(-4.5, (parts) => (parts[0][3] = '480.00')));
	none(places(-4.5, (parts) => parts.pop()));
	// Something within it scrolled, or the page did.
	none(places(-4.5, undefined, [null, false, false, false, 0, 200]));
	none({ ...places(-4.5), enlarged: true });
	// The window is as high as with neither bar: a keyboard, or a bar folded away.
	none(places(-20), seen(680), seen(640));
	// More than the height changed: the width, the zoom, what the screen shows of it, the scroll.
	none(places(-4.5), seen(649), seen(640, { innerWidth: 401 }));
	none(places(-4.5), seen(649), seen(640, { scrollY: 200 }));
	const visual = seen(640).visual;
	none(places(-4.5), seen(649), seen(640, { visual: { ...visual, scale: 1.1 } }));
	none(places(-4.5), seen(649), seen(640, { visual: { ...visual, offsetTop: 5 } }));
	none(places(-4.5), seen(649), seen(640, { visual: { ...visual, height: 630 } }));
});

test("the app's top bar stays and its tab bar follows the window's foot, or the report says which did not", () => {
	const box = (top: number, bottom: number, left = 0, right = 402) => ({ left, top, right, bottom, radius: 0 });
	const over = (top = 0, tab = 0, side = 0) => [box(81.3, 568), box(top, 56 + top), box(569 + tab, 633 + tab, 20 + side, 382 + side)];
	assert.equal(barsAstray(over(), over(0, -9), -9), undefined);
	// In the page the tab bar may come before the top bar.
	const [dialog, top, tab] = over(0, -9);
	assert.equal(barsAstray(over(), [dialog, tab, top], -9), undefined);
	assert.match(barsAstray(over(), over(0, 0), -9) ?? '', /^the tab bar did not follow/);
	assert.match(barsAstray(over(), over(0, -4.5), -9) ?? '', /^the tab bar did not follow/);
	assert.match(barsAstray(over(), over(0, -9, 1), -9) ?? '', /^the tab bar did not follow/);
	assert.match(barsAstray(over(), over(-9, -9), -9) ?? '', /^the top bar did not follow/);
	assert.match(barsAstray(over(), over(-9, 0), -9) ?? '', /^the top bar and the tab bar did not follow/);
	assert.match(barsAstray(over(), over(0, -9).slice(0, 2), -9) ?? '', /2 became 1/);
});
