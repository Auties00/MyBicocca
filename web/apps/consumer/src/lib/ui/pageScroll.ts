/*
 * The page behind an open modal dialog keeps its scroll while the window changes size. Safari on iOS
 * 15.5, with a dialog open, lost it when the phone turned twice (120 to 0): the page was back at its
 * top when the dialog closed. A page shorter for a moment (turned sideways, or a window made smaller)
 * has its scroll cut down to what fits, and nothing gives it back.
 */

/** How long after a change of size a scroll is the browser's doing, not the person's. */
const settling = 1000;
/* When to put the scroll back: as the new size lays out, and again once it has settled. */
const after = [60, 260, 520, 900];

/**
 * Remembers the page's scroll while a dialog is open and puts it back after each change of the
 * window's size, and once more as the dialog closes if a change came while it was open. A scroll of
 * the person's (through the backdrop) is remembered in its place. Returns what stops it.
 */
export function keepPageScroll(win: Window = window): () => void {
	let at = { x: win.scrollX, y: win.scrollY };
	const href = win.location.href;
	let resizedAt = Number.NEGATIVE_INFINITY;
	const timers: ReturnType<typeof setTimeout>[] = [];

	const restore = () => {
		/* A navigation since it opened (a link in the dialog): the new page's scroll is its own. */
		if (win.location.href !== href) return;
		if (win.scrollX !== at.x || win.scrollY !== at.y)
			win.scrollTo({ left: at.x, top: at.y, behavior: 'instant' });
	};
	const scroll = () => {
		if (win.performance.now() - resizedAt > settling) at = { x: win.scrollX, y: win.scrollY };
	};
	const resize = () => {
		resizedAt = win.performance.now();
		for (const delay of after) timers.push(setTimeout(restore, delay));
	};

	win.addEventListener('scroll', scroll, { passive: true });
	win.addEventListener('resize', resize);
	win.addEventListener('orientationchange', resize);
	return () => {
		win.removeEventListener('scroll', scroll);
		win.removeEventListener('resize', resize);
		win.removeEventListener('orientationchange', resize);
		for (const timer of timers) clearTimeout(timer);
		if (resizedAt > Number.NEGATIVE_INFINITY) restore();
	};
}
