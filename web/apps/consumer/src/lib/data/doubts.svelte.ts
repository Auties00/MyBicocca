import { SvelteMap } from 'svelte/reactivity';
import type { Query } from './query.svelte.ts';

export interface Doubt<T> {
	what: T;
	/** Only a list asked for after this tells what became of it. */
	at: number;
	/** The student has read that it got no answer. */
	closed: boolean;
}

/** Whether what `query` holds was asked for after `doubt` came up: one on its way then may be older. */
export function readSince(query: Query<unknown>, doubt: Doubt<unknown>): boolean {
	return (query.askedAt ?? 0) > doubt.at;
}

/** Reads `query` anew for `doubt`; where that only waited for a load on its way before it, once more. */
export async function readAnew(query: Query<unknown>, doubt?: Doubt<unknown>): Promise<void> {
	await query.refresh();
	if (doubt && !query.error && !readSince(query, doubt)) await query.refresh();
}

/**
 * This visit's steps that got no answer, by what they were about. None of them is offered again before
 * what the service holds was read anew.
 */
export class Doubts<T> {
	readonly #open = new SvelteMap<string, Doubt<T>>();

	of(id: string): Doubt<T> | undefined {
		return this.#open.get(id);
	}

	raise(id: string, what: T): void {
		this.#open.set(id, { what, at: Date.now(), closed: false });
	}

	/** `closed`: the student has read it; not: it is to be said again. */
	say(id: string, closed: boolean): void {
		const doubt = this.#open.get(id);
		if (doubt) this.#open.set(id, { ...doubt, closed });
	}

	/** What became of it is known. */
	clear(id: string): void {
		this.#open.delete(id);
	}
}
