import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { Device } from '../devices/device.ts';
import type { Viewport } from '../page/contract.ts';
import type { TextBox } from '../page/drawn.ts';
import { decode, drawnPicture, judge, screenLook, screenPlacement, viewportLook, viewportPlacement, type Look, type Picture } from './drawn.ts';

const view = (width: number, height: number, ratio = 1, more: Partial<Viewport['visual']> & { innerWidth?: number } = {}): Viewport => ({
	innerWidth: more.innerWidth ?? width,
	innerHeight: height,
	devicePixelRatio: ratio,
	visual: { offsetLeft: 0, offsetTop: 0, width, height, scale: 1, ...more },
	scrollX: 0,
	scrollY: 0
});

/** A picture of one colour, with letters drawn in the boxes given (in its pixels): strokes a third of the box high. */
function picture(width: number, height: number, ground: [number, number, number], ink?: { colour: [number, number, number]; in: TextBox[]; scale?: number; top?: number }) {
	const p = new PNG({ width, height });
	for (let i = 0; i < width * height; i++) p.data.set([...ground, 255], i * 4);
	for (const b of ink?.in ?? []) {
		const s = ink!.scale ?? 1;
		const [left, top, w, h] = [b.left * s, (ink!.top ?? 0) + b.top * s, b.width * s, b.height * s];
		// Upright strokes, one in four pixel columns, over the middle third: about 8% of the box.
		for (let x = Math.ceil(left); x < left + w; x += 4)
			for (let y = Math.ceil(top + h / 3); y < top + (2 * h) / 3; y++) if (x < width && y < height) p.data.set([...ink!.colour, 255], (y * width + x) * 4);
	}
	return PNG.sync.write(p);
}

const lines = (n: number, top = 40, step = 60, width = 300, height = 24): TextBox[] =>
	Array.from({ length: n }, (_, i) => ({ text: `line ${i + 1}`, left: 40, top: top + i * step, width, height, main: true }));

const LIGHT: [number, number, number] = [248, 247, 245];
const DARK: [number, number, number] = [18, 18, 20];

const judged = (png: Buffer, boxes: TextBox[], v: Viewport, desktop = true) => judge(decode(png), boxes, viewportPlacement(png, v, desktop), v);

test('a page drawn passes, the same page left blank fails: in light and in dark', () => {
	const v = view(1280, 800);
	const boxes = lines(10);
	assert.equal(judged(picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes }), boxes, v).ok, true);
	assert.equal(judged(picture(1280, 800, DARK, { colour: [230, 230, 230], in: boxes }), boxes, v).ok, true);
	for (const ground of [LIGHT, DARK]) {
		const blank = judged(picture(1280, 800, ground), boxes, v);
		assert.equal(blank.ok, false);
		assert.equal(blank.drawn, 0);
		assert.equal(blank.looked.length, 8, 'eight lines looked at');
		assert.equal(blank.need, 3);
	}
});

test('Safari on the macOS 26 runner: the faint shadows of a header drawn and nothing else are no page', () => {
	const v = view(1280, 800);
	const boxes = lines(8);
	const png = new PNG({ width: 1280, height: 800 });
	for (let i = 0; i < 1280 * 800; i++) png.data.set([...LIGHT, 255], i * 4);
	// A shadow under the header: a few greys 6 to 20 levels darker.
	for (let y = 0; y < 60; y++) for (let x = 0; x < 1280; x++) png.data.set([248 - (y % 15), 247 - (y % 15), 245 - (y % 15), 255], (y * 1280 + x) * 4);
	assert.equal(judged(PNG.sync.write(png), boxes, v).ok, false);
});

test('enlarged text: lines four times as tall, with the letters as sparse, still count as drawn', () => {
	const v = view(412, 915, 2.625);
	const boxes = lines(4, 30, 180, 360, 96);
	assert.equal(judged(picture(1082, 2402, LIGHT, { colour: [20, 20, 20], in: boxes, scale: 2.625 }), boxes, v, false).ok, true);
	assert.equal(judged(picture(1082, 2402, LIGHT), boxes, v, false).ok, false);
});

