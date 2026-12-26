// WCAG 2.2, 1.4.12 Text Spacing: with line height 1.5 times the font size, space after paragraphs 2
// times, letter spacing 0.12 times and word spacing 0.16 times, set by a user's style, no content or
// function may be lost (https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html). Here the style
// is put on every element of every document and open shadow root, over the page's own, and taken away.
import { describe, documents, frames, ownText, scrollWindow, shown, styleOf, topLayer } from './dom.ts';

/** The four values of 1.4.12, in times the font size. */
export const SPACING = { lineHeight: 1.5, paragraph: 2, letter: 0.12, word: 0.16 } as const;

/** The user's style: the values on every element, paragraphs spaced after, over whatever the page sets. */
export const SPACING_CSS =
	`*, *::before, *::after { line-height: ${SPACING.lineHeight} !important; ` +
	`letter-spacing: ${SPACING.letter}em !important; word-spacing: ${SPACING.word}em !important; } ` +
	`p { margin-bottom: ${SPACING.paragraph}em !important; }`;

/** The attribute on the style elements `textSpacing` puts in, to find them again. */
const MARK = 'data-ci-spacing';

/** Every document of the page (same-origin frames) and every open shadow root inside them. */
function roots(): (Document | ShadowRoot)[] {
	const all: (Document | ShadowRoot)[] = [];
	for (const doc of documents()) {
		const queue: (Document | ShadowRoot)[] = [doc];
		for (let root = queue.shift(); root; root = queue.shift()) {
			all.push(root);
			for (const e of root.querySelectorAll('*')) if (e.shadowRoot) queue.push(e.shadowRoot);
		}
	}
	return all;
}

/** An element's computed values that 1.4.12 is about, as the browser gives them. */
export interface Spaced {
	tag: string;
	fontSize: string;
	lineHeight: string;
	letterSpacing: string;
	wordSpacing: string;
	marginBottom: string;
}

/**
 * Which of the four values an element does not have, as `name px, not px`; nothing when it has them
 * all. Half a pixel, or 2 %, is rounding. `normal` is a value the style did not set.
 */
export function offSpacing(s: Spaced): string | undefined {
	const size = parseFloat(s.fontSize);
	if (!(size > 0)) return undefined;
	const wanted: [string, string, number][] = [
		['line height', s.lineHeight, SPACING.lineHeight],
		['letter spacing', s.letterSpacing, SPACING.letter],
		['word spacing', s.wordSpacing, SPACING.word]
	];
	if (s.tag === 'p') wanted.push(['space after the paragraph', s.marginBottom, SPACING.paragraph]);
	const off = wanted
		.filter(([, value, times]) => {
			const px = parseFloat(value);
			return !(Math.abs(px - size * times) <= Math.max(0.5, size * times * 0.02));
		})
		.map(([name, value, times]) => `${name} ${value}, not ${Math.round(size * times * 100) / 100}px`);
	return off.length ? off.join(', ') : undefined;
}

/** The attribute on texts already cut before the style went in: cut by design, whatever the spacing. */
const CUT = 'data-ci-cut';

/** Whether an element cuts its text on purpose (a line clamp or an ellipsis), and does now. */
function cutShort(e: Element): boolean {
	const s = styleOf(e);
	const clamps = (!!s.webkitLineClamp && s.webkitLineClamp !== 'none') || s.textOverflow === 'ellipsis';
	if (!clamps || !(e.textContent ?? '').trim()) return false;
	return e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1;
}

/** An element's text as a person reads it: its words, one space apart. */
const words = (e: Element) => (e.textContent ?? '').replace(/\s+/g, ' ').trim();

/**
 * What opens the thing a cut text names, where its whole text stands (a calendar's event, a course's
 * card): a link, or a button that is not a switch, a checkbox, a radio, a tab or a form's submit.
 * Nothing for text in a label (the row of a switch), in a field or a notice: what it says stands
 * nowhere else. A selected row of a list beside its detail is pressed (`aria-pressed`) and still
 * opens it: that stays an opener. A limit: markup cannot tell a button that opens a thing (a
 * calendar's event card) from one that only acts (Prenota), so an action button's cut label is only
 * noted too, and the noted buttons that are no links want a person's look.
 */
function opener(e: Element): Element | null {
	// A clamped heading that holds its link (a course card's title) is opened by that link.
	const inner = e.querySelector('a[href]');
	if (inner && words(inner) === words(e)) return inner;
	const at = e.closest('a[href], button, [role="button"], [role="link"]');
	if (!at || at.closest('label')) return null;
	if (at.matches('[role="switch"], [role="checkbox"], [role="radio"], [aria-checked], [role="tab"], [type="submit"]')) return null;
	return at;
}

/** Whether an element, or a box that holds it, cuts its text: a span inside a clamped title is cut too. */
function cutInside(e: Element) {
	for (let at: Element | null = e; at; at = at.parentElement) if (cutShort(at)) return true;
	return false;
}

