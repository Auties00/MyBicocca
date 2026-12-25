export type Detent = 'peek' | 'half' | 'full';

/** What the phone's sheet over the map has to fit into, in px. */
export interface SheetRoom {
	/** The map's height. */
	height: number;
	/** What covers the top of it. */
	top: number;
	/** The shown level's head. */
	head: number;
	/** The tab bar, with the gap to the screen's edge and a breath above it. */
	tabZone: number;
}

const GRIP = 24;

const lowest = ({ head, tabZone }: SheetRoom) => GRIP + head + tabZone;
const highest = ({ height, top }: SheetRoom) => Math.max(0, height - top - 8);

/** How high the sheet stands at each of its three places. */
export function sheetHeights(room: SheetRoom): Record<Detent, number> {
	const full = highest(room);
	const peek = Math.min(full, lowest(room));
	const half = Math.min(full, Math.max(peek + 96, Math.round(room.height * 0.55)));
	return { peek, half, full };
}

/** The places it can be dragged to, lowest first: where two are at one height, the first of them. */
export const sheetPlaces = (heights: Record<Detent, number>): Detent[] =>
	(['peek', 'half', 'full'] as const).filter(
		(place, i, all) => i === 0 || heights[place] > heights[all[i - 1]]
	);

/**
 * Where the sheet stands. In a low window the lower places come out as high as the full one: it is
 * raised then, whatever was chosen, or its list would wait for a raise that moves nothing.
 */
export function sheetStand(heights: Record<Detent, number>, detent: Detent): Detent {
	return heights.full > 0 && heights[detent] >= heights.full ? 'full' : detent;
}

/** Whether the raised sheet has less than `least` px of its list to show between the head and the tab bar. */
export const headCrowds = (room: SheetRoom, least: number) =>
	highest(room) > 0 && highest(room) - lowest(room) < least;
