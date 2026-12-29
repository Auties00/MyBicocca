import { reducedMotion } from './media.ts';
import { isTypingTarget } from './platform.ts';
import {
	KEYBOARD_OCCLUSION_THRESHOLD_PX,
	onViewportChange,
	pinchScale,
	visiblePart
} from './viewport.ts';

/**
 * With the keyboard up, Safari on iOS 26 takes every finger from up to 18 px above the end of the visible
 * part down to its keys, over the whole width: the keyboard closes and the page hears nothing of it.
 * (Measured on 26.5: 12 px above the end is Safari's, 18 px above it the page's.)
 */
const SAFARIS = 18;

/** What stays free between the field and the bar. */
const APART = 8;

/** How long nothing moves before the bar does: Safari pushes the page in steps as its keyboard comes. */
const SETTLED_MS = 150;

const RISES_MS = 200;

/**
 * Safari brings the next field to where the last one was in 250 ms, `ease-in-out`, but tells the page at
 * once where that ends. Begun this far on its way, a bar going against it stays within 4 px of its place
 * (measured in films of 26.5).
 */
const SLIDES_MS = 250;
const SLID_MS = 12;

/** From this width on Safari's bar stands above the page. */
const PHONE_BELOW = 600;

/** The two together are Safari on iOS from 26 on. */
const safariTakesFingers = () =>
	typeof CSS !== 'undefined' &&
	!!CSS.supports?.('-webkit-touch-callout', 'none') &&
	CSS.supports('anchor-name', '--a');

/** The lowest edge of what there is to press in `part`, if anything. */
function pressedDownTo(part: Element): number {
	const edges = [...part.querySelectorAll<HTMLElement>('button, a')]
		.filter((button) => button.offsetHeight > 0)
		.map((button) => button.getBoundingClientRect().bottom);
	return Math.max(-Infinity, ...edges);
}

/**
 * Raises the quiz's row over the keyboard of iOS 26 (part of `pinIfRoom`, where answers are written over
 * the bar). There `position: sticky` holds to the end of the window, which Safari may leave behind its
 * keyboard: after a one-line answer all of the quiz's row stood there, and what stood just above the keys
 * had no press. While a field is filled in, the bar rises until all there is to press in it is Safari's
 * no more; without room for that, as much as the part marked `data-foremost` needs (the notice of a failed
 * save); without room for that either it stays where it is. Room is what is left under the field, and
 * under its question in a quiz.
 *
 * Calm before exact: it moves once all is still and no finger is down. Until the keyboard closes, the
 * notice comes or goes or the student scrolls, it only gives way, from the whole bar to the notice to its
 * own place: so going from one gap to the next does not move it up and down. Safari itself moves the page
 * then, to have the next gap where the last one was: a raised bar goes against it, and stands still.
 * While the field is scrolled out of sight it stays.
 * Not in a page Safari zooms to about 190 % or more: there the keyboard hides too few of the page's pixels
 * to be told from the browser's own bars.
 * It is moved by `transform`, which changes neither the page nor what `pinIfRoom` and `roomAtEnd` measure.
 */
