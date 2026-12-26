import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { anySignal, deadline } from './signals.ts';

/** Counts the abort listeners a signal holds. */
function watched(signal: AbortSignal): { readonly count: number } {
	let count = 0;
	const add = signal.addEventListener.bind(signal);
	const remove = signal.removeEventListener.bind(signal);
	vi.spyOn(signal, 'addEventListener').mockImplementation((type, listener, options) => {
		if (type === 'abort') count++;
		add(type, listener, options);
	});
	vi.spyOn(signal, 'removeEventListener').mockImplementation((type, listener, options) => {
		if (type === 'abort') count--;
		remove(type, listener, options);
	});
	return {
		get count() {
			return count;
		}
	};
}

describe('without the native helpers (older engines)', () => {
	const any = Object.getOwnPropertyDescriptor(AbortSignal, 'any');
	const timeout = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');

	beforeEach(() => {
		vi.useFakeTimers();
		Object.defineProperty(AbortSignal, 'any', { value: undefined, configurable: true });
		Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true });
	});

	afterEach(() => {
		if (any) Object.defineProperty(AbortSignal, 'any', any);
		if (timeout) Object.defineProperty(AbortSignal, 'timeout', timeout);
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('aborts a deadline with a TimeoutError once its time has passed', () => {
		const signal = deadline(1000);
		vi.advanceTimersByTime(999);
		expect(signal.aborted).toBe(false);
		vi.advanceTimersByTime(1);
		expect(signal.aborted).toBe(true);
		expect((signal.reason as DOMException).name).toBe('TimeoutError');
	});

	it('aborts with the first signal that does, and leaves every signal', () => {
		const first = new AbortController();
		const second = new AbortController();
		const firstListeners = watched(first.signal);
		const secondListeners = watched(second.signal);
		const signal = anySignal([first.signal, second.signal]);
		expect(firstListeners.count).toBe(1);
		expect(secondListeners.count).toBe(1);

		second.abort('stop');
		expect(signal.aborted).toBe(true);
		expect(signal.reason).toBe('stop');
		expect(firstListeners.count).toBe(0);
		expect(secondListeners.count).toBe(0);
	});

	it('passes a lone signal on without listening to it', () => {
		const controller = new AbortController();
		const listeners = watched(controller.signal);
		expect(anySignal([controller.signal])).toBe(controller.signal);
		expect(listeners.count).toBe(0);
	});

	it('returns a signal that has already aborted', () => {
		const controller = new AbortController();
		controller.abort('gone');
		expect(anySignal([new AbortController().signal, controller.signal])).toBe(controller.signal);
	});

	it('stops its timer when a signal aborts first', () => {
		const controller = new AbortController();
		const listeners = watched(controller.signal);
		const signal = anySignal([controller.signal], 1000);
		expect(vi.getTimerCount()).toBe(1);

		controller.abort('cancelled');
		expect(signal.reason).toBe('cancelled');
		expect(vi.getTimerCount()).toBe(0);
		expect(listeners.count).toBe(0);
	});

	it('leaves the signals once its time has passed', () => {
		const controller = new AbortController();
		const listeners = watched(controller.signal);
		const signal = anySignal([controller.signal], 1000);

		vi.advanceTimersByTime(1000);
		expect(signal.aborted).toBe(true);
		expect((signal.reason as DOMException).name).toBe('TimeoutError');
		expect(listeners.count).toBe(0);
		controller.abort('late');
		expect((signal.reason as DOMException).name).toBe('TimeoutError');
	});
});

describe('with the native helpers', () => {
	it('aborts with any signal or once its time has passed', async () => {
		const controller = new AbortController();
		const signal = anySignal([controller.signal], 10_000);
		controller.abort('stop');
		expect(signal.reason).toBe('stop');

		const timed = anySignal([new AbortController().signal], 1);
		await new Promise((resolve) => timed.addEventListener('abort', resolve));
		expect((timed.reason as DOMException).name).toBe('TimeoutError');
	});
});
