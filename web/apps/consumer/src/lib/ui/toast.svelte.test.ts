import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from './toast.svelte.ts';

describe('toasts while the browser asks something', () => {
	beforeEach(() => void vi.useFakeTimers());
	afterEach(() => void vi.useRealTimers());

	it('are held until every question is answered, whatever the answer', async () => {
		const first = Promise.withResolvers<boolean>();
		const second = Promise.withResolvers<boolean>();
		const answers = [toast.holdFor(first.promise), toast.holdFor(second.promise)];
		expect(toast.held).toBe(true);
		first.resolve(true);
		await expect(answers[0]).resolves.toBe(true);
		expect(toast.held).toBe(true);
		second.reject(new Error('refused'));
		await expect(answers[1]).rejects.toThrow('refused');
		expect(toast.held).toBe(false);
	});

	it('are let go when a question is left unanswered, and only once', async () => {
		const question = Promise.withResolvers<boolean>();
		const answer = toast.holdFor(question.promise);
		vi.advanceTimersByTime(30_000);
		expect(toast.held).toBe(false);
		question.resolve(false);
		await answer;
		void toast.holdFor(new Promise(() => {}));
		expect(toast.held).toBe(true);
	});
});
