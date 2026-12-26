/*
 * Tab goes round inside a modal dialog, as the ARIA dialog pattern has it: from its last stop to its
 * first, and Shift+Tab from its first to its last. Browsers leave it for their own interface instead
 * (Chrome on Android takes the focus to the address bar, and Shift+Tab never brings it back).
 *
 * The browser keeps its own order: this acts only where it would leave the dialog. When nothing that
 * any browser could stop on lies beyond the focus, the focus is put just before the dialog's content
 * (or just after it, for Shift+Tab) as the key goes down, and the browser's own move then lands on
 * the first stop (or the last) by its own rules: a radio group's checked button, a date's last part,
 * a scrolling area Firefox stops on, the inside of a frame. Where it cannot be told (a field with
 * parts of its own, a frame), the browser moves, and a guard at each end of the dialog, which only a
 * move out of its content reaches, sends the focus round from there to the first stop (or the last)
 * in the page's order. Firefox for Android, sent on from a guard, may instead pass through the dialog
 * itself on its way out: a move that lands on the dialog during a Tab press goes round from there.
 *
 * The guards are in the page only while a Tab press needs them (from the key going down until the
 * browser's move is surely over), or while a frame inside the dialog has the focus, whose keys the page never hears:
 * a screen reader reading the dialog never meets them, and a Tab from the browser's own interface
 * enters the dialog at its near end, as the browser has it.
 *
 * A positive tabindex puts its element first, whatever its place: the guards then send the focus to
 * the first or last stop in the page's order, not Tab's. The app uses none.
 */

import { isApple } from './platform.ts';

/** What a browser may stop on: more than any one does, never less. */
const MAY_STOP =
	'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, iframe, ' +
	'embed, object, audio[controls], video[controls], [contenteditable]:not([contenteditable="false"]), ' +
	'[tabindex]';

/** Inputs whose parts Tab goes through before it leaves them: a date's day, month and year. */
const PARTED = new Set(['date', 'time', 'datetime-local', 'month', 'week']);

export const GUARD = 'data-tab-guard';

/** Whether the focus can move within it before it leaves: its parts, its frame, its shadow tree. */
export function hasParts(element: Element): boolean {
	const name = element.localName;
	if (name === 'input') return PARTED.has((element as HTMLInputElement).type);
	return (
		name === 'iframe' ||
		name === 'object' ||
		name === 'embed' ||
		name === 'audio' ||
		name === 'video' ||
		!!element.shadowRoot
	);
}

function scrolls(element: Element): boolean {
	if (element.scrollHeight <= element.clientHeight && element.scrollWidth <= element.clientWidth)
		return false;
	const { overflowX, overflowY } = getComputedStyle(element);
	return /auto|scroll/.test(`${overflowX} ${overflowY}`);
}

