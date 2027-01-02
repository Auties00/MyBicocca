import { on } from 'svelte/events';
import { DRAG_CLICK_MS } from '#lib/ui/dragClick.ts';
import { barsUnpinned } from '#lib/ui/shellBars.ts';
import { pinched } from '#lib/ui/viewport.ts';

/** Android's fling threshold, 800 px/s. */
const FLING = 0.8;

/** The sheet a finger drags: how far it is open, 0 to 1, and the way between the two, in px. */
export interface Sheet {
	progress: () => number;
	travel: () => number;
	/** As far as the finger has it. */
	move: (progress: number) => void;
	dragging: (now: boolean) => void;
	/** The finger let go: on to one end. */
	settle: (target: 0 | 1) => void;
}

/**
 * Collapsed, the whole sheet drags; expanded, only its header does and the list scrolls. Standing in
 * the page (a window too low for the shell's bars) it is no sheet: the finger scrolls the page. Nor
 * does it drag while two fingers have enlarged the page, which one then moves over.
 */
export function agendaDrag(element: HTMLElement, sheet: Sheet): () => void {
	let start: { y: number; progress: number; id: number } | null = null;
	let moved = false;
	let ended = 0;
	let lastY = 0;
	let lastT = 0;
	let velocity = 0;
	const down = (event: PointerEvent) => {
		// Before anything else: a drag that ended with no click must not swallow the next tap.
		moved = false;
		if (event.button !== 0 || barsUnpinned() || pinched()) return;
		const fromHeader = (event.target as Element).closest('[data-sheet-header]') !== null;
		if (sheet.progress() === 1 && !fromHeader) return;
		start = { y: event.clientY, progress: sheet.progress(), id: event.pointerId };
		lastY = event.clientY;
		lastT = event.timeStamp;
		velocity = 0;
	};
	const move = (event: PointerEvent) => {
		if (!start || event.pointerId !== start.id) return;
		const dy = event.clientY - start.y;
		if (!moved) {
			if (Math.abs(dy) < 6) return;
			moved = true;
			sheet.dragging(true);
			element.setPointerCapture(event.pointerId);
		}
		sheet.move(Math.min(1, Math.max(0, start.progress - dy / sheet.travel())));
		const dt = event.timeStamp - lastT;
		if (dt > 0) velocity = (event.clientY - lastY) / dt;
		lastY = event.clientY;
		lastT = event.timeStamp;
	};
	const up = (event: PointerEvent) => {
		if (!start || event.pointerId !== start.id) return;
		start = null;
		ended = event.timeStamp;
		if (!moved) return;
		sheet.dragging(false);
		if (velocity < -FLING) sheet.settle(1);
		else if (velocity > FLING) sheet.settle(0);
		else sheet.settle(sheet.progress() >= 0.5 ? 1 : 0);
	};
	/* A drag is not a tap: the row under the finger must not open. */
	const click = (event: MouseEvent) => {
		const own = moved && event.timeStamp - ended < DRAG_CLICK_MS;
		moved = false;
		if (!own) return;
		event.stopPropagation();
		event.preventDefault();
	};
	const offs = [
		on(element, 'pointerdown', down),
		on(element, 'pointermove', move),
		on(element, 'pointerup', up),
		on(element, 'pointercancel', up),
		on(element, 'click', click, { capture: true })
	];
	return () => offs.forEach((off) => off());
}
