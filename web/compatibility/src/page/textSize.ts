// How large the page's text and icons are drawn.
import { describe } from './dom.ts';

/**
 * The size the page's text is drawn at on the screen: the median height of the first line of each
 * text in `main` (a text node with letters, in an element at least 4 px each way, not hidden), in
 * the screen's pixels (devicePixelRatio and the visual viewport's scale). What is drawn, not what is
 * styled: Firefox on Android follows the system's text size by scaling the page (its devicePixelRatio
 * grows and CSS sizes stay; a layout that would be narrower than 320 CSS px is zoomed out to fit),
 * which no computed font size shows. Visually hidden headings (1 px boxes kept for screen readers) are left out, and no single
 * text decides. Null when `main` shows no text.
 */
export function textSize(): number | null {
	const heights = mainTexts()
		.map(({ lines }) => lines[0].height)
		.sort((x, y) => x - y);
	return heights.length ? heights[Math.floor(heights.length / 2)] * onScreen() : null;
}

/**
 * How wide each text of `main` that takes one line is drawn, in the screen's pixels, by its words (a
 * text shown twice, once). Widths grow as the letters do; a line's height is rounded twice, above and
 * under the baseline (26 px text to 32 px: 30 px high to 38, 1.27 times for 1.23).
 */
export function lineWidths(): Record<string, number> {
	const widths: Record<string, number> = {};
	for (const { words, lines } of mainTexts()) if (lines.length === 1) widths[words] ??= lines[0].width * onScreen();
	return widths;
}

/** How large the page sets 1rem, in CSS px. */
export const rootSize = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

const onScreen = () => devicePixelRatio * (visualViewport?.scale ?? 1);

/** The first text of each element in `main` that shows, with the lines it takes. */
function mainTexts() {
	const root = document.querySelector('main') ?? document.body;
	const texts: { words: string; lines: DOMRect[] }[] = [];
	const range = document.createRange();
	for (const e of root.querySelectorAll<HTMLElement>('*')) {
		const text = [...e.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && /\p{L}/u.test(n.textContent ?? ''));
		if (!text) continue;
		const r = e.getBoundingClientRect();
		if (r.width < 4 || r.height < 4) continue;
		const style = getComputedStyle(e);
		if (style.visibility !== 'visible' || style.display === 'none' || Number(style.opacity) === 0) continue;
		range.selectNodeContents(text);
		const lines = [...range.getClientRects()];
		if (lines.length && lines[0].height >= 4) texts.push({ words: (text.textContent ?? '').trim(), lines });
	}
	return texts;
}

/**
 * The texts set smaller than `least` px, each with its size. What a picture shows is no text to read
 * (the app in miniature, in the themes' preview), nor is what the map or a PDF draws.
 */
export function smallTexts(least: number): string[] {
	const found = new Set<string>();
	for (const e of document.body.querySelectorAll<HTMLElement>('*')) {
		if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim())) continue;
		if (e.closest('script, style, noscript, .preview[data-palette], .maplibregl-map, .textLayer')) continue;
		const r = e.getBoundingClientRect();
		const style = getComputedStyle(e);
		if (r.width <= 1 || r.height <= 1 || style.visibility !== 'visible') continue;
		const size = parseFloat(style.fontSize);
		if (size < least - 0.01) found.add(`${size.toFixed(1)}px ${describe(e)}`);
	}
	return [...found];
}

/**
 * How wide the first shown of `css` is, in CSS pixels and in the screen's, and how many times larger
 * than designed the text is, as the app measured it; with the size class of the chip it is in
 * (IconChip's sm, md or lg), if any. Null where none shows.
 */
export function iconSize(css: string): { width: number; drawn: number; text: number; chip: string | null } | null {
	for (const e of document.querySelectorAll(css)) {
		const { width } = e.getBoundingClientRect();
		if (width)
			return {
				width,
				drawn: width * devicePixelRatio * (visualViewport?.scale ?? 1),
				text: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--text-scale')) || 1,
				chip: ['sm', 'md', 'lg'].find((size) => e.closest('.chip')?.classList.contains(size)) ?? null
			};
	}
	return null;
}
