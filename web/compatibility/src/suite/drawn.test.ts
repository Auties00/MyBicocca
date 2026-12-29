import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { Viewport } from '../page/contract.ts';
import type { TextBox } from '../page/drawn.ts';
import { decode, drawnPicture, judge, screenPlacement, viewportPlacement, type Look, type Picture } from './drawn.ts';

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
	assert.equal((await drawnPicture('services', looks([blank, drawn]))).png, drawn);
	const written: Buffer[] = [];
	await assert.rejects(
		drawnPicture('services', looks([blank]), async (png) => void written.push(png)),
		/^Error: services: the picture shows nothing drawn where the page has its text: 0 of 8 lines drawn, 3 needed, at 3 looks 0.7 s apart; all one colour: "line 1" at 40,40 300x24 \(#f8f7f5, 0 pixels otherwise\)/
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

test('the thresholds to the pixel: 2% of a line, and a channel more than 40 away', () => {
	const v = view(400, 100);
	const box: TextBox = { text: 'line', left: 10, top: 10, width: 300, height: 24 }; // 7200 pixels: 2% is 144
	const inked = (count: number, step: number) => {
		const p = new PNG({ width: 400, height: 100 });
		for (let i = 0; i < 400 * 100; i++) p.data.set([...LIGHT, 255], i * 4);
		for (let k = 0; k < count; k++) {
			const [x, y] = [10 + (k % 300), 10 + Math.floor(k / 300)];
			p.data.set([LIGHT[0] - step, LIGHT[1], LIGHT[2], 255], (y * 400 + x) * 4);
		}
		return judge(decode(PNG.sync.write(p)), [box], { left: 0, top: 0, scale: 1, shownTop: 0, shownBottom: 100 }, v);
	};
	assert.deepEqual([inked(143, 120).looked[0].ink, inked(143, 120).ok], [143, false], 'just under 2%');
	assert.deepEqual([inked(144, 120).looked[0].ink, inked(144, 120).ok], [144, true], '2% exactly');
	assert.deepEqual([inked(2000, 40).looked[0].ink, inked(2000, 40).ok], [0, false], 'a channel 40 away is the ground');
	assert.deepEqual([inked(2000, 41).looked[0].ink, inked(2000, 41).ok], [2000, true], '41 away is drawn');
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
	// One of them drawn is enough, with the share of all lines.
	const own = lines(5, 60, 80);
	const png = picture(390, 844, LIGHT, { colour: [30, 30, 30], in: [...bar, ...own.slice(0, 1)] });
	assert.equal((await drawnPicture('services', async () => ({ png, boxes: [...own, ...bar], viewport: v, place: () => viewportPlacement(png, v, false) }))).note, undefined);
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
	// Below the view and the bars blank too: red, as a blank picture.
	const v = view(360, 300);
	const blank = picture(360, 300, LIGHT);
	await assert.rejects(
		drawnPicture('x', async () => ({ png: blank, boxes: bar, viewport: v, below: 3, place: () => viewportPlacement(blank, v, false) })),
		/the picture shows nothing drawn where the page has its text: 0 of 4 lines drawn/
	);
});
