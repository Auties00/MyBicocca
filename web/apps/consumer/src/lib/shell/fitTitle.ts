import type { Attachment } from 'svelte/attachments';

/** The title's size in rem (`--type-title-s`), and the most the bar's height holds of it, in px. */
const FULL = 1.0625;
const ONE_LINE = 40;
const TWO_LINES = 20;
/** The room kept over and under a title of more lines than the bar holds, together, in px. */
const AROUND = 8;
/** The bar as designed, in px (`--topbar-h` in tokens.css): the row of its buttons. */
export const BAR = 56;
/** Less room than this beside the buttons, in em, and a word that would break goes under them. */
const FEW_LETTERS = 4;

/** The title the bar has grown for, if any. */
let grownFor: HTMLElement | undefined;

/**
 * The size at which a title fills one line, from the width of its words and of its box at the full
 * size. The box is as wide as the words, up to the room there is: narrower, it shows the room, and
 * a pixel of it is kept spare.
 */
export function oneLineSize(full: number, words: number, room: number): number {
	return words > room + 0.05 ? (full * (room - 1)) / words : Infinity;
}

/** The size, in px, a title is drawn at: as large as asked where it fits, on one line or on two. */
export function titleSize(
	{ full, least }: { full: number; least: number },
	/** The size at which the title fills one line. */
	oneLine: number,
	/** Whether it holds on two lines at a size. */
	fitsTwo: (size: number) => boolean
): number {
	const single = Math.floor(Math.min(full, ONE_LINE, oneLine));
	for (let size = Math.floor(Math.min(full, TWO_LINES)); size > Math.max(single, least); size--)
		if (fitsTwo(size)) return size;
	return Math.max(single, least);
}

/**
 * CSS alone cannot size a text by whether it fits, so the bar's title is measured when it changes,
 * when its room does, when the text size does and when a style sheet comes (a user's text spacing).
 * Enlarged text (app.html marks it) is sized to one line or two. At the design's size a title that
 * fits its line is left as it is, and one that does not takes two lines at the same size, in the same
 * bar (`data-lines`): no title loses letters, at any size. A title too long for two lines even at the
 * smallest size takes the lines it needs, and the bar grows with it (`--topbar-h`, which whatever
 * stops under the bar follows). A phone's page zoomed to 200% leaves two letters beside the buttons:
 * there a title whose word would break has a line of its own under them (`data-title-below`), in a
 * bar taller by it. Measured in the attachment itself, so before the title is painted.
 * Only style sheets added to the document's head are heard of: one put elsewhere, or a change the
 * browser makes itself, is followed at the next change of the title or of its room.
 */
export const fitTitle: Attachment<HTMLElement> = (title) => {
	const root = document.documentElement;
	const bar = title.closest<HTMLElement>('header') ?? title;
	let barWidth = -1;
	let windowWidth = -1;
	const words = document.createRange();
	const drawn = () => parseFloat(getComputedStyle(title).fontSize);
	/** The width of the title's box, less its padding. */
	const inner = () => {
		const { paddingInlineStart, paddingInlineEnd } = getComputedStyle(title);
		const padding = parseFloat(paddingInlineStart) + parseFloat(paddingInlineEnd);
		return title.getBoundingClientRect().width - padding;
	};
	const shrinkBar = () => {
		if (grownFor !== title) return;
		root.style.removeProperty('--topbar-h');
		delete bar.dataset.titleBelow;
		grownFor = undefined;
	};
	const fit = () => {
		title.style.fontSize = title.style.whiteSpace = '';
		title.style.display = title.style.webkitLineClamp = '';
		delete title.dataset.lines;
		// Asked anew each time beside the buttons, whatever the answer was: it never swings back.
		delete bar.dataset.titleBelow;
		barWidth = bar.clientWidth;
		windowWidth = innerWidth;
		if (!title.clientWidth) return shrinkBar();
		// At the design's size, on its one line: what fits stays so, measured in fractions of a pixel
		// (whole ones let a title half a pixel too wide end in an ellipsis). Two lines at the same size
		// do not change the words' width, so the choice never swings back.
		if (!root.hasAttribute('data-large-text')) {
			words.selectNodeContents(title);
			if (words.getBoundingClientRect().width <= inner() + 0.05) return shrinkBar();
			title.dataset.lines = '2';
		}
		const least = drawn();
		// Only the smallest size may break inside a word: before it, one too long for its line runs over
		// it. Safari 15 and Chrome 91 are told to break by the other property (legacyStyles.ts).
		const breakWords = (may: boolean) =>
			(title.style.overflowWrap = title.style.wordBreak = may ? '' : 'normal');
		breakWords(false);
		words.selectNodeContents(title);
		const beside = inner();
		const below =
			beside < FEW_LETTERS * least && words.getBoundingClientRect().width > beside + 0.05;
		breakWords(true);
		if (below) bar.dataset.titleBelow = '';
		title.style.fontSize = `${FULL}rem`;
		title.style.whiteSpace = 'nowrap';
		const full = drawn();
		words.selectNodeContents(title);
		const room = inner();
		const oneLine = oneLineSize(full, words.getBoundingClientRect().width, room);
		title.style.whiteSpace = '';
		// In rem: a browser may enlarge the text over its computed size, whatever the unit.
		const set = (size: number) => (title.style.fontSize = `${(FULL * size) / full}rem`);
		breakWords(false);
		const size = titleSize({ full, least }, oneLine, (size) => {
			set(size);
			return (
				title.scrollHeight <= title.clientHeight + 1 &&
				words.getBoundingClientRect().width <= room + 0.05
			);
		});
		breakWords(true);
		set(size);
		// One line stays one, whatever a browser rounds: a break would cut both.
		if (size <= oneLine) title.style.whiteSpace = 'nowrap';
		const cut = size > oneLine && title.scrollHeight > title.clientHeight + 1;
		if (cut) {
			// No longer the box that clamps, too: WebKit keeps the lines it has cut there when only the
			// clamp goes (iOS 15.5 always, newer ones at times).
			title.style.display = 'block';
			title.style.webkitLineClamp = 'none';
		}
		if (cut || below) {
			const height = (below ? BAR : 0) + Math.ceil(title.scrollHeight) + AROUND;
			root.style.setProperty('--topbar-h', `${height}px`);
			grownFor = title;
		} else shrinkBar();
	};
	fit();
	// In the next frame: a bar growing while it is being told its size would be told late, which the
	// browser reports as an error.
	let frame = 0;
	const room = () => {
		// Nothing new: a measuring already asked for, by a style sheet, goes on.
		if (bar.clientWidth === barWidth && innerWidth === windowWidth) return;
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(fit);
	};
	const observer = new ResizeObserver(room);
	observer.observe(bar);
	// The smallest size goes by the window's width (TopBar.svelte), and a phone's page keeps its own
	// while the phone lies on its side (TurnPhone.svelte): back upright, only the window has changed.
	addEventListener('resize', room);
	// A style sheet added (a user's text spacing, a font of other widths) may lengthen the words.
	const sheets = new MutationObserver(() => {
		cancelAnimationFrame(frame);
		frame = requestAnimationFrame(fit);
	});
	sheets.observe(document.head, { childList: true });
	addEventListener('mybicocca:textsize', fit);
	document.fonts.addEventListener('loadingdone', fit);
	return () => {
		shrinkBar();
		cancelAnimationFrame(frame);
		observer.disconnect();
		removeEventListener('resize', room);
		sheets.disconnect();
		removeEventListener('mybicocca:textsize', fit);
		document.fonts.removeEventListener('loadingdone', fit);
	};
};