test('a nearly empty page: one or two lines are enough, and none in view leaves nothing to judge', () => {
	const v = view(390, 844, 3);
	for (const n of [1, 2]) {
		const boxes = lines(n);
		const drawn = judged(picture(1170, 2532, LIGHT, { colour: [10, 10, 10], in: boxes, scale: 3 }), boxes, v, false);
		assert.deepEqual([drawn.ok, drawn.need, drawn.looked.length], [true, 1, n]);
		assert.equal(judged(picture(1170, 2532, LIGHT), boxes, v, false).ok, false);
	}
	const none = judged(picture(1170, 2532, LIGHT), [], v, false);
	assert.deepEqual([none.looked.length, none.need, none.ok], [0, 0, true]);
});

test('lines under something the page does not know of are allowed for: five of eight blank still pass, six do not', () => {
	const v = view(1280, 800);
	const boxes = lines(8);
	assert.equal(judged(picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes.slice(0, 3) }), boxes, v).ok, true);
	assert.equal(judged(picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes.slice(0, 2) }), boxes, v).ok, false);
});

test("a desktop's scroll bar beside the page and a pinch zoom place the lines where they are drawn", () => {
	// Windows Server 2022's Firefox: a page of 1263 pixels and its bar of 17 in a picture of 1280.
	const bar = view(1263, 800, 1, { innerWidth: 1280 });
	const boxes = lines(6, 40, 60, 300, 20).map((b) => ({ ...b, left: 900 }));
	assert.equal(viewportPlacement(picture(1280, 800, LIGHT), bar, true).scale, 1);
	assert.equal(judged(picture(1280, 800, LIGHT, { colour: [0, 0, 0], in: boxes }), boxes, bar).ok, true);
	// Zoomed in twice on a phone: 195 CSS pixels across 1170 at a ratio of 3, scrolled to 100,300.
	const zoomed = view(195, 422, 3, { scale: 2, offsetLeft: 100, offsetTop: 300, innerWidth: 390 });
	const inView = lines(4, 320, 30, 80, 10).map((b) => ({ ...b, left: 120 }));
	const at = viewportPlacement(picture(1170, 2532, LIGHT), zoomed, false);
	assert.equal(at.scale, 6);
	const drawnAt = inView.map((b) => ({ ...b, left: b.left - 100, top: b.top - 300 }));
	assert.equal(judged(picture(1170, 2532, LIGHT, { colour: [0, 0, 0], in: drawnAt, scale: 6 }), inView, zoomed, false).ok, true);
});

test("the bars' pictures: the page below the top bars, and a line under a bar not looked at", () => {
	// A phone's screen of 1080 by 2340 at 2.625: bars of 350 pixels above, 160 below.
	const v = view(411.43, 691, 2.625);
	const bars = { top: 350, bottom: 160 };
	const boxes = lines(6, 10, 100, 300, 22);
	const png = picture(1080, 2340, LIGHT, { colour: [20, 20, 20], in: boxes, scale: 2.625, top: 350 });
	const at = screenPlacement(decode(png), v, bars);
	assert.equal(judge(decode(png), boxes, at, v).ok, true);
	// A bar the measure does not know of over the page's first line: that line is blank, the rest carry it.
	const covered = picture(1080, 2340, LIGHT, { colour: [20, 20, 20], in: boxes.slice(1), scale: 2.625, top: 350 });
	const under = judge(decode(covered), boxes, at, v);
	assert.deepEqual([under.looked.find((l) => l.text === 'line 1')?.drawn, under.ok], [false, true]);
	// Rows the bars cover are not looked at: a line there is left out, not counted blank.
	const lower = judge(decode(covered), boxes, { ...at, shownTop: 400 }, v);
	assert.deepEqual([lower.looked.some((l) => l.text === 'line 1'), lower.looked.length, lower.ok], [false, 5, true]);
	// The same screen with the page not drawn: the bars alone are no page.
	const barsOnly = new PNG({ width: 1080, height: 2340 });
	for (let i = 0; i < 1080 * 2340; i++) barsOnly.data.set([...(i < 1080 * 350 ? DARK : LIGHT), 255], i * 4);
	const blank = PNG.sync.write(barsOnly);
	assert.equal(judge(decode(blank), boxes, screenPlacement(decode(blank), v, bars), v).ok, false);
});

