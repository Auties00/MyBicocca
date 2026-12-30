// Pages with letters missing that a looser judge would pass (a review's attacks, kept as tests): each must stay
// red, and the same pages drawn must stay green.
import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import type { Device } from '../devices/device.ts';
import type { Viewport } from '../page/contract.ts';
import type { TextBox } from '../page/drawn.ts';
import { drawnPicture, viewportLook, viewportPlacement, type Look } from './drawn.ts';

type RGB = [number, number, number];
const view = (w = 1280, h = 800): Viewport =>
	({ innerWidth: w, innerHeight: h, devicePixelRatio: 1, visual: { offsetLeft: 0, offsetTop: 0, width: w, height: h, scale: 1 }, scrollX: 0, scrollY: 0 }) as unknown as Viewport;

/** A picture of a white page with, for each line, its letters, an underline only, a frame round it or a filled card. */
function picture(w: number, h: number, ink: { b: TextBox; c?: RGB; kind?: 'letters' | 'box' | 'fill' }[]) {
	const p = new PNG({ width: w, height: h });
	p.data.fill(255);
	const put = (x: number, y: number, c: RGB) => x >= 0 && y >= 0 && x < w && y < h && p.data.set([...c, 255], (y * w + x) * 4);
	for (const { b, c = [30, 30, 30] as RGB, kind = 'letters' } of ink) {
		if (kind === 'letters') for (let x = b.left; x < b.left + b.width; x += 4) for (let y = b.top + b.height / 3; y < b.top + (2 * b.height) / 3; y++) put(x, Math.floor(y), c);
		if (kind === 'box')
			for (let x = b.left - 8; x < b.left + b.width + 8; x++)
				for (let y = b.top - 8; y < b.top + b.height + 8; y++) if (y < b.top - 6 || y > b.top + b.height + 5 || x < b.left - 6 || x > b.left + b.width + 5) put(x, y, c);
		if (kind === 'fill') for (let x = b.left - 8; x < b.left + b.width + 8; x++) for (let y = b.top - 8; y < b.top + b.height + 8; y++) put(x, y, c);
	}
	return PNG.sync.write(p);
}
const lines = (n: number, top = 40, step = 40, width = 300, height = 20, main = true): TextBox[] =>
	Array.from({ length: n }, (_, i) => ({ text: `line ${top}-${i + 1}`, left: 40, top: top + i * step, width, height, main }));
const look =
	(png: Buffer, boxes: TextBox[], extra: Partial<Look> = {}) =>
	async (): Promise<Look> => ({ png, boxes, viewport: view(), after: boxes, place: () => viewportPlacement(png, view(), true), ...extra });
const red = (p: Promise<unknown>, words: RegExp) => assert.rejects(p, words);

test('letters missing stay red, whatever is drawn round them; the same page drawn passes', async () => {
	const b = lines(8);
	await red(drawnPicture('p', look(picture(1280, 800, []), b)), /the browser drew no text at all on the page: 0 of 8 lines drawn/);
	await red(drawnPicture('p', look(picture(1280, 800, b.map((x) => ({ b: x, kind: 'box' }))), b)), /0 of 8 lines drawn/);
	await red(drawnPicture('p', look(picture(1280, 800, b.map((x) => ({ b: x, kind: 'fill', c: [200, 0, 60] }))), b)), /0 of 8 lines drawn/);
	await red(drawnPicture('p', look(picture(1280, 800, b.map((x) => ({ b: x, c: [250, 250, 250] }))), b)), /0 of 8 lines drawn/);
	// At most two lines of eight blank: three or more blank is a page not drawn.
	await red(drawnPicture('p', look(picture(1280, 800, b.slice(0, 2).map((x) => ({ b: x }))), b)), /2 of 8 lines drawn, 6 needed/);
	await red(drawnPicture('p', look(picture(1280, 800, b.slice(0, 5).map((x) => ({ b: x }))), b)), /5 of 8 lines drawn, 6 needed/);
	assert.match((await drawnPicture('p', look(picture(1280, 800, b.slice(0, 6).map((x) => ({ b: x }))), b))).note ?? '', /only 6 of 8 lines drawn/);
	assert.deepEqual(await drawnPicture('p', look(picture(1280, 800, b.map((x) => ({ b: x }))), b)), { png: picture(1280, 800, b.map((x) => ({ b: x }))) });
});

test('letters fill their line: an underline, a border or a strike alone is no line drawn', async () => {
	const b = lines(8);
	const p = (kind: 'underline' | 'strike' | 'letters') => {
		const png = new PNG({ width: 1280, height: 800 });
		png.data.fill(255);
		for (const x of b)
			for (let col = x.left; col < x.left + x.width; col += kind === 'letters' ? 4 : 1) {
				const rows = kind === 'underline' ? [x.top + x.height - 4, x.top + x.height - 3] : kind === 'strike' ? [x.top + 9, x.top + 10] : Array.from({ length: 8 }, (_, i) => x.top + 6 + i);
				for (const row of rows) png.data.set([30, 30, 30, 255], (row * 1280 + col) * 4);
			}
		return PNG.sync.write(png);
	};
	// Six underlined links without their letters, or lines struck through and nothing else: red.
	await red(drawnPicture('p', look(p('underline'), b)), /the browser drew no text at all on the page: 0 of 8 lines drawn.*pixels otherwise, on 2 of 20 rows/);
	await red(drawnPicture('p', look(p('strike'), b)), /0 of 8 lines drawn/);
	// Letters, which fill eight rows of twenty: drawn.
	assert.equal((await drawnPicture('p', look(p('letters'), b))).note, undefined);
});

