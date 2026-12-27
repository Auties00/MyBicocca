/* eslint-disable svelte/prefer-svelte-reactivity -- bookkeeping that nothing renders */
import type { Print } from './model.svelte.ts';

/** How the phone app moves a beacon between its list and its details. */
export const FLIGHT_MS = 450;
/** The side of the square a beacon has in its details, in pixels. */
export const HERO = 164;

/** cubic-bezier(0.4, 0, 0.2, 1), the phone app's FastOutSlowIn. */
export function ease(x: number): number {
	if (x <= 0) return 0;
	if (x >= 1) return 1;
	let [low, high] = [0, 1];
	let t = x;
	for (let i = 0; i < 18; i++) {
		const at = 3 * (1 - t) * (1 - t) * t * 0.4 + 3 * (1 - t) * t * t * 0.2 + t * t * t;
		if (at < x) low = t;
		else high = t;
		t = (low + high) / 2;
	}
	return 3 * (1 - t) * t * t + t * t * t;
}

/** A square on the page: its middle and its side. */
export interface Spot {
	x: number;
	y: number;
	size: number;
	/** What it is inside of scrolls between these, top and bottom. */
	clip?: [number, number];
}

export type Way = 'row' | 'mark';

export interface Subject {
	id: string;
	print: Print;
	off: boolean;
}

export interface Flyer extends Subject {
	way: Way;
	/** 0 at its row or mark, 1 in the details. */
	progress: number;
	opening: boolean;
	/** How far the halo is turned in the details. */
	spin: number;
	/** Where it is drawn now. */
	x: number;
	y: number;
	size: number;
	clip: [number, number];
	/** On its way out without a place to go back to. */
	fading: boolean;
}

interface Tween {
	from: number;
	began: number;
	ms: number;
	row: Spot | null;
	hero: Spot;
}

export const spotOf = (node: Element, share = 1): Spot => {
	const { left, top, width, height } = node.getBoundingClientRect();
	return { x: left + width / 2, y: top + height / 2, size: Math.min(width, height) * share };
};

/** Whether a spot's middle can be seen between two edges. */
const seen = (spot: Spot, [top, bottom]: [number, number]) => spot.y > top && spot.y < bottom;

const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Flies beacons between a row or map mark and their details. Several can be under way: opening one
 * while another still lands sends that one back from wherever it is.
 */