test("the bars' pictures: a page that does not span the screen is looked at where it is", () => {
	// An upright Pixel Tablet with Android 10: 1600 by 2560 at 2, the right 96 pixels Android's.
	const v = view(752, 1118, 2);
	const boxes = lines(12, 40, 85, 200, 18);
	const png = decode(picture(1600, 2560, LIGHT, { colour: [20, 20, 20], in: boxes, scale: 2, top: 288 }));
	const bars = { top: 288, bottom: 36 };
	assert.equal(judge(png, boxes, screenPlacement(png, v, { ...bars, left: 0, right: 96 }), v).drawn, 8);
	const asWide = judge(png, boxes, screenPlacement(png, v, bars), v);
	assert.ok(asWide.drawn < 8, 'taken for as wide as the screen, lines are missed');
	const beside = screenPlacement(png, v, { ...bars, left: 60, right: 36 });
	assert.deepEqual([beside.left, beside.scale], [60, 2]);
});

test('only the lines that stood still across the picture are judged; a page that changed as a whole fails, after three looks', async () => {
	const v = view(1280, 800);
	const boxes = lines(8);
	const drawn = picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes });
	const blank = picture(1280, 800, LIGHT);
	const take = (png: Buffer, after: TextBox[], extra: Partial<Look> = {}) => async (): Promise<Look> => ({ png, boxes, viewport: v, after, place: () => viewportPlacement(png, v, true), ...extra });
	// All of them still there: judged as before, no note.
	assert.deepEqual(await drawnPicture('services', take(drawn, boxes)), { png: drawn });
	// One replaced while it was pictured (a loading text): judged by the seven others, and said with their count.
	const moved = boxes.map((b, i) => (i === 7 ? { ...b, text: 'something else' } : b));
	assert.deepEqual(await drawnPicture('services', take(drawn, moved)), { png: drawn, note: 'services: 7 lines judged; left out: 1 changed while it was pictured' });
	// Lines the page left out as not shown are said too, so that "0 blank" never stands for "nothing judged".
	assert.deepEqual(await drawnPicture('services', take(drawn, boxes, { leftOut: { closed: 2, untilFound: 4, clipped: 3 } })), {
		png: drawn,
		note: 'services: 8 lines judged; left out: 2 in a closed details, 4 in a part closed until found, 3 cut off by their box'
	});
	// Most of them gone or moved by the second measure: the page changed as a whole, at every look: red, not green.
	let looked = 0;
	const shifted = boxes.map((b) => ({ ...b, top: b.top + 40 }));
	await assert.rejects(
		drawnPicture('services', async () => (looked++, take(drawn, shifted)())),
		/^Error: services: the page changed while it was pictured: of 8 lines measured before the picture, 0 stood where they were after it, at 3 looks 0.7 s apart$/
	);
	assert.equal(looked, 3);
	// Lines that could not be measured again count as changed: the look tells nothing.
	await assert.rejects(drawnPicture('services', take(drawn, [])), /the page changed while it was pictured: of 8 lines measured before the picture, 0 stood/);
	// It settles at the second look: green, said.
	let n = 0;
	assert.deepEqual(await drawnPicture('services', async () => (n++ ? take(drawn, boxes)() : take(drawn, shifted)())), { png: drawn, note: 'services: drawn only at look 2 of 3' });
	// Text really missing on a page that stood still stays red.
	await assert.rejects(drawnPicture('services', take(blank, boxes)), /the browser drew no text at all on the page: 0 of 8 lines drawn/);
});

test('looks: a picture drawn at the second look passes; blank at all three fails, says what, and is written', async () => {
	const v = view(1280, 800);
	const boxes = lines(8);
	const drawn = picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes });
	const blank = picture(1280, 800, LIGHT);
	const looks = (pictures: Buffer[]) => {
		let n = 0;
		return async (): Promise<Look> => {
			const png = pictures[Math.min(n++, pictures.length - 1)];
			return { png, boxes, viewport: v, place: () => viewportPlacement(png, v, true) };
		};
	};
	// Drawn only at a later look: green, and said (slow, or drawn because a look touched the page).
	assert.deepEqual(await drawnPicture('services', looks([blank, drawn])), { png: drawn, note: 'services: drawn only at look 2 of 3' });
	assert.deepEqual(await drawnPicture('services', looks([drawn])), { png: drawn });
	const written: Buffer[] = [];
	await assert.rejects(
		drawnPicture('services', looks([blank]), async (png) => void written.push(png)),
		/^Error: services: the browser drew no text at all on the page: 0 of 8 lines drawn, at 3 looks 0.7 s apart; all one colour: "line 1" at 40,40 300x24 \(#f8f7f5, 0 pixels otherwise\)/
	);
	assert.deepEqual(written, [blank]);
	// A screen's picture (the bars') may have no text in view: a note.
	const none = await drawnPicture('the bars initial', async () => ({ png: blank, boxes: [], viewport: v, place: () => viewportPlacement(blank, v, true) }), undefined, false);
	assert.equal(none.note, 'the bars initial: no text in view to judge the picture by');
	// A page's picture must show a line of its own part: none at all, or only the menus round it, fails.
	const outside = lines(8).map((b) => ({ ...b, main: false }));
	const menusOnly = picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: outside });
	for (const [boxesNow, png] of [[[], blank], [outside, menusOnly]] as const)
		await assert.rejects(
			drawnPicture('services', async () => ({ png, boxes: [...boxesNow], viewport: v, place: () => viewportPlacement(png, v, true) })),
			/^Error: services: no line of the page's own text \(in main\) can be seen, at 3 looks$/
		);
});

