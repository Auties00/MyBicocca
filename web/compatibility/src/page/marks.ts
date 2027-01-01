// The marks on the control `seek` found: drawn for a picture of the screen, and taken away again.
import { type Band, LINE, MARKERS, type Rect, TARGET, type Viewport } from './contract.ts';
import { belongs, describe, documents, frameOffset, frames, styleOf, viewport } from './dom.ts';
import { NOTHING_MARKED } from './options.ts';
import { markSize, screenPerCss } from './markSize.ts';
import { BAND, FIELDS, figures, hitAt, inView, markPoints, reachableColumn, rounded } from './place.ts';

/** The attribute on the marks `paint` draws. */
export const MARKER = 'data-ci-marker';

/** Where `paint` keeps the style attribute of the element it changed, for `erase`. */
const KEPT = 'data-ci-style';

/** The column `paint` chose, on the marked control, for `aimed`. */
export const COLUMN = 'data-ci-column';

/** How far down the control `paint` drew its middle mark, where the press goes (`aimed`). */
export const DOWN = 'data-ci-down';

/**
 * What the page says a finger meets where the marked control is to be pressed (the middle mark of
 * the column `paint` chose): null when it is the control, inside it, or its label; else what it is.
 * Next to the marks, which prove what is drawn, this is the page's own word on who takes the tap.
 * Where it meets nothing, the figures that say why come with it.
 */
export function aimed(): string | null {
	const control = marked();
	if (!control) return 'nothing marked';
	const column = Number(control.getAttribute(COLUMN) ?? '0.5');
	// Where `paint` drew the middle mark, which the press goes to: not worked out afresh, so a bar that has come
	// over that point since is met there.
	const middle = markPoints(control, column).points[1];
	const down = control.getAttribute(DOWN);
	const [x, y] = down === null ? middle : [middle[0], control.getBoundingClientRect().top + Number(down)];
	if (!inView(control, x, y)) return `nothing: the point is off the screen (${figures(control, x, y)})`;
	const hit = hitAt(control.ownerDocument, x, y);
	if (belongs(hit, control)) return null;
	if (!hit) return `nothing (outside the window: ${figures(control, x, y)})`;
	// With the figures and what lies there top down, so a failure names the point and not only what took it
	// (a full-screen player's exit button, Chrome 36 in CI run 51889561023: a press at the button's middle
	// met the button, and the check met the surface under it).
	const stack = control.ownerDocument
		.elementsFromPoint(x, y)
		.slice(0, 5)
		.map((e) => `${describe(e)} (pe ${styleOf(e).pointerEvents})`)
		.join(' > ');
	return `${describe(hit)} (${figures(control, x, y)}; column ${column}, the control's box ${rounded(control.getBoundingClientRect())}; there: ${stack})`;
}

/** The control `seek` marked, if it is still in the document or one of its frames. */
export function marked() {
	for (const doc of documents()) {
		const found = doc.querySelector<HTMLElement>('[' + TARGET + ']');
		if (found) return found;
	}
	return null;
}

/**
 * Whether a view transition is running (a theme revealed as a growing circle): the page under it takes
 * no presses until it ends, as a person sees. Its animations run on `::view-transition` pseudo-elements.
 */
export function transitioning(): boolean {
	try {
		return document
			.getAnimations()
			.some((a) => ((a.effect as KeyframeEffect | null)?.pseudoElement ?? '').startsWith('::view-transition'));
	} catch {
		return false;
	}
}

/** How often the window changed its size so far: one that is back at its old size had another in between. */
let resizes = 0;

// The window's own: a video tells of a picture of another size by an event of the same name.
addEventListener('resize', (event) => void (event.target === window && resizes++), { capture: true, passive: true });

/** The marked control's box, or null while there is none or a view transition covers the page. */
export function target(): { rect: Rect; viewport: Viewport; resizes: number } | null {
	const e = marked();
	if (!e || transitioning()) return null;
	const r = e.getBoundingClientRect();
	const at = frameOffset(e);
	return { rect: { x: r.x + at.x, y: r.y + at.y, width: r.width, height: r.height }, viewport: viewport(), resizes };
}

/**
 * Draws the three marks on the marked control, top to bottom in MARKERS' order, inside the control so
 * that its clipping and the top layer apply to them too. `fresh`: in a layer of their own, for a second
 * look where a screen showed part of a set with nothing known over it (devices/native.ts
 * `redrawPartlySeen`): the same place, clipping and stacking, only composited apart. `line`: with a thin
 * line down the window's left side, drawn in the same frame as the marks: a screenshot that shows it shows
 * the page as it is now (devices/picture/markers.ts `caughtUp`). It is part of the marks' box, so nothing else of the
 * page is touched; where a part of the page around the control holds what is fixed (a transform, a
 * filter), it stands down that part's left side.
 */
