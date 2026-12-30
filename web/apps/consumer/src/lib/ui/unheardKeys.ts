/*
 * Safari on iOS 27.2 can bring the keyboard up and not say so: a field that gets its focus back as the
 * phone is turned upright has the keys, and `visualViewport.height` stays 640 of 640 in place of 386. The
 * dialog then stands in the middle of the window with its buttons behind the keys. Left and given the
 * focus again 100 ms later, the field has the keys and Safari tells of them; at once, it changed nothing.
 * The other way round, the keyboard's room kept with no keyboard there, is stuckHeight.ts.
 */
import { onViewportChange } from './viewport.ts';

/**
 * How often the height is looked at once the focus is back or something was typed, how long all must be in
 * sight, and until when: asked once after a second, it was not put right in 2 of 6 rounds.
 */
const LOOK_EVERY = 250;
const STAYS = 1000;
const LOOKS_FOR = 6000;
/** How long the field is left. */
const LEFT_FOR = 100;
/** A keyboard takes a quarter of the window at least; Safari's bars take less. */
const LEAST_SHARE = 0.75;
const FOCUS = ['focus', 'blur', 'focusin', 'focusout'] as const;
const TYPING = ['keydown', 'beforeinput', 'input', 'compositionstart', 'compositionend'] as const;

const FIELDS = 'input, textarea';
type Field = HTMLInputElement | HTMLTextAreaElement;

/** The field whose keyboard Safari last told of. One typed in on a keyboard of its own never is. */
let told: Element | null = null;
let stop = () => {};

const allInSight = () => (window.visualViewport?.height ?? 0) >= window.innerHeight * LEAST_SHARE;

/** Remembers for which field Safari told of a keyboard. Call once, for as long as the app runs. */
export function followKeys(): () => void {
	if (!window.visualViewport || !navigator.vendor.startsWith('Apple')) return () => {};
	const unfollow = onViewportChange(() => {
		/* Turned, the message has the focus, and the height may still be the keyboard's. */
		const active = document.activeElement;
		if (!allInSight() && active?.matches(FIELDS)) told = active;
	});
	return () => {
		unfollow();
		stop();
		told = null;
	};
}

/**
 * Has Safari say how much room the keyboard of `field` leaves, once, where it told of one before the phone
 * was turned and, the focus back in the field, says for a second that all is in sight. Not while something
 * is typed, nor once the focus has gone, as it does with the keys. The page hears nothing of it, or a field
 * would check what is typed; the caret stays. Should the keys not come back, all in sight is the truth.
 */
export function hearKeys(field: HTMLElement): void {
	stop();
	if (field !== told || !field.matches(FIELDS)) return;
	const typed = field as Field;
	const focused = () => document.activeElement === typed;
	let since: number | undefined;
	let until = Date.now() + LOOKS_FOR;
	let composing = false;

	const again = () => {
		const { selectionStart, selectionEnd, selectionDirection } = typed;
		const quiet = (event: Event) => {
			if (event.target === typed) event.stopImmediatePropagation();
		};
		for (const type of FOCUS) window.addEventListener(type, quiet, true);
		typed.blur();
		setTimeout(() => {
			/* Where the user has gone on to something else meanwhile, the focus stays there. */
			const free = !document.activeElement || document.activeElement === document.body;
			if (free && typed.isConnected) {
				typed.focus({ preventScroll: true });
				/* A field for a number or an address has no caret to tell. */
				if (focused() && selectionStart !== null && typed.selectionStart !== selectionStart)
					typed.setSelectionRange(selectionStart, selectionEnd, selectionDirection ?? undefined);
			}
			for (const type of FOCUS) window.removeEventListener(type, quiet, true);
		}, LEFT_FOR);
	};
	const look = () => {
		/* The keys were closed, or another field is in use. */
		if (!focused()) return stop();
		if (composing) return;
		const now = Date.now();
		if (allInSight()) since ??= now;
		else since = undefined;
		const lasts = since !== undefined && now - since >= STAYS;
		if (lasts || now >= until) stop();
		if (lasts) again();
	};
	const typing = (event: Event) => {
		if (event.type === 'compositionstart') composing = true;
		if (event.type === 'compositionend') composing = false;
		since = undefined;
		until = Date.now() + LOOKS_FOR;
	};
	for (const type of TYPING) typed.addEventListener(type, typing);
	stop = () => {
		clearInterval(looking);
		for (const type of TYPING) typed.removeEventListener(type, typing);
		stop = () => {};
	};
	const looking = setInterval(look, LOOK_EVERY);
}
