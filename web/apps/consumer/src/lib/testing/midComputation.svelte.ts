/**
 * Runs `run` while Svelte works something out, and gives back what it does. No event comes then, but after
 * Firefox has ended a page's script inside a computation all of them find Svelte so (data/cutShort.svelte.ts).
 * A test that reloads the modules (`vi.resetModules`) imports it after that: it must be of the
 * same Svelte as what is tested.
 */
export function midComputation<T>(run: () => T): T {
	const result = $derived.by(run);
	return result;
}
