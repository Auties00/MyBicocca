import { MediaQuery } from 'svelte/reactivity';
import { phoneTurned } from './turnedPhone.svelte.ts';

/**
 * A question about the window's size whose answer stays the upright one while a phone lies on its side,
 * under the message to turn it (TurnPhone.svelte): pages that swap parts by it would lose what is typed
 * and open there.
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
		if (!phoneTurned.holding) this.#upright = now;
		return this.#upright;
	}
}

/* The size classes of ia.md, read from the window: one query each, shared by every reader. */
export const compact = new UprightQuery('not all and (min-width: 600px)', true);
export const expanded = new UprightQuery('(min-width: 1024px)', false);
const large = new UprightQuery('(min-width: 1440px)', false);
phoneTurned.waitFor(() => compact.settled && expanded.settled && large.settled);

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
