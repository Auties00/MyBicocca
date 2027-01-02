/*
 * A tap beside an open menu closes it and does nothing else. By the standard a browser closes the
 * popover and still hands the click to what lies under the finger, and so does the polyfill: a row
 * beneath opened as its neighbour's menu closed.
 */

import { isPopoverOpen } from './popoverOpen.ts';

/** A press held for longer, by a finger or a mouse button, is no tap and does what it does without a menu. */
const TAP_MS = 500;

/**
 * What answers all the same: the buttons that open a popover (`triggerProps` in Popover), this one's
 * own and another's, and the toasts, which lie above the menu and go by themselves.
 */
const ANSWERS = '[aria-haspopup][aria-controls], .toaster';

/** The surfaces shown, the last opened last; one that has just closed is still among them. */
const surfaces: HTMLElement[] = [];
/** When the tap beside the open surface began; none while there is no such tap. */
let began: number | undefined;
let listening = false;

function pointerdown(event: PointerEvent) {
	began = undefined;
	const surface = surfaces.filter(isPopoverOpen).at(-1);
	const { target } = event;
	if (!surface || !event.isPrimary || event.button !== 0 || !(target instanceof Element)) return;
	if (surface.contains(target) || target.closest(ANSWERS)) return;
	// Inside an open dialog the menu is not part of, the press is the dialog's: never beside the menu.
	const dialog = target.closest('dialog');
	if (dialog?.hasAttribute('open') && !dialog.contains(surface)) return;
	began = event.timeStamp;
}

function forget() {
	began = undefined;
}

function pointerup(event: PointerEvent) {
	if (began === undefined || !event.isPrimary) return;
	// By the events' own times, as a busy phone runs the handlers late. Not the click's: Firefox dates
	// the click of a finger when it makes it.
	if (event.timeStamp - began > TAP_MS) forget();
}

function click(event: MouseEvent) {
	// A click the page makes itself, as a swipe between tabs does, is no tap.
	if (!event.isTrusted || began === undefined) return;
	forget();
	event.preventDefault();
	event.stopImmediatePropagation();
}

/*
 * Once, and for good: the click comes after the surface has closed. On the window, before any
 * listener of the page's. A finger that scrolls ends in `pointercancel`.
 */
function listen() {
	if (listening) return;
	listening = true;
	window.addEventListener('pointerdown', pointerdown, true);
	window.addEventListener('pointerup', pointerup, true);
	window.addEventListener('pointercancel', forget, true);
	window.addEventListener('contextmenu', forget, true);
	window.addEventListener('keydown', forget, true);
	window.addEventListener('click', click, true);
}

/** Whether the press that ends now is a tap beside an open menu: for what answers to `pointerup`, before the click. */
export function tapsBeside(): boolean {
	return began !== undefined;
}

/** Until the returned function is called, `surface` is open, and a tap beside it only closes it. */
export function tapOnlyCloses(surface: HTMLElement): () => void {
	listen();
	surfaces.push(surface);
	return () => {
		const at = surfaces.lastIndexOf(surface);
		if (at !== -1) surfaces.splice(at, 1);
	};
}
