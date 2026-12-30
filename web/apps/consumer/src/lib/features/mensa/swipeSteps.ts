import { on } from 'svelte/events';
import type { Attachment } from 'svelte/attachments';
import { pinched } from '#lib/ui/viewport.ts';

/** What a finger draws along itself: a line of days or names that has more of it to show. */
function scrollsAlong(target: Element, root: Element): boolean {
	for (let part: Element | null = target; part && part !== root; part = part.parentElement) {
		if (part.scrollWidth <= part.clientWidth + 1) continue;
		if (/auto|scroll/.test(getComputedStyle(part).overflowX)) return true;
	}
	return false;
}

/**
 * A finger drawn across goes to the tab beside, as in a course: 1 for the next, -1 for the one before.
 * The screen's edges stay the browser's (Back), what scrolls sideways itself scrolls, and what is typed in
 * is left alone. The element needs `touch-action: pan-y pinch-zoom`.
 */
export function swipeSteps(step: (by: 1 | -1) => void): Attachment<HTMLElement> {
	return (element) => {
		let start: { id: number; x: number; y: number } | undefined;
		let across = false;

		const down = (event: PointerEvent) => {
			start = undefined;
			if (event.pointerType === 'mouse' || !event.isPrimary || pinched()) return;
			if (event.clientX < 20 || event.clientX > window.innerWidth - 20) return;
			if (!(event.target instanceof Element)) return;
			if (event.target.closest('input, textarea, select, dialog, [popover]')) return;
			if (scrollsAlong(event.target, element)) return;
			start = { id: event.pointerId, x: event.clientX, y: event.clientY };
			across = false;
		};
		const move = (event: PointerEvent) => {
			if (event.pointerId !== start?.id || across) return;
			const x = Math.abs(event.clientX - start.x);
			const y = Math.abs(event.clientY - start.y);
			if (y > 12 && y >= x) start = undefined;
			else if (x > 12 && x > y * 1.3) {
				across = true;
				element.setPointerCapture(event.pointerId);
			}
		};
		const release = (event: PointerEvent) => {
			if (event.pointerId !== start?.id) return;
			const dx = event.clientX - start.x;
			const dy = event.clientY - start.y;
			start = undefined;
			if (event.type !== 'pointerup' || !across) return;
			const threshold = Math.min(96, Math.max(48, element.clientWidth * 0.15));
			if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy) * 1.3) return;
			step(dx < 0 ? 1 : -1);
		};
		const off = [
			on(element, 'pointerdown', down),
			on(element, 'pointermove', move),
			on(element, 'pointerup', release),
			on(element, 'pointercancel', release)
		];
		return () => off.forEach((remove) => remove());
	};
}
