import { pinchScale } from './viewport.ts';

/** Whether what opens over the page is where the window shows it. */

interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/**
 * What the window's upper and lower edge keep for the system: Android's gesture handle, an iPhone's
 * notch and home bar. Nothing that is pressed may lie there.
 */
export function systemEdges(): { top: number; bottom: number } {
	const root = getComputedStyle(document.documentElement);
	const px = (name: string) => parseFloat(root.getPropertyValue(name)) || 0;
	return { top: px('--safe-top'), bottom: px('--safe-bottom') };
}

/**
 * The window as `position: fixed` counts it, in the pixels boxes are told in. In a page zoomed with two
 * fingers Safari tells boxes from the part on screen, and places what is fixed from the page's corner,
 * out of sight up and left of it (589 px at 3.7 times on an iPad): measured there with a box laid over
 * all of it. Its `innerWidth` and `innerHeight` are the part on screen as well.
 */
export function fixedRoom(): Box {
	if (pinchScale() === 1)
		return { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
	const probe = document.createElement('div');
	probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none';
	document.body.append(probe);
	const { left, top, right, bottom } = probe.getBoundingClientRect();
	probe.remove();
	return { left, top, right, bottom };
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

/**
 * The side of its trigger for what the app itself places above or below it, and the height free there:
 * the side it asks for, unless it does not fit there and the other has more room.
 */
export function sideWithRoom(
	above: boolean,
	height: number,
	trigger: Pick<Box, 'top' | 'bottom'>,
	room: Pick<Box, 'top' | 'bottom'>
): { above: boolean; high: number } {
	const over = trigger.top - room.top;
	const under = room.bottom - trigger.bottom;
	const [here, there] = above ? [over, under] : [under, over];
	return height > here && there > here ? { above: !above, high: there } : { above, high: here };
}
