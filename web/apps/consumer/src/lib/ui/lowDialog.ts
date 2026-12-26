/** What a dialog keeps free above and below it, in CSS px, both together. */
const MARGINS = 32;

/**
 * Whether a dialog's actions, held in place under what scrolls, would take more of it than they leave
 * for what they answer: two of them under each other in a page zoomed to 300% left 19 px for the
 * question. The whole dialog scrolls then.
 */
export const actionsFill = (visibleHeight: number, actions: number): boolean =>
	actions > (visibleHeight - MARGINS) / 2;

/**
 * Whether the title and text of a dialog, with its actions, would take more of it than they leave for
 * the form between them: enlarged to 200%, the PIN's took all of a phone 522 px high, the field had
 * nothing and the actions were below the edge. The title and text scroll with the form then.
 */
export const headingFills = (visibleHeight: number, heading: number, actions: number): boolean =>
	actionsFill(visibleHeight, heading + actions);

/** Six lines at the usual text size: a dish's name on four, its allergens on two. */
const LINES = 144;

/**
 * Whether a dialog's title and actions, held in place, leave fewer than six lines for what has to be
 * read before the actions: at 200% on a phone 320 by 568 px the canteen's order showed "Contiene:"
 * of its dish, and "Latte" lay behind the button that sends it. By the size the text is drawn at
 * (`--text-scale`, app.html): some browsers enlarge it and leave the page's own size as it was.
 */
export const textCutShort = (
	visibleHeight: number,
	head: number,
	actions: number,
	textScale: number
): boolean => visibleHeight - MARGINS - head - actions < LINES * Math.max(1, textScale);
