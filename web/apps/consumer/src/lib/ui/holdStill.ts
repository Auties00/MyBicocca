import { untransformed } from './windowRoom.ts';

/** What `holdStill` writes on the box. */
const HELD = ['position-area', 'position-try-fallbacks', 'inset', 'margin', 'width', 'height'];

/**
 * Keeps a popover that begins to close where it stands, without its anchor.
 *
 * Safari's engine hangs the whole page when a style sheet arrives while a box with
 * `position-try-fallbacks` fades away, as the next page's does after a press in a menu. The fallbacks
 * have to go for the fade; alone, that would let a menu that had turned to its trigger's other side
 * jump back to its first one.
 */
export function holdStill(box: HTMLElement): void {
	const { left, top } = untransformed(box);
	const { width, height } = getComputedStyle(box);
	const held = ['none', 'none', `${top}px auto auto ${left}px`, '0', width, height];
	HELD.forEach((property, i) => box.style.setProperty(property, held[i]));
}

/** Before it opens again: back to its anchor. */
export function letGo(box: HTMLElement): void {
	for (const property of HELD) box.style.removeProperty(property);
}
