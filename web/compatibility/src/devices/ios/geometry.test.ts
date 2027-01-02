import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { Viewport } from '../../page/contract.ts';
import {
	aboveFormBar,
	crop,
	decode,
	encode,
	estimate,
	formBar,
	learn,
	mappingKey,
	marksPlace,
	nativeBars,
	nativeControls,
	screenBand,
	nativeElements,
	orient,
	pngSize,
	predict,
	same,
	toPoints,
	viewportBox,
	visual,
	type Mapping
} from './geometry.ts';

const viewport = (over: Partial<Viewport> = {}): Viewport => ({
	innerWidth: 390,
	innerHeight: 664,
	devicePixelRatio: 3,
	visual: { offsetLeft: 0, offsetTop: 0, width: 390, height: 664, scale: 1 },
	scrollX: 0,
	scrollY: 0,
	...over
});
const calibrated: Mapping = { offsetX: 0, offsetY: 47, pixelRatioX: 1, pixelRatioY: 1 };

test('a control is predicted where the calibration puts it, in screenshot pixels', () => {
	const { at, radius } = predict({ x: 100, y: 200, width: 80, height: 40 }, viewport(), calibrated, 3);
	assert.deepEqual(at, { x: 420, y: 801 });
	assert.equal(radius, (40 + 44) * 3);
});

test('pinch zoom and its scroll move the prediction', () => {
	const zoomed = viewport({ visual: { offsetLeft: 50, offsetTop: 100, width: 195, height: 332, scale: 2 } });
	assert.deepEqual(visual({ x: 100, y: 200, width: 80, height: 40 }, zoomed), { x: 100, y: 200, width: 160, height: 80 });
	assert.deepEqual(predict({ x: 100, y: 200, width: 80, height: 40 }, zoomed, calibrated, 2).at, { x: 360, y: 574 });
});

test('Page Zoom is in the ratio', () => {
	const zoom = { ...calibrated, pixelRatioX: 1.5, pixelRatioY: 1.5 };
	assert.deepEqual(predict({ x: 10, y: 10, width: 20, height: 20 }, viewport(), zoom, 2).at, { x: 60, y: 154 });
});

test('a proven press corrects the offset, not the ratio', () => {
	const rect = { x: 100, y: 200, width: 80, height: 40 };
	const corrected = learn({ x: 426, y: 840 }, rect, viewport(), calibrated, 3);
	assert.deepEqual(corrected, { offsetX: 2, offsetY: 60, pixelRatioX: 1, pixelRatioY: 1 });
	assert.deepEqual(predict(rect, viewport(), corrected, 3).at, { x: 426, y: 840 });
});

test('a first estimate from the web view frame and the bars above it', () => {
	assert.deepEqual(estimate({ x: 0, y: 0, width: 390, height: 844 }, 59, viewport()), { offsetX: 0, offsetY: 59, pixelRatioX: 1, pixelRatioY: 1 });
	assert.equal(estimate({ x: 0, y: 0, width: 390, height: 700 }, 0, viewport({ visual: { ...viewport().visual, width: 260 } })).pixelRatioX, 1.5);
});

test('mappings are kept per turn and viewport size', () => {
	assert.equal(mappingKey(viewport(), false), 'P 390x664');
	assert.equal(mappingKey(viewport({ innerWidth: 844, innerHeight: 340 }), true), 'L 844x340');
});

const SOURCE = `<?xml version="1.0" encoding="UTF-8"?>
<AppiumAUT>
<XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Safari" label="Safari" visible="true" x="0" y="0" width="390" height="844">
  <XCUIElementTypeWindow type="XCUIElementTypeWindow" visible="true" x="0" y="0" width="390" height="844">
    <XCUIElementTypeOther type="XCUIElementTypeOther" visible="true" x="0" y="0" width="390" height="844">
      <XCUIElementTypeWebView type="XCUIElementTypeWebView" visible="true" x="0" y="0" width="390" height="844">
        <XCUIElementTypeButton type="XCUIElementTypeButton" label="Sign in" visible="true" x="20" y="780" width="350" height="44"/>
        <XCUIElementTypeOther type="XCUIElementTypeOther" visible="true" x="0" y="0" width="390" height="100">
          <XCUIElementTypeLink type="XCUIElementTypeLink" label="Home" visible="true" x="0" y="60" width="80" height="30"/>
        </XCUIElementTypeOther>
      </XCUIElementTypeWebView>
      <XCUIElementTypeButton type="XCUIElementTypeButton" label="Address" visible="true" x="16" y="740" width="358" height="44"/>
      <XCUIElementTypeButton type="XCUIElementTypeButton" label="Back" visible="true" x="0" y="790" width="60" height="20"/>
      <XCUIElementTypeButton type="XCUIElementTypeButton" label="Hidden" visible="false" x="0" y="100" width="60" height="44"/>
      <XCUIElementTypeKeyboard type="XCUIElementTypeKeyboard" visible="true" x="0" y="500" width="390" height="344">
        <XCUIElementTypeKey type="XCUIElementTypeKey" label="q" visible="true" x="0" y="520" width="30" height="40"/>
      </XCUIElementTypeKeyboard>
    </XCUIElementTypeOther>
  </XCUIElementTypeWindow>
</XCUIElementTypeApplication>
</AppiumAUT>`;

