/*
 * Where the page and what scrolls in it stood. Wider, on a phone's side, they are shorter: the browser
 * cuts their scroll down to what fits, and gives nothing back as the phone stands upright again.
 */

import { NOT_TURNED_PX } from './phoneTurned.ts';
import { isTypingTarget } from './platform.ts';
import { visiblePart } from './viewport.ts';
import { visibleTop } from './visibleTop.ts';

/** A scroll counts once this old: the one the turning itself causes comes with it. */
const SETTLED = 150;
/** When to put them back: as the upright size lays out, and again once it has settled. */
const AFTER = [0, 60, 260, 520, 900];
/**
 * How long after the turn the browser may still scroll back to where the turn had put the page. Safari 27.2
 * did 1.1 s after its window was upright, long after the page stood in its place again (189, then 428).
 */
const LATE = 2500;
/**
 * How long before the app hears of a turn the page may have been laid out for it. The views iOS 27.2 opens
 * inside other apps do so up to 0.5 s before, and scroll the page themselves then: the places are the ones
 * from before the page grew wider. Who scrolled is not asked: a screen reader, a scrollbar or a jump to a
 * link tell of no input, and a thumb may rest on the screen as the phone turns.
 */
const TURNING = 2000;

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
 * Remembers the places while `holding()` is false. `hold` is for when it turns true, `restore` puts them
 * back once it is false again, until the person scrolls or presses, or the address changes.
 */
export function keepScrollPlaces(holding: () => boolean) {
	/* Without a place: it has scrolled, but where to is not known yet. */
	const places = new Map<Element, Place | undefined>();
	/* What has just scrolled, and where to by the last word of it. */
	let fresh = new Map<Element, Place | undefined>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let after: ReturnType<typeof setTimeout>[] = [];
	let href = location.href;
	let restoring = false;
	/* Where the turn itself had put things, and until when a scroll to there is the browser's. */
	let astray = new Map<Element, Set<string>>();
	let astrayUntil = 0;
	let wide = document.documentElement.clientWidth;
	/* The places from before the page last grew wider, and when it did. */
	let before: typeof places | undefined;
	let grewAt = -Infinity;

	let later: ReturnType<typeof setTimeout> | undefined;

	const placeOf = (area: Element): Place | undefined => {
		/*
		 * In a low dialog it scrolls with what holds it for now and says 0, with no word of it. The browser
		 * knows its place, and gives it back as the keyboard goes.
		 */
		if (area !== document.scrollingElement && getComputedStyle(area).overflowY === 'visible')
			return undefined;
		return { x: area.scrollLeft, y: area.scrollTop, past: showsField(area) === false };
	};
	const remember = (area: Element, place = placeOf(area)) => {
		if (place || !places.has(area)) places.set(area, place);
	};
	const takeFresh = () => {
		if (location.href !== href) {
			/* The page itself is where it last said, at any address: it tells of every scroll. */
			for (const area of places.keys()) if (area !== document.scrollingElement) places.delete(area);
		}
		href = location.href;
		for (const area of places.keys()) if (!area.isConnected) places.delete(area);
		for (const [area, place] of fresh) if (area.isConnected) remember(area, place);
	};
	const settle = () => {
		/* What scrolls while the places are put back may be cut down yet: `placed` looks at the end. */
		if (restoring) return;
		if (!holding()) takeFresh();
		fresh = new Map();
	};
	/** Before anything is remembered at another width: a page grown wider may be the first of a turn. */
	const lookAtWidth = () => {
		const now = document.documentElement.clientWidth;
		const grown = now > wide + NOT_TURNED_PX;
		wide = now;
		if (!grown) return;
		if (Date.now() - grewAt >= TURNING) {
			if (!restoring) takeFresh();
			before = new Map(places);
		}
		grewAt = Date.now();
		fresh = new Map();
	};
	/** The width as it is now is the upright one. */
	const standsUpright = () => {
		wide = document.documentElement.clientWidth;
		grewAt = -Infinity;
	};
	const spot = (area: Element) => `${area.scrollLeft} ${area.scrollTop}`;
	/** Once for each place: who goes there a second time wants to be there. Another page may stand there at once. */
	const wentAstray = (area: Element) =>
		!restoring &&
		location.href === href &&
		Date.now() < astrayUntil &&
		astray.get(area)?.delete(spot(area)) === true;
	const scrolled = (event: Event) => {
		const area = event.target === document ? document.scrollingElement : event.target;
		if (!(area instanceof Element) || holding()) return;
		lookAtWidth();
		if (wentAstray(area)) return putBack(area);
		fresh.set(area, placeOf(area));
		clearTimeout(timer);
		timer = setTimeout(settle, SETTLED);
	};
	/*
	 * As the keyboard goes, a low dialog gives the scrolling back to a part of it, and the browser puts that
	 * where it stood without a word of it: the place known was an older one (0 for 220), and the turn went there.
	 */
	const resized = () => {
		if (holding()) return;
		lookAtWidth();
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
		if (restoring && !holding()) standsUpright();
		restoring = false;
	};
	const putBack = (area: Element) => {
		const known = places.get(area);
		if (!known || !area.isConnected || location.href !== href) return;
		const { x, y, past } = known;
		if (area.scrollLeft === x && area.scrollTop === y) return;
		if (restoring) astray.set(area, (astray.get(area) ?? new Set()).add(spot(area)));
		const { scrollLeft: left, scrollTop: top } = area;
		const shown = !past && showsField(area);
		area.scrollTo({ left: x, top: y, behavior: 'instant' });
		if (shown && !showsField(area)) area.scrollTo({ left, top, behavior: 'instant' });
	};
	const place = () => {
		if (!holding()) for (const area of places.keys()) putBack(area);
	};
	/** From here on the places are the ones the person sees. */
	const placed = () => {
		letGo();
		if (!holding()) for (const area of places.keys()) fresh.set(area, placeOf(area));
		settle();
	};
	const personActs = () => {
		astray.clear();
		letGo();
	};
	const own = ['pointerdown', 'touchstart', 'wheel', 'keydown'];
	const options = { capture: true, passive: true };
	/* It may never scroll before the first turn. */
	if (document.scrollingElement) remember(document.scrollingElement);
	document.addEventListener('scroll', scrolled, options);
	const windows = [window, window.visualViewport];
	for (const one of windows) one?.addEventListener('resize', resized);
	for (const type of own) window.addEventListener(type, personActs, options);
	return {
		hold() {
			lookAtWidth();
			if (!before || Date.now() - grewAt >= TURNING) return;
			places.clear();
			for (const [area, place] of before) places.set(area, place);
		},
		restore() {
			letGo();
			standsUpright();
			restoring = true;
			astray = new Map();
			astrayUntil = Date.now() + LATE;
			after = AFTER.map((delay) => setTimeout(place, delay));
			after.push(setTimeout(placed, AFTER[AFTER.length - 1]));
		},
		stop() {
			letGo();
			clearTimeout(timer);
			clearTimeout(later);
			document.removeEventListener('scroll', scrolled, options);
			for (const one of windows) one?.removeEventListener('resize', resized);
			for (const type of own) window.removeEventListener(type, personActs, options);
		}
	};
}
