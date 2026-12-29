/*
 * Safari can keep the keyboard's room after the keyboard has gone: a field in use, the phone turned,
 * back while turned, the phone upright again, and `visualViewport.height` says 299 of 670 (iOS 15.5,
 * in the Safari other apps open a page in) or 216 of 640 (27.2) with no keyboard there. It stays so over
 * new pages; once the page is scrolled, the top bar goes away with it and the tab bar rides up. Only a
 * keyboard that comes and goes puts it right.
 */
import { isTypingTarget } from './platform.ts';
import { isPhone, isSideways, screenFacts } from './phoneTurned.ts';
import { phoneTurned } from './turnedPhone.svelte.ts';
import { PINCH_ZOOM_SCALE } from './viewport.ts';

/** Safari's bars leave more than this of the window: only a keyboard takes a quarter. */
const LEAST_SHARE = 0.75;
/** How often the height is looked at after a turn or a start, how long it must stay low, and until when. */
const LOOK_EVERY = 250;
const STAYS_LOW = 1000;
const LOOKS_FOR = 6000;
/**
 * The longest the field is kept, should Safari say nothing of the height. A slow phone may answer
 * late: after 3 s on iOS 27.2 the field had gone, and Safari scrolled the page for it all the same.
 */
const KEPT_AT_MOST = 10_000;

/** The field nobody sees, while it is there. */
let raiser: HTMLInputElement | undefined;

/** Whether `element` is that field: nobody types there, so the tab bar need not make way for it. */
export const raisesKeyboard = (element: Element | null): boolean =>
	element !== null && element === raiser;

/** Whether the visible height is the keyboard's with no keyboard there, on an upright phone. */
function stuck(): boolean {
	const vv = window.visualViewport;
	/* Without the focus Safari's own address or search bar may have the keyboard. */
	if (!vv || document.visibilityState !== 'visible' || !document.hasFocus()) return false;
	if (vv.height <= 0 || vv.height >= window.innerHeight * LEAST_SHARE) return false;
	/* Enlarged, by two fingers or by Safari's page zoom, less is visible as it should be. */
	if (Math.abs(vv.scale - 1) > PINCH_ZOOM_SCALE - 1) return false;
	const facts = screenFacts();
	return isPhone(facts) && !isSideways(facts) && !phoneTurned.holding;
}

/**
 * Whether the focus may be taken away for a moment: not from a field, nor from a frame, which may have
 * one inside, nor from a menu, which closes as it goes.
 */
function focusIsFree(): boolean {
	const active = document.activeElement;
	return !isTypingTarget(active) && !active?.matches('iframe, [popover], [popover] *');
}

/**
 * Has Safari raise the keyboard for a field nobody sees, and leaves it as soon as Safari says anything
 * of the height. Left at once, iOS 27.2 changed nothing; after a fixed 300 ms the height was wrong anew
 * where Safari's word came later. 0.05 s on iOS 15.5, 0.2 to 0.7 s on 27.2, where the keyboard's upper
 * edge shows for a moment. 16 px, for Safari enlarges the page for a field with smaller text. Returns
 * how to end it early.
 */
function raiseKeyboard(vv: VisualViewport): () => void {
	const had = document.activeElement;
	const rings = had?.matches(':focus-visible') ?? false;
	const place = window.scrollY;
	let touched = false;
	const touch = () => (touched = true);
	const field = document.createElement('input');
	field.tabIndex = -1;
	field.autocomplete = 'off';
	field.setAttribute('aria-hidden', 'true');
	field.style.cssText =
		'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;pointer-events:none;';
	let ended = false;
	const end = () => {
		if (ended) return;
		ended = true;
		clearTimeout(timer);
		vv.removeEventListener('resize', end);
		field.removeEventListener('blur', end);
		window.removeEventListener('touchstart', touch, true);
		/* Where the user has gone on to something else meanwhile, the focus stays there. */
		const ours = document.activeElement === field;
		raiser = undefined;
		field.blur();
		field.remove();
		if (ours && had instanceof HTMLElement && had !== document.body && had.isConnected)
			had.focus({ preventScroll: true, focusVisible: rings } as FocusOptions);
		/* Safari may have moved the page for the field; a finger's scroll stays. */
		if (!touched && window.scrollY !== place) window.scrollTo({ top: place, behavior: 'instant' });
	};
	const timer = setTimeout(end, KEPT_AT_MOST);
	raiser = field;
	/* Under an open dialog the page takes no focus: the field stands in the dialog on top. */
	const dialogs = document.querySelectorAll('dialog[open]');
	(had?.closest('dialog[open]') ?? dialogs[dialogs.length - 1] ?? document.body).append(field);
	field.focus({ preventScroll: true });
	if (document.activeElement !== field) end();
	else {
		vv.addEventListener('resize', end);
		field.addEventListener('blur', end);
		window.addEventListener('touchstart', touch, { capture: true, passive: true });
	}
	return end;
}

/**
 * Puts Safari's visible height right on a phone, once after each start of the page and each turn,
 * where it stays the keyboard's with no field in use. Call once, for as long as the app runs.
 */
export function followStuckHeight(): () => void {
	const vv = window.visualViewport;
	if (!vv || !navigator.vendor.startsWith('Apple')) return () => {};
	let looking: ReturnType<typeof setInterval> | undefined;
	let end = () => {};
	let fingers = 0;
	const finger = (event: TouchEvent) => (fingers = event.touches.length);
	/* What was pressed may be gone by then, and its touchend with it. With a finger left, one follows. */
	const lifted = () => (fingers = 0);
	const look = () => {
		clearInterval(looking);
		let until = Date.now() + LOOKS_FOR;
		let since: number | undefined;
		let at = window.scrollY;
		looking = setInterval(() => {
			const now = Date.now();
			/* A page still scrolling would be taken back to where it was as the field came: once it rests. */
			const rests = fingers === 0 && window.scrollY === at;
			at = window.scrollY;
			if (!stuck() || !focusIsFree()) since = undefined;
			else if (!rests) {
				since = undefined;
				until = now + LOOKS_FOR;
			} else since ??= now;
			const lasts = since !== undefined && now - since >= STAYS_LOW;
			if (lasts || now >= until) clearInterval(looking);
			if (lasts) end = raiseKeyboard(vv);
		}, LOOK_EVERY);
	};
	const shown = (event: PageTransitionEvent) => {
		if (event.persisted) look();
	};
	const touches = ['touchstart', 'touchend', 'touchcancel'] as const;
	look();
	for (const type of touches)
		window.addEventListener(type, finger, { capture: true, passive: true });
	window.addEventListener('pointerup', lifted, true);
	window.addEventListener('orientationchange', look);
	window.addEventListener('pageshow', shown);
	return () => {
		clearInterval(looking);
		end();
		for (const type of touches) window.removeEventListener(type, finger, true);
		window.removeEventListener('pointerup', lifted, true);
		window.removeEventListener('orientationchange', look);
		window.removeEventListener('pageshow', shown);
	};
}
