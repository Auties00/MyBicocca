// Whether a panel stands beside what opened it: an event's details beside its card (Layer.beside).

/** Left, top, right, bottom, in CSS px. */
export type Edges = readonly [left: number, top: number, right: number, bottom: number];

/** How far a panel may stand from its anchor and still be beside it: its margin and a little. */
const BESIDE_GAP = 24;
/** What a panel keeps free around it: 8 px to its anchor, 8 px to the window's edge. */
const MARGINS = 16;
/** What stays in view of an anchor's start with its panel over it: the card's name. */
const START_SHOWN = 100;

/**
 * What is wrong with where the panel is: not whole in the window, or not next to its anchor, on one
 * side and overlapping it on the other axis (Firefox 162 opened an event's details with 22 of their 380
 * pixels in the window). Where no side of the anchor has room for the panel, as beside a lesson of the
 * day view in a tablet's low window (a card 898 px wide in 1280×632), it lies over the anchor's end at the
 * window's right edge, the start in view and the name on it: anywhere else there is wrong too. Nothing
 * (undefined) for a panel that is not drawn.
 */
export function misplaced(
	panel: Edges,
	anchor: Edges,
	window: { left: number; top: number; width: number; height: number }
): string | undefined {
	const [pl, pt, pr, pb] = panel;
	if (pr - pl < 1 || pb - pt < 1) return undefined;
	const [al, at, ar, ab] = anchor;
	const [right, bottom] = [window.left + window.width, window.top + window.height];
	const where = `(the panel at ${panel.map(Math.round).join(',')}, its anchor at ${anchor.map(Math.round).join(',')}, the window ${Math.round(window.width)}×${Math.round(window.height)})`;
	if (pl < window.left - 1 || pt < window.top - 1 || pr > right + 1 || pb > bottom + 1) return `is not whole in the window ${where}`;
	const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.min(a1, b1) - Math.max(a0, b0) > 0;
	const near = (gap: number) => gap >= -BESIDE_GAP && gap <= BESIDE_GAP;
	const [across, down] = [overlap(pl, pr, al, ar), overlap(pt, pb, at, ab)];
	if ((down && (near(pl - ar) || near(al - pr))) || (across && (near(pt - ab) || near(at - pb)))) return undefined;
	const [width, height] = [pr - pl + MARGINS, pb - pt + MARGINS];
	const room = right - ar >= width || al - window.left >= width || bottom - ab >= height || at - window.top >= height;
	if (room) return `is not beside its anchor, where it has room ${where}`;
	const over = across && down && right - pr <= BESIDE_GAP && pl - Math.max(al, window.left) >= START_SHOWN;
	if (!over) return `has no room beside its anchor and is not over its end ${where}`;
	return undefined;
}
