import { isTypingTarget } from './platform.ts';

/** How long after the window grew iOS may still be moving the page. */
const SETTLES_MS = 1200;
/** Between two looks: a page that bounces has moved on by then, one that iOS left behind has not. */
const LOOK_MS = 50;

/**
 * Puts the page back to its start where iOS leaves it above that. In the app opened from the Home
 * Screen, Safari's bars come on a page like the calendar and go on the way back to the sign-in: on iOS
 * 26.5 the window grows from 667 to 797 and the page stands at -54. An empty strip shows above it, and
 * in a sheet the finger meets what is 54 pixels higher than the field it presses.
 *
 * Only after the window grew, and only a page that rests there: one that a finger pulls down stands above
 * its start too, and bounces back by itself. Not with a field in use, whose keyboard moves the page.
 * Nothing is asked of the width: as the bars go, iOS enlarges the page for some 70 ms (1.17 times), and
 * how wide it is told then is not known. Returns what stops it.
 */
export function keepToStart(win: Window = window): () => void {
	let height = win.innerHeight;
	let looking: ReturnType<typeof setInterval> | undefined;
	let touched = false;

	const look = (since: number) => {
		let last = 0;
		clearInterval(looking);
		looking = setInterval(() => {
			const at = win.scrollY;
			const rests = at < 0 && at === last;
			last = touched ? 0 : at;
			if (rests && !touched && !isTypingTarget(win.document.activeElement))
				win.scrollTo({ left: win.scrollX, top: 0, behavior: 'instant' });
			if (Date.now() - since >= SETTLES_MS) clearInterval(looking);
		}, LOOK_MS);
	};
	const resize = () => {
		const grew = win.innerHeight > height;
		height = win.innerHeight;
		if (grew) look(Date.now());
	};
	const touch = (event: TouchEvent) => {
		touched = event.touches.length > 0;
	};
	/* What was pressed may be gone by then (a menu's entry): its touchend does not come up to the window. */
	const lifted = () => {
		touched = false;
	};

	const touches = ['touchstart', 'touchend', 'touchcancel'] as const;
	win.addEventListener('resize', resize);
	win.addEventListener('pointerup', lifted, true);
	for (const type of touches) win.addEventListener(type, touch, { passive: true, capture: true });
	return () => {
		clearInterval(looking);
		win.removeEventListener('resize', resize);
		win.removeEventListener('pointerup', lifted, true);
		for (const type of touches) win.removeEventListener(type, touch, { capture: true });
	};
}
