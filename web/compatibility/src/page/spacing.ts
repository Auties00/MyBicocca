// WCAG 2.2, 1.4.12 Text Spacing: with line height 1.5 times the font size, space after paragraphs 2
// times, letter spacing 0.12 times and word spacing 0.16 times, set by a user's style, no content or
// function may be lost (https://www.w3.org/WAI/WCAG22/Understanding/text-spacing.html). Here the style
// is put on every element of every document and open shadow root, over the page's own, and taken away.
import { describe, documents, ownText, scrollWindow, shown, styleOf } from './dom.ts';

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

/**
 * Puts the user's style in every document and open shadow root (`on`), once each, or takes every copy
 * away. Put in, it says how many roots carry it and the first texts shown without the four values (an
 * inline style of the page's own marked important wins over it): null when every text has them. Asked
 * again it reaches what came since (a dialog's shadow root); taken away twice, nothing happens.
 */
export function textSpacing(on: boolean): { roots: number; off: string | null } {
	const all = roots();
	if (!on) {
		for (const root of all) for (const style of root.querySelectorAll(`style[${MARK}]`)) style.remove();
		return { roots: 0, off: null };
	}
	for (const root of all) {
		// A frame's document is of its own realm's Document: told apart by its node type.
		const doc = root.nodeType === Node.DOCUMENT_NODE ? (root as Document) : null;
		const holder = doc ? (doc.head ?? doc.documentElement) : (root as ShadowRoot);
		if ([...holder.children].some((e) => e.matches(`style[${MARK}]`))) continue;
		const style = (doc ?? (root as ShadowRoot).ownerDocument).createElement('style');
		style.setAttribute(MARK, '');
		style.textContent = SPACING_CSS;
		holder.appendChild(style);
	}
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
	return { roots: all.length, off: off.length ? off.join('; ') : null };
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
