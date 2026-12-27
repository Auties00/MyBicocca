import { fixedRoom, systemEdges } from './windowRoom.ts';

/*
 * For browsers without popovers of their own (Chrome before 114, Firefox before 125, Safari before 17):
 * the polyfill's have no layer above the page. Under an open dialog or beside a video in full screen
 * they are out of sight and take no press, so they stand inside it, the last of all.
 */

/** What a popover for `anchor` has to stand in to be seen: its dialog, the full screen, or the page. */
export function topHolder(anchor: Element | null): HTMLElement {
	const dialog = anchor?.closest<HTMLElement>('dialog[open]');
	const screen = document.fullscreenElement;
	if (screen instanceof HTMLElement && screen.contains(anchor) && !screen.contains(dialog ?? null))
		return screen;
	return dialog ?? document.body;
}

/**
 * The part of the window a popover in `holder` may take, clear of what the system keeps of it, and where
 * the holder counts `fixed` from.
 */
export interface Room {
	left: number;
	top: number;
	right: number;
	bottom: number;
	origin: { x: number; y: number };
}

/**
 * A dialog that is moved or drawn on a layer of its own places what is `position: fixed` in it by its
 * own box, not by the window, and cuts off what leaves it. Measured with a box laid over all of it.
 */
export function roomIn(holder: HTMLElement | undefined): Room {
	const system = systemEdges();
	const whole = fixedRoom();
	const room = { ...whole, top: whole.top + system.top, bottom: whole.bottom - system.bottom };
	if (!holder || holder === document.body)
		return { ...room, origin: { x: whole.left, y: whole.top } };
	const probe = document.createElement('div');
	probe.style.cssText = 'position:fixed;inset:0;visibility:hidden;pointer-events:none';
	holder.append(probe);
	const { left, top } = probe.getBoundingClientRect();
	probe.remove();
	const box = holder.getBoundingClientRect();
	return {
		left: Math.max(room.left, box.left),
		top: Math.max(room.top, box.top),
		right: Math.min(room.right, box.right),
		bottom: Math.min(room.bottom, box.bottom),
		origin: { x: left, y: top }
	};
}

/**
 * Escape closes the open `popover` and nothing else, its dialog neither: heard before the dialog and the
 * polyfill. Left alone in a dialog that stands over it (the question a menu's entry asked), and where it
 * is out of sight with its own.
 */
export function closeOnEscape(popover: HTMLElement): () => void {
	const press = (event: KeyboardEvent) => {
		if (event.key !== 'Escape' || event.defaultPrevented) return;
		const dialog = event.target instanceof Element ? event.target.closest('dialog[open]') : null;
		if (dialog && !dialog.contains(popover)) return;
		if (popover.getClientRects().length === 0) return;
		event.preventDefault();
		popover.hidePopover();
	};
	window.addEventListener('keydown', press, true);
	return () => window.removeEventListener('keydown', press, true);
}
