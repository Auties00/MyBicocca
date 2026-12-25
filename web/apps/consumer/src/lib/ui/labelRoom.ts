/** Where a line of text stands in the window, in px. */
export interface TextPlace {
	end: number;
	top: number;
	bottom: number;
}

/** Where a floating button showing its icon alone starts and tops, in the window, in px. */
export interface IconPlace {
	start: number;
	top: number;
}

/** What stays free between them. */
const GAP = 8;

const px = (value: string) => parseFloat(value) || 0;

/** That place, whatever it shows now: a square at its corner at the end, from which it is also scaled. */
export function iconPlace(button: HTMLElement): IconPlace | undefined {
	if (getComputedStyle(button).position !== 'fixed') return undefined;
	const { right, bottom } = button.getBoundingClientRect();
	return { start: right - button.offsetHeight, top: bottom - button.offsetHeight };
}

/** Whether the icon stands elsewhere, not only a part of a pixel off as its button folds. */
export function moved(from: IconPlace | undefined, to: IconPlace | undefined): boolean {
	if (!from || !to) return from !== to;
	return Math.abs(from.start - to.start) > 0.1 || Math.abs(from.top - to.top) > 0.1;
}

/**
 * How wide a floating button (Fab.svelte) is with its label in sight. The label is measured as written,
 * not as shown: the answer is the same while it is folded away.
 */
function labelledWidth(button: HTMLElement, style: CSSStyleDeclaration): number | undefined {
	const icon = button.querySelector('svg');
	const label = button.querySelector('.label');
	if (!icon || !label) return undefined;
	// Pressed or fading it is drawn smaller, from its corner at the end. By the height, which folding does
	// not change: a rounded width would answer otherwise folded than unfolded, and the button swing.
	const scale = button.getBoundingClientRect().height / button.offsetHeight || 1;
	const range = document.createRange();
	range.selectNodeContents(label);
	const written = range.getBoundingClientRect().width / scale;
	const shown = icon.getBoundingClientRect().width / scale;
	const before = (button.offsetHeight - shown) / 2;
	return (
		before +
		shown +
		px(style.getPropertyValue('--fab-gap')) +
		written +
		px(style.getPropertyValue('--fab-end'))
	);
}

/** Whether it would reach over `text` with its label in sight. */
export function labelReaches(button: HTMLElement, text: TextPlace): boolean {
	const style = getComputedStyle(button);
	// In the page's flow it covers nothing.
	if (style.position !== 'fixed') return false;
	const box = button.getBoundingClientRect();
	if (box.top >= text.bottom + GAP || box.bottom <= text.top - GAP) return false;
	const width = labelledWidth(button, style);
	return width !== undefined && box.right - width < text.end + GAP;
}

/** Whether the window, less the page's margins, is wide enough for it with its label in sight. */
export function labelFits(button: HTMLElement): boolean {
	const style = getComputedStyle(button);
	const margins =
		2 * px(style.getPropertyValue('--gutter')) +
		px(style.getPropertyValue('--safe-left')) +
		px(style.getPropertyValue('--safe-right'));
	const width = labelledWidth(button, style);
	return width === undefined || width <= document.documentElement.clientWidth - margins;
}
