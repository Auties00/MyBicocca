/*
 * Tab out of a layer that does not hold the focus (a menu, a popover): the focus never sits outside
 * a layer still open, so leaving it closes it, as the ARIA menu pattern does. From its last stop Tab
 * goes on to what follows the control it is anchored to; from its first, Shift+Tab goes back to that
 * control.
 */

const TABBABLE =
	'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, ' +
	'[contenteditable]:not([contenteditable="false"]), [tabindex]';

/** Whether Tab can stop on it: enabled, drawn, not inert, not taken out of the order. */
function stop(element: HTMLElement): boolean {
	if (element.tabIndex < 0 || element.closest('[inert]')) return false;
	if ((element as HTMLButtonElement).disabled) return false;
	return element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}

/** Whether `b` comes after `a` in the document (inside it counts: Tab goes there next). */
const after = (a: Node, b: Node) =>
	(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

/**
 * Where Tab, pressed in `surface`, takes the focus when it leaves the layer: the stop that follows
 * `anchor` in the page (Tab) or `anchor` itself (Shift+Tab). Null when Tab stays inside, or when
 * the key is not Tab. A layer with no stops of its own (a menu, whose items Tab skips) is left at once.
 */
export function tabOut(
	event: KeyboardEvent,
	surface: HTMLElement,
	anchor: HTMLElement | null
): { to: HTMLElement | null } | null {
	if (
		event.key !== 'Tab' ||
		event.defaultPrevented ||
		event.altKey ||
		event.ctrlKey ||
		event.metaKey
	)
		return null;
	const active = document.activeElement ?? surface;
	const inside = [...surface.querySelectorAll<HTMLElement>(TABBABLE)].filter(stop);
	if (event.shiftKey) {
		if (inside.some((element) => element !== active && after(element, active))) return null;
		return { to: anchor };
	}
	if (inside.some((element) => after(active, element))) return null;
	if (!anchor) return { to: null };
	const next = [...document.querySelectorAll<HTMLElement>(TABBABLE)].find(
		(element) => !surface.contains(element) && after(anchor, element) && stop(element)
	);
	return { to: next ?? null };
}
