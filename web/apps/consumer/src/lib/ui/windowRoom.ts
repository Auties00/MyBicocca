import { pinchScale } from './viewport.ts';

/** Whether what opens over the page is where the window shows it. */

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** An element's box in the window without its own transform: where it stands once it has opened. */
export function untransformed(element: HTMLElement): Box {
	const { left, top } = element.getBoundingClientRect();
	const { offsetWidth: width, offsetHeight: height } = element;
	const { transform, transformOrigin } = getComputedStyle(element);
	const { a, d, e, f } = new DOMMatrixReadOnly(transform);
	const [originX, originY] = transformOrigin.split(' ').map(parseFloat);
	const x = left - originX * (1 - a) - e;
	const y = top - originY * (1 - d) - f;
	return { left: x, top: y, right: x + width, bottom: y + height };
}

/**
 * Whether a box passes an edge of the window, by more than rounding. In a page zoomed with two fingers
 * nothing does: Safari's window is then only the part on screen, while the box is told in the page's
 * own pixels.
 */
export function leavesWindow({ left, top, right, bottom }: Box): boolean {
	if (pinchScale() > 1) return false;
	const { innerWidth, innerHeight } = window;
	return left < -1 || top < -1 || right > innerWidth + 1 || bottom > innerHeight + 1;
}

/**
 * Whether what opened above or below its trigger has to scroll there while the other side has more
 * room. Not told in a page zoomed with two fingers, as above.
 */
export function squeezed(box: HTMLElement, trigger: HTMLElement): boolean {
	if (box.scrollHeight <= box.clientHeight + 1 || pinchScale() > 1) return false;
	const { top, bottom } = trigger.getBoundingClientRect();
	const below = window.innerHeight - bottom;
	return untransformed(box).top >= top ? top > below : below > top;
}