test('a line drawn over a photo or a gradient counts as drawn: only a box of one colour is blank', () => {
	const v = view(400, 200);
	const boxes = lines(1, 20, 0, 200, 40);
	const p = new PNG({ width: 400, height: 200 });
	for (let y = 0; y < 200; y++) for (let x = 0; x < 400; x++) p.data.set([x % 256, (x + y) % 256, 128, 255], (y * 400 + x) * 4);
	const verdict = judge(decode(PNG.sync.write(p)), boxes, { left: 0, top: 0, scale: 1, shownTop: 0, shownBottom: 200 }, v);
	assert.equal(verdict.ok, true);
	const flat: Picture = decode(picture(400, 200, [200, 30, 60]));
	assert.equal(judge(flat, boxes, { left: 0, top: 0, scale: 1, shownTop: 0, shownBottom: 200 }, v).ok, false);
});

test('the thresholds to the pixel: 2% of a line, a channel more than 40 away, a quarter of its rows', () => {
	const v = view(400, 100);
	const box: TextBox = { text: 'line', left: 10, top: 10, width: 300, height: 24 }; // 7200 pixels: 2% is 144
	// Ink down the line's rows first, as letters stand: `rows` of them, column by column.
	const inked = (count: number, step: number, rows = 24) => {
		const p = new PNG({ width: 400, height: 100 });
		for (let i = 0; i < 400 * 100; i++) p.data.set([...LIGHT, 255], i * 4);
		for (let k = 0; k < count; k++) {
			const [x, y] = [10 + Math.floor(k / rows), 10 + (k % rows)];
			p.data.set([LIGHT[0] - step, LIGHT[1], LIGHT[2], 255], (y * 400 + x) * 4);
		}
		return judge(decode(PNG.sync.write(p)), [box], { left: 0, top: 0, scale: 1, shownTop: 0, shownBottom: 100 }, v);
	};
	assert.deepEqual([inked(143, 120).looked[0].ink, inked(143, 120).ok], [143, false], 'just under 2%');
	assert.deepEqual([inked(144, 120).looked[0].ink, inked(144, 120).ok], [144, true], '2% exactly');
	assert.deepEqual([inked(2000, 40).looked[0].ink, inked(2000, 40).ok], [0, false], 'a channel 40 away is the ground');
	assert.deepEqual([inked(2000, 41).looked[0].ink, inked(2000, 41).ok], [2000, true], '41 away is drawn');
	// Rows: 6 of 24 are a quarter, 5 are fewer (an underline, a strike through).
	assert.deepEqual([inked(300, 120, 6).looked[0].rows, inked(300, 120, 6).ok], [6, true], 'a quarter of the rows');
	assert.deepEqual([inked(300, 120, 5).looked[0].rows, inked(300, 120, 5).ok], [5, false], 'fewer rows than a quarter');
});