function radioGroup(radio: HTMLInputElement): HTMLInputElement[] {
	const root = radio.getRootNode() as ParentNode;
	return [...root.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(
		(other) => other.name === radio.name && other.form === radio.form
	);
}

const isRadio = (element: Element | null): element is HTMLInputElement =>
	element?.localName === 'input' && (element as HTMLInputElement).type === 'radio';

/**
 * Whether some browser may stop on it with Tab, coming from `from`: false only for what none does
 * (disabled, inert, not drawn, out of the order, a radio its group skips).
 */
export function mayStop(element: Element, from: Element | null = null): boolean {
	if (element.hasAttribute(GUARD)) return false;
	const host = !!element.shadowRoot;
	const listed = element.matches(MAY_STOP);
	if (!listed && !host && !scrolls(element)) return false;
	if (element.closest('[inert]') || element.matches(':disabled')) return false;
	const tabindex = element.getAttribute('tabindex');
	if (tabindex !== null && Number.parseInt(tabindex, 10) < 0 && !host && !hasParts(element))
		return false;
	if (element.localName !== 'area') {
		if (element.getClientRects().length === 0) return false;
		if (getComputedStyle(element).visibility !== 'visible') return false;
	}
	if (isRadio(element) && element.name) {
		if (isRadio(from) && from.name === element.name && from.form === element.form) return false;
		if (!element.checked && radioGroup(element).some((radio) => radio.checked)) return false;
	}
	return true;
}

/** Whether no browser could stop on anything after `from` (or before it, backwards) in `layer`. */
export function atEdge(layer: Element, from: Element, forward: boolean): boolean {
	const all = [...layer.querySelectorAll('*')];
	const at = all.indexOf(from);
	if (at < 0) return false;
	/* Positive tabindex comes first, wherever it is: the order is no longer the page's. */
	if (all.some((element) => Number.parseInt(element.getAttribute('tabindex') ?? '', 10) > 0))
		return false;
	const beyond = forward ? all.slice(at + 1) : all.slice(0, at).reverse();
	return !beyond.some((element) => mayStop(element, from));
}

/** The first stop of `layer` (or the last), as near as the page can tell, for a guard to send to. */
function edgeStop(layer: Element, forward: boolean): HTMLElement[] {
	const stops = [...layer.querySelectorAll<HTMLElement>(MAY_STOP)].filter(
		(element) => !element.hasAttribute(GUARD) && mayStop(element)
	);
	return forward ? stops : stops.reverse();
}

function guard(): HTMLElement {
	const element = document.createElement('span');
	element.setAttribute(GUARD, '');
	element.tabIndex = 0;
	/* Never seen nor pressed, and out of the layout of whatever lays out the dialog's children. */
	element.style.cssText =
		'position:fixed;inset:0 auto auto 0;inline-size:1px;block-size:1px;overflow:hidden;' +
		'opacity:0;pointer-events:none;outline:none';
	return element;
}

/** How long a Tab press lasts for the guards: the browser's move may come some tasks after the key. */
const settle = 400;

/** Whether the focus is in a frame of `dialog` (or a plugin's object), where its keys go unheard. */
function framed(dialog: HTMLElement): boolean {
	const active = document.activeElement;
	return (
		!!active &&
		active !== dialog &&
		dialog.contains(active) &&
		/^(iframe|object|embed)$/.test(active.localName)
	);
}

/**
 * Keeps Tab inside `dialog` while it is open; returns the function that stops it. Only the layer on
 * top keeps it: a key pressed in a menu or another dialog inside it in the page is theirs. On Apple
 * platforms Option+Tab is Tab too: Safari reaches buttons and links with it unless told otherwise.
 */
export function keepTabInside(dialog: HTMLElement, apple = isApple): () => void {
	const start = guard();
	const end = guard();
	/* Moving the focus to a guard, for the browser to go on from there: not a move out to catch. */
	let steering = false;

	const place = () => {
		/* On the dialog itself (as it opens), Tab goes to its first stop: the guard is not one then. */
		start.tabIndex = document.activeElement === dialog ? -1 : 0;
		if (dialog.firstChild !== start) dialog.prepend(start);
		if (dialog.lastChild !== end) dialog.append(end);
	};
	/* The way the Tab press going on goes, for a move that passes through the dialog itself. */
	let pressing: 'forward' | 'back' | null = null;
	const lift = () => {
		pressing = null;
		if (framed(dialog) || !start.isConnected) return;
		const active = document.activeElement;
		if (active === start || active === end) dialog.focus({ preventScroll: true });
		start.remove();
		end.remove();
	};
	/*
	 * Once the press is over. Firefox for Android moves the focus a few tasks after the key went down:
	 * the guards stay for that move, and for any key held down, then go.
	 */
	let lifting: ReturnType<typeof setTimeout> | undefined;
	const liftLater = () => {
		clearTimeout(lifting);
		lifting = setTimeout(lift, settle);
	};
	const focusin = () => {
		if (framed(dialog)) place();
		else if (start.isConnected) liftLater();
	};

	const steer = (to: HTMLElement) => {
		steering = true;
		try {
			to.focus({ preventScroll: true });
		} finally {
			steering = false;
		}
	};

	/*
	 * Firefox for Android, sent on from a guard, may pass through the dialog itself on its way to its
	 * own toolbar (a dialog that opened with the focus on itself): caught there, the focus goes round.
	 */
	const throughDialog = (event: FocusEvent) => {
		if (event.target !== dialog || !pressing) return;
		for (const stop of edgeStop(dialog, pressing === 'forward')) {
			stop.focus({ preventScroll: true });
			const active = document.activeElement;
			if (active === stop || (active && stop.contains(active))) return;
		}
	};

	const keydown = (event: KeyboardEvent) => {
		if (event.key !== 'Tab' || event.defaultPrevented) return;
		if (event.ctrlKey || event.metaKey || (event.altKey && !apple)) return;
		const target = event.target instanceof Element ? event.target : null;
		/* A menu answers for its own keys; the toasts standing in the dialog are stops like its others. */
		if (target?.closest('dialog, [popover]:not(.toaster)') !== dialog) return;
		const from = document.activeElement;
		if (!from || !dialog.contains(from)) return;
		place();
		const forward = !event.shiftKey;
		pressing = forward ? 'forward' : 'back';
		liftLater();
		if (from === dialog) {
			if (!forward) steer(end);
			return;
		}
		if (from.hasAttribute(GUARD) || hasParts(from)) return;
		if (!atEdge(dialog, from, forward)) return;
		/* After the content (for Shift+Tab) or before it (for Tab): the browser goes on from there. */
		steer(forward ? start : end);
	};

	/*
	 * Anything else the person does ends the press: a press of a pointer (a click on the dialog's text
	 * focuses the dialog), or another key (Enter on a control whose action focuses the dialog). The
	 * focus put on the dialog then stays there. Shift, held for Shift+Tab, does not.
	 */
	const endPress = (event: Event) => {
		const key = (event as KeyboardEvent).key;
		if (key === 'Tab' || key === 'Shift') return;
		pressing = null;
	};

	/* The browser moved out of the content: round to the other end. */
	const caught = (forward: boolean) => () => {
		if (steering) return;
		for (const stop of edgeStop(dialog, forward)) {
			stop.focus({ preventScroll: true });
			const active = document.activeElement;
			if (active === stop || (active && stop.contains(active))) return;
		}
		dialog.focus({ preventScroll: true });
	};
	const fromStart = caught(false);
	const fromEnd = caught(true);

	start.addEventListener('focus', fromStart);
	end.addEventListener('focus', fromEnd);
	dialog.addEventListener('keydown', keydown);
	dialog.addEventListener('focus', throughDialog);
	document.addEventListener('pointerdown', endPress, true);
	document.addEventListener('keydown', endPress, true);
	dialog.addEventListener('focusin', focusin);
	return () => {
		start.removeEventListener('focus', fromStart);
		end.removeEventListener('focus', fromEnd);
		dialog.removeEventListener('keydown', keydown);
		dialog.removeEventListener('focus', throughDialog);
		document.removeEventListener('pointerdown', endPress, true);
		document.removeEventListener('keydown', endPress, true);
		clearTimeout(lifting);
		dialog.removeEventListener('focusin', focusin);
		start.remove();
		end.remove();
	};
}
