// From the page's CSS pixels to the simulator's screen, the bars read from the accessibility tree, and
// pictures turned upright. Pure (no simulator), so tested in geometry.test.ts. PNGs are decoded and
// encoded asynchronously: this process also serves the site.
//
// Three spaces:
// - CSS pixels of the visual viewport, from the page (`target()` gives layout-viewport rectangles and
//   the visual viewport's offset and scale);
// - points, where XCUITest taps (`mobile: tap`) and lays out its accessibility tree;
// - pixels of the upright screenshot, where the markers are searched.
// A Mapping takes visual-viewport CSS pixels to points: real = offset + css * ratio. It is what
// Appium's `mobile: calibrateWebToRealCoordinatesTranslation` returns (run on the blank page only:
// it taps an overlay), and what each proven press corrects (the markers say where the control is).
import { PNG } from 'pngjs';
import type { Band, Rect, Viewport } from '../../page/contract.ts';
import type { Point } from '../device.ts';

export interface Mapping {
	offsetX: number;
	offsetY: number;
	pixelRatioX: number;
	pixelRatioY: number;
}

export interface Box {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** A layout-viewport rectangle in visual-viewport CSS pixels (pinch zoom and its scroll applied). */
export function visual(rect: Rect, viewport: Viewport): Box {
	const { offsetLeft, offsetTop, scale } = viewport.visual;
	return {
		x: (rect.x - offsetLeft) * scale,
		y: (rect.y - offsetTop) * scale,
		width: rect.width * scale,
		height: rect.height * scale
	};
}

export function toPoints(p: Point, scale: number): Point {
	return { x: Math.round(p.x / scale), y: Math.round(p.y / scale) };
}

/**
 * Where the control's middle should be in the screenshot, and how far around it to look first: half
 * the control and a finger's width more, so a mapping a little off still narrows the search.
 */
export function predict(rect: Rect, viewport: Viewport, mapping: Mapping, scale: number): { at: Point; radius: number } {
	const box = visual(rect, viewport);
	const at = {
		x: (mapping.offsetX + (box.x + box.width / 2) * mapping.pixelRatioX) * scale,
		y: (mapping.offsetY + (box.y + box.height / 2) * mapping.pixelRatioY) * scale
	};
	const size = Math.max(box.width * mapping.pixelRatioX, box.height * mapping.pixelRatioY);
	return { at, radius: Math.round((size / 2 + 44) * scale) };
}

/**
 * The mapping corrected by where the markers were found: the ratio is kept (it changes only with
 * zoom, which also changes the viewport's width), the offset is what puts the control's middle there.
 */
export function learn(found: Point, rect: Rect, viewport: Viewport, mapping: Mapping, scale: number): Mapping {
	const box = visual(rect, viewport);
	return {
		...mapping,
		offsetX: found.x / scale - (box.x + box.width / 2) * mapping.pixelRatioX,
		offsetY: found.y / scale - (box.y + box.height / 2) * mapping.pixelRatioY
	};
}

/**
 * The part of the window the screen shows, in the page's CSS pixels, for iOS 15, whose page gets a
 * wrong offset for it while the keyboard is up. `marks`: where each colour showed (screenshot pixels,
 * the largest blob of each counted) of marks the page drew down the page at `downs` (CSS pixels, by
 * colour): they tie the page to the screen. `view`: what of the screen the page takes (pixels, below
 * the browser's top bars and above the keys), at `pixelsPerCss`. Undefined when no mark showed, or
 * when the marks that showed disagree by more than a few pixels on where the page is (another thing
 * the colour of a mark).
 */
export function screenBand(
	marks: { colour: number; y: number }[],
	downs: number[],
	view: { top: number; bottom: number },
	pixelsPerCss: number
): Band | undefined {
	const tops: number[] = [];
	for (let colour = 0; colour < downs.length; colour++) {
		const mark = marks.find((m) => m.colour === colour);
		if (mark) tops.push(mark.y - downs[colour] * pixelsPerCss);
	}
	if (!tops.length || Math.max(...tops) - Math.min(...tops) > 4) return undefined;
	const top = tops.reduce((a, b) => a + b) / tops.length;
	if (!(view.bottom > view.top)) return undefined;
	return [(view.top - top) / pixelsPerCss, (view.bottom - top) / pixelsPerCss];
}

/** How far, in screenshot pixels, a placing mark may lie from where the other two put it. */
const PLACE_SLACK = 4;

/**
 * Where the page's visual viewport is in a screenshot, from its placing marks (page/drawn.ts
 * `placeMarks`): `marks`, where each colour showed (native.ts `markerBlobs`, the largest blob of each
 * counted); `at`, where the page drew them, in CSS pixels of the visual viewport, by colour. The pixels
 * to a CSS pixel come from the outer two, the corner from all three. Undefined unless all three showed
 * where one placement puts them, within PLACE_SLACK: a mark covered, or the page's own colour, says nothing.
 */
export function marksPlace(
	marks: { colour: number; x: number; y: number }[],
	at: { x: number; y: number }[]
): { left: number; top: number; scale: number } | undefined {
	const found = at.map((_, colour) => marks.find((m) => m.colour === colour));
	if (at.length < 3 || found.some((m) => !m)) return undefined;
	const seen = found as { x: number; y: number }[];
	const [first, last] = [0, at.length - 1];
	const spread = at[last].y - at[first].y;
	if (!(spread > 0)) return undefined;
	const scale = (seen[last].y - seen[first].y) / spread;
	if (!(scale > 0)) return undefined;
	const mean = (values: number[]) => values.reduce((a, b) => a + b) / values.length;
	const left = mean(seen.map((m, i) => m.x - at[i].x * scale));
	const top = mean(seen.map((m, i) => m.y - at[i].y * scale));
	const off = seen.some((m, i) => Math.abs(m.x - (left + at[i].x * scale)) > PLACE_SLACK || Math.abs(m.y - (top + at[i].y * scale)) > PLACE_SLACK);
	return off ? undefined : { left, top, scale };
}

/**
 * The bar Safari shows over the iPhone's keys for a form (Previous, Next, Done), from XCUITest's page source
 * (points): its toolbar's frame, known by the three buttons in it. Undefined where it does not show.
 */
export function formBar(xml: string): Box | undefined {
	const { elements } = nativeElements(xml);
	const inside = (e: Box, bar: Box) => e.x >= bar.x && e.x + e.width <= bar.x + bar.width && e.y >= bar.y && e.y + e.height <= bar.y + bar.height;
	const bars = elements.filter(
		(bar) => bar.type === 'XCUIElementTypeToolbar' && ['Previous', 'Next', 'Done'].every((label) => elements.some((e) => e.type === 'XCUIElementTypeButton' && e.label === label && inside(e, bar)))
	);
	if (bars.length !== 1) return undefined;
	const { x, y, width, height } = bars[0];
	return { x, y, width, height };
}

/**
 * Where Safari on iOS 27 left its form bar in the part of the page it says is visible, the part above the bar,
 * in the page's CSS pixels. As a rule the visible part ends above the bar (386 px of 651 on an iPhone 17, 126
 * points above the keys); now and then it ends at the keys (511 of 649), and the bar lies over the page's last
 * 57 px, which no page can tell (CI runs 52642250216, 52676678460 and 52694629231, 27.2-phone-2). Undefined in
 * every other state: the visible part ends above the bar's foot, or below the keys (`keys`, points), or the
 * marks do not say where the page is. `marks` and `downs` as for `screenBand`; a mark the bar cuts has its
 * middle elsewhere, and is left out.
 */
export function aboveFormBar(
	marks: { colour: number; y: number; count: number }[],
	downs: number[],
	native: { bar: Box; keys: number },
	visual: { offsetTop: number; height: number },
	scale: number,
	pixelsPerCss: number
): Band | undefined {
	const { bar, keys } = native;
	const most = Math.max(0, ...marks.map((m) => m.count));
	const whole = marks.filter((m) => m.count >= 0.9 * most);
	const band = screenBand(whole, downs, { top: 0, bottom: bar.y * scale }, pixelsPerCss);
	if (!band) return undefined;
	const down = (points: number) => band[1] + ((points - bar.y) * scale) / pixelsPerCss;
	const end = visual.offsetTop + visual.height;
	return end >= down(bar.y + bar.height) - 1 && end <= down(keys) + 1 ? band : undefined;
}

/**
 * A first mapping from the native web view's frame (points) and the bars over it, before any
 * calibration: the page's width fills the web view, and the page starts below the top bars.
 */
export function estimate(webView: Box, top: number, viewport: Viewport): Mapping {
	const ratio = webView.width / viewport.visual.width;
	return { offsetX: webView.x, offsetY: Math.max(webView.y, top), pixelRatioX: ratio, pixelRatioY: ratio };
}

/** What a mapping is good for: the same turn, the same viewport size (zoom and bars change it). */
export function mappingKey(viewport: Viewport, landscape: boolean) {
	return `${landscape ? 'L' : 'P'} ${viewport.innerWidth}x${viewport.innerHeight}`;
}

/** An element of XCUITest's page source with its frame, outside the page's own web view. */
interface NativeElement extends Box {
	type: string;
	label: string;
}

const ATTRIBUTE = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

/**
 * The shown elements of XCUITest's page source (points), leaving out what is inside the page's web
 * view, the keyboard, and alerts and sheets (popups are not bars). `webViews` are the web views'
 * own frames.
 */
export function nativeElements(xml: string): { elements: NativeElement[]; webViews: Box[] } {
	const elements: NativeElement[] = [];
	const webViews: Box[] = [];
	const SKIP = /^XCUIElementType(WebView|Keyboard|Alert|Sheet)$/;
	let skipped = 0;
	for (const match of xml.matchAll(/<(\/?)(XCUIElementType\w+)\b([^>]*?)(\/?)>/g)) {
		const [, closing, type, attributes, selfClosing] = match;
		if (closing) {
			if (skipped && SKIP.test(type)) skipped--;
			continue;
		}
		const frame = {
			x: Number(ATTRIBUTE(attributes, 'x')),
			y: Number(ATTRIBUTE(attributes, 'y')),
			width: Number(ATTRIBUTE(attributes, 'width')),
			height: Number(ATTRIBUTE(attributes, 'height'))
		};
		const shown = ATTRIBUTE(attributes, 'visible') !== 'false' && frame.width > 0 && frame.height > 0 && Object.values(frame).every(Number.isFinite);
		if (type === 'XCUIElementTypeWebView' && shown && !skipped) webViews.push(frame);
		if (SKIP.test(type)) {
			if (!selfClosing) skipped++;
			continue;
		}
		if (skipped || !shown) continue;
		elements.push({ ...frame, type, label: ATTRIBUTE(attributes, 'label') ?? '' });
	}
	return { elements, webViews };
}

/** Containers whose frame says nothing about where the bars are. */
const CONTAINERS = /^XCUIElementType(Application|Window|Other|Group|ScrollView|Table|CollectionView|Cell|Image)$/;

/**
 * Points the browser's and the system's bars take at the top and bottom of the screen, from the
 * browser's own controls outside the page (and at least the status bar). Nothing here touches the
 * page.
 */
export function nativeBars(xml: string, screen: { width: number; height: number }, statusBar: number) {
	let top = statusBar;
	let bottom = 0;
	for (const e of nativeElements(xml).elements) {
		if (CONTAINERS.test(e.type) || e.height > screen.height * 0.4) continue;
		const middle = e.y + e.height / 2;
		if (middle < screen.height * 0.35) top = Math.max(top, e.y + e.height);
		else if (middle > screen.height * 0.65) bottom = Math.max(bottom, screen.height - e.y);
	}
	return { top: Math.min(top, screen.height), bottom: Math.min(bottom, screen.height) };
}

/** The app's own controls outside the page, by name or type: Safari's bars, and none in a Home Screen web app. The status bar is the system's, not in an app's tree. */
export function nativeControls(xml: string): string[] {
	return nativeElements(xml)
		.elements.filter((e) => !CONTAINERS.test(e.type))
		.map((e) => e.label || e.type.replace('XCUIElementType', ''));
}

/**
 * The page's visual viewport in screenshot pixels: across the web view, from below the top bars, as
 * tall as the page says it is at the pixels per CSS pixel the width gives. Kept inside the screen.
 */
export function viewportBox(
	webView: Box,
	bars: { top: number },
	viewport: Viewport,
	scale: number,
	screen: { width: number; height: number }
): { box: Box; pixelsPerCss: number } {
	const x = Math.max(0, Math.round(webView.x * scale));
	const width = Math.min(screen.width - x, Math.round(webView.width * scale));
	const pixelsPerCss = width / viewport.visual.width;
	const y = Math.max(0, Math.round(Math.max(bars.top, webView.y) * scale));
	const height = Math.min(screen.height - y, Math.round(viewport.visual.height * pixelsPerCss));
	if (width <= 0 || height <= 0) throw Error('The page shows nowhere on the screen');
	return { box: { x, y, width, height }, pixelsPerCss };
}

/** The size a PNG says it has, without decoding it. */
export function pngSize(png: Buffer) {
	if (png.length < 24 || png.readUInt32BE(12) !== 0x49484452) throw Error('Not a PNG');
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

export function decode(png: Buffer): Promise<PNG> {
	return new Promise((resolve, reject) => new PNG().parse(png, (error, image) => (error ? reject(error) : resolve(image))));
}

/**
 * Whether the screen between the bars (rows of the picture) is one colour: nothing of a page drawn there yet. Every
 * fourth pixel each way is looked at; two in a thousand may differ (the home bar).
 */
export function allOneColour(picture: { width: number; height: number; data: Uint8Array }, top: number, bottom: number): boolean {
	const counts = new Map<number, number>();
	let seen = 0;
	for (let y = Math.max(0, Math.ceil(top)); y < Math.min(picture.height, Math.floor(bottom)); y += 4)
		for (let x = 0; x < picture.width; x += 4) {
			const i = (y * picture.width + x) * 4;
			const colour = (picture.data[i] << 16) | (picture.data[i + 1] << 8) | picture.data[i + 2];
			counts.set(colour, (counts.get(colour) ?? 0) + 1);
			seen++;
		}
	return seen > 0 && seen - Math.max(...counts.values()) <= seen * 0.002;
}

export function encode(image: PNG): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		image
			.pack()
			.on('data', (chunk: Buffer) => chunks.push(chunk))
			.on('end', () => resolve(Buffer.concat(chunks)))
			.on('error', reject);
	});
}

