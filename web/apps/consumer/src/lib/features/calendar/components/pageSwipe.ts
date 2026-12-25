import { tick } from 'svelte';
import type { Attachment } from 'svelte/attachments';
import { on } from 'svelte/events';
import { pinched } from '#lib/ui/viewport.ts';

export interface Pager {
	/** Whether a finger pages at all: a wide window has no pages beside the shown one. */
	swipes(): boolean;
	/** A page's width in px. */
	width(): number;
	/** Draws the pages `x` px off their place; `settling`, they glide there. */
	draw(x: number, settling: boolean): void;
	/** How far the pages stand, in pages, toward the next (positive) or previous one. */
	drag(fraction: number): void;
	/** Selects the next or previous page, which has come to stand in the middle. */
	page(delta: -1 | 1): void;
}

/**
 * Horizontal swipes page through days or weeks; vertical ones stay the browser's scroll. A swipe settles
 * on its page, which is then selected, and the new days arrive: only then may the pages recentre
 * (`arrived`), and the next finger be taken.
 */
export function pageSwipe(pager: Pager) {
	let start: { x: number; y: number; t: number; id: number } | null = null;
	let horizontal = false;
	let settling = false;
	/** Where the pages are drawn. */
	let at = 0;

	function draw(x: number, glide: boolean) {
		at = x;
		settling = glide;
		pager.draw(x, glide);
	}

	/** The pages are those of new days, or back in their place: none is off it, and nothing says so. */
	function arrived() {
		draw(0, false);
		pager.drag(0);
	}

	/** The pages have come to where the finger let them go. */
	function settled() {
		if (!settling) return;
		if (at === 0) arrived();
		else pager.page(at < 0 ? 1 : -1);
	}

	const attach: Attachment<HTMLElement> = (element) => {
		const track = element.firstElementChild as HTMLElement;
		const down = (event: PointerEvent) => {
			if (!pager.swipes() || event.pointerType === 'mouse' || !event.isPrimary || settling) return;
			// Over a page enlarged with two fingers, one moves the page.
			if (pinched()) return;
			start = { x: event.clientX, y: event.clientY, t: event.timeStamp, id: event.pointerId };
			horizontal = false;
		};
		const move = (event: PointerEvent) => {
			if (!start || event.pointerId !== start.id) return;
			const dx = event.clientX - start.x;
			const dy = event.clientY - start.y;
			if (!horizontal) {
				if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) start = null;
				else if (Math.abs(dx) > 10) {
					horizontal = true;
					element.setPointerCapture(event.pointerId);
				}
				return;
			}
			draw(dx, false);
			pager.drag(-dx / Math.max(1, pager.width()));
		};
		const up = (event: PointerEvent) => {
			if (!start || event.pointerId !== start.id) return;
			const dx = event.clientX - start.x;
			const velocity = dx / Math.max(1, event.timeStamp - start.t);
			start = null;
			if (!horizontal) return;
			horizontal = false;
			const far = Math.abs(dx) > pager.width() * 0.25 || Math.abs(velocity) > 0.45;
			const delta = far && event.type === 'pointerup' ? (dx < 0 ? 1 : -1) : 0;
			const target = delta === 0 ? 0 : -delta * pager.width();
			draw(target, true);
			pager.drag(delta);
			// With nowhere to glide, as after a short step the screen never showed, no transition ends, and
			// every later finger would be refused.
			void tick().then(() => {
				if (settling && track.getAnimations().length === 0) settled();
			});
		};
		const offs = [
			on(element, 'pointerdown', down),
			on(element, 'pointermove', move),
			on(element, 'pointerup', up),
			on(element, 'pointercancel', up),
			on(track, 'transitionend', (event) => {
				if (event.target === event.currentTarget) settled();
			})
		];
		return () => offs.forEach((off) => off());
	};

	return { attach, arrived };
}
