/** What decides whether the top bar steps aside for a field being filled in (AppShell). */
export interface Typing {
	/** A field of the page has the focus (an input, a text area, a select, editable text). */
	editing: boolean;
	/** That field, or whatever has the focus, is in the top bar itself (its search). */
	inBar: boolean;
	/** The keyboard's Tab is on its way somewhere, the top bar perhaps: the bar must be there to take it. */
	tabbing: boolean;
	/** `innerHeight`: Firefox and Chrome before 108 shrink the page for the keyboard. */
	height: number;
	/** `visualViewport.height`: later Chrome shrinks only the view; undefined where there is none. */
	visualHeight?: number;
	/** The top bar's height (`--topbar-h`). */
	topbar: number;
}

/**
 * Whether the tab bar stands aside for the keyboard: a field that brings one up has the focus and
 * the page, or the part of it on screen, is under three quarters of the window's height without it
 * (`tallest`, `KeyboardReference`). Firefox and Chrome before 108 shrink the window itself. Every
 * other browser keeps the window's height and shrinks only the part on screen, Safari on every
 * iPhone among them: there too the bar now leaves with the keyboard and comes back after it.
 * Chrome from 108 is asked to shrink the window as well (interactive-widget=resizes-content,
 * app.html), but Chrome 159 on a phone on its side (1280x720, Android 10) kept 286 px and showed
 * 62 with the keyboard up, and the tab bar, which rides on that part, stood over the password field
 * being filled in (CI run 51769718450, android-29-phone-chrome-1: 32 presses on CoffeecApp's
 * password field met the bar's icon). The part on screen counts as it is without a pinch zoom
 * (`pinch`), which makes it smaller with no keyboard at all. A browser's bar coming or going
 * changes the height by less than a quarter.
 */
export function keyboardUp(typing: {
	editing: boolean;
	height: number;
	visualHeight?: number;
	pinch?: number;
	tallest: number;
}): boolean {
	const shown = (typing.visualHeight ?? Infinity) * (typing.pinch ?? 1);
	return typing.editing && Math.min(typing.height, shown) < typing.tallest * 0.75;
}

/**
 * The window's height a keyboard is measured against (`keyboardUp`). It follows the window's size
 * while no field that brings up a keyboard has the focus (a window made lower, split screen, is no
 * keyboard), and is taken anew at each change of width (a phone turned). The focus moving changes
 * nothing: a search field's clear button takes the focus for a moment and gives it back to the
 * field, the keyboard up all the while. A field that keeps the focus with its keyboard put away,
 * and a window then made lower, still count as the keyboard until the field is left.
 */
export class KeyboardReference {
	#width: number;
	#height: number;

	constructor(width: number, height: number) {
		this.#width = width;
		this.#height = height;
	}

	/** The window's size changed; `typed`: a field that brings up a keyboard has the focus. */
	resized(width: number, height: number, typed: boolean): void {
		if (width !== this.#width || !typed) {
			this.#width = width;
			this.#height = height;
		}
	}

	/** The height to measure against at this width. */
	at(width: number, height: number): number {
		if (width !== this.#width) {
			this.#width = width;
			this.#height = height;
		}
		return this.#height;
	}
}

/**
 * Whether the top bar steps aside: a field of the page is being filled in and less than three top
 * bars of page are left (a phone on its side, its display size large, the keyboard up: about 60 px
 * in Firefox, android-34-phone-firefox-2 in CI run 51320866412, where the bar covered the very field).
 * Never for a field in the bar itself, nor while Tab may be going to it: the bar stays where it can be
 * reached. It comes back as soon as the field loses the focus or the keyboard goes (the page grows).
 */
export function barsAside(typing: Typing): boolean {
	if (!typing.editing || typing.inBar || typing.tabbing) return false;
	const left = Math.min(typing.height, typing.visualHeight ?? Infinity);
	return left < 3 * typing.topbar;
}
