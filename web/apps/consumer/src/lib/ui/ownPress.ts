/*
 * What comes by itself while a finger is down can stand where the finger is: the click then goes to it,
 * though it was meant for what stood there before. So a dialog, and a button that ends something, as an
 * open machine's session, take no click of a press that began before they were there.
 */
import type { Attachment } from 'svelte/attachments';

/** From the lift to its click: a click may be held back for a second tap. */
const CLICK_MS = 400;

/** The press under way, until its click, however long it rests: each is an object of its own. */
let press: object | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

function endIn(ms: number) {
	clearTimeout(timer);
	timer = setTimeout(() => (press = undefined), ms);
}

if (typeof window !== 'undefined') {
	const listeners = {
		pointerdown() {
			clearTimeout(timer);
			press = {};
		},
		// Firefox for Android at times tells of the lift only after the click.
		pointerup: () => endIn(CLICK_MS),
		pointercancel: () => endIn(0),
		// After whatever else answers the same click.
		click: () => endIn(0)
	};
	for (const [type, run] of Object.entries(listeners)) window.addEventListener(type, run, true);
}

/**
 * Called as `element` comes, it keeps from it and all in it the click of a press that began before. The
 * keyboard and a screen reader click without a press, and are always heard.
 */
export const ownPress: Attachment<HTMLElement> = (element) => {
	const before = press;
	if (before === undefined) return;
	const click = (event: MouseEvent) => {
		if (press !== before || event.detail === 0) return;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
	element.addEventListener('click', click, true);
	return () => element.removeEventListener('click', click, true);
};
