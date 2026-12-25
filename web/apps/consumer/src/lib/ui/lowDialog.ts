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
