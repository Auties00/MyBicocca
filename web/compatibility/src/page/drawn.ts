// The page's text where a picture of it must show something: the suite's check that a page it pictures
// was drawn at all (suite/drawn.ts). A page whose document is all there but whose browser drew none of
// it gives the right answers to every question asked of the document, and a blank picture: Safari 27.2
// on GitHub's macOS 26 runner, 182 pictures with 91 "picture" and 91 "paint" scenarios green (first
// wave, 26 December 2026).
import { MARKERS, PLACE_MARK, type Viewport } from './contract.ts';
import { describe, frames, styleOf, viewport } from './dom.ts';
import { MARKER } from './marks.ts';

/** A line of text the page shows, in CSS pixels of the layout viewport, with its first characters. */
export interface TextBox {
	text: string;
	left: number;
	top: number;
	width: number;
	height: number;
	/** In the page's own part (`main`, or the Profile's pane over it: `ownParts`), not in the bars and menus round it. */
	main?: boolean;
}

/** The page's fonts as it is pictured: whether they are all loaded, and how many faces failed. */
export interface Fonts {
	status: string;
	failed: number;
}

/** A line of `main` in view that something covers: the line, what covers it, and how high that is (CSS px). */
export interface Covered {
	text: string;
	by: string;
	high: number;
}

/** Whether nothing between the element and the root makes it invisible: hidden, faded out or see-through text. */
function seen(e: Element): boolean {
	const own = styleOf(e);
	if (own.visibility !== 'visible') return false;
	// Text in a colour with no opacity is not drawn (a field's text a picture stands in for).
	if (/^rgba\([^)]*,\s*0\)$|\/\s*0\)$|^transparent$/.test(own.color)) return false;
	for (let at: Element | null = e; at; at = at.parentElement) if (parseFloat(styleOf(at).opacity) < 0.1) return false;
	return true;
}

const CLEAR = /^rgba\([^)]*,\s*0\)$|\/\s*0\)$|^transparent$/;
/** Elements that show something of their own whatever their style: a picture, a frame, a field's value. */
const SHOWS = 'img,svg,canvas,video,iframe,object,embed,input,textarea,select,picture';

/**
 * Whether an element laid over a line can let it show through: only one that paints nothing of its own,
 * a see-through link or label stretched over a card or a row. In doubt it covers: a colour of its own,
 * a background picture, a blur behind it, text of its own, a ::before or ::after that paints, or what
 * shows a picture or a value. Faded to nothing, it paints nothing.
 */
function seeThrough(e: Element): boolean {
	const style = styleOf(e);
	if (parseFloat(style.opacity) === 0) return true;
	if (e.matches(SHOWS)) return false;
	if (!CLEAR.test(style.backgroundColor) || style.backgroundImage !== 'none') return false;
	const blur = style.getPropertyValue('backdrop-filter') || style.getPropertyValue('-webkit-backdrop-filter');
	if (blur && blur !== 'none') return false;
	if ([...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.nodeValue ?? '').trim())) return false;
	for (const pseudo of ['::before', '::after']) {
		const p = styleOf(e, pseudo);
		if (p.content === 'none' || p.content === 'normal' || p.display === 'none') continue;
		if (!CLEAR.test(p.backgroundColor) || p.backgroundImage !== 'none' || (p.content !== '""' && p.content !== "''")) return false;
		if (parseFloat(p.borderTopWidth) || parseFloat(p.borderBottomWidth) || p.boxShadow !== 'none') return false;
	}
	return true;
}

/**
 * What shows at the point instead of the line's own element: null when it shows (met first, or under
 * see-through ones only), undefined when the point never meets it (it takes no pointer: not counted).
 */
function coveredBy(owner: Element, x: number, y: number): Element | null | undefined {
	let cover: Element | null = null;
	for (const hit of document.elementsFromPoint(x, y)) {
		if (owner === hit || owner.contains(hit) || hit.contains(owner)) return cover;
		// The highest of what lies over it: a sheet, not the words on it.
		if (!seeThrough(hit) && (!cover || hit.getBoundingClientRect().height > cover.getBoundingClientRect().height)) cover = hit;
	}
	return cover ?? undefined;
}

