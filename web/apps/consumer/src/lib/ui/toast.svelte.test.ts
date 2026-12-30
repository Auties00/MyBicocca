import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toast } from './toast.svelte.ts';

describe('a toast that comes first', () => {
	const messages = () => toast.items.map((item) => item.message);
	beforeEach(() => void (toast.items = []));

	it('stays at the front, whatever comes after it, until it is closed', () => {
		const id = toast.show({ message: 'maybe paid', duration: 0, first: true });
		for (let i = 1; i <= 6; i++) toast.success(`saved ${i}`);
		expect(messages()).toEqual(['maybe paid', 'saved 6', 'saved 5', 'saved 4', 'saved 3']);
		toast.dismiss(id);
		expect(messages()[0]).toBe('saved 6');
	});

	it('is the first shown after the lock too', () => {
		toast.show({ message: 'maybe paid', duration: 0, first: true, afterLock: 'same-account' });
		toast.conceal();
		for (let i = 1; i <= 6; i++) toast.show({ message: `kept ${i}`, afterLock: 'anyone' });
		toast.reveal(true);
		expect(messages().slice(0, 2)).toEqual(['maybe paid', 'kept 6']);
		expect(messages()).toHaveLength(5);
	});
});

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
