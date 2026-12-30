/** What the bar's least width in one row depends on. */
export interface ToolbarRow {
	/** A panel is docked beside the calendar: the views then span the panel's width. */
	docked: boolean;
	/** Wider words ("Settimana", "Vedi calendari") than the shortest of our languages. */
	longLabels: boolean;
	/** How large the text is drawn (textScale.ts). */
	scale: number;
}

/**
 * The narrowest bar, in px, whose title and controls stand in one row: under it they take two. Measured
 * in Chromium, in Italian and in English (the wider). Enlarged text needs more: on a 13-inch iPad on its side the bar is
 * 1040 px wide, and "Mese" was cut off by the edge of the screen. From there on it is the room in which
 * they need no second line for want of room, but for "Settimana", whose third of the switch is fixed.
 */
export function oneRowMin({ docked, longLabels, scale }: ToolbarRow): number {
	const usual = docked || longLabels ? 1100 : 1008;
	return scale > 1 ? Math.max(usual, 1140 + (scale - 1) * 216) : usual;
}
