// The page's text where a picture of it must show something: the suite's check that a page it pictures
// was drawn at all (suite/drawn.ts). A page whose document is all there but whose browser drew none of
// it gives the right answers to every question asked of the document, and a blank picture: Safari 27.2
// on GitHub's macOS 26 runner, 182 pictures with 91 "picture" and 91 "paint" scenarios green (first
// wave, 26 December 2026).
import type { Viewport } from './contract.ts';
import { describe, styleOf, viewport } from './dom.ts';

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
		if ((r.width <= 1 || r.height <= 1) && style.overflow !== 'visible') return true;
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
export function textBoxes(limit = 24): { boxes: TextBox[]; viewport: Viewport; below: number; covered: Covered[]; fonts: Fonts } {
	const view = viewport();
	const { offsetLeft, offsetTop, width, height } = view.visual;
	const scrollable = (document.scrollingElement ?? document.documentElement).scrollHeight - scrollY;
	const boxes: (TextBox & { area: number })[] = [];
	let below = 0;
	const covered: Covered[] = [];
	const walker = document.createTreeWalker(document.body ?? document.documentElement, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	const judged = new Map<Element, boolean>();
	const own = ownParts();
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		const text = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim();
		const owner = node.parentElement;
		if (text.length < 2 || !owner || owner.closest('script,style,noscript,template,title')) continue;
		if (!judged.has(owner)) judged.set(owner, seen(owner));
		if (!judged.get(owner)) continue;
		const main = own.some((part) => part.contains(owner));
		range.selectNodeContents(node);
		for (const r of range.getClientRects()) {
			if (r.width < 6 || r.height < 6) continue;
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
	return { boxes: boxes.slice(0, limit).map(({ area: _, ...box }) => box), viewport: view, below, covered, fonts };
}
