import { onViewportChange } from './viewport.ts';

/**
 * How long the visible part keeps its size, and then the dialog its box, before the field is looked
 * for: a turn comes in steps.
 */
export const SETTLED_MS = 150;

/** How long after a change the dialog may still move: on iOS 15.5 its last step comes 0.3 s later. */
export const WATCHED_MS = 1000;

/** How long after a finger or a wheel, or after a scroll that followed one, a scroll is still theirs. */
const BY_HAND_MS = 500;

const FIELDS = 'input, textarea, [contenteditable]';

/** The field of `dialog` being filled in. */
function fieldIn(dialog: HTMLElement): HTMLElement | null {
	const field = document.activeElement;
	return field instanceof HTMLElement && field.matches(FIELDS) && dialog.contains(field)
		? field
		: null;
}

/**
 * Scrolls `scroller`, and nothing around it (`scrollIntoView` would move the page behind a dialog
 * too), just as far as a partly hidden field needs. One too tall to fit is shown from the edge it is
 * nearest to, and left alone while it fills the scroller: only the browser knows where its caret is.
 */
function scrollToShow(scroller: HTMLElement, field: HTMLElement): void {
	const bounds = scroller.getBoundingClientRect();
	const rect = field.getBoundingClientRect();
	const below = rect.bottom - bounds.bottom;
	const above = bounds.top - rect.top;
	if (below > 0 && above < 0) scroller.scrollTop += Math.min(below + 4, -above);
	else if (above > 0 && below < 0) scroller.scrollTop -= Math.min(above + 4, -below);
}

/**
 * Keeps the field being filled in in sight as the visible part of the page changes size: the phone is
 * turned, the keyboard comes. Once for each change, when it has settled. Never against the person: a
 * finger or a wheel on the dialog calls it off, a field they scrolled away stays away, and a pinch
 * zoom is no change of size. `scroller` is asked each time, for the layout may change with the size.
 */
export function keepFieldInSight(
	dialog: HTMLElement,
	scroller: () => HTMLElement | null
): () => void {
	const viewport = window.visualViewport;
	if (!viewport) return () => {};
	const size = () => ({
		width: viewport.width * viewport.scale,
		height: viewport.height * viewport.scale
	});
	let seen = size();
	const changed = () => {
		const now = size();
		return Math.abs(now.width - seen.width) > 1 || Math.abs(now.height - seen.height) > 1;
	};
	let settling: ReturnType<typeof setTimeout> | undefined;
	/* When the person last scrolled: the browser scrolls too, as it lays out a turn. */
	let handAt = -Infinity;
	let away = false;

	const callOff = () => {
		clearTimeout(settling);
		settling = undefined;
	};
	/* Its box as last looked at: the same twice, it has settled, and the field is shown once for it. */
	let boxed = '';
	let shown = false;
	let watchedUntil = 0;
	const box = () => {
		const { top, bottom } = dialog.getBoundingClientRect();
		return `${Math.round(top)} ${Math.round(bottom)}`;
	};
	const settle = () => {
		settling = undefined;
		const now = box();
		if (now !== boxed) {
			boxed = now;
			shown = false;
		} else if (!shown) {
			shown = true;
			const field = fieldIn(dialog);
			const area = scroller();
			if (field && area && !away) scrollToShow(area, field);
		}
		/* It may only have paused. */
		if (!shown || performance.now() < watchedUntil) settling = setTimeout(settle, SETTLED_MS);
	};
	const look = () => {
		if (!changed()) return;
		seen = size();
		handAt = -Infinity;
		callOff();
		boxed = box();
		shown = false;
		watchedUntil = performance.now() + WATCHED_MS;
		settling = setTimeout(settle, SETTLED_MS);
	};
	const scrolled = () => {
		if (performance.now() - handAt > BY_HAND_MS) return;
		handAt = performance.now();
		const field = fieldIn(dialog);
		const area = scroller();
		if (!field || !area) return;
		const bounds = area.getBoundingClientRect();
		const rect = field.getBoundingClientRect();
		away = rect.bottom <= bounds.top || rect.top >= bounds.bottom;
	};
	const byHand = () => {
		handAt = performance.now();
		callOff();
	};
	const focused = () => (away = false);

	const stop = onViewportChange(look);
	/* The scroll of a scroller inside does not bubble. */
	dialog.addEventListener('scroll', scrolled, { capture: true, passive: true });
	dialog.addEventListener('touchmove', byHand, { passive: true });
	dialog.addEventListener('wheel', byHand, { passive: true });
	dialog.addEventListener('focusin', focused);
	return () => {
		stop();
		callOff();
		dialog.removeEventListener('scroll', scrolled, { capture: true });
		dialog.removeEventListener('touchmove', byHand);
		dialog.removeEventListener('wheel', byHand);
		dialog.removeEventListener('focusin', focused);
	};
}