/** Whether an element is one a person can read now: in the open dialog, if the page has one. */
function inReach(e: Element) {
	const layer = e.ownerDocument === document ? topLayer()?.element : undefined;
	return !layer || layer.contains(e);
}

/**
 * Where the whole of a cut text stands on the page besides (a heading under a top bar that keeps its
 * title to one line): another element with the same words, shown (not hidden, not only for screen
 * readers, not inert, not behind the open dialog) and not cut, itself or by a box that holds it,
 * neither inside the cut one nor holding it. Two copies cut alike excuse neither. Null where there
 * is none.
 */
function wholeElsewhere(cut: Element, root: Document | ShadowRoot): Element | null {
	const text = words(cut);
	for (const e of root.querySelectorAll('*'))
		if (e !== cut && !e.contains(cut) && !cut.contains(e) && words(e) === text && shown(e) && inReach(e) && !cutInside(e)) return e;
	return null;
}

/** At most `most` of a list, and how many more there are. */
const some = (all: string[], most = 12) => (all.length > most ? [...all.slice(0, most), `and ${all.length - most} more`] : all);

/**
 * Puts the user's style in every document and open shadow root (`on`), once each, or takes every copy
 * away. Put in, it says how many roots carry it and the first texts shown without the four values (an
 * inline style of the page's own marked important wins over it): null when every text has them. Asked
 * again it reaches what came since (a dialog's shadow root); taken away twice, nothing happens.
 *
 * It also says what is cut with it (clamped, or ending in an ellipsis), in the roots it reached this
 * time. `lost`: text in no opener (a switch's row, a field, a notice) whose words stand whole nowhere
 * else on the page, cut with the style or already before it: what it says is lost at any spacing, and
 * 1.4.12 says no content may be. `noted`: text in a link or button that opens the thing itself, where
 * the whole text stands, cut only with the style. An opener's text cut before the style is the
 * design's, and neither.
 *
 * Limits: a field's value and its placeholder have no text of their own here, so a cut one is not
 * seen; with a popover or dialog open, only that layer is looked at.
 */
export async function textSpacing(on: boolean): Promise<{ roots: number; off: string | null; lost: string[]; noted: string[] }> {
	const all = roots();
	if (!on) {
		for (const root of all) {
			for (const style of root.querySelectorAll(`style[${MARK}]`)) style.remove();
			for (const e of root.querySelectorAll(`[${CUT}]`)) e.removeAttribute(CUT);
		}
		return { roots: 0, off: null, lost: [], noted: [] };
	}
	const fresh: (Document | ShadowRoot)[] = [];
	for (const root of all) {
		// A frame's document is of its own realm's Document: told apart by its node type.
		const doc = root.nodeType === Node.DOCUMENT_NODE ? (root as Document) : null;
		const holder = doc ? (doc.head ?? doc.documentElement) : (root as ShadowRoot);
		if ([...holder.children].some((e) => e.matches(`style[${MARK}]`))) continue;
		for (const e of root.querySelectorAll('*')) if (cutShort(e)) e.setAttribute(CUT, '');
		const style = (doc ?? (root as ShadowRoot).ownerDocument).createElement('style');
		style.setAttribute(MARK, '');
		style.textContent = SPACING_CSS;
		holder.appendChild(style);
		fresh.push(root);
	}
	// What the page does on a style sheet coming (a title fitted again) is done in a frame or two:
	// a person reads the page after that.
	await frames(2);
	const off: string[] = [];
	for (const root of all)
		for (const e of root.querySelectorAll('*')) {
			if (off.length >= 3) break;
			if (!ownText(e) || e.closest('svg') || !shown(e)) continue;
			const s = styleOf(e);
			const wrong = offSpacing({
				tag: e.tagName.toLowerCase(),
				fontSize: s.fontSize,
				lineHeight: s.lineHeight,
				letterSpacing: s.letterSpacing,
				wordSpacing: s.wordSpacing,
				marginBottom: s.marginBottom
			});
			if (wrong) off.push(`${describe(e)}: ${wrong}`);
		}
	const lost: string[] = [];
	const noted: string[] = [];
	for (const root of fresh)
		for (const e of root.querySelectorAll('*')) {
			if (e.closest('svg') || !shown(e) || !inReach(e) || !cutShort(e)) continue;
			const at = opener(e);
			if (at) {
				if (!e.hasAttribute(CUT)) noted.push(`${describe(e)} in ${describe(at)}`);
			} else if (!wholeElsewhere(e, root)) lost.push(describe(e) + (e.hasAttribute(CUT) ? ' (cut already without the spacing)' : ''));
		}
	return { roots: all.length, off: off.length ? off.join('; ') : null, lost: some(lost), noted: some(noted) };
}

/**
 * Scrolls the window to its `part`-th screenful from the top (a tenth of each overlapping the last), for
 * pictures of the whole page: false, and nothing scrolled, when the page ends before it.
 */
export function screenful(part: number): boolean {
	const top = Math.round(part * innerHeight * 0.9);
	if (part > 0 && top >= document.documentElement.scrollHeight - innerHeight + innerHeight * 0.9) return false;
	scrollWindow({ top });
	return true;
}
