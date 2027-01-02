import { MediaQuery } from 'svelte/reactivity';
import { phoneTurned } from './turnedPhone.svelte.ts';

/**
 * Whether the page is being printed. Chrome then answers in the page itself, and for the sheet, which is
 * narrower than the window. Firefox and Safari print without asking the page.
 */
export const printed = new MediaQuery('print', false);

/**
 * A question about the window's size whose answer stays the upright one while a phone lies on its side,
 * under the message to turn it (TurnPhone.svelte): pages that swap parts by it would lose what is typed
 * and open there. While it is printed too it stays the window's: a page that swaps parts by it left the
 * paper empty, and the Profile gave way to the calendar.
 */
export class UprightQuery {
	readonly #query: MediaQuery;
	#upright: boolean;

	/** `phone`: the answer for an upright phone, when the app starts on its side. */
	constructor(query: string, phone: boolean) {
		this.#query = new MediaQuery(query, false);
		this.#upright = phone;
	}

	/** Whether the window itself gives the upright answer again. */
	get settled(): boolean {
		return this.#query.current === this.#upright;
	}

	get current(): boolean {
		const now = this.#query.current;
		if (!phoneTurned.holding && !printed.current) this.#upright = now;
		return this.#upright;
	}
}

/* The size classes of ia.md, read from the window: one query each, shared by every reader. */
export const compact = new UprightQuery('not all and (min-width: 600px)', true);
export const expanded = new UprightQuery('(min-width: 1024px)', false);
const large = new UprightQuery('(min-width: 1440px)', false);
phoneTurned.waitFor(() => compact.settled && expanded.settled && large.settled);

/**
 * Whether the browser can put a list and its detail side by side: container queries split them
 * (ListDetail), which Chrome before 105 and Safari before 16 don't know, and Chrome and Edge 118 and 119
 * freeze for good on several pages as they split or join (the versions with `content-box` here and
 * without `mask-mode`). There the panes stay one at a time at any width, so what goes on to a detail beside
 * its list asks this with the width.
 */
export const panesSplit =
	typeof CSS !== 'undefined' &&
	CSS.supports(
		'(container-type: inline-size) and ((mask-mode: alpha) or (not (transform-box: content-box)))'
	);

export const reducedMotion = new MediaQuery('(prefers-reduced-motion: reduce)', false);

export type SizeClass = 'compact' | 'medium' | 'expanded' | 'large';

/** The window's size class, for layouts that change shape, not only density. */
export const sizeClass = {
	get current(): SizeClass {
		if (compact.current) return 'compact';
		if (!expanded.current) return 'medium';
		return large.current ? 'large' : 'expanded';
	}
};
