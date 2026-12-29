import { SvelteMap } from 'svelte/reactivity';
import { compact, printed } from '#lib/ui/media.ts';

/** From this width of its own the dishes stand in two columns, every kind open. */
export const TWO_COLUMNS = 600;
/** The same in the page's letters: with larger text, two columns would break the names word by word. */
export const TWO_COLUMNS_REM = 28;

const twoColumns = () => {
	const rem =
		typeof document === 'undefined'
			? 16
			: parseFloat(getComputedStyle(document.documentElement).fontSize);
	return Math.max(TWO_COLUMNS, TWO_COLUMNS_REM * (rem || 16));
};

/**
 * Which kinds of dishes are open. In one column a menu is some nine windows long, so its kinds open and
 * close there; wider, and on paper, all of them are open.
 */
export class CourseFolds {
	/** The list's own width; 0 until it is measured. */
	width = $state(0);
	readonly folding = $derived(
		!printed.current && (this.width ? this.width < twoColumns() : compact.current)
	);
	readonly #chosen = new SvelteMap<number, boolean>();
	readonly #byDefault: (index: number) => boolean;

	/** `byDefault`: whether the kind at this place is open while the student has not touched it. */
	constructor(byDefault: (index: number) => boolean) {
		this.#byDefault = byDefault;
	}

	isOpen(id: number, index: number): boolean {
		return !this.folding || (this.#chosen.get(id) ?? this.#byDefault(index));
	}

	set(id: number, open: boolean): void {
		this.#chosen.set(id, open);
	}

	/** Back to what is open by itself. */
	reset(): void {
		this.#chosen.clear();
	}
}

/**
 * How many of the lists stand in the first of two columns, so that the two end as near to each other as
 * they can, in their order. `rows`: how many each list shows.
 */
export function firstColumn(rows: readonly number[]): number {
	/* A list's heading and the gap under it are about as high as a row. */
	const heights = rows.map((count) => count + 1);
	const all = heights.reduce((sum, height) => sum + height, 0);
	let first = 0;
	let best = { count: 0, gap: Infinity };
	heights.forEach((height, index) => {
		first += height;
		const gap = Math.abs(all - 2 * first);
		if (gap < best.gap) best = { count: index + 1, gap };
	});
	return best.count;
}
