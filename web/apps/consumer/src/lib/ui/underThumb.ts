import type { Attachment } from 'svelte/attachments';
import { containersHoldFixed, outermostContainer } from './overPage.ts';
import {
	KEYBOARD_OCCLUSION_THRESHOLD_PX,
	onViewportChange,
	pinchScale,
	windowHeight
} from './viewport.ts';

/** More than a scrollbar takes, less than any browser's own bar. */
const BROWSERS_BAR = 30;

/** Whether this browser misplaces the taps, once a bar has shown it. */
let misplaced = false;

/** The window's two heights at which a bar was last found where it is seen. */
let soundAt = '';

/** The copies that hold a bar's contents, by the bar. */
const copies = new WeakMap<HTMLElement, HTMLElement>();

/** Whether `node` is one of the bar's own, wherever its contents are. */
export const inBar = (bar: HTMLElement, node: Node | null): boolean =>
	bar.contains(node) || !!copies.get(bar)?.contains(node);

/**
 * For a bar that sticks to the window's foot (`position: sticky`; part of `pinIfRoom`). Once Firefox on
 * Android has folded its own bar away it draws ours at the new foot, but goes on taking taps for it where
 * it stood, 49 px higher: one on the quiz's last answer in sight pressed "Avanti", and one on the bar's
 * lower half the page behind it (Firefox 115, real taps, run 52931474661; 144 does not do it). What is
 * `fixed` it takes where it is seen.
 *
 * So there, and only once the bar itself has shown the fault, what is in the bar goes into a copy of it
 * that is fixed at the foot, while the bar keeps its place in the page unseen. Where that place comes into
 * sight (the end of a page), and while the keyboard is there, the contents are back in it. The bar's
 * element never leaves: Svelte removes a block by the next siblings of its first element.
 */
