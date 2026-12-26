import { flushSync } from 'svelte';
import { SvelteSet } from 'svelte/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTLE_MS, WAIT_LIMIT_MS, waitAtMost } from './waitAtMost.svelte.ts';

describe('waitAtMost', () => {
	let year = $state(2);
	let ready: SvelteSet<number>;
	let wait: ReturnType<typeof waitAtMost>;
	let close: () => void;

	/** Whether the button waits, after `change`. */
	function waitsAfter(change: () => unknown): boolean {
		change();
		flushSync();
		return wait.waiting;
	}
	const pass = (ms: number) => () => vi.advanceTimersByTime(ms);

	beforeEach(() => {
		vi.useFakeTimers();
		year = 2;
		ready = new SvelteSet();
		close = $effect.root(() => {
			wait = waitAtMost(() => !ready.has(year));
		});
		flushSync();
	});
	afterEach(() => {
		close();
		vi.useRealTimers();
	});

	it('waits while the list loads, and no longer', () => {
		expect(wait.waiting).toBe(true);
		expect(waitsAfter(pass(WAIT_LIMIT_MS - 1))).toBe(true);
		expect(waitsAfter(() => ready.add(2))).toBe(false);
	});

	it('lets the student go on after 5 seconds of a slow load', () => {
		expect(waitsAfter(pass(5000))).toBe(false);
		expect(waitsAfter(pass(60_000))).toBe(false);
		expect(waitsAfter(() => ready.add(2))).toBe(false);
	});

	it('waits anew for what is loaded next, its own 5 seconds', () => {
		waitsAfter(pass(4000));
		waitsAfter(() => ready.add(2));
		expect(waitsAfter(() => (year = 3))).toBe(true);
		expect(waitsAfter(pass(4000))).toBe(true);
		expect(waitsAfter(pass(1000))).toBe(false);
	});

	it('does not wait again for the next year, nor when another one comes in, while it goes on loading', () => {
		waitsAfter(pass(5000));
		expect(waitsAfter(() => (year = 3))).toBe(false);
		expect(waitsAfter(() => ready.add(2))).toBe(false);
		expect(wait.fresh).toBe(false);
	});

	it('keeps presses off what has just come in, in time or late', () => {
		expect(wait.fresh).toBe(false);
		waitsAfter(() => ready.add(2));
		expect(wait.fresh).toBe(true);
		waitsAfter(pass(SETTLE_MS));
		expect(wait.fresh).toBe(false);
		waitsAfter(() => (year = 3));
		waitsAfter(pass(20_000));
		expect(wait.fresh).toBe(false);
		waitsAfter(() => ready.add(3));
		expect(wait.fresh).toBe(true);
		waitsAfter(pass(SETTLE_MS - 1));
		expect(wait.fresh).toBe(true);
		waitsAfter(pass(1));
		expect(wait.fresh).toBe(false);
	});
});
