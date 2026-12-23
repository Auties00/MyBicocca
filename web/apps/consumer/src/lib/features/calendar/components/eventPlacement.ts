/** Where an event's details go when placed by hand (EventPopover.svelte), and how they follow. */

export interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/** The space kept between the details and their card, and between them and the window's edge. */
const GAP = 8;

/**
 * The details' top-left corner beside their card: after it, before it, below or above it, as the
 * anchored placement tries them, and inside the window; where no side has room, inside the window
 * over it.
 */
export function placeBeside(
	card: Box,
	size: { width: number; height: number },
	window: { width: number; height: number }
): { x: number; y: number } {
	const { width: w, height: h } = size;
	const clampX = (value: number) => Math.max(GAP, Math.min(value, window.width - w - GAP));
	const clampY = (value: number) => Math.max(GAP, Math.min(value, window.height - h - GAP));
	if (card.right + GAP + w <= window.width - GAP)
		return { x: card.right + GAP, y: clampY(card.top) };
	if (card.left - GAP - w >= GAP) return { x: card.left - GAP - w, y: clampY(card.top) };
	if (card.bottom + GAP + h <= window.height - GAP)
		return { x: clampX(card.left), y: card.bottom + GAP };
	if (card.top - GAP - h >= GAP) return { x: clampX(card.left), y: card.top - GAP - h };
	return { x: clampX(card.right + GAP), y: clampY(card.top) };
}

type Listening = Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;

/**
 * Places the details again, once a frame at most, whenever anything scrolls (the page, the week
 * strip under the cards) or the window changes size, until the returned function stops it.
 */
export function followWhileOpen(
	place: () => void,
	{
		document: doc = document,
		window: win = window,
		frame = (run: () => void) => requestAnimationFrame(run),
		cancel = (id: number) => cancelAnimationFrame(id)
	}: {
		document?: Listening;
		window?: Listening;
		frame?: (run: () => void) => number;
		cancel?: (id: number) => void;
	} = {}
): () => void {
	let pending: number | undefined;
	const follow = () => {
		if (pending !== undefined) return;
		pending = frame(() => {
			pending = undefined;
			place();
		});
	};
	const scrolling = { capture: true, passive: true } as const;
	doc.addEventListener('scroll', follow, scrolling);
	win.addEventListener('resize', follow);
	return () => {
		doc.removeEventListener('scroll', follow, scrolling);
		win.removeEventListener('resize', follow);
		if (pending !== undefined) cancel(pending);
		pending = undefined;
	};
}
