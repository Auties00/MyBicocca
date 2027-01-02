import { untrack } from 'svelte';
import {
	isPhone,
	isPhoneTurned,
	isSideways,
	liesByWindow,
	NARROWEST,
	NOT_TURNED_PX,
	screenFacts,
	shortSide,
	type ScreenFacts
} from './phoneTurned.ts';

/** When to look again after a change: some browsers tell the window's new size only a moment later. */
const LOOK_AGAIN = [0, 100, 300, 1000];
/** How long a window too wide for an upright phone waits for the screen's word. */
const EARLY = 700;
/** How long the message stays at most for a window that has not turned back yet. */
const COVERED_BACK = 1000;
/** How long the page stays held at most once its window is upright: a lost place is better than that. */
const QUERIES_LATE = 500;

/**
 * `turned`: a phone on its side. `returning`: its screen or its window is upright again, the other not
 * yet. Firefox takes 0.2 to 0.7 s for the window on an emulator, and nothing says it can't take longer;
 * iOS 15.5 with the keyboard up calls the window upright for 0.3 s in the middle of the turn. `early`:
 * the window is wide and the screen has not said why. Where Firefox never says it, the window is
 * believed after the same time (`liesByWindow`).
 */
type Stand = 'upright' | 'turned' | 'returning' | 'early';

class TurnedPhone {
	/** The window's width when it was last upright, and while it was turned: 0 where it never was. */
	#width = 0;
	#turnedWidth = 0;
	#early = false;
	#earlyTimer: ReturnType<typeof setTimeout> | undefined;
	/** The window is believed over the screen, for as long as it looks like a turned phone's. */
	#believed = false;
	#believeTimer: ReturnType<typeof setTimeout> | undefined;
	#backTimer: ReturnType<typeof setTimeout> | undefined;
	#queriesTimer: ReturnType<typeof setTimeout> | undefined;
	#frame = 0;
	/* Only tells readers to look again: what they get is the window's own answer at that moment. */
	#stand = $state<Stand>(this.#ask());
	#covered = $state(false);

