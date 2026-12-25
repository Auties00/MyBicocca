/** What a dialog keeps free above and below it, in CSS px, both together. */
const MARGINS = 32;

/**
 * Whether a dialog's actions, held in place under what scrolls, would take more of it than they leave
 * for what they answer: two of them under each other in a page zoomed to 300% left 19 px for the
 * question. The whole dialog scrolls then.
 */
export const actionsFill = (visibleHeight: number, actions: number): boolean =>
	actions > (visibleHeight - MARGINS) / 2;
