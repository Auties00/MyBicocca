import { SvelteMap } from 'svelte/reactivity';

/**
 * Which years of a long list are open: as the student left them, the untouched ones as the page has
 * them open by itself. Read in the first render, so nothing opens after the page has drawn.
 */
export class YearFolds {
	readonly #choices = new SvelteMap<number, boolean>();
	readonly #byDefault: () => ReadonlySet<number>;

	constructor(byDefault: () => ReadonlySet<number>) {
		this.#byDefault = byDefault;
	}

	isOpen(year: number): boolean {
		return this.#choices.get(year) ?? this.#byDefault().has(year);
	}

	set(year: number, open: boolean): void {
		this.#choices.set(year, open);
	}

	setAll(years: readonly number[], open: boolean): void {
		for (const year of years) this.#choices.set(year, open);
	}

	/** What the student opened and closed, for a page left and come back to. */
	capture(): [number, boolean][] {
		return [...this.#choices];
	}

	restore(state: readonly [number, boolean][]): void {
		this.#choices.clear();
		for (const [year, open] of state) this.#choices.set(year, open);
	}
}