test("the browser's own controls are read from the tree, the page's and the keyboard's left out", () => {
	const { elements, webViews } = nativeElements(SOURCE);
	assert.deepEqual(webViews, [{ x: 0, y: 0, width: 390, height: 844 }]);
	assert.deepEqual(
		elements.map((e) => e.label),
		['Safari', '', '', 'Address', 'Back']
	);
});

test('the bars are measured from the browser’s controls, at least the status bar', () => {
	const screen = { width: 390, height: 844 };
	assert.deepEqual(nativeBars(SOURCE, screen, 47), { top: 47, bottom: 104 });
	const top = SOURCE.replace('y="740"', 'y="54"');
	assert.deepEqual(nativeBars(top, screen, 47), { top: 98, bottom: 54 });
});

test('the browser’s controls around the page are named, whatever their height on the screen', () => {
	const names = nativeControls(SOURCE);
	assert.ok(names.includes('Address') && names.includes('Back'), names.join(', '));
	// A phone on its side: Safari's one bar is no lower than the status bar of the phone upright.
	const turned = SOURCE.replace('y="740"', 'y="10"');
	assert.deepEqual(nativeControls(turned), names);
});

test('the viewport box comes from the web view, the bars and the page’s own height', () => {
	const screen = { width: 1170, height: 2532 };
	const { box, pixelsPerCss } = viewportBox({ x: 0, y: 0, width: 390, height: 844 }, { top: 47 }, viewport(), 3, screen);
	assert.deepEqual(box, { x: 0, y: 141, width: 1170, height: 1992 });
	assert.equal(pixelsPerCss, 3);
	// Page Zoom 150%: fewer CSS pixels across, more screen pixels for each.
	const zoomed = viewportBox({ x: 0, y: 0, width: 390, height: 844 }, { top: 47 }, viewport({ visual: { ...viewport().visual, width: 260, height: 400 } }), 3, screen);
	assert.equal(zoomed.pixelsPerCss, 4.5);
	assert.equal(zoomed.box.height, 1800);
	// Kept inside the screen.
	assert.equal(viewportBox({ x: 0, y: 0, width: 390, height: 844 }, { top: 400 }, viewport(), 3, screen).box.height, 2532 - 1200);
	assert.throws(() => viewportBox({ x: 0, y: 0, width: 390, height: 844 }, { top: 900 }, viewport(), 3, screen), /nowhere/);
});

test('points from pixels', () => {
	assert.deepEqual(toPoints({ x: 301, y: 599 }, 3), { x: 100, y: 200 });
});

test('a control that moved by more than a pixel', () => {
	assert.equal(same({ x: 1, y: 2, width: 3, height: 4 }, { x: 1.5, y: 2.9, width: 3, height: 4 }), true);
	assert.equal(same({ x: 1, y: 2, width: 3, height: 4 }, { x: 1, y: 4, width: 3, height: 4 }), false);
});

/** A picture whose every pixel says where it is: red = x, green = y. */
function picture(width: number, height: number) {
	const png = new PNG({ width, height });
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const i = (y * width + x) * 4;
			png.data[i] = x;
			png.data[i + 1] = y;
			png.data[i + 2] = 0;
			png.data[i + 3] = 255;
		}
	return encode(png);
}
const pixel = async (png: Buffer, x: number, y: number) => {
	const image = await decode(png);
	const i = (y * image.width + x) * 4;
	return [image.data[i], image.data[i + 1]];
};

test('a portrait buffer turned to landscape is turned upright', async () => {
	const upright = await orient(await picture(3, 5), true);
	assert.deepEqual(pngSize(upright), { width: 5, height: 3 });
	// A quarter counter-clockwise: the portrait's top-right corner is the landscape's top-left.
	assert.deepEqual(await pixel(upright, 0, 0), [2, 0]);
	assert.deepEqual(await pixel(upright, 4, 0), [2, 4]);
	assert.deepEqual(await pixel(upright, 0, 2), [0, 0]);
	assert.deepEqual(await pixel(upright, 4, 2), [0, 4]);
});

