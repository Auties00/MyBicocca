/*
 * The control that opened a layer (a dialog, a sheet, a menu, a popover), for the focus to go back
 * to as it closes. Mostly the focused one; but Safari, on macOS and on iOS, does not focus a button
 * or a link that is clicked, so as the layer opens the focus is on the page, or still on whatever had
 * it before, and the control pressed is the one to remember.
 *
 * The press counts for as long as the focus stays where it left it, as elsewhere the control would keep
 * the focus: a layer may open some time after it (the scanner's code loads first; SvelteKit lets the
 * page repaint before it asks whether to leave). Until the click's handlers and the updates they set
 * off are over, moves of the focus are the press's own (a menu that closes as its item opens a dialog).
 */

/*
 * What a press lands on to open something: a control, or what the page made one (a menu's items, out
 * of Tab's order). Not a container focusable only by script, as the app's `main` or a dialog, nor a
 * field out of that order: a hidden file input, which the button that stands for it clicks in turn.
 */
const CONTROL =
	'button, a[href], area[href], input:not([tabindex^="-"]), select, textarea, summary, [contenteditable], ' +
	'[tabindex]:not([tabindex^="-"]), [role^="menuitem"], [role="option"], [role="tab"]';

let pressed: HTMLElement | null = null;
/* Whether the press's own task is still running. */
let pressing = false;
/* What moved last: a pointer, or the keyboard (a key, or a press it made, as Enter on a button). */
let pointer = false;
/* Whether `movedByLayer` is at it. */
let byLayer = false;

/** Whether a pointer (a finger, a mouse) was used last, not the keyboard. */
export function usedPointerLast(): boolean {
	return pointer;
}

/** Listens for presses on `page`; returns the function that stops it. */
export function installOpenerTracking(page: Document = document): () => void {
	const pointerdown = () => {
		pointer = true;
	};
	const keydown = () => {
		pointer = false;
	};
	const click = (event: MouseEvent) => {
		/* Inside a shadow tree, where the press landed rather than its host. */
		const target = event.composedPath?.()[0] ?? event.target;
		const control = target instanceof Element ? target.closest<HTMLElement>(CONTROL) : null;
		pressed = control;
		pressing = !!control;
		if (!control) return;
		/* After the click's handlers, and the microtasks they queue: the press is over. */
		setTimeout(() => {
			if (pressed !== control) return;
			pressing = false;
			/* Its handlers put the focus somewhere of their own, or left it in a field (an editor's tools). */
			if (!focusFell(control, page)) pressed = null;
		});
	};
	const moved = () => {
		if (!pressing) pressed = null;
	};
	page.addEventListener('pointerdown', pointerdown, true);
	page.addEventListener('keydown', keydown, true);
	page.addEventListener('click', click, true);
	page.addEventListener('focusin', moved, true);
	page.addEventListener('focusout', moved, true);
	return () => {
		page.removeEventListener('pointerdown', pointerdown, true);
		page.removeEventListener('keydown', keydown, true);
		page.removeEventListener('click', click, true);
		page.removeEventListener('focusin', moved, true);
		page.removeEventListener('focusout', moved, true);
		pressed = null;
	};
}

/**
 * The control `layer` returns the focus to: the focused one as it opens, or the control pressed to
 * open it when the focus is not on that (Safari). Null when neither: the page itself had the focus.
 */
export function openerFor(layer: Element, page: Document = document): HTMLElement | null {
	const active = page.activeElement;
	const focused =
		active instanceof HTMLElement && active !== page.body && !layer.contains(active)
			? active
			: null;
	const press = pressed?.closest('dialog:not([open])') ? null : pressed;
	if (press?.isConnected && !layer.contains(press) && !(focused && press.contains(focused)))
		return press;
	return focused;
}

/**
 * Whether, as a layer has closed, the focus has fallen rather than been put somewhere: on the page, on
 * nothing drawn, in a closed dialog or inert content, or on what holds `opener` (WebKit, which does not
 * focus a pressed button, focuses its nearest focusable ancestor: the app's `main`, or the dialog it
 * is in). Somewhere else on purpose (a press, a link the layer followed) is not fallen.
 */
export function focusFell(opener: Element, page: Document = document): boolean {
	const active = page.activeElement;
	return (
		!(active instanceof HTMLElement) ||
		active === page.body ||
		!active.isConnected ||
		active.getClientRects().length === 0 ||
		!!active.closest('dialog:not([open]), [inert]') ||
		(active !== opener && active.contains(opener))
	);
}

/**
 * Gives the focus back to `control`, the page kept where it is scrolled, as a dialog's own return
 * does: the press may be old, and the control out of sight. After a press of a pointer the browser
 * draws no keyboard ring on what it focuses, and neither does this, where the browser lets a page
 * say so.
 */
export function focusBack(control: HTMLElement): void {
	movedByLayer(() =>
		control.focus({ preventScroll: true, ...(pointer && { focusVisible: false }) } as FocusOptions)
	);
}

/** Runs `move`, in which a layer that opens or closes gives something the focus. */
export function movedByLayer(move: () => void): void {
	const was = byLayer;
	byLayer = true;
	try {
		move();
	} finally {
		byLayer = was;
	}
}

/** In a `focus` event: whether a layer that opened or closed gave the focus, not the reader. */
export function isMovedByLayer(): boolean {
	return byLayer;
}

/**
 * As a layer closes: the focus out of a field in it. Safari 15 leaves it there, and the keyboard with it,
 * over the next page and for as long as nobody touches that ("Vai" in the sheet of Esse3). A field
 * elsewhere, as in a layer that opened in its place, keeps both.
 */
export function leaveFieldIn(layer: Element, page: Document = document): void {
	const active = page.activeElement;
	if (!(active instanceof HTMLElement) || !layer.contains(active)) return;
	if (active.matches('input, textarea, [contenteditable]')) active.blur();
}

/** Once a layer has closed: the focus back to what opened it, if that is still shown and the focus fell. */
export function focusBackIfFallen(opener: HTMLElement | null, page: Document = document): void {
	if (!opener?.isConnected || opener.getClientRects().length === 0) return;
	if (focusFell(opener, page)) focusBack(opener);
}