export class Flights {
	flyers = $state.raw<readonly Flyer[]>([]);
	readonly #who = $derived(this.flyers.map((f) => `${f.way} ${f.id}`).join('\n'));
	/** "row b1" for each beacon under way. Unlike the flyers, it doesn't change on every frame. */
	readonly aloft: ReadonlySet<string> = $derived(new Set(this.#who.split('\n')));
	/** The beacon whose details are open. */
	open: string | null = null;
	/** Where the next beacon is opened from. */
	way: Way = 'row';
	/** Set by the parts of the page a beacon can start or land on. */
	markOf: ((id: string) => Spot | null) | null = null;
	hero: { node: HTMLElement; scroller: HTMLElement } | null = null;
	spin = 0;
	/** Shows the details without a flight, for when there is nowhere to fly from. */
	arrivedPlainly = $state.raw<string | null>(null);

	readonly #rows = new Map<string, HTMLElement>();
	#list: HTMLElement | null = null;
	readonly #tweens = new Map<string, Tween>();
	#frame = 0;

	/** A list's scrolling part, for as long as it is on the page. */
	list = (node: HTMLElement) => {
		this.#list = node;
		return () => {
			if (this.#list === node) this.#list = null;
		};
	};

	/** A beacon's picture in the list. */
	row = (id: string) => (node: HTMLElement) => {
		this.#rows.set(id, node);
		return () => {
			if (this.#rows.get(id) === node) this.#rows.delete(id);
		};
	};

	readonly #flying = (id: string) => this.flyers.find((f) => f.id === id);

	/** To be told before the page changes, while the old details can still be measured. */
	go(to: Subject | null): void {
		if ((to?.id ?? null) === this.open) return;
		if (this.open) this.#close(this.open);
		this.open = to?.id ?? null;
		this.arrivedPlainly = null;
		if (to) this.#open(to);
	}

	#known: Subject | null = null;
	/** Where the open beacon came from, and goes back to. */
	#from: Way = 'row';

	#open(subject: Subject): void {
		this.#known = subject;
		this.spin = 0;
		const under = this.#flying(subject.id);
		if (under) {
			this.#from = under.way;
			this.#set(subject.id, { ...subject, opening: true, fading: false });
			this.#tween(subject.id, under.progress, under.way, true);
			return;
		}
		this.#from = this.way;
		const start = this.#start(subject.id);
		if (still() || !start) {
			this.arrivedPlainly = subject.id;
			return;
		}
		this.flyers = [...this.flyers, this.#flyer(subject, start.way, 0, true, start.spot)];
		this.#tween(subject.id, 0, start.way, true);
	}

	#close(id: string): void {
		const under = this.#flying(id);
		if (under) {
			this.#set(id, { opening: false });
			this.#tween(id, under.progress, under.way, false);
			return;
		}
		const subject = this.#known;
		const hero = this.#heroSpot();
		const start = this.#start(id);
		if (still() || !subject || !hero || !start) return;
		const flyer = this.#flyer(subject, start.way, 1, false, hero);
		this.flyers = [...this.flyers, { ...flyer, spin: this.spin }];
		this.#tween(id, 1, start.way, false, hero);
	}

	/** Its row or mark, whichever it came from, or the other one if that can't be seen. */
	#start(id: string): { way: Way; spot: Spot } | null {
		for (const way of [this.#from, this.#from === 'row' ? 'mark' : 'row'] as const) {
			const spot = this.#spot(id, way);
			if (spot) return { way, spot };
		}
		return null;
	}

	#spot(id: string, way: Way): Spot | null {
		if (way === 'mark') return this.markOf?.(id) ?? null;
		const node = this.#rows.get(id);
		if (!node || !this.#list) return null;
		const { top, bottom } = this.#list.getBoundingClientRect();
		const spot = spotOf(node);
		return spot.size > 0 && seen(spot, [top, bottom]) ? { ...spot, clip: [top, bottom] } : null;
	}

	#heroSpot(): Spot | null {
		if (!this.hero) return null;
		const { top, bottom } = this.hero.scroller.getBoundingClientRect();
		const spot = spotOf(this.hero.node);
		return spot.size > 0 && seen(spot, [top, bottom]) ? { ...spot, clip: [top, bottom] } : null;
	}

	#flyer(subject: Subject, way: Way, progress: number, opening: boolean, at: Spot): Flyer {
		const clip = at.clip ?? [0, innerHeight];
		return { ...subject, way, progress, opening, spin: 0, fading: false, ...at, clip };
	}

	#set(id: string, change: Partial<Flyer>): void {
		this.flyers = this.flyers.map((f) => (f.id === id ? { ...f, ...change } : f));
	}

	#tween(
		id: string,
		from: number,
		way: Way,
		opening: boolean,
		hero = this.#tweens.get(id)?.hero
	): void {
		this.#tweens.set(id, {
			from,
			began: performance.now(),
			// Turned back halfway, there is less of the way left.
			ms: FLIGHT_MS * Math.max(0.45, opening ? 1 - from : from),
			row: this.#spot(id, way),
			hero: hero ?? { x: innerWidth - 100, y: 200, size: HERO }
		});
		this.#frame ||= requestAnimationFrame(this.#step);
	}

	#step = (now: number): void => {
		this.#frame = 0;
		this.flyers = this.flyers.flatMap((flyer): Flyer[] => {
			const tween = this.#tweens.get(flyer.id)!;
			const to = flyer.opening ? 1 : 0;
			const t = Math.min(Math.max((now - tween.began) / tween.ms, 0), 1);
			const p = tween.from + (to - tween.from) * ease(t);
			if (t >= 1) {
				this.#tweens.delete(flyer.id);
				return [];
			}
			// Both ends may move meanwhile: a list scrolls, the map pans.
			tween.row = this.#spot(flyer.id, flyer.way) ?? tween.row;
			if (this.open === flyer.id) tween.hero = this.#heroSpot() ?? tween.hero;
			const [a, b] = [tween.row ?? tween.hero, tween.hero];
			const mix = (m: number, n: number) => m + (n - m) * p;
			const whole: [number, number] = [0, innerHeight];
			const [from, into] = [a.clip ?? whole, b.clip ?? whole];
			return [
				{
					...flyer,
					progress: p,
					x: mix(a.x, b.x),
					y: mix(a.y, b.y),
					size: mix(a.size, b.size),
					clip: [mix(from[0], into[0]), mix(from[1], into[1])],
					fading: !flyer.opening && !this.#spot(flyer.id, flyer.way)
				}
			];
		});
		if (this.flyers.length > 0) this.#frame = requestAnimationFrame(this.#step);
	};

	stop(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#tweens.clear();
		this.flyers = [];
	}
}