test('pictures already upright are left alone', async () => {
	const portrait = await picture(3, 5);
	assert.equal(await orient(portrait, false), portrait);
	const wide = await picture(5, 3);
	assert.equal(await orient(wide, true), wide);
});

test('crop keeps the box, and scales it when asked', async () => {
	const source = await picture(10, 10);
	const cut = await crop(source, { x: 2, y: 3, width: 4, height: 5 });
	assert.deepEqual(pngSize(cut), { width: 4, height: 5 });
	assert.deepEqual(await pixel(cut, 0, 0), [2, 3]);
	assert.deepEqual(await pixel(cut, 3, 4), [5, 7]);
	const half = await crop(source, { x: 0, y: 0, width: 8, height: 8 }, { width: 4, height: 4 });
	assert.deepEqual(pngSize(half), { width: 4, height: 4 });
	// Each pixel is the mean of the two it stands for.
	assert.deepEqual(await pixel(half, 0, 0), [1, 1]);
	assert.deepEqual(await pixel(half, 3, 3), [7, 7]);
});

test('screenBand: the part of the window the screen shows, from the marks it showed', () => {
	// Page marks at 100, 120 and 140 px down; 2 pixels a CSS pixel; the page's top at 130 pixels down the
	// screen. What the page takes: from 130 (below the bars) to 350 (the keys).
	const marks = [
		{ colour: 0, y: 330 },
		{ colour: 1, y: 370 },
		{ colour: 2, y: 410 }
	];
	assert.deepEqual(screenBand(marks, [100, 120, 140], { top: 130, bottom: 350 }, 2), [0, 110]);
	// One mark alone ties the page to the screen (the other two under the keys).
	assert.deepEqual(screenBand([{ colour: 0, y: 330 }], [100, 120, 140], { top: 130, bottom: 350 }, 2), [0, 110]);
	// Shown 133.5 px down the page where Safari 15 says the window starts at 0: the screen's word.
	assert.deepEqual(screenBand([{ colour: 1, y: 130 + 2 * 20 }], [100, 153.5, 200], { top: 130, bottom: 345 }, 2), [133.5, 241]);
});

test('screenBand: nothing when no mark showed, or the marks disagree on where the page is', () => {
	assert.equal(screenBand([], [100, 120, 140], { top: 130, bottom: 350 }, 2), undefined);
	// A blob of a mark's colour somewhere else on the screen (the app's own red): no band from it.
	assert.equal(
		screenBand(
			[
				{ colour: 0, y: 330 },
				{ colour: 1, y: 600 }
			],
			[100, 120, 140],
			{ top: 130, bottom: 350 },
			2
		),
		undefined
	);
	assert.equal(screenBand([{ colour: 0, y: 330 }], [100, 120, 140], { top: 350, bottom: 130 }, 2), undefined);
});

// Safari's form bar on an iPhone 17 with iOS 27.2, as XCUITest's tree gave it (CI run 52672200497).
const button = (name: string, x: number, width: number) => `<XCUIElementTypeButton type="XCUIElementTypeButton" name="${name}" label="${name}" enabled="true" visible="true" x="${x}" y="520" width="${width}" height="39"/>`;
const barTree = (buttons = button('Previous', 21, 46) + button('Next', 80, 47) + button('Done', 335, 46)) =>
	`<XCUIElementTypeApplication type="XCUIElementTypeApplication" name="Safari" label="Safari" visible="true" x="0" y="0" width="402" height="874">` +
	`<XCUIElementTypeWebView type="XCUIElementTypeWebView" name="WebView" visible="true" x="0" y="0" width="402" height="874"></XCUIElementTypeWebView>` +
	`<XCUIElementTypeToolbar type="XCUIElementTypeToolbar" name="Toolbar" label="Toolbar" enabled="true" visible="true" x="0" y="515" width="402" height="49">${buttons}</XCUIElementTypeToolbar>` +
	`<XCUIElementTypeKeyboard type="XCUIElementTypeKeyboard" visible="true" x="0" y="590" width="402" height="227"></XCUIElementTypeKeyboard></XCUIElementTypeApplication>`;
const bar = { x: 0, y: 515, width: 402, height: 49 };

test("formBar: Safari's bar over the keys by its three buttons, and no other toolbar", () => {
	assert.deepEqual(formBar(barTree()), bar);
	assert.equal(formBar(barTree(button('Done', 335, 46))), undefined, 'a toolbar with Done alone');
	assert.equal(formBar(barTree().replace('type="XCUIElementTypeToolbar" name="Toolbar" label="Toolbar" enabled="true" visible="true"', 'type="XCUIElementTypeToolbar" name="Toolbar" label="Toolbar" enabled="true" visible="false"')), undefined, 'not shown');
	const page = barTree().replace('height="874"></XCUIElementTypeWebView>', 'height="874">') .replace('</XCUIElementTypeToolbar>', '</XCUIElementTypeToolbar></XCUIElementTypeWebView>');
	assert.equal(formBar(page), undefined, "the page's own toolbar");
});