/**
 * The screenshot upright. simctl keeps the portrait sensor's pixels when the simulator is turned to
 * landscape: those are turned a quarter counter-clockwise. A picture already as
 * wide as the window is left alone.
 */
export async function orient(png: Buffer, landscape: boolean): Promise<Buffer> {
	const { width, height } = pngSize(png);
	if (!landscape || width > height) return png;
	const image = await decode(png);
	const out = new PNG({ width: height, height: width });
	const from = new Uint32Array(image.data.buffer, image.data.byteOffset, width * height);
	const to = new Uint32Array(out.data.buffer, out.data.byteOffset, width * height);
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) to[(width - 1 - x) * height + y] = from[y * width + x];
	return encode(out);
}

/** The box cut out, and scaled (bilinear) to `size` when given. */
export async function crop(png: Buffer, box: Box, size?: { width: number; height: number }): Promise<Buffer> {
	const image = await decode(png);
	const x0 = Math.max(0, Math.round(box.x));
	const y0 = Math.max(0, Math.round(box.y));
	const width = Math.min(image.width - x0, Math.round(box.width));
	const height = Math.min(image.height - y0, Math.round(box.height));
	if (width <= 0 || height <= 0) throw Error('Nothing to crop');
	const w = size?.width ?? width;
	const h = size?.height ?? height;
	const out = new PNG({ width: w, height: h });
	if (w === width && h === height) {
		for (let row = 0; row < height; row++)
			image.data.copy(out.data, row * width * 4, ((y0 + row) * image.width + x0) * 4, ((y0 + row) * image.width + x0 + width) * 4);
		return encode(out);
	}
	for (let y = 0; y < h; y++) {
		const sy = Math.min(height - 1, Math.max(0, ((y + 0.5) * height) / h - 0.5));
		const ya = Math.floor(sy);
		const yb = Math.min(height - 1, ya + 1);
		const fy = sy - ya;
		for (let x = 0; x < w; x++) {
			const sx = Math.min(width - 1, Math.max(0, ((x + 0.5) * width) / w - 0.5));
			const xa = Math.floor(sx);
			const xb = Math.min(width - 1, xa + 1);
			const fx = sx - xa;
			for (let c = 0; c < 4; c++) {
				const at = (xx: number, yy: number) => image.data[((y0 + yy) * image.width + x0 + xx) * 4 + c];
				const value = (at(xa, ya) * (1 - fx) + at(xb, ya) * fx) * (1 - fy) + (at(xa, yb) * (1 - fx) + at(xb, yb) * fx) * fy;
				out.data[(y * w + x) * 4 + c] = Math.round(value);
			}
		}
	}
	return encode(out);
}

/** Whether two rectangles are the same within a pixel: the control did not move between looks. */
export function same(a: Rect, b: Rect) {
	return Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1 && Math.abs(a.width - b.width) <= 1 && Math.abs(a.height - b.height) <= 1;
}