test("a line of the page's own part must be drawn: bars drawn over a blank page are no page", async () => {
	const v = view(390, 844);
	// The tab bar's words drawn, the page's own lines (1 or 5) blank: a browser that paints its fixed bars only.
	const bar = lines(5, 760, 0, 60, 20).map((b, i) => ({ ...b, text: `tab ${i + 1}`, left: 10 + i * 75, main: false }));
	for (const n of [1, 5]) {
		const own = lines(n, 60, 80);
		const png = picture(390, 844, LIGHT, { colour: [30, 30, 30], in: bar });
		const take = async (): Promise<Look> => ({ png, boxes: [...own, ...bar], viewport: v, place: () => viewportPlacement(png, v, false) });
		await assert.rejects(drawnPicture('services', take), /none of the page's own lines \(in main\) is drawn, \d looked at/, `${n} blank lines of main`);
	}
	// One of them drawn is not enough where four more stay blank: at most two lines of eight may be.
	const own = lines(5, 60, 80);
	const png = picture(390, 844, LIGHT, { colour: [30, 30, 30], in: [...bar, ...own.slice(0, 1)] });
	await assert.rejects(drawnPicture('services', async () => ({ png, boxes: [...own, ...bar], viewport: v, place: () => viewportPlacement(png, v, false) })), /4 of 8 lines drawn, 6 needed/);
	// Three of them drawn, two blank: green, and the blank ones named in a note.
	const most = picture(390, 844, LIGHT, { colour: [30, 30, 30], in: [...bar, ...own.slice(0, 3)] });
	assert.match((await drawnPicture('services', async () => ({ png: most, boxes: [...own, ...bar], viewport: v, place: () => viewportPlacement(most, v, false) }))).note!, /^services: only 6 of 8 lines drawn; blank: "line 4"/);
});

test("in a low window the page's own text may lie below the view; in a high one it may not", async () => {
	// The library's list at 360 by 300 with large text: the header and the tab bar drawn, its picture between, its text below.
	const bar = lines(4, 20, 0, 70, 20).map((b, i) => ({ ...b, text: `bar ${i + 1}`, left: 10 + (i % 2) * 200, top: i < 2 ? 20 : 250, main: false }));
	const run = async (high: number, below: number) => {
		const v = view(360, high);
		const png = picture(360, Math.max(high, 300), LIGHT, { colour: [30, 30, 30], in: bar });
		return drawnPicture('services/library/libraries', async () => ({ png, boxes: bar, viewport: v, below, place: () => viewportPlacement(png, v, false) }));
	};
	const low = await run(300, 3);
	assert.equal(low.note, "services/library/libraries: the page's own text is below the view (3 lines, the window 300 px high), judged by the 4 lines in view");
	// The same page in a window 844 px high: its own text one screen down is a fault, red.
	await assert.rejects(run(844, 3), /no line of the page's own text \(in main\) can be seen/);
	// Nothing of its own below either (only a heading clipped to a pixel, not counted): red.
	await assert.rejects(run(300, 0), /no line of the page's own text \(in main\) can be seen/);
	// The limit itself: a window 399 px high takes the way, one of 400 does not.
	assert.match((await run(399, 3)).note!, /the window 399 px high/);
	await assert.rejects(run(400, 3), /no line of the page's own text \(in main\) can be seen/);
	// Text below and no other line in view at all: nothing judges the picture, red.
	const empty = view(360, 300);
	const plain = picture(360, 300, LIGHT);
	await assert.rejects(
		drawnPicture('x', async () => ({ png: plain, boxes: [], viewport: empty, below: 3, place: () => viewportPlacement(plain, empty, false) })),
		/no line of the page's own text \(in main\) can be seen/
	);
	// Its own text in view under the tab bar: the way stays, the note names it. Under a sheet of 229 px: red.
	const covered = async (high: number) => {
		const v = view(360, 300);
		const png = picture(360, 300, LIGHT, { colour: [30, 30, 30], in: bar });
		return drawnPicture('services/library/libraries', async () => ({ png, boxes: bar, viewport: v, below: 3, covered: [{ text: 'Aperta', by: 'nav.tabbar', high }], place: () => viewportPlacement(png, v, false) }));
	};
	assert.match((await covered(60)).note!, /below the view \(3 lines, the window 300 px high; 1 in view covered: "Aperta" under nav\.tabbar\)/);
	await assert.rejects(covered(229), /the page's own text in view is covered \("Aperta" under nav\.tabbar, 229 px high\)/);
	// Its one line in view is cut by the picture's foot (the library's list on an opened foldable, CI run 53017330283):
	// judged by what is left of it, drawn or blank, however high it is and in any window.
	const atFoot = (top: number, height: number, drawn: boolean, high = 300) => {
		const v = view(360, high);
		const own: TextBox = { text: 'Aperta', left: 10, top, width: 200, height, main: true };
		const png = picture(360, high, LIGHT, { colour: [30, 30, 30], in: drawn ? [own, ...bar] : bar });
		return drawnPicture('services/library/libraries', async () => ({ png, boxes: [own, ...bar], viewport: v, below: 2, place: () => viewportPlacement(png, v, false) }));
	};
	for (const [top, height, high] of [[280, 20, 300], [250, 60, 300], [52, 250, 300], [379, 20, 399], [580, 20, 600]]) {
		assert.equal((await atFoot(top, height, true, high)).note, undefined);
		await assert.rejects(atFoot(top, height, false, high), /none of the page's own lines \(in main\) is drawn, 1 looked at/);
	}
	// Less than half of it left: as good as below the view, in a low window only.
	assert.match((await atFoot(290, 20, false)).note!, /below the view \(3 lines, the window 300 px high\), judged by the 4 lines in view/);
	await assert.rejects(atFoot(590, 20, false, 600), /no line of the page's own text \(in main\) can be seen/);
	// Below the view and the bars blank too: red, as a blank picture.
	const v = view(360, 300);
	const blank = picture(360, 300, LIGHT);
	await assert.rejects(
		drawnPicture('x', async () => ({ png: blank, boxes: bar, viewport: v, below: 3, place: () => viewportPlacement(blank, v, false) })),
		/the browser drew no text at all on the page, bars included: 0 of 4 lines drawn/
	);
});

test('no line drawn at all, the bars included, is said outright with the fonts, and stays a failure', async () => {
	const v = view(390, 844);
	const bar = lines(4, 760, 0, 60, 20).map((b, i) => ({ ...b, text: `tab ${i + 1}`, left: 10 + i * 90, main: false }));
	const own = lines(4, 60, 80);
	const blank = picture(390, 844, LIGHT);
	const take = (fonts?: { status: string; failed: number }) => async (): Promise<Look> => ({ png: blank, boxes: [...own, ...bar], viewport: v, fonts, place: () => viewportPlacement(blank, v, false) });
	await assert.rejects(
		drawnPicture('services/attendance', take({ status: 'loaded', failed: 0 })),
		/^Error: services\/attendance: the browser drew no text at all on the page, bars included: 0 of 8 lines drawn, at 3 looks 0\.7 s apart; fonts: document\.fonts\.status "loaded", 0 faces failed; all one colour: "line 1"/
	);
	await assert.rejects(drawnPicture('x', take({ status: 'loading', failed: 1 })), /fonts: document\.fonts\.status "loading", 1 face failed;/);
	// One line drawn anywhere is not "no text at all": the words of the page's own lines, none of them drawn.
	const one = picture(390, 844, LIGHT, { colour: [30, 30, 30], in: bar.slice(0, 1) });
	await assert.rejects(
		drawnPicture('x', async () => ({ png: one, boxes: [...own, ...bar], viewport: v, place: () => viewportPlacement(one, v, false) })),
		/the picture shows nothing drawn where the page has its text: none of the page's own lines \(in main\) is drawn, \d+ looked at; 1 of 8 lines drawn in all/
	);
});

test('a picture that passes with lines still blank says which in a note, and stays green; more than two blank fail', async () => {
	// services/results in the trial: 3 of 8 lines drawn, the rest of the page not yet. Red now: a page whose five
	// lines of eight are blank is not drawn (MOST_BLANK).
	const v = view(1280, 800);
	const boxes = lines(8);
	const png = picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes.slice(0, 3) });
	await assert.rejects(drawnPicture('services/results', async () => ({ png, boxes, viewport: v, place: () => viewportPlacement(png, v, true) })), /3 of 8 lines drawn, 6 needed/);
	const six = picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes.slice(0, 6) });
	const got = await drawnPicture('services/results', async () => ({ png: six, boxes, viewport: v, place: () => viewportPlacement(six, v, true) }));
	assert.equal(got.note, 'services/results: only 6 of 8 lines drawn; blank: "line 7" at 40,400 300x24; "line 8" at 40,460 300x24');
	// All drawn: no note.
	const whole = picture(1280, 800, LIGHT, { colour: [30, 30, 30], in: boxes });
	assert.equal((await drawnPicture('x', async () => ({ png: whole, boxes, viewport: v, place: () => viewportPlacement(whole, v, true) }))).note, undefined);
});

test("the looks hand the page's answer on: what covers its text and its fonts reach the verdict", async () => {
	// A stand-in device answering as the page would: a low window, the bars drawn, the page's own lines under a sheet.
	const v = view(360, 300);
	const bar = lines(2, 20, 0, 70, 20).map((b, i) => ({ ...b, text: `bar ${i + 1}`, left: 10 + i * 200, main: false }));
	const drawn = picture(360, 300, LIGHT, { colour: [30, 30, 30], in: bar });
	const device = (png: Buffer, answer: object) => ({ call: async () => ({ boxes: bar, viewport: v, below: 3, ...answer }), screenshot: async () => png }) as never;
	await assert.rejects(
		drawnPicture('x', () => viewportLook(device(drawn, { covered: [{ text: 'Own text', by: 'div.sheet', high: 229 }] }), false)),
		/the page's own text in view is covered \("Own text" under div\.sheet, 229 px high\)/
	);
	// Nothing drawn: the fonts the page gave are in the words, from either look.
	const blank = picture(360, 300, LIGHT);
	const fonts = { status: 'loading', failed: 1 };
	await assert.rejects(drawnPicture('x', () => viewportLook(device(blank, { fonts }), false)), /fonts: document\.fonts\.status "loading", 1 face failed/);
	await assert.rejects(
		drawnPicture('x', () => screenLook(device(blank, { fonts }), async () => ({ top: 0, bottom: 0 })), undefined, false),
		/fonts: document\.fonts\.status "loading", 1 face failed/
	);
});

test('in a low window the half-drawn note stands beside the note of the way taken', async () => {
	const v = view(360, 300);
	const bar = lines(8, 20, 30, 70, 20).map((b, i) => ({ ...b, text: `bar ${i + 1}`, main: false }));
	const png = picture(360, 300, LIGHT, { colour: [30, 30, 30], in: bar.slice(0, 6) });
	const got = await drawnPicture('services/library/libraries', async () => ({ png, boxes: bar, viewport: v, below: 3, place: () => viewportPlacement(png, v, false) }));
	assert.match(got.note!, /below the view \(3 lines, the window 300 px high\), judged by the 8 lines in view \| services\/library\/libraries: only 6 of 8 lines drawn; blank: "bar 7"/);
});

test('a screen placed by its marks (iOS): lines judged where they are drawn, bars folded or not, zoomed; blank still fails', async () => {
	// The iPhone 17 Pro Max: 1320 by 2868 pixels at 3, the page 440 by 742 CSS px.
	const v = view(440, 742, 3);
	const boxes = lines(8, 40, 80, 300, 20);
	for (const top of [393, 315]) {
		const png = picture(1320, 2868, LIGHT, { colour: [20, 20, 20], in: boxes, scale: 3, top });
		const at = { left: 0, top, scale: 3, shownTop: top, shownBottom: top + 742 * 3 };
		assert.equal(judge(decode(png), boxes, at, v).ok, true, `drawn, the page from ${top}`);
		// Placed 55 pt too high, as Safari 26's bars put it (wave 4): every line on the empty rows between.
		const off = judge(decode(png), boxes, { ...at, top: top - 165 }, v);
		assert.deepEqual([off.ok, off.drawn], [false, 0]);
		// The same screen with nothing of the page drawn fails where it is placed right.
		assert.equal(judge(decode(picture(1320, 2868, LIGHT)), boxes, at, v).ok, false);
	}
	// Pinch zoomed to 2: the visual viewport 220 by 371 at 50,100 of the layout viewport, 6 pixels a CSS px.
	const zoomed = view(220, 371, 3, { offsetLeft: 50, offsetTop: 100, scale: 2, innerWidth: 440 });
	const inZoom = lines(8, 110, 40, 150, 10).map((b) => ({ ...b, left: 60 }));
	const zoomedPng = picture(1320, 2868, LIGHT, { colour: [20, 20, 20], in: inZoom.map((b) => ({ ...b, left: b.left - 50, top: b.top - 100 })), scale: 6, top: 393 });
	const zoomAt = { left: 0, top: 393, scale: 6, shownTop: 393, shownBottom: 393 + 371 * 6 };
	const zoomVerdict = judge(decode(zoomedPng), inZoom, zoomAt, zoomed);
	assert.deepEqual([zoomVerdict.ok, zoomVerdict.drawn, zoomVerdict.looked.length], [true, 8, 8]);
	assert.equal(judge(decode(picture(1320, 2868, LIGHT)), inZoom, zoomAt, zoomed).ok, false);
});

test('a phone whose page is one colour all over is pictured again for 10 s, and said; one that stays so fails', async () => {
	const v = view(400, 800);
	const boxes = lines(8);
	const drawn = picture(400, 800, LIGHT, { colour: [30, 30, 30], in: boxes });
	const nothing = picture(400, 800, LIGHT);
	const phone = (pictures: Buffer[]) => {
		let n = 0;
		const waits: number[] = [];
		const d = { call: async () => ({ boxes, viewport: v, below: 0 }), screenshot: async () => pictures[Math.min(n++, pictures.length - 1)] } as unknown as Device;
		return { waits, look: (look = 1, desktop = false) => viewportLook(d, desktop, look, async (ms) => void waits.push(ms)) };
	};
	const late = phone([nothing, nothing, drawn]);
	assert.deepEqual(await drawnPicture('check-in', late.look), { png: drawn, note: 'check-in: drawn late, by itself: the screen was all one colour in 2 pictures before' });
	assert.deepEqual(late.waits, [1000, 2000]);
	const never = phone([nothing]);
	await assert.rejects(drawnPicture('check-in', never.look), /the browser drew no text at all on the page/);
	assert.deepEqual(never.waits, [1000, 2000, 3000, 4000], 'the first look alone waits');
	// Boxes drawn and no letters in them: the browser's fault, not waited for. Nor is a desktop's window.
	const letterless = phone([picture(400, 800, LIGHT, { colour: [200, 30, 30], in: [{ ...boxes[0]!, top: 700, height: 60 }] })]);
	await letterless.look();
	const desktop = phone([nothing]);
	await desktop.look(1, true);
	assert.deepEqual([letterless.waits, desktop.waits], [[], []]);
});

test('a device that finds the page by its marks gives the whole screen and that place; without the marks the look fails, three times, its screen kept', async () => {
	const v = view(440, 742, 3);
	const boxes = lines(8, 40, 80, 300, 20);
	const png = picture(1320, 2868, LIGHT, { colour: [20, 20, 20], in: boxes, scale: 3, top: 315 });
	const placed = { left: 0, top: 315, scale: 3, shownTop: 315, shownBottom: 315 + 742 * 3 };
	const asked: string[] = [];
	const device = (place: typeof placed | undefined) =>
		({
			call: async () => ({ boxes, viewport: v, below: 0, fonts: { status: 'loaded', failed: 0 } }),
			pagePlace: async () => (asked.push('marks'), place ? { png, place } : { png }),
			screenshot: async (of: string) => (asked.push(of), png)
		}) as unknown as Device;
	const look = await viewportLook(device(placed), false);
	// The device's own picture: no other is asked for.
	assert.deepEqual([asked.splice(0), look.png], [['marks'], png]);
	assert.deepEqual(look.place(decode(look.png)), placed);
	assert.equal((await drawnPicture('elearning', () => viewportLook(device(placed), false))).png, png);
	// The bars' own measure takes off the rows it says they cover.
	const barred = await screenLook(device(placed), async () => ({ top: 400, bottom: 400 }));
	assert.deepEqual(barred.place(decode(barred.png)), { ...placed, shownTop: 400, shownBottom: 2868 - 400 });
	await assert.rejects(viewportLook(device(undefined), false), /^Error: the page could not be found on the screen: none of its placing marks showed where the others put it$/);
	// A screen with nothing drawn shows no mark either: looked at three times, its screen kept, and said so.
	asked.splice(0);
	const kept: Buffer[] = [];
	await assert.rejects(
		drawnPicture('elearning', () => viewportLook(device(undefined), false), async (p) => void kept.push(p)),
		/^Error: elearning: the page could not be found on the screen: none of its placing marks showed where the others put it, at 3 looks: the browser may have drawn nothing at all on the screen; fonts: document.fonts.status "loaded", 0 faces failed$/
	);
	assert.deepEqual([asked, kept], [['marks', 'marks', 'marks'], [png]]);
	// Another error of a look is no blank screen: it ends the look at once.
	let tries = 0;
	await assert.rejects(drawnPicture('elearning', async () => (tries++, Promise.reject(Error('the simulator went away')))), /^Error: the simulator went away$/);
	assert.equal(tries, 1);
});