/** Text clipped to nothing on purpose (a visually hidden heading): full lines in a box of a pixel. */
function visuallyHidden(e: Element): boolean {
	for (let at: Element | null = e; at && at !== document.body; at = at.parentElement) {
		const r = at.getBoundingClientRect();
		const style = styleOf(at);
		// Both ways: a box fallen to nothing one way (its height lost) hides its text by a fault, not on purpose.
		if (style.display !== 'contents' && r.width <= 1 && r.height <= 1 && style.overflow !== 'visible') return true;
		if (style.clip !== 'auto' && style.position === 'absolute') return true;
		if (/inset\(\s*50%|inset\(\s*100%/.test(style.clipPath)) return true;
	}
	return false;
}

/**
 * The page's own part: `main`, and the Profile's pane open over it, which is then what a person sees of the
 * page. Beside the rail (a window from 600 to 1023 px wide) the Profile's address opens its pane over the
 * calendar, by design (routes/(app)/+layout.svelte), and main stands under the pane's backdrop: Safari's
 * five pictures of the Profile at 820x900 were red with the pane drawn whole (CI run 52150353281). Only that
 * pane (as in words.ts): any other dialog over a page, an error's say, must not stand in for the page.
 */
function ownParts(): Element[] {
	const pane = document.querySelector('dialog[open] .profile')?.closest('dialog');
	return [...document.querySelectorAll('main'), ...(pane ? [pane] : [])];
}

/**
 * The lines of text drawn in the visual viewport, those of `main` first and the largest first, at most
 * `limit`: one per line a text node takes, at least 6 CSS pixels each way and wholly in view, and what
 * is met at its middle is its own element, or shows through see-through ones (not covered by a sheet, a
 * dialog or a bar of the page). Their boxes are where a picture of the viewport must have something
 * drawn, with the viewport to place them in it. `below`: how many lines of `main`, shown and of full
 * size, lie wholly below the view within what the page can be scrolled to (a low window, large text);
 * `covered`: the lines of `main` in view that something covers (the tab bar over a row, a sheet);
 * `fonts`: document.fonts' status and its failed faces, for a picture with no text at all.
 */
/** Lines left out as the browser shows none of them: in a closed details, in a part closed until found, or wholly outside what clips them. */
export interface LeftOut {
	closed: number;
	untilFound: number;
	clipped: number;
}

/**
 * Whether the browser shows nothing of what is in `e`: it is in a closed details, not in its summary. Safari gives
 * such text its rects all the same, below the summary, and paints none of it (the forum's description and the
 * licences, iOS 18.6 and 27.2, CI run 52685429484).
 */
function inClosedDetails(e: Element): boolean {
	for (let at: Element | null = e; at; at = at.parentElement) {
		const details = at.parentElement;
		if (details?.tagName === 'DETAILS' && !(details as HTMLDetailsElement).open && at.tagName !== 'SUMMARY') return true;
	}
	return false;
}

/**
 * Whether `e` is in a part the app keeps closed and findable (hidden="until-found"): the browser lays its words out,
 * all from one place under what is open, and paints none of them (content-visibility: hidden). Three headings of a
 * course's sections that were not chosen stood so among the eight lines looked at (Chrome, Edge and Firefox, CI run
 * 52815158968). Only a part closed on purpose: its button does not say it is open (aria-expanded), and it has such a
 * button or something beside it that shows. One that ought to be open and is not, a list whose open part is
 * missing or empty, or words the browser skips for any other reason are lines a picture must show, and are found blank.
 */
function inClosedPart(e: Element): boolean {
	const until = (at: Element) => at.getAttribute('hidden')?.toLowerCase() === 'until-found';
	// An item with nothing in it has a rect all the same, of no height.
	const shows = (at: Element) => !until(at) && [...at.getClientRects()].some((r) => r.width > 1 && r.height > 1);
	for (let at: Element | null = e; at; at = at.parentElement) {
		if (!until(at)) continue;
		const style = styleOf(at);
		// Without a box of its own nothing of it is skipped.
		if (style.getPropertyValue('content-visibility') !== 'hidden' || /^(inline|contents)$/.test(style.display)) continue;
		const buttons = at.id ? [...document.querySelectorAll(`[aria-expanded][aria-controls~="${CSS.escape(at.id)}"]`)] : [];
		if (buttons.some((b) => b.getAttribute('aria-expanded') === 'true')) continue;
		if (buttons.length || [...(at.parentElement?.children ?? [])].some(shows)) return true;
	}
	return false;
}

/** The top, right, bottom and left of a clip-path that is an inset in pixels, as browsers compute one; else null. */
function insetOf(clipPath: string): [number, number, number, number] | null {
	const sides = /^inset\(([^()]*)\)$/.exec(clipPath)?.[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
	if (!sides?.every((side) => /^-?[\d.]+(e-?\d+)?px$/.test(side))) return null;
	const [up, end = up, down = up, start = end] = sides.map(parseFloat);
	return [up, end, down, start];
}

/**
 * The part of a line's box its element and the boxes round it show: each that clips what overflows it (overflow
 * not visible) cuts the box to its own. A line cut to an ellipsis, or clamped to two lines, shows that much of it
 * and no more (the forum's previews and the week's cards, iOS 18.6 and 27.2, CI run 52685429484). A clip-path
 * cut to an inset does the same: the month's folded agenda ends so above a line the tab bar would cut (Android
 * 17, CI run 52878852159). Null where none of it shows.
 */
function shownPart(owner: Element, r: DOMRect): { left: number; top: number; right: number; bottom: number } | null {
	let { left, top, right, bottom } = r;
	for (let at: Element | null = owner; at && at !== document.documentElement; at = at.parentElement) {
		const style = styleOf(at);
		// An element without a box of its own has no clip-path either.
		const inset = style.display === 'contents' ? null : insetOf(style.clipPath);
		if (!inset && style.overflowX === 'visible' && style.overflowY === 'visible') continue;
		const box = at.getBoundingClientRect();
		if (inset) {
			const [up, end, down, start] = inset;
			[left, right] = [Math.max(left, box.left + start), Math.min(right, box.right - end)];
			[top, bottom] = [Math.max(top, box.top + up), Math.min(bottom, box.bottom - down)];
			if (right <= left || bottom <= top) return null;
		}
		// No box of its own, or one fallen to nothing one way: a fault, its text still counts.
		if (style.display === 'contents' || box.width <= 1 !== box.height <= 1) continue;
		if (style.overflowX !== 'visible') [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
		if (style.overflowY !== 'visible') [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
		if (right <= left || bottom <= top) return null;
	}
	return { left, top, right, bottom };
}

/** Whether the browser meets the line's own element at its middle, though boxes round it would clip it there. */
function shownAt(owner: Element, r: DOMRect): boolean {
	const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
	const part = shownPart(owner, r);
	if (part && x > part.left && x < part.right && y > part.top && y < part.bottom) return false;
	return document.elementsFromPoint(x, y).some((hit) => owner.contains(hit));
}

export function textBoxes(limit = 24): { boxes: TextBox[]; viewport: Viewport; below: number; covered: Covered[]; fonts: Fonts; leftOut: LeftOut } {
	const view = viewport();
	const { offsetLeft, offsetTop, width, height } = view.visual;
	const scrollable = (document.scrollingElement ?? document.documentElement).scrollHeight - scrollY;
	const boxes: (TextBox & { area: number })[] = [];
	let below = 0;
	const covered: Covered[] = [];
	const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	const judged = new Map<Element, boolean>();
	const closed = new Map<Element, 'closed' | 'untilFound' | undefined>();
	const leftOut: LeftOut = { closed: 0, untilFound: 0, clipped: 0 };
	const own = ownParts();
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim();
		const owner = node.parentElement;
		if (text.length < 2 || !owner || owner.closest('script,style,noscript,template,title')) continue;
		// A line the app hides on purpose, for screen readers only (a phone's page heading, PageHeader's `.bare`:
		// 1 px, clip-path inset(50%)), is no line a picture must show; one hidden any other way still counts.
		if (!judged.has(owner)) judged.set(owner, seen(owner) && !visuallyHidden(owner));
		if (!judged.get(owner)) continue;
		const main = own.some((part) => part.contains(owner));
		range.selectNodeContents(node);
		if (!closed.has(owner)) closed.set(owner, inClosedDetails(owner) ? 'closed' : inClosedPart(owner) ? 'untilFound' : undefined);
		const why = closed.get(owner);
		for (const line of range.getClientRects()) {
			if (line.width < 6 || line.height < 6) continue;
			// Counted where the line lies in view: a page's closed details below it are no news.
			const inView = line.right > offsetLeft && line.left < offsetLeft + width && line.bottom > offsetTop && line.top < offsetTop + height;
			if (why) {
				if (inView) leftOut[why]++;
				continue;
			}
			// What of the line its boxes show; at least 6 px each way, as for a whole line.
			// A box that clips does not cut what is laid out by a box beyond it (a fixed bar, a dialog in the top
			// layer): what the browser itself meets at the line's middle is shown, whole.
			const part = shownAt(owner, line) ? line : shownPart(owner, line);
			if (!part || part.right - part.left < 6 || part.bottom - part.top < 6) {
				if (inView) leftOut.clipped++;
				continue;
			}
			const r = { left: part.left, top: part.top, right: part.right, bottom: part.bottom, width: part.right - part.left, height: part.bottom - part.top };
			if (r.left < offsetLeft || r.right > offsetLeft + width) continue;
			if (r.top >= offsetTop + height) {
				if (main && r.bottom <= scrollable && !visuallyHidden(owner)) below++;
				continue;
			}
			if (r.top < offsetTop || r.bottom > offsetTop + height) continue;
			const cover = coveredBy(owner, r.left + r.width / 2, r.top + r.height / 2);
			if (cover !== null) {
				if (cover && main && !visuallyHidden(owner)) covered.push({ text: text.slice(0, 30), by: describe(cover), high: cover.getBoundingClientRect().height });
				continue;
			}
			boxes.push({ text: text.slice(0, 30), left: r.left, top: r.top, width: r.width, height: r.height, main, area: r.width * r.height });
		}
	}
	// The page's own part first: the menus round it are drawn on a page that shows nothing.
	boxes.sort((a, b) => Number(b.main) - Number(a.main) || b.area - a.area);
	let failed = 0;
	document.fonts?.forEach((face) => void (face.status === 'error' && failed++));
	const fonts = { status: document.fonts?.status ?? 'unknown', failed };
	return { boxes: boxes.slice(0, limit).map(({ area: _, ...box }) => box), viewport: view, below, covered, fonts, leftOut };
}

/** Whether the browser has popovers of its own, which a polyfill's showPopover does not make so. */
function nativePopovers(): boolean {
	try {
		return CSS.supports('selector(:popover-open)');
	} catch {
		return false;
	}
}

/** A dialog open as modal, in the top layer; one shown without showModal is part of the page. */
function modal(d: Element): boolean {
	try {
		return d.matches(':modal');
	} catch {
		return true;
	}
}

/**
 * Three marks in MARKERS' colours down the visual viewport's left side, at a quarter, half and three
 * quarters of its height, over everything the page shows (the top layer where the browser has one, so
 * over a modal dialog too): where a picture of the screen shows them, there the page is (suite/drawn.ts,
 * iOS). Safari 26 runs the page under its bars, which neither its bars nor its web view say (wave 4, run
 * 52150353281: every line looked at 53 to 55 pt above its text). Their middles in CSS px of the visual
 * viewport, in MARKERS' order. `erase` (marks.ts) takes them away.
 */
export async function placeMarks(): Promise<{ x: number; y: number }[]> {
	const view = window.visualViewport;
	const [left, top, width, height] = view ? [view.offsetLeft, view.offsetTop, view.width, view.height] : [0, 0, innerWidth, innerHeight];
	const size = Math.min(PLACE_MARK, width / 8, height / 8);
	// Popovers of the browser's own only: the app's polyfill (Safari before 17) gives showPopover too, but its
	// popovers stand in the page, under a modal dialog (iOS 15.5, the paint trial: a folder's sheet open).
	const layer = typeof HTMLElement.prototype.showPopover === 'function' && nativePopovers();
	// Without popovers (Safari before 17) an open modal dialog is the top layer: the marks go in the last one,
	// within its box. A sheet over the lower part of the window clips what lies outside it, and one moved into
	// place by a transform holds what is fixed in it: the marks are put where its box is, then moved by what
	// it shifted them.
	const dialogs = layer ? [] : [...document.querySelectorAll('dialog[open]')].filter(modal);
	const holder = dialogs[dialogs.length - 1] ?? document.body;
	const box = holder === document.body ? undefined : holder.getBoundingClientRect();
	const shown = box && {
		left: Math.max(left, box.left),
		top: Math.max(top, box.top),
		bottom: Math.min(top + height, box.bottom)
	};
	const inside = shown && shown.bottom - shown.top >= 4 * size ? shown : undefined;
	const marks = MARKERS.map((colour, i) => {
		const mark = document.createElement('div');
		mark.setAttribute(MARKER, '');
		mark.setAttribute('aria-hidden', 'true');
		if (layer) mark.setAttribute('popover', 'manual');
		mark.style.cssText =
			'position:fixed;inset:auto;display:block;box-sizing:border-box;margin:0;padding:0;border:0;outline:0;' +
			'overflow:hidden;opacity:1;filter:none;transform:none;pointer-events:none;z-index:2147483647;' +
			`width:${size}px;height:${size}px;background:${colour}`;
		const x = (inside?.left ?? left) + size;
		const y = inside ? inside.top + ((inside.bottom - inside.top) * (i + 1)) / 4 - size / 2 : top + (height * (i + 1)) / 4 - size / 2;
		mark.style.left = `${x}px`;
		mark.style.top = `${y}px`;
		holder.appendChild(mark);
		if (layer) mark.showPopover();
		// What holds it may place what is fixed by its own box: moved back by the difference.
		const got = mark.getBoundingClientRect();
		if (Math.abs(got.left - x) > 0.5 || Math.abs(got.top - y) > 0.5) {
			mark.style.left = `${2 * x - got.left}px`;
			mark.style.top = `${2 * y - got.top}px`;
		}
		return mark;
	});
	await frames(2);
	return marks.map((mark) => {
		const r = mark.getBoundingClientRect();
		return { x: r.left + r.width / 2 - left, y: r.top + r.height / 2 - top };
	});
}