export const underThumb: Attachment<HTMLElement> = (bar) => {
	if (typeof CSS === 'undefined' || !CSS.supports?.('-moz-appearance', 'none')) return;
	const root = document.documentElement;
	/** The copy, while it holds the contents. */
	let copy: HTMLElement | undefined;
	/** How far over the foot it sticks; nothing where its style doesn't make it stick. */
	let gap: number | undefined;

	const move = (to: HTMLElement, from: HTMLElement) => {
		const active = document.activeElement;
		const focused = active instanceof HTMLElement && from.contains(active) ? active : undefined;
		to.append(...from.childNodes);
		// Moved, the element with the focus has lost it.
		focused?.focus({ preventScroll: true });
	};

	const back = () => {
		if (!copy) return;
		sizes?.unobserve(copy);
		move(bar, copy);
		copy.remove();
		copy = undefined;
		copies.delete(bar);
		bar.style.removeProperty('visibility');
		bar.style.removeProperty('block-size');
		stand();
	};

	/** In its place in the page, which nothing holds it to but its style. */
	const stand = () => {
		bar.style.position = 'relative';
		bar.style.inset = '0';
	};

	const away = (left: number, width: number, end: number) => {
		if (!copy) {
			copy = bar.cloneNode(false) as HTMLElement;
			copy.removeAttribute('id');
			copies.set(bar, copy);
			const container = containersHoldFixed() ? outermostContainer(bar) : undefined;
			(container ?? bar).after(copy);
			move(copy, bar);
			bar.style.visibility = 'hidden';
			// Its `bottom` stays to be read, for the page's scroll padding (roomAtEnd).
			bar.style.position = 'static';
			bar.style.removeProperty('inset');
			sizes?.observe(copy);
		}
		copy.className = bar.className;
		const { style } = copy;
		style.position = 'fixed';
		style.inset = `auto auto ${end}px ${left}px`;
		style.inlineSize = `${width}px`;
		style.margin = '0';
		const height = `${copy.offsetHeight}px`;
		// Asked at every step of a scroll, and roomAtEnd hears of each writing.
		if (bar.style.blockSize !== height) bar.style.blockSize = height;
	};

	/**
	 * The keyboard is there with the browser's bar away: Firefox 115 leaves what is fixed behind it, and
	 * lifted over it no longer draws what changes there (a tablet, 31 pictures of 31, run 53012574678).
	 */
	const keyboard = () => windowHeight() - window.innerHeight > KEYBOARD_OCCLUSION_THRESHOLD_PX;

	/** By where the bar's own place in the page is. */
	const place = () => {
		if (gap === undefined || pinchScale() > 1) return;
		const own = bar.getBoundingClientRect();
		// At the end of a page its place and the foot are the same, but for a part of a pixel.
		if (keyboard() || own.bottom <= windowHeight() - gap - 1) back();
		else away(own.left, own.width, gap);
		// What it wrote itself is no news.
		marks.takeRecords();
	};

	const heights = () => `${windowHeight()}/${root.clientHeight}/${window.innerHeight}`;
	const tallest = () => Math.max(windowHeight(), window.innerHeight);
	/** What it was last placed by; another bar may have shown the fault since. */
	let followed = '';
	const now = () => `${heights()} ${misplaced}`;

	/**
	 * The browser's bar is away and no keyboard is there, nor on its way: then a bar can be judged. Where it
	 * stopped a few pixels short of away, as after writing, only `innerHeight` tells: what is fixed is still
	 * laid out by the lower height (Firefox 128, 7 rounds of 10, run 53019433575).
	 */
	const asked = () => {
		const folded = tallest() - root.clientHeight;
		if (folded < BROWSERS_BAR || folded > KEYBOARD_OCCLUSION_THRESHOLD_PX || keyboard())
			return false;
		return heights() !== soundAt;
	};

	/** Sticks it to the foot of the window as it was before the browser's bar went? */
	const judge = (end: number) => {
		if (!asked()) return;
		const { bottom } = bar.getBoundingClientRect();
		const low = Math.abs(bottom - (root.clientHeight - end)) < 2;
		// Told up to 13 px too small, too.
		const over = bottom - (tallest() - end);
		const full = over > -2 && over < BROWSERS_BAR;
		// Asked at every step of a scroll: only at a foot is it worth laying the page out for.
		if (!low && !full) return;
		bar.style.position = 'static';
		const own = bar.getBoundingClientRect().bottom;
		bar.style.removeProperty('position');
		// In its own place it says nothing.
		if (own < bottom + 2) return;
		if (low) misplaced = true;
		else soundAt = heights();
	};

	const free = () => {
		bar.style.removeProperty('position');
		bar.style.removeProperty('inset');
	};

	const follow = () => {
		if (pinchScale() > 1) return;
		// As its style says, which changes with the window and the bar's marks.
		free();
		const { position, bottom } = getComputedStyle(bar);
		gap = undefined;
		if (position === 'sticky') {
			if (!misplaced) judge(parseFloat(bottom));
			if (misplaced) gap = parseFloat(bottom);
		}
		followed = now();
		if (gap === undefined) {
			back();
			free();
			marks.takeRecords();
			return;
		}
		if (copy) bar.style.position = 'static';
		else stand();
		place();
	};

	/** The heights may settle after the last resize, as a keyboard goes: asked again until it has shown. */
	const look = () => {
		if (now() !== followed || (gap === undefined && !misplaced && asked())) follow();
		else place();
	};

	const sizes = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(place);
	sizes?.observe(bar);
	const marks: MutationObserver = new MutationObserver(follow);
	// Its style too: what of the quiz's row stays in sight is written there.
	marks.observe(bar, { attributeFilter: ['class', 'data-unpinned', 'style'] });
	window.addEventListener('resize', follow);
	window.addEventListener('scroll', look, { passive: true });
	const stopLooks = onViewportChange(look);
	follow();
	return () => {
		back();
		free();
		sizes?.disconnect();
		marks.disconnect();
		window.removeEventListener('resize', follow);
		window.removeEventListener('scroll', look);
		stopLooks();
	};
};
