import type { Venue } from './venue.svelte.ts';

/** Most edits are saved sooner than this; saying "not saved yet" about them would only flicker. */
const LATE_MS = 700;
const NOTHING: Venue['unsaved'] = new Map();

/**
 * What still waits to be saved, once that takes longer than usual or as soon as the server can't be
 * reached. To be called while a component is set up.
 */
export function lateUnsaved(venue: () => Venue): () => Venue['unsaved'] {
	let late = $state(false);
	const some = $derived(venue().unsaved.size > 0);
	const offline = $derived(venue().link === 'offline' || venue().link === 'signed-out');
	$effect(() => {
		if (!some) return;
		if (offline) late = true;
		const timer = setTimeout(() => (late = true), LATE_MS);
		return () => {
			clearTimeout(timer);
			late = false;
		};
	});
	return () => (late ? venue().unsaved : NOTHING);
}
