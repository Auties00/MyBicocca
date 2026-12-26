import { KEYBOARD_OCCLUSION_THRESHOLD_PX } from './viewport.ts';

/** What is on screen of the page: its height and how far down it starts, in a window this big. */
export interface Shown {
	height: number;
	top: number;
	/** The window without its keyboard. */
	windowHeight: number;
	windowWidth: number;
}

/**
 * The room above the keyboard, as each change of the visible part is given to it. On iOS a finger that
 * finds nothing to scroll in a sheet pulls the page behind it, with the keyboard up as far as the
 * page's end, and past it: `visualViewport` then counts only what is left of the page (242 px of 350
 * on iOS 15.5), though the keyboard hides no more than before. For as long as that lasts the room is
 * what it was.
 */
export function roomOverKeyboard(): (shown: Shown) => number {
	let before: Shown | null = null;
	return (now) => {
		const pulled =
			before !== null &&
			now.windowWidth === before.windowWidth &&
			now.windowHeight === before.windowHeight &&
			before.windowHeight - before.height > KEYBOARD_OCCLUSION_THRESHOLD_PX &&
			now.height < before.height &&
			now.top > before.top &&
			now.top + now.height >= now.windowHeight - 1;
		if (!pulled) before = now;
		return pulled && before ? before.height : now.height;
	};
}

/** What the body keeps at the least while the page is pulled: about a line of it. */
const LEAST_ROOM = 44;

/**
 * Whether a sheet has too little room for its body under a pinned head and footer: by the room above
 * the keyboard (`left`), and, less strictly, by what the browser gives it just now (`leftNow`). The
 * sheet is only that high: without the second its footer would be cut off under a pulled page at a
 * large text size, with nothing to scroll to it.
 */
export const tooLow = (left: number, leftNow: number, bodyRoom: number): boolean =>
	left < bodyRoom || leftNow < LEAST_ROOM;
