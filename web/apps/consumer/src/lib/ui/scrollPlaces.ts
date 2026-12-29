/*
 * Where the page and what scrolls in it stood. Wider, on a phone's side, they are shorter: the browser
 * cuts their scroll down to what fits, and gives nothing back as the phone stands upright again.
 */

import { isTypingTarget } from './platform.ts';
import { visiblePart } from './viewport.ts';
import { visibleTop } from './visibleTop.ts';

/** A scroll counts once this old: the one the turning itself causes comes with it. */
const SETTLED = 150;
/** When to put them back: as the upright size lays out, and again once it has settled. */
const AFTER = [0, 60, 260, 520, 900];

interface Place {
	x: number;
	y: number;
	/** The field being filled in was out of sight there: the person had scrolled on. */
	past: boolean;
}

/**
 * Whether the field being filled in lies in what `area` shows; undefined where there is none in it.
 * The keyboard comes back later than the page (0.7 s on iOS 15.5), and a dialog then scrolls to it.
 */
function showsField(area: Element): boolean | undefined {
	const field = document.activeElement;
	if (!isTypingTarget(field) || !field || !area.contains(field)) return undefined;
	const { top, bottom } = field.getBoundingClientRect();
	let shown = area.getBoundingClientRect() as { top: number; bottom: number };
	if (area === document.scrollingElement) {
		const visible = visiblePart();
		const start = visibleTop(visible, window.scrollY);
		shown = { top: start, bottom: start + visible.height };
	}
	return top >= shown.top - 1 && bottom <= shown.bottom + 1;
}

/**
 * Remembers the places while `holding()` is false. `restore` puts them back once it is false
 * again, until the person scrolls or presses, or the address changes.
 */
export function keepScrollPlaces(holding: () => boolean) {
	/* Without a place: it has scrolled, but where to is not known yet. */
	const places = new Map<Element, Place | undefined>();
	let fresh = new Set<Element>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let after: ReturnType<typeof setTimeout>[] = [];
	let href = '';
	let restoring = false;

	let later: ReturnType<typeof setTimeout> | undefined;

	const remember = (area: Element) => {
		/*
		 * In a low dialog it scrolls with what holds it for now and says 0, with no word of it. The browser
		 * knows its place, and gives it back as the keyboard goes.
		 */
		if (area !== document.scrollingElement && getComputedStyle(area).overflowY === 'visible') {
			if (!places.has(area)) places.set(area, undefined);
			return;
		}
		const past = showsField(area) === false;
		places.set(area, { x: area.scrollLeft, y: area.scrollTop, past });
	};
	const settle = () => {
		/* What scrolls while the places are put back may be cut down yet: `placed` looks at the end. */
		if (restoring) return;
		if (!holding()) {
			if (location.href !== href) places.clear();
			href = location.href;
			for (const area of places.keys()) if (!area.isConnected) places.delete(area);
			for (const area of fresh) {
				if (!area.isConnected) continue;
				remember(area);
			}
		}
		fresh = new Set();
	};
	const scrolled = (event: Event) => {
		const area = event.target === document ? document.scrollingElement : event.target;
		if (!(area instanceof Element) || holding()) return;
		fresh.add(area);
		clearTimeout(timer);
		timer = setTimeout(settle, SETTLED);
	};
	/*
	 * As the keyboard goes, a low dialog gives the scrolling back to a part of it, and the browser puts that
	 * where it stood without a word of it: the place known was an older one (0 for 220), and the turn went there.
	 */
	const resized = () => {
		if (holding()) return;
		clearTimeout(later);
		later = setTimeout(() => {
			if (restoring || holding() || location.href !== href) return;
			/* What has just scrolled counts by itself, in a moment. */
			for (const area of places.keys()) if (area.isConnected && !fresh.has(area)) remember(area);
		}, SETTLED);
	};
	const letGo = () => {
		for (const one of after) clearTimeout(one);
		after = [];
		restoring = false;
	};
	const place = () => {
		if (holding() || location.href !== href) return;
		for (const [area, known] of places) {
			if (!known || !area.isConnected) continue;
			const { x, y, past } = known;
			if (area.scrollLeft === x && area.scrollTop === y) continue;
			const { scrollLeft: left, scrollTop: top } = area;
			const shown = !past && showsField(area);
			area.scrollTo({ left: x, top: y, behavior: 'instant' });
			if (shown && !showsField(area)) area.scrollTo({ left, top, behavior: 'instant' });
		}
	};
	/** From here on the places are the ones the person sees. */
	const placed = () => {
		letGo();
		if (!holding()) for (const area of places.keys()) fresh.add(area);
		settle();
	};
	const own = ['pointerdown', 'touchstart', 'wheel', 'keydown'];
	const options = { capture: true, passive: true };
	document.addEventListener('scroll', scrolled, options);
	const windows = [window, window.visualViewport];
	for (const one of windows) one?.addEventListener('resize', resized);
	for (const type of own) window.addEventListener(type, letGo, options);
	return {
		restore() {
			letGo();
			restoring = true;
			after = AFTER.map((delay) => setTimeout(place, delay));
			after.push(setTimeout(placed, AFTER[AFTER.length - 1]));
		},
		stop() {
			letGo();
			clearTimeout(timer);
			clearTimeout(later);
			document.removeEventListener('scroll', scrolled, options);
			for (const one of windows) one?.removeEventListener('resize', resized);
			for (const type of own) window.removeEventListener(type, letGo, options);
		}
	};
}
