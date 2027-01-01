/**
 * Runs `run` while Svelte works something out, as the browser can send an event then, and gives back what
 * it does. A test that reloads the modules (`vi.resetModules`) imports it after that: it must be of the
 * same Svelte as what is tested.
 */
export function midComputation<T>(run: () => T): T {
	const result = $derived.by(run);
	return result;
}