	/** Whether the message covers the page. */
	get covering(): boolean {
		void this.#stand;
		const stand = this.#ask();
		return stand === 'turned' || (stand === 'returning' && this.#covered);
	}

	/** Whether the page keeps what it had upright: until the window itself stands upright again. */
	get holding(): boolean {
		void this.#stand;
		return this.#ask() !== 'upright';
	}

	#ask(): Stand {
		if (typeof window === 'undefined') return 'upright';
		const facts = screenFacts();
		if (isPhoneTurned(facts)) return 'turned';
		const lies = liesByWindow(facts);
		if (lies && this.#believed) return 'turned';
		if (lies && this.#turnedWidth === 0) return 'early';
		if (!isPhone(facts)) return 'upright';
		if (this.#turnedWidth > 0) return 'returning';
		return this.#early ? 'early' : 'upright';
	}

	/** Turned so far, and not yet back: see `look` for how that ends once the window stands upright. */
	#stillLies(facts: ScreenFacts): boolean {
		if (this.#turnedWidth === 0 || innerHeight >= innerWidth) return false;
		return innerWidth === this.#turnedWidth || innerWidth > this.#widestUpright(facts);
	}

	/**
	 * What the page asks of its width (media.ts): whether it has the upright answer again. Asked of the
	 * very same queries, for Safari's follow the window a moment later (30 to 40 ms on iOS 15.5 and 17.5)
	 * while a new query knows at once. Let go before, the page would swap to its wide parts and back,
	 * and lose its place.
	 */
	#queriesSettled = () => true;

	waitFor(settled: () => boolean) {
		this.#queriesSettled = settled;
	}

	#widestUpright(facts: ScreenFacts): number {
		return Math.max(shortSide(facts), NARROWEST, this.#width) + NOT_TURNED_PX;
	}

	/**
	 * Counts from when a window lies and the screen says upright, after a turn as well: one turned back
	 * follows within that time. A video that leaves full screen on a phone still on its side makes
	 * Firefox's window stand for 0.1 to 0.2 s, and then lie again: that is no turn back.
	 */
	#watchWindow() {
		const facts = screenFacts();
		if (isPhoneTurned(facts) || !liesByWindow(facts)) {
			clearTimeout(this.#believeTimer);
			this.#believeTimer = undefined;
			this.#believed = false;
			return;
		}
		this.#believeTimer ??= setTimeout(() => {
			this.#believed = true;
			this.look();
		}, EARLY);
	}

	look() {
		this.#watchWindow();
		const before = this.#stand;
		const now = this.#ask();
		if (now === 'turned') this.#turnedWidth = innerWidth;
		if (now === 'upright') this.#turnedWidth = 0;
		if (now !== before) {
			clearTimeout(this.#backTimer);
			this.#covered = now === 'turned' || now === 'returning';
			if (now === 'returning')
				this.#backTimer = setTimeout(() => (this.#covered = false), COVERED_BACK);
		}
		this.#endHold(now === 'returning' && !this.#stillLies(screenFacts()));
		this.#stand = now;
		this.#keepWidth(now);
	}

	/**
	 * The window stands upright again: the page shows, and is held until its queries say so too and it
	 * was drawn like that once.
	 */
	#endHold(stands: boolean) {
		if (!stands) {
			clearTimeout(this.#queriesTimer);
			if (this.#frame) cancelAnimationFrame(this.#frame);
			this.#queriesTimer = undefined;
			this.#frame = 0;
			return;
		}
		this.#covered = false;
		const letGo = () => {
			this.#turnedWidth = 0;
			this.look();
		};
		this.#queriesTimer ??= setTimeout(letGo, QUERIES_LATE);
		if (this.#frame || !untrack(this.#queriesSettled)) return;
		this.#frame = requestAnimationFrame(() => (this.#frame = requestAnimationFrame(letGo)));
	}

	/** For a new width of the window: before the queries of media.ts hear of it, as `resize` comes first. */
	wait() {
		clearTimeout(this.#earlyTimer);
		const facts = screenFacts();
		/* No wider than it was upright: a split screen, or upright again. */
		this.#early = this.#width > 0 && isPhone(facts) && innerWidth > this.#widestUpright(facts);
		if (!this.#early) return;
		this.#earlyTimer = setTimeout(() => {
			this.#early = false;
			this.look();
		}, EARLY);
	}

	/**
	 * The page keeps its upright width as well (TurnPhone.svelte): pages that measure themselves would
	 * swap their parts too, and a list wrapped anew has another height to scroll.
	 */
	#keepWidth(stand: Stand) {
		const root = document.documentElement;
		const facts = screenFacts();
		if (stand !== 'upright') {
			root.style.setProperty('--upright-width', `${this.#width || shortSide(facts)}px`);
			root.setAttribute('data-upright-width', '');
			return;
		}
		root.style.removeProperty('--upright-width');
		root.removeAttribute('data-upright-width');
		/* The screen turned already, the window about to: what it says now may be either width. */
		if (!isPhone(facts) || !isSideways(facts)) this.#width = root.clientWidth;
	}
}

export const phoneTurned = new TurnedPhone();

/**
 * Follows the screen as it turns, folds and unfolds. Folding changes only its size, with no word of
 * the orientation. Call once, for as long as the app runs.
 */
export function followPhone(): () => void {
	let timers: ReturnType<typeof setTimeout>[] = [];
	const look = () => {
		// Untracked: Firefox can end the script of a page it is leaving inside a computation, which then counts
		// as still under way, and Svelte lets no state be set then (data/cutShort.svelte.ts; most likely what
		// Firefox 120 threw from here, `state_unsafe_mutation`, CI run 53017330283).
		untrack(() => phoneTurned.look());
		for (const timer of timers) clearTimeout(timer);
		timers = LOOK_AGAIN.map((delay) => setTimeout(() => phoneTurned.look(), delay));
	};
	let width = window.innerWidth;
	const resized = () => {
		if (window.innerWidth !== width) phoneTurned.wait();
		width = window.innerWidth;
		look();
	};
	const orientation = window.screen.orientation as ScreenOrientation | undefined;
	const lying = window.matchMedia('(orientation: landscape)');
	lying.addEventListener('change', look);
	window.addEventListener('resize', resized);
	window.addEventListener('orientationchange', look);
	orientation?.addEventListener?.('change', look);
	document.addEventListener('fullscreenchange', look);
	document.addEventListener('visibilitychange', look);
	look();
	return () => {
		for (const timer of timers) clearTimeout(timer);
		lying.removeEventListener('change', look);
		window.removeEventListener('resize', resized);
		window.removeEventListener('orientationchange', look);
		orientation?.removeEventListener?.('change', look);
		document.removeEventListener('fullscreenchange', look);
		document.removeEventListener('visibilitychange', look);
	};
}
