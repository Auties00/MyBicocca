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
