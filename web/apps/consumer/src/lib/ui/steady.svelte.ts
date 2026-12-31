/*
 * What comes or goes by itself above what a finger is on ("not updated, retry", "no connection", a list
 * read again) moves the page between the press and its click, and the tap is lost or goes to what came
 * there. So it waits until the press has had its click. What a press itself asks for never waits.
 */
import { untrack } from 'svelte';
import { watchTaps } from './tapWatch.ts';

/** It lives as long as the app: a watch only knows of the presses that began after it. */
const taps = typeof window === 'undefined' ? undefined : watchTaps(window, { mouse: true });

/** Settles at once, or when the press under way has had its click. */
export function pressOver(): Promise<void> {
	return taps?.over() ?? Promise.resolve();
}

/**
 * Gives each value on to `show`: at once, or, under a press, once that is over, and then only the last
 * of them. `drop` forgets one that waits.
 */
export function steadily<T>(show: (value: T) => void): { tell(value: T): void; drop(): void } {
	let held: { value: T } | undefined;
	const drop = () => void (held = undefined);
	const release = () => {
		if (held === undefined) return;
		const { value } = held;
		drop();
		show(value);
	};
	return {
		tell(value) {
			const waits = held !== undefined;
			held = { value };
			if (!taps?.pressing) release();
			else if (!waits) void taps.over().then(release);
		},
		drop
	};
}

/**
 * What `read` gives, for a row a component shows by it, which so comes and goes only between presses.
 * Call it while the component initializes.
 */
export function steady<T>(read: () => T): { readonly current: T } {
	let current = $state.raw(untrack(read));
	const row = steadily<T>((value) => (current = value));
	$effect.pre(() => {
		const value = read();
		untrack(() => row.tell(value));
	});
	$effect.pre(() => row.drop);
	return {
		get current() {
			return current;
		}
	};
}
