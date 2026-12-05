/* eslint-disable svelte/prefer-svelte-reactivity -- every map here is replaced whole, never changed in place */
import { untrack } from 'svelte';
import { cache, policies, type QueryOptions } from './query.svelte.ts';
import { keyString, type QuerySnapshot } from './queryCache.ts';

const pending: QuerySnapshot<never> = {
	data: undefined,
	error: undefined,
	status: 'pending',
	refreshing: false,
	updatedAt: undefined
};

/**
 * Reactive data for a list of queries that changes as the page's state does, such as one per
 * folder the calendar shows. Like `query`, cached data comes at once and stale data reloads; a
 * query that leaves the list stops being observed. Create it while a component initializes.
 */
export class QueryGroup<T> {
	/** Each query's state, by `keyString` of its key. */
	snapshots = $state.raw<ReadonlyMap<string, QuerySnapshot<T>>>(new Map());
	readonly #options: () => readonly QueryOptions<T>[];

	constructor(options: () => readonly QueryOptions<T>[]) {
		this.#options = options;
		const list = $derived(options());
		const signature = $derived(list.map((item) => keyString(item.key)).join('\n'));
		$effect(() => {
			void signature;
			const current = untrack(() => list);
			const seen = new Set<string>();
			const stops = current.flatMap((item) => {
				const key = keyString(item.key);
				if (seen.has(key)) return [];
				seen.add(key);
				return [
					cache.observe<T>(item.key, item.load, item.policy ?? policies.live, (snapshot) =>
						untrack(() => {
							this.snapshots = new Map(this.snapshots).set(key, snapshot);
						})
					)
				];
			});
			untrack(() => {
				const kept = new Map([...this.snapshots].filter(([key]) => seen.has(key)));
				if (kept.size !== this.snapshots.size) this.snapshots = kept;
			});
			return () => {
				for (const stop of stops) stop();
			};
		});
	}

	/** The state of the query with `key`; pending until it is observed. */
	get(key: string): QuerySnapshot<T> {
		return this.snapshots.get(key) ?? pending;
	}

	/** Reloads every query of the list now, fresh or not. */
	refresh = async (): Promise<void> => {
		await Promise.all(this.#options().map((item) => cache.refresh(item.key)));
	};
}
