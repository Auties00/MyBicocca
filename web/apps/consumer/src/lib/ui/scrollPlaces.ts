/*
 * Where the page and what scrolls in it stood. Wider, on a phone's side, they are shorter: the browser
 * cuts their scroll down to what fits, and gives nothing back as the phone stands upright again.
 */

/** A scroll counts once this old: the one the turning itself causes comes with it. */
const SETTLED = 150;
/** When to put them back: as the upright size lays out, and again once it has settled. */
const AFTER = [0, 60, 260, 520, 900];

interface Place {
	x: number;
	y: number;
}

/**
 * Remembers the places while `holding()` is false. `restore` puts them back once it is false
 * again, until the person scrolls or presses, or the address changes.
 */
export function keepScrollPlaces(holding: () => boolean) {
	const places = new Map<Element, Place>();
	let fresh = new Set<Element>();
	let timer: ReturnType<typeof setTimeout> | undefined;
	let after: ReturnType<typeof setTimeout>[] = [];
	let href = '';

	const settle = () => {
		if (!holding()) {
			if (location.href !== href) places.clear();
			href = location.href;
			for (const area of places.keys()) if (!area.isConnected) places.delete(area);
			for (const area of fresh) places.set(area, { x: area.scrollLeft, y: area.scrollTop });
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
	const letGo = () => {
		for (const one of after) clearTimeout(one);
		after = [];
	};
	const place = () => {
		if (holding() || location.href !== href) return;
		for (const [area, { x, y }] of places) {
			if (!area.isConnected || (area.scrollLeft === x && area.scrollTop === y)) continue;
			area.scrollTo({ left: x, top: y, behavior: 'instant' });
		}
	};
	const own = ['pointerdown', 'touchstart', 'wheel', 'keydown'];
	const options = { capture: true, passive: true };
	document.addEventListener('scroll', scrolled, options);
	for (const type of own) window.addEventListener(type, letGo, options);
	return {
		restore() {
			letGo();
			after = AFTER.map((delay) => setTimeout(place, delay));
		},
		stop() {
			letGo();
			clearTimeout(timer);
			document.removeEventListener('scroll', scrolled, options);
			for (const type of own) window.removeEventListener(type, letGo, options);
		}
	};
}
