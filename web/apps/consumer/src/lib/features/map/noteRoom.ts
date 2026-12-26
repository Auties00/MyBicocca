/** The panels' distance from the map's edge, their fold button beside them (28 px) and a gap after it. */
const EDGE = 16;
const BUTTON = 28;
const GAP = 8;

interface Map {
	/** The map's width. */
	width: number;
	/** The panels' width, folded away or not. */
	panels: number;
	collapsed: boolean;
	/** The least width the note is read in: it grows with the text. */
	least: number;
}

/**
 * The room beside the panels for the note that stands in place of a map that cannot be drawn: it took
 * 360 px wherever it was, and in an upright tablet's window its lines began under the panel. Undefined
 * where too little is left: the note then stands above the panels.
 */
export function noteRoom({ width, panels, collapsed, least }: Map): number | undefined {
	const covered = (collapsed ? 0 : EDGE + panels) + BUTTON + GAP;
	const room = width - covered - EDGE;
	return room < least ? undefined : room;
}
