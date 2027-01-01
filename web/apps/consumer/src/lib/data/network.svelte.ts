import { on } from 'svelte/events';
import { onReach, reached } from '#lib/api/reach.ts';
import { steadily } from '#lib/ui/steady.svelte.ts';

/** How often a connection that is gone is looked for: a browser that is wrong tells nobody it is back. */
const LOOK_MS = 10_000;

let down = false;
/** What the pages are told of it: their rows about it come and go only between presses. */
let told = $state(false);
const telling = steadily<boolean>((now) => (told = now));
let timer: ReturnType<typeof setTimeout> | undefined;
// Read by nobody but `back`: nothing on the screen depends on it.
// eslint-disable-next-line svelte/prefer-svelte-reactivity
const waiting = new Set<() => void>();

function back(): void {
	for (const run of [...waiting]) run();
}

onReach((ok) => {
	if (ok && !down) return;
	clearTimeout(timer);
	down = !ok;
	telling.tell(down);
	if (down) timer = setTimeout(() => void reached(), LOOK_MS);
	else back();
});

if (typeof window !== 'undefined') {
	on(window, 'offline', () => void reached());
	on(window, 'online', () => {
		if (down) void reached();
		else back();
	});
	void reached();
}

/**
 * Whether there is a connection, as reactive state: not what the browser says, which may be wrong, but
 * what a request found ({@link reached}). It is for telling the student: no button waits for it, as only
 * trying tells. Told once no press is under way: what is to be done as it is back goes in {@link whenBack}.
 */
export const network = {
	get online(): boolean {
		return !told;
	}
};

/** Runs `run` whenever the connection is back, until the function it gives back is called. */
export function whenBack(run: () => void): () => void {
	waiting.add(run);
	return () => void waiting.delete(run);
}
