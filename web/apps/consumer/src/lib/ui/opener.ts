/*
 * The control that opened a layer (a dialog, a sheet, a menu, a popover), for the focus to go back
 * to as it closes. Mostly the focused one; but Safari, on macOS and on iOS, does not focus a button
 * or a link that is clicked, so as the layer opens the focus is on the page, or still on whatever had
 * it before, and the control pressed is the one to remember.
 *
 * Only the press that opened the layer counts: one heard in the same task, while the click's handlers
 * and the updates they set off (Svelte's effects, run as microtasks) open it. A layer opened later,
 * after a wait, is not taken for that press's.
 */

/*
 * What a press lands on to open something: a control, or what the page made one (a menu's items, out
 * of Tab's order). Not a container focusable only by script, as the app's `main` or a dialog.
 */
const CONTROL =
	'button, a[href], area[href], input, select, textarea, summary, [contenteditable], ' +
	'[tabindex]:not([tabindex^="-"]), [role^="menuitem"], [role="option"], [role="tab"]';

let pressed: HTMLElement | null = null;
/* What moved last: a pointer, or the keyboard (a key, or a press it made, as Enter on a button). */
let pointer = false;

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
		/* After the click's handlers, and the microtasks they queue: the press is over. */
		if (control)
			setTimeout(() => {
				if (pressed === control) pressed = null;
			});
	};
	page.addEventListener('pointerdown', pointerdown, true);
	page.addEventListener('keydown', keydown, true);
	page.addEventListener('click', click, true);
	return () => {
		page.removeEventListener('pointerdown', pointerdown, true);
		page.removeEventListener('keydown', keydown, true);
		page.removeEventListener('click', click, true);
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
	const press = pressed;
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
 * Gives the focus back to `control`. After a press of a pointer the browser draws no keyboard ring
 * on what it focuses, and neither does this, where the browser lets a page say so.
 */
export function focusBack(control: HTMLElement): void {
	control.focus(pointer ? ({ focusVisible: false } as FocusOptions) : undefined);
}
