import { isApple } from './platform.ts';

/**
 * Calls `left` when a press of Tab takes the focus out of `layer`, one that does not hold it (a menu,
 * a popover). `tabOut` works out the last stop from the page; the browser may make fewer: by their own
 * default, Vivaldi passes over links and Safari over buttons too, and Tab then leaves before it.
 */
export function onTabLeft(layer: HTMLElement, left: () => void, apple = isApple): () => void {
	let press: KeyboardEvent | undefined;
	const down = (event: KeyboardEvent) => {
		const tab = event.key === 'Tab' && !event.ctrlKey && !event.metaKey;
		/* A dialog opened from inside the layer keeps its own Tab, which may go to the browser's bars. */
		const dialog = event.target instanceof Element ? event.target.closest('dialog') : null;
		const own = !dialog || !layer.contains(dialog);
		press = tab && own && (apple || !event.altKey) ? event : undefined;
	};
	const up = () => (press = undefined);
	const out = (event: FocusEvent) => {
		/* One `tabOut` answered closes by itself. */
		if (!press || press.defaultPrevented) return;
		const to = event.relatedTarget;
		if (to instanceof Node && layer.contains(to)) return;
		/* Another window came to the front: the focus is still here. */
		if (!to && layer.contains(document.activeElement)) return;
		up();
		left();
	};
	layer.addEventListener('keydown', down);
	layer.addEventListener('focusout', out);
	document.addEventListener('keyup', up, true);
	return () => {
		layer.removeEventListener('keydown', down);
		layer.removeEventListener('focusout', out);
		document.removeEventListener('keyup', up, true);
	};
}
