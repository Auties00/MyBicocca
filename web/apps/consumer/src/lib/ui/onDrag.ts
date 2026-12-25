/**
 * How far a finger goes, in px, before it drags. Less is the tremor of a tap, which `touchmove` tells of
 * too: Safari itself begins to scroll at about as much.
 */
export const DRAG_PX = 10;

/** Runs as a finger drags over the element, from anywhere on it. Returns what stops listening. */
export function onDrag(element: HTMLElement, run: () => void): () => void {
	let from: { x: number; y: number } | null = null;
	const start = (event: TouchEvent) => {
		const [touch] = event.touches;
		from = touch ? { x: touch.clientX, y: touch.clientY } : null;
	};
	const move = (event: TouchEvent) => {
		const [touch] = event.touches;
		if (!from || !touch) return;
		if (Math.hypot(touch.clientX - from.x, touch.clientY - from.y) >= DRAG_PX) run();
	};
	element.addEventListener('touchstart', start, { passive: true });
	element.addEventListener('touchmove', move, { passive: true });
	return () => {
		element.removeEventListener('touchstart', start);
		element.removeEventListener('touchmove', move);
	};
}