test("lines that changed under the picture are judged by the next look; blank ones that settle stay red", async () => {
	// The largest 8 of 16 lines blank and moved by 3 px at every look (a late font), the 8 small ones drawn.
	const big = lines(8, 20, 40, 400, 28);
	const small = lines(8, 400, 40, 100, 14);
	const jitter = [...big.map((x) => ({ ...x, width: x.width + 3 })), ...small];
	const png = picture(1280, 800, small.map((x) => ({ b: x })));
	let looks = 0;
	const counted = (t: () => Promise<Look>) => async () => (looks++, t());
	// Changed at every look: judged by the rest at the last, and said, with no word of a late drawing.
	assert.deepEqual(await drawnPicture('p', counted(look(png, [...big, ...small], { after: jitter }))), { png, note: 'p: 8 lines judged; left out: 8 changed while it was pictured' });
	assert.equal(looks, 3);
	// Unchanged: red. Changed at the first look only and still blank once settled: red too.
	await red(drawnPicture('p', look(png, [...big, ...small])), /0 of 8 lines drawn/);
	let n = 0;
	await red(drawnPicture('p', async () => look(png, [...big, ...small], n++ ? {} : { after: jitter })()), /0 of 8 lines drawn/);
});

test('a page with nothing left to judge is no page drawn, a bars picture neither', async () => {
	await red(drawnPicture('p', look(picture(1280, 800, []), [], { leftOut: { closed: 0, untilFound: 0, clipped: 24 } })), /no line of the page's own text \(in main\) can be seen/);
	await red(drawnPicture('p', look(picture(1280, 800, []), [], { leftOut: { closed: 0, untilFound: 0, clipped: 24 } }), undefined, false), /none of the page's lines in view could be judged \(0 changed while they were pictured, 24 not shown\)/);
	// Its lines in view blank and changed, the rest under a bar.
	const under = lines(4, 700, 22, 200, 14);
	const inView = lines(4, 40);
	await red(
		drawnPicture('p', look(picture(1280, 800, []), [...inView, ...under], { after: under, place: () => ({ left: 0, top: 0, scale: 1, shownTop: 0, shownBottom: 690 }) }), undefined, false),
		/none of the page's lines in view could be judged \(4 changed while they were pictured, 0 not shown\)/
	);
	// One line drawn and the rest cut off by their box: green, and said.
	const b = lines(1);
	assert.equal((await drawnPicture('p', look(picture(1280, 800, [{ b: b[0] }]), b, { leftOut: { closed: 0, untilFound: 0, clipped: 23 } }))).note, 'p: 1 lines judged; left out: 23 cut off by their box');
});

test("a low window: main's lines in view, blank and changed, are no lines below the view", async () => {
	const low = view(360, 300);
	const bar = lines(3, 200, 30, 100, 14, false);
	const own = lines(3, 20, 40, 250, 18);
	const png = picture(360, 300, bar.map((x) => ({ b: x })));
	const take = (after: TextBox[]) => async (): Promise<Look> => ({ png, boxes: [...own, ...bar], viewport: low, after, below: 5, covered: [], place: () => viewportPlacement(png, low, true) });
	await red(drawnPicture('p', take(bar)), /none of the page's own lines \(in main\) is drawn/);
	await red(drawnPicture('p', take([...own, ...bar])), /none of the page's own lines \(in main\) is drawn/);
});

test('iOS: a page blank until its marks were drawn over it is red, slow or not; one never drawn too', async () => {
	const ph = view(390, 700);
	const own = lines(8, 40, 60, 250, 18);
	const device = (paints: 'by the marks' | 'by itself, late' | 'never') => {
		let painted = false;
		const start = Date.now();
		const shot = () => {
			if (paints === 'by itself, late' && Date.now() - start > 600) painted = true;
			return picture(390, 700, painted ? own.map((x) => ({ b: x })) : []);
		};
		return {
			call: async () => ({ boxes: own, viewport: ph, below: 0, covered: [], fonts: { status: 'loaded', failed: 0 }, leftOut: { closed: 0, untilFound: 0, clipped: 0 } }),
			pagePlace: async () => {
				const png = shot();
				if (paints === 'by the marks') painted = true;
				return { png, place: { left: 0, top: 0, scale: 1, shownTop: 0, shownBottom: 700 } };
			}
		} as unknown as Device;
	};
	// Drawing the marks makes Safari paint: blank before them is a page not drawn. A page that is merely slow is
	// red too, as its first picture cannot tell the two apart: no iOS paint scenario of the trial runs was late
	// (CI runs 52694547365, 52710900020).
	const marks = device('by the marks');
	await red(drawnPicture('p', () => viewportLook(marks, false)), /the picture showed none of the page's text until the placing marks were drawn over it/);
	const late = device('by itself, late');
	await red(drawnPicture('p', () => viewportLook(late, false)), /until the placing marks were drawn over it/);
	const never = device('never');
	await red(drawnPicture('p', () => viewportLook(never, false)), /the browser drew no text at all on the page: 0 of 8 lines drawn/);
});
