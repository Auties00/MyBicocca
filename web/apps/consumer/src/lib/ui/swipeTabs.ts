import { on } from 'svelte/events';
import { pinched } from '#lib/ui/viewport.ts';

/** How far, in px, or how fast, in px a millisecond, a finger moves to turn to the next tab. */
const FAR = 56;
const FAST = 0.45;

/**
 * Turns the tabs inside an element with a finger drawn across it, as a course's do. What draws or scrolls
 * sideways itself keeps its finger, and so do the screen's edges, where the browser goes back.
 */
export function swipeTabs(element: HTMLElement): () => void {
	let start: { id: number; x: number; y: number; t: number } | undefined;
	let horizontal = false;

	const tabs = () => [...element.querySelectorAll<HTMLElement>('[role="tab"]')];
	const down = (event: PointerEvent) => {
		if (event.pointerType === 'mouse' || !event.isPrimary || pinched()) return;
		if (event.clientX < 20 || event.clientX > window.innerWidth - 20) return;
		if (
			event.target instanceof Element &&
			event.target.closest('input, textarea, select, dialog, [popover], [role="tablist"]')
		)
			return;
		if (tabs().length < 2) return;
		start = { id: event.pointerId, x: event.clientX, y: event.clientY, t: event.timeStamp };
		horizontal = false;
	};
	const move = (event: PointerEvent) => {
		if (event.pointerId !== start?.id || horizontal) return;
		const x = Math.abs(event.clientX - start.x);
		const y = Math.abs(event.clientY - start.y);
		if (y > 12 && y >= x) start = undefined;
		else if (x > 12 && x > y * 1.3) {
			horizontal = true;
			element.setPointerCapture(event.pointerId);
		}
	};
	const release = (event: PointerEvent) => {
		if (event.pointerId !== start?.id) return;
		const dx = event.clientX - start.x;
		const speed = Math.abs(dx) / Math.max(1, event.timeStamp - start.t);
		start = undefined;
		if (!horizontal || event.type !== 'pointerup') return;
		if (Math.abs(dx) < FAR && (speed < FAST || Math.abs(dx) < 24)) return;
		const all = tabs();
		const open = all.findIndex((tab) => tab.getAttribute('aria-selected') === 'true');
		if (open >= 0) all[open + (dx < 0 ? 1 : -1)]?.click();
	};
	/* The press that ends a swipe opens no row under the finger. */
	const click = (event: MouseEvent) => {
		if (!horizontal || !event.isTrusted) return;
		horizontal = false;
		event.preventDefault();
		event.stopPropagation();
	};

	const offs = [
		on(element, 'pointerdown', down),
		on(element, 'pointermove', move),
		on(element, 'pointerup', release),
		on(element, 'pointercancel', release),
		on(element, 'click', click, { capture: true })
	];
	return () => offs.forEach((off) => off());
}
