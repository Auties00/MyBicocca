import type { Fact } from '#lib/ui/Facts.svelte';
import type { Icon } from '#lib/ui/types.ts';

/** One topic of a detail page: a heading with its icon over a card of facts. */
export interface FactSection {
	id: string;
	title: string;
	icon: Icon;
	facts: Fact[];
	/** Free text shown as a paragraph rather than as facts: Esse3's own, in Italian. */
	note?: string;
	/** Closed until asked for. */
	folded?: boolean;
}

/** Facts for each present value, in the order added. */
export class FactList {
	readonly items: Fact[] = [];

	add(label: string, value: string | null | undefined, code = false): this {
		if (value !== null && value !== undefined && value !== '') {
			this.items.push(code ? { label, value, code } : { label, value });
		}
		return this;
	}

	/** A text as Esse3 words it (a description, a name), in Italian whatever the UI's language. */
	italian(label: string, value: string | null | undefined): this {
		if (value !== null && value !== undefined && value !== '') {
			this.items.push({ label, value, lang: 'it' });
		}
		return this;
	}
}