test('aboveFormBar: only where the visible part Safari tells of ends between the bar and the keys', () => {
	// "Salva bozza" 420 px down the page, 44 high; the page's top 62 points down; 3 pixels a point. The bar's top
	// is 453 px down the page, so the lowest of the marks (at 4, 22 and 40 px) is under it.
	const downs = [424, 442, 460];
	const at = (down: number) => (62 + down) * 3;
	const marks = [
		{ colour: 0, y: at(424), count: 1296 },
		{ colour: 1, y: at(442), count: 1296 }
	];
	const above = (height: number, offsetTop = 0, seen = marks, keys = 590) => aboveFormBar(seen, downs, { bar, keys }, { offsetTop, height }, 3, 3);
	assert.deepEqual(above(511), [-62, 453]);
	assert.deepEqual(above(510), [-62, 453], 'run 52694629231, part 2');
	assert.equal(above(386.65625), undefined, 'as it nearly always is: the visible part ends above the bar');
	assert.equal(above(453), undefined, "the bar's top");
	assert.equal(above(649), undefined, 'the whole window: another fault');
	assert.equal(above(511, 0, []), undefined, 'no mark on the screen');
	assert.equal(above(511, 0, [marks[0], { ...marks[1], y: at(500) }]), undefined, 'marks that disagree');
	// The bar cuts the middle mark: half as many pixels, its middle 3 px higher. The whole one says where the page is.
	assert.deepEqual(above(511, 0, [marks[0], { colour: 1, y: at(439), count: 600 }]), [-62, 453]);
});

// The iPhone 17 Pro Max at 3 pixels a point: the placing marks 18 CSS px in, a quarter, half and three
// quarters down a visual viewport 742 high (page/drawn.ts `placeMarks`).
const placing = [
	{ x: 18, y: 185.5 },
	{ x: 18, y: 371 },
	{ x: 18, y: 556.5 }
];
const shownAt = (left: number, top: number, scale: number) => placing.map((p, colour) => ({ colour, x: left + p.x * scale, y: top + p.y * scale }));

test('marksPlace: the page found by its marks, under bars unfolded or folded, and pinch zoomed', () => {
	// Safari 26.5's bars unfolded: the page from 131 pt down.
	assert.deepEqual(marksPlace(shownAt(0, 393, 3), placing), { left: 0, top: 393, scale: 3 });
	// Folded: the page higher on the screen, where the bars' measure and the web view did not put it (wave 4).
	assert.deepEqual(marksPlace(shownAt(0, 315, 3), placing), { left: 0, top: 315, scale: 3 });
	// Pinch zoomed to 2: 6 pixels a CSS pixel; the visual viewport's corner where the marks put it.
	assert.deepEqual(marksPlace(shownAt(-12, 393, 6), placing), { left: -12, top: 393, scale: 6 });
	// A blob's middle a pixel off, as its edges blend: still placed, between them.
	const blurred = shownAt(0, 393, 3).map((m, i) => (i === 1 ? { ...m, y: m.y + 1 } : m));
	const place = marksPlace(blurred, placing);
	assert.ok(place && Math.abs(place.top - 393) < 1 && Math.abs(place.scale - 3) < 0.01);
	// A smaller blob of a mark's colour elsewhere (the largest of each colour counts): the marks decide.
	assert.deepEqual(marksPlace([...shownAt(0, 393, 3), { colour: 0, x: 900, y: 40 }], placing), { left: 0, top: 393, scale: 3 });
});

test('marksPlace: nowhere unless all three marks show where one place puts them', () => {
	// One covered (a sheet of the browser's over it).
	assert.equal(marksPlace(shownAt(0, 393, 3).slice(0, 2), placing), undefined);
	// One a sheet's colour elsewhere, larger than the mark: they disagree.
	const stray = shownAt(0, 393, 3).map((m, i) => (i === 1 ? { ...m, x: m.x + 30 } : m));
	assert.equal(marksPlace(stray, placing), undefined);
	const lower = shownAt(0, 393, 3).map((m, i) => (i === 1 ? { ...m, y: m.y + 10 } : m));
	assert.equal(marksPlace(lower, placing), undefined);
	// Upside down: no page.
	assert.equal(marksPlace(shownAt(0, 393, -3), placing), undefined);
	assert.equal(marksPlace([], []), undefined);
});
