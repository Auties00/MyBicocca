/** The gap between the buttons over the map and the sheet under them. */
export const CORNER_GAP = 12;

/**
 * Whether the map's buttons fit between the top bar and a phone's lowered sheet. On its side, with
 * large text, the sheet's head leaves only a strip of map: buttons standing on the sheet would be
 * under the bar, where no tap reaches them. Not measured yet (0), they are taken to fit.
 */
export function cornerFits(room: {
	/** The map's height, and what covers its top. */
	height: number;
	top: number;
	/** How much of the sheet shows. */
	sheet: number;
	/** The buttons' own height. */
	corner: number;
}): boolean {
	if (!room.height || !room.corner) return true;
	return room.height - room.sheet - CORNER_GAP - room.corner >= room.top;
}