export async function paint(whole: boolean | Band = false, fresh = false, line = false): Promise<number[]> {
	const control = marked();
	if (!control) throw Error(NOTHING_MARKED);
	erase();
	if (Array.isArray(whole)) control.setAttribute(BAND, whole.join(','));
	else control.removeAttribute(BAND);
	const field = FIELDS.has(control.tagName);
	const holder = field ? control.parentElement : control;
	if (!holder) throw Error('The marked field has no parent to hold the marks');
	// The column a finger reaches, its middle first; where none does, the middle, which the screen
	// then shows covered.
	const column = reachableColumn(control) ?? 0.5;
	control.setAttribute(COLUMN, String(column));
	// Only the attribute is touched, never the style object: Blink writes back an emptied style object
	// as `style=""` after the attribute was removed.
	const own = holder.getAttribute('style') ?? '';
	holder.setAttribute(KEPT, own);
	if (styleOf(holder).position === 'static')
		holder.setAttribute('style', (own.trim() ? own.replace(/;?\s*$/, ';') : '') + 'position:relative');
	// A field holds no marks of its own: they go in its parent, over the field's own box, which in a
	// tall parent is not the parent's middle.
	const { box, tall, partly, offsets: placed } = markPoints(control, column, whole === true);
	// Big enough on the screen at any zoom, inside the control (markSize.ts): a small control's outer two
	// stand as far in as half a mark.
	const view = window.visualViewport;
	const stretch = tall || partly;
	const size = markSize(box, screenPerCss(devicePixelRatio, view?.scale, screen.width, view?.width), {
		tall,
		spread: stretch ? placed[1] - placed[0] : undefined,
		holder: holder.getBoundingClientRect().height,
		column: field ? 0.5 : column
	});
	const offsets = stretch ? placed : [size.inset, box.height / 2, box.height - size.inset];
	control.setAttribute(DOWN, String(offsets[1]));
	const around = holder.getBoundingClientRect();
	const y = (offset: number) =>
		field ? box.top - around.top - holder.clientTop + holder.scrollTop + offset + 'px' : null;
	const left = field
		? box.left - around.left - holder.clientLeft + holder.scrollLeft + box.width / 2 + 'px'
		: column * 100 + '%';
	const css = stretch ? offsets.map((n) => n + 'px') : [size.inset + 'px', '50%', `calc(100% - ${size.inset}px)`];
	const tops = offsets.map((offset, i) => y(offset) ?? css[i]);
	// One box over the control holds the three. Marks put in the control one by one were drawn under the
	// sticky, opaque part of a day card by Safari 26.5, whatever their z-index, though nothing covers
	// the card there; in a box they are not (rented Mac, 25 Dec 2026). What covers the control covers it.
	const sheet = holder.ownerDocument.createElement('span');
	sheet.setAttribute(MARKER, '');
	sheet.setAttribute('aria-hidden', 'true');
	sheet.style.cssText =
		'display:block;position:absolute;top:0;right:0;bottom:0;left:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;opacity:1;filter:none' +
		(fresh ? ';will-change:transform;transform:translateZ(0)' : '');
	MARKERS.forEach((color, i) => {
		const mark = holder.ownerDocument.createElement('span');
		mark.setAttribute(MARKER, '');
		mark.style.cssText =
			'display:block;position:absolute;pointer-events:none;margin:0;padding:0;' +
			'border:0;opacity:1;filter:none;transform:translate(-50%,-50%);width:' +
			size.width +
			'px;left:' +
			left +
			// Well inside a tall card a hairline across it (the time now) takes too little to matter.
			';height:' +
			(size.usual ? (tall ? '12px' : 'min(6px,18%)') : size.height + 'px') +
			';top:' +
			tops[i] +
			';background:' +
			color;
		sheet.appendChild(mark);
	});
	const marks = [...sheet.children];
	if (line) {
		const edge = holder.ownerDocument.createElement('span');
		edge.setAttribute(MARKER, '');
		edge.style.cssText =
			'display:block;position:fixed;top:0;bottom:0;left:0;width:3px;pointer-events:none;margin:0;padding:0;border:0;opacity:1;filter:none;background:' + LINE;
		sheet.appendChild(edge);
	}
	holder.appendChild(sheet);
	await frames(2);
	const down = frameOffset(control).y;
	return marks.map((mark) => {
		const r = mark.getBoundingClientRect();
		return down + r.top + r.height / 2;
	});
}

/**
 * Lays a box of the suite's own over the whole layer the marked control is in (the open dialog, or the
 * window) for two frames, then takes it away, so that a browser that left the erased marks on the screen
 * paints that place anew (Firefox on Android 12 kept the top mark of the Esse3 dialog's button for 6 to
 * 10 s: CI runs 51976516744, 52122564327, 52150353281). Over the whole layer, not the control's box: in
 * device run 52401706416 a box over the button left the mark's strip as it was, and the stale part of the
 * screen need not lie where the page says the control is (Firefox's toolbar and keyboard move what it
 * draws). No element of the app's is touched: the box goes into the open dialog, or the body, fixed over
 * all of it (over the dialog's own box where a transform makes fixed relative to it). Its colour is next to
 * nothing, and it is no mark.
 */
export async function repaintOver(): Promise<void> {
	const control = marked();
	if (!control) return;
	const box = control.ownerDocument.createElement('span');
	box.setAttribute('aria-hidden', 'true');
	box.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;z-index:2147483647;pointer-events:none;background:rgba(127,127,127,0.004)';
	(control.closest('dialog[open]') ?? control.ownerDocument.body).appendChild(box);
	await frames(2);
	box.remove();
	await frames(2);
}

/** Removes every mark and gives back the style attribute `paint` changed. Safe to call twice. */
export function erase(): void {
	for (const doc of documents()) eraseIn(doc);
}

function eraseIn(doc: Document): void {
	for (const mark of doc.querySelectorAll('[' + MARKER + ']')) mark.remove();
	for (const holder of doc.querySelectorAll<HTMLElement>('[' + KEPT + ']')) {
		const style = holder.getAttribute(KEPT);
		if (style) holder.setAttribute('style', style);
		else holder.removeAttribute('style');
		holder.removeAttribute(KEPT);
	}
}