export function overKeys(bar: HTMLElement): () => void {
	if (!safariTakesFingers()) return () => {};
	/** The height in sight without a keyboard, at this width. */
	let full = { width: 0, height: 0 };
	/** Which part it is raised for: 0 the whole bar, 1 the notice, 2 neither. */
	let from = 0;
	let notice: Element | null = null;
	let touched = false;
	/** The page moves by the student's finger, or still runs on after it. */
	let scrolled = false;
	let motion: Animation | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;

	/** How far it is raised at this moment, on its way too: `none`, or `matrix(1, 0, 0, 1, 0, -114)`. */
	const raised = () => 0 - (parseFloat(getComputedStyle(bar).transform.split(',')[5] ?? '') || 0);

	const keyboardUp = (height: number) => {
		const width = window.innerWidth;
		if (width !== full.width) full = { width, height };
		full.height = Math.max(full.height, height);
		return full.height - height > KEYBOARD_OCCLUSION_THRESHOLD_PX;
	};

	const wanted = (now: number): number => {
		const { height, pageTop } = visiblePart();
		const field = document.activeElement;
		const up = keyboardUp(height);
		if (!up || !(field instanceof HTMLElement) || !isTypingTarget(field) || bar.contains(field)) {
			// The keyboard is closing: Safari tells the new height only once it has gone, and the bar would
			// hang over its place until then. From one field to the next the focus is nowhere too, but for
			// less than SETTLED_MS.
			if (!up) from = 0;
			return 0;
		}
		if (window.innerWidth >= PHONE_BELOW) return 0;
		if (!['sticky', 'fixed'].includes(getComputedStyle(bar).position)) return 0;
		const end = pageTop + height - window.scrollY;
		const own = field.getBoundingClientRect();
		if (own.top >= end || own.bottom <= end - height) return now;
		const written = field.closest('article')?.lastElementChild ?? field;
		const under = Math.max(own.bottom, written.getBoundingClientRect().bottom);
		const top = bar.getBoundingClientRect().top + now;
		const foremost = bar.querySelector('[data-foremost]');
		if (foremost !== notice) from = 0;
		notice = foremost;
		const parts = [bar, foremost];
		for (; from < parts.length; from++) {
			const part = parts[from];
			if (!part) continue;
			const rise = Math.ceil(pressedDownTo(part) + now + SAFARIS - end);
			if (rise <= 0) return 0;
			if (top - rise >= under + APART) return rise;
		}
		return 0;
	};

	const lift = (by: number) => `translateY(${-by}px)`;
	const move = (now: number, next: number, how: KeyframeAnimationOptions, begun = 0) => {
		if (Math.abs(next - now) < 1) return;
		bar.style.transform = next ? lift(next) : '';
		bar.toggleAttribute('data-over-keys', next > 0);
		// Safari slides the page with reduced motion too: what goes against it holds the bar still.
		if (reducedMotion.current && !begun) return;
		motion = bar.animate([{ transform: lift(now) }, { transform: lift(next) }], how);
		if (begun) motion.currentTime = begun;
	};
	const settle = () => {
		timer = undefined;
		if (touched || pinchScale() > 1) return;
		if (motion?.playState === 'running') return later();
		scrolled = false;
		const now = raised();
		move(now, wanted(now), { duration: RISES_MS, easing: 'ease-out' });
	};
	const later = () => {
		clearTimeout(timer);
		timer = setTimeout(settle, SETTLED_MS);
	};
	const moved = () => {
		if (touched) {
			scrolled = true;
			from = 0;
		} else if (!scrolled && pinchScale() <= 1 && motion?.playState !== 'running') {
			const now = raised();
			const [part, seen] = [from, notice];
			const next = now > 0 ? wanted(now) : 0;
			if (next > 0 && from === part)
				move(now, next, { duration: SLIDES_MS, easing: 'ease-in-out' }, SLID_MS);
			// Whether there is room is for `settle` to say, not for a place on the way.
			else [from, notice] = [part, seen];
		}
		later();
	};
	const finger = (event: TouchEvent) => {
		touched = event.touches.length > 0;
		later();
	};

	later();
	const stop = onViewportChange(later);
	const size = new ResizeObserver(later);
	size.observe(bar);
	const touches = ['touchstart', 'touchend', 'touchcancel'] as const;
	for (const kind of touches) document.addEventListener(kind, finger, { passive: true });
	// A field that grows with its text: no event of the viewport tells of it.
	document.addEventListener('input', later);
	document.addEventListener('focusin', later);
	document.addEventListener('focusout', later);
	window.addEventListener('scroll', moved, { passive: true });
	return () => {
		clearTimeout(timer);
		stop();
		size.disconnect();
		for (const kind of touches) document.removeEventListener(kind, finger);
		document.removeEventListener('input', later);
		document.removeEventListener('focusin', later);
		document.removeEventListener('focusout', later);
		window.removeEventListener('scroll', moved);
	};
}
