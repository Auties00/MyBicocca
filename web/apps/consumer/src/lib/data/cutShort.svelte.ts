/**
 * Loads the page again where it comes back from the back/forward cache with Svelte stuck in the middle
 * of a computation. Firefox ends the script of a page it is leaving, and no `finally` block runs: a
 * computation ended so counts as still under way, and whatever then sets state outside an event (an
 * answer, a timer) is refused (`state_unsafe_mutation`) for as long as the page lives. Firefox 162 puts
 * such a page in its cache all the same. Call once, as the app starts.
 */
export function reloadIfCutShort(reload = () => location.reload()): void {
	// Not by Svelte's `on`, which runs a handler outside any computation: this one must see it.
	window.addEventListener('pageshow', (event) => {
		if (event.persisted && $effect.tracking()) reload();
	});
}
