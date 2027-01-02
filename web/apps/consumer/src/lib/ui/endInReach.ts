import { KEYBOARD_OCCLUSION_THRESHOLD_PX, pinched } from './viewport.ts';

/** A finger drawn up by less is a tap that was not held still. */
const DRAWN_UP_PX = 24;

/** How high the window is with the browser's own bar folded away; its class is in styles/index.css. */
function windowWithoutBar(): number {
	const probe = document.createElement('div');
	probe.className = 'window-without-bar';
	document.documentElement.append(probe);
	const height = probe.getBoundingClientRect().height;
	probe.remove();
	return height;
}

/** Whether a finger there draws something else than the page: a dialog, a box that scrolls by itself, a sheet. */
function notThePages(target: EventTarget | null): boolean {
	if (document.documentElement.hasAttribute('data-modal-open')) return true;
	for (let at = target as Element | null; at && at !== document.body; at = at.parentElement) {
		const { overflowY, touchAction } = getComputedStyle(at);
		if (touchAction === 'none') return true;
		if (/auto|scroll/.test(overflowY) && at.scrollHeight > at.clientHeight + 1) return true;
	}
	return false;
}

/**
 * Firefox 162 on Android, closed and opened again, keeps its bar in place, and yet lets a page scroll only
 * as far as if the bar had folded away: the last 57 to 75 px of every page were out of reach, and its last
 * words under our tab bar ("Come trattiamo i tuoi dati" by half, 97 pages measured on Android 9). There
 * the page gets as much room more at its end, which then stays below the window itself. Told by what is
 * measured: a finger drew the page up twice at the furthest it goes, the document goes on below the
 * window, and the browser's bar is still there. Where the bar folds, the first of the two folds it.
 *
 * Looked at as the finger leaves the page and again once the scrolling has ended: as it leaves, Firefox
 * often tells the page a place 9 to 18 px short of the one it stands at, and by that alone five fingers
 * on a short page gave it no room in 2 of 3 openings.
 *
 * The room goes as the bar does fold: the window grows by what the page loses, and its last line stays at
 * the window's foot. A keyboard leaves it, and a phone turned has it as high as the bar then is.
 */
export function keepEndInReach(): () => void {
	const root = document.documentElement;
	const body = document.body;
	let from: number | undefined;
	let triedBefore = false;
	/** A finger drew the page up, and has not been seen at the furthest. */
	let drew = false;
	/** Kept until the window changes: to measure it lays the page out. */
	let whole: number | undefined;
	const bar = () => (whole ??= windowWithoutBar()) - window.innerHeight;
	const resized = () => {
		triedBefore = false;
		whole = undefined;
		if (!body.style.paddingBlockEnd) return;
		const now = bar();
		if (now < KEYBOARD_OCCLUSION_THRESHOLD_PX)
			body.style.paddingBlockEnd = now > 2 ? `${now}px` : '';
	};
	const start = (event: TouchEvent) => {
		if (drew) triedBefore = drew = false;
		from =
			event.touches.length === 1 && !notThePages(event.target)
				? event.touches[0].clientY
				: undefined;
	};
	const end = (event: TouchEvent) => {
		const up = from === undefined ? 0 : from - event.changedTouches[0].clientY;
		from = undefined;
		if (up < DRAWN_UP_PX || pinched()) return;
		drew = true;
		look();
	};
	const look = () => {
		if (!drew) return;
		const below = root.scrollHeight - window.innerHeight - window.scrollY;
		// Near its end alone is there more to ask; a keyboard takes more than any bar.
		const near = below > 2 && below < KEYBOARD_OCCLUSION_THRESHOLD_PX;
		const stays = near && bar() > 2 && bar() < KEYBOARD_OCCLUSION_THRESHOLD_PX;
		const furthest = stays ? Math.max(0, root.scrollHeight - window.innerHeight - bar()) : 0;
		const outOfReach = stays && Math.abs(window.scrollY - furthest) <= 2;
		if (!outOfReach) return;
		if (triedBefore) body.style.paddingBlockEnd = `${bar()}px`;
		triedBefore = true;
		drew = false;
	};
	window.addEventListener('touchstart', start, { passive: true });
	window.addEventListener('touchend', end, { passive: true });
	window.addEventListener('scrollend', look);
	window.addEventListener('resize', resized);
	return () => {
		window.removeEventListener('touchstart', start);
		window.removeEventListener('touchend', end);
		window.removeEventListener('scrollend', look);
		window.removeEventListener('resize', resized);
		body.style.paddingBlockEnd = '';
	};
}
