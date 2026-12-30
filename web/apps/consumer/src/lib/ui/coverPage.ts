/*
 * The page beneath the message to turn the phone: it stays as it is, and nothing reaches it. Hidden
 * with `visibility` (TurnPhone.svelte), it keeps its layout, scroll, open dialogs and menus, typed text
 * and running work, and leaves the finger, Tab and the screen reader alone. The message is not in the
 * top layer: opening a dialog there would close an open menu, and what opens later would stand above it.
 */
import { firstFocus } from './firstFocus.ts';
import { hearKeys } from './unheardKeys.ts';

/** What starts something: kept from the page's own listeners. What ends a gesture goes on, or a sheet
 * being dragged as the phone turned would stay held. */
const PRESSES = [
	'pointerdown',
	'mousedown',
	'touchstart',
	'click',
	'dblclick',
	'contextmenu',
	'keydown',
	'cancel'
] as const;
const FOCUS = ['focus', 'blur', 'focusin', 'focusout'] as const;

/** Keys that stay the browser's: Tab leaves for its bars, and its own shortcuts work. */
const browsersOwn = (event: KeyboardEvent) =>
	event.key === 'Tab' || event.ctrlKey || event.metaKey || event.altKey || /^F\d+$/.test(event.key);

const opened = () => [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].reverse();

/** Moves the focus, and says whether it went: what is inert or gone doesn't take it. */
function takesFocus(element: HTMLElement): boolean {
	element.focus({ preventScroll: true });
	return document.activeElement === element;
}

/**
 * Hides or shows the page at once, by `mark`. Browsers without `allow-discrete` (before Chrome 117, Firefox 129 and
 * Safari 17.4) animate every property of an open dialog, `visibility` too: it would stand over the
 * message for a moment, and turned back its field would still be hidden and take no focus. Only what
 * the mark itself starts is ended.
 */
function atOnce(mark: () => void) {
	const before = document.getAnimations();
	mark();
	const fades = () =>
		document
			.getAnimations()
			.filter((fade) => (fade as CSSTransition).transitionProperty === 'visibility')
			.filter((fade) => !before.includes(fade));
	/* Ending one can start those of the elements inside it, which inherit from it. */
	for (let left = 10, now = fades(); left > 0 && now.length > 0; left--, now = fades()) {
		for (const fade of now) fade.finish();
	}
}

/**
 * Gives `element` the focus once the dialogs over it have closed. One that opened under the message, as
 * the lock's does, found the focus there, and has nowhere to give it back to.
 */
function focusAfter(dialogs: HTMLDialogElement[], element: HTMLElement) {
	const closed = () => {
		/* The lock's comes back at once when Escape closed it without the PIN. */
		if (dialogs.some((dialog) => dialog.open)) return;
		for (const dialog of dialogs) dialog.removeEventListener('close', closed);
		if (element.isConnected) takesFocus(element);
	};
	for (const dialog of dialogs) dialog.addEventListener('close', closed);
}

/**
 * Covers the page with `message`, already shown, until the returned function is called: the focus is
 * then where it was. `text` is what a screen reader hears where an open dialog keeps it from `message`.
 */
export function coverPage(message: HTMLElement, text: string): () => void {
	const root = document.documentElement;
	const active = document.activeElement;
	const before = active instanceof HTMLElement && active !== document.body ? active : null;
	const openBefore = opened();
	const newlyOpened = () => opened().filter((dialog) => !openBefore.includes(dialog));

	/* The page isn't told that it lost the focus: a field would check its text, a menu close. */
	const quiet = (event: Event) => {
		if (event.target !== window) event.stopImmediatePropagation();
	};
	const press = (event: Event) => {
		/* The page's own, as a finished download saves itself with: that goes on. */
		if (!event.isTrusted) return;
		/* A file picker dismissed says `cancel` too: its field hears that. */
		if (event.type === 'cancel' && !(event.target instanceof HTMLDialogElement)) return;
		event.stopImmediatePropagation();
		if (event instanceof KeyboardEvent && browsersOwn(event)) return;
		if (event.type !== 'touchstart' && event.cancelable) event.preventDefault();
	};
	/* The page behind would scroll; two fingers still enlarge the message. */
	const move = (event: Event) => {
		event.stopImmediatePropagation();
		const several = 'touches' in event && (event as TouchEvent).touches.length > 1;
		if (several || (event as WheelEvent).ctrlKey || !event.cancelable) return;
		const inside = event.target instanceof Node && message.contains(event.target);
		if (!inside || message.scrollHeight <= message.clientHeight) event.preventDefault();
	};
	const capture = { capture: true, passive: false };
	for (const type of FOCUS) window.addEventListener(type, quiet, capture);
	for (const type of PRESSES) window.addEventListener(type, press, capture);
	for (const type of ['touchmove', 'wheel']) window.addEventListener(type, move, capture);

	atOnce(() => root.setAttribute('data-phone-turned', ''));

	/* An open modal dialog makes all outside it inert, the message too: said from inside it. */
	let said: HTMLElement | undefined;
	const say = () => {
		said?.remove();
		said = undefined;
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
		if (takesFocus(message)) return;
		for (const dialog of opened()) {
			said = document.createElement('div');
			said.className = 'sr-only';
			said.dataset.turnMessage = '';
			said.tabIndex = -1;
			said.setAttribute('role', 'alertdialog');
			said.setAttribute('aria-label', text);
			said.textContent = text;
			dialog.append(said);
			if (takesFocus(said)) break;
			said.remove();
			said = undefined;
		}
	};
	say();
	/* One may open or go meanwhile, as the lock's does when the app comes back. */
	const dialogs = new MutationObserver((changes) => {
		const toggled = changes.some(
			({ type, target }) => type === 'attributes' && target instanceof HTMLDialogElement
		);
		if (toggled || said?.isConnected === false) say();
	});
	dialogs.observe(root, { subtree: true, childList: true, attributeFilter: ['open'] });

	return () => {
		dialogs.disconnect();
		atOnce(() => root.removeAttribute('data-phone-turned'));
		said?.remove();
		if (before?.isConnected && takesFocus(before)) hearKeys(before);
		else {
			const now = document.activeElement;
			if (now instanceof HTMLElement) now.blur();
			if (before?.isConnected) focusAfter(newlyOpened(), before);
			/* A dialog that opened meanwhile found nothing to give the focus to. One that was open without
			   it stays so: in its field, the focus would bring the keyboard up. */
			for (const dialog of before ? opened() : newlyOpened()) {
				if (takesFocus(firstFocus(dialog))) break;
			}
		}
		for (const type of FOCUS) window.removeEventListener(type, quiet, capture);
		for (const type of PRESSES) window.removeEventListener(type, press, capture);
		for (const type of ['touchmove', 'wheel']) window.removeEventListener(type, move, capture);
	};
}
