import { flushSync } from 'svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { midComputation } from '#lib/testing/midComputation.svelte.ts';
import { AttemptClock } from './clock.svelte.ts';

const MINUTE = 60_000;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(0);
	vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible' }));
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('catches up as the page is shown again, also in the middle of a computation', () => {
	let clock!: AttemptClock;
	const stop = $effect.root(() => {
		clock = new AttemptClock({
			deadline: () => 6 * MINUTE,
			timeLimit: () => 600,
			running: () => true,
			onphase: () => {}
		});
	});
	flushSync();
	// The timers of a hidden tab sleep.
	vi.setSystemTime(4 * MINUTE);
	midComputation(() => document.dispatchEvent(new Event('visibilitychange')));
	expect(clock.left).toBe(2 * MINUTE);
	stop();
});
