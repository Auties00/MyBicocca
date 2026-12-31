import { styleOf, viewport } from './dom.ts';

/** Whether a finger drawn up from `at` moves something other than the page: a box that scrolls, or what stays in place. */
function heldBack(at: Element): boolean {
	for (let e: Element | null = at; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
		const { position, overflowY } = styleOf(e);
		if (position === 'fixed' || (e.scrollHeight > e.clientHeight + 1 && /^(auto|scroll)$/.test(overflowY))) return true;
	}
	return false;
}

/**
 * From where in the middle of what shows of the window, in parts of its height, a finger drawn up scrolls the page itself: as low as
 * there is such a place, `from` at most. Null where there is none, or too near the top for a swipe.
 */
export function pageGrip(from: number): number | null {
	const { offsetTop, height } = viewport().visual;
	// Rounded: by steps of 0.05 alone 0.4 comes out as less, and was never tried.
	for (let at = from; at >= 0.4; at = Math.round((at - 0.05) * 100) / 100) {
		const met = document.elementFromPoint(innerWidth / 2, offsetTop + height * at);
		if (met && !heldBack(met)) return at;
	}
	return null;
}
