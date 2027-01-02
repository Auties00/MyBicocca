import { viewScope } from './careerInView.svelte.ts';
import { prefetch, type QueryOptions } from './query.svelte.ts';
import type { CareerScope } from './session.svelte.ts';

/**
 * A page's `load` that starts the queries the page opens with, so hovering (or touching) its link
 * already fetches them: SvelteKit runs `load` on preload, and the page then finds the data on its
 * way or in the cache. Nothing waits on it: the page appears at once, with its skeleton, and a
 * failed prefetch is left for the page to show. The queries are the career's the link names, else
 * the career in view's.
 */
export function prefetchPage(
	queries: (scope: CareerScope) => readonly QueryOptions<unknown>[]
): (event: { parent: () => Promise<unknown>; url: URL }) => Promise<void> {
	return async ({ parent, url }) => {
		await parent();
		const scope = viewScope(url);
		if (scope === undefined) return;
		for (const options of queries(scope)) void prefetch(options);
	};
}
