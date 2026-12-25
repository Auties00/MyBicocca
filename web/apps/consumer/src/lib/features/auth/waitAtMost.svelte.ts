/** How long a step's button waits for the list on screen before the student may go on without it. */
export const WAIT_LIMIT_MS = 5000;

/** How long what has just come in takes no press: one on its way was meant for what stood there before. */
export const SETTLE_MS = 500;

/**
 * The wait of a button for what is loading, over after {@link WAIT_LIMIT_MS} even while it goes on
 * loading. Whatever ends the loading, a failure too, ends the wait at once. Called while a component
 * initialises: effects keep the time.
 */
export function waitAtMost(loading: () => boolean) {
	/* A boolean of its own: what `loading` reads may change while it goes on loading, as the year does. */
	const on = $derived(loading());
	let over = $state(false);
	let fresh = $state(false);
	$effect(() => {
		if (!on) return;
		fresh = false;
		const timer = setTimeout(() => (over = true), WAIT_LIMIT_MS);
		return () => {
			clearTimeout(timer);
			over = false;
			fresh = true;
		};
	});
	$effect(() => {
		if (!fresh) return;
		const timer = setTimeout(() => (fresh = false), SETTLE_MS);
		return () => clearTimeout(timer);
	});
	return {
		/** Still waiting: the button takes no press. */
		get waiting() {
			return on && !over;
		},
		/** What was loading has just come in: it takes no press yet. */
		get fresh() {
			return fresh;
		}
	};
}
