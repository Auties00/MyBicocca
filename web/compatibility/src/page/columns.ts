// A column nothing stands in: a grid keeps one for a part that does not show at this width, and what
// does show is squeezed beside it (a course's content in 220 px, 637 px empty next to it, 1536 px wide).
import { styleOf } from './dom.ts';

/** The narrowest column a person sees as empty; less reads as a margin. */
const NOTICED = 120;

/**
 * The most a bar is high, one line of controls. A bar may keep a place free between its ends (the
 * sign-in tour's, for its progress); beside anything higher the place is a hole in the page.
 */
const BAR = 64;

/** What a grid places in its cells: its children, and those of a child that has no box of its own. */
const placed = (e: Element): Element[] =>
	[...e.children].flatMap((child) => (styleOf(child).display === 'contents' ? placed(child) : [child]));

/**
 * The first grid of the page's main part, of two or three columns of different widths, with a column
 * nothing stands in; undefined with none. Equal columns are a set of cards, which may end early. It does
 * not see a hole under a part that spans the columns, such as a heading across the grid, nor one in a
 * grid that centres or spreads its columns.
 */
export function emptyColumn(doc: Document): { grid: Element; column: number; empty: number; columns: number[] } | undefined {
	for (const grid of doc.querySelectorAll('main *')) {
		if (!grid.childElementCount) continue;
		const style = styleOf(grid);
		if (style.display !== 'grid' || /center|end|space/.test(style.justifyContent)) continue;
		// In pixels as laid out; a collapsed column is 0 px wide.
		const columns = style.gridTemplateColumns.split(' ').map(parseFloat).filter((width) => width > 0);
		if (columns.length < 2 || columns.length > 3 || Math.max(...columns) - Math.min(...columns) < 2) continue;
		const box = grid.getBoundingClientRect();
		if (box.height <= BAR || grid.closest('[inert],[aria-hidden="true"]')) continue;
		const items = placed(grid)
			.map((e) => e.getBoundingClientRect())
			.filter((r) => r.width > 0 && r.height > 0);
		const gap = parseFloat(style.columnGap) || 0;
		let left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
		for (const [i, width] of columns.entries()) {
			const [from, to] = [left + 1, left + width - 1];
			if (width >= NOTICED && !items.some((r) => r.left < to && r.right > from))
				return { grid, column: i + 1, empty: Math.round(width), columns: columns.map(Math.round) };
			left += width + gap;
		}
	}
	return undefined;
}
