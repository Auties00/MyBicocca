import { describe, expect, it } from 'vitest';
import { RateBudget } from './rateBudget.ts';

const answer = (remaining: number | string, reset: number | string) =>
	new Headers({ xratelimitremaining: String(remaining), xratelimitreset: String(reset) });

function budgetAt(start = 1_000_000) {
	let now = start;
	const budget = new RateBudget(() => now);
	return { budget, advance: (ms: number) => (now += ms) };
}

describe('RateBudget', () => {
	it('is unbounded until an answer says what is left', () => {
		const { budget } = budgetAt();
		expect(budget.remaining).toBe(Infinity);
		expect(budget.resetIn).toBe(0);
		budget.note(new Headers({ 'content-type': 'application/json' }));
		expect(budget.remaining).toBe(Infinity);
	});

	it('follows the count of the answers, and how long the window lasts', () => {
		const { budget, advance } = budgetAt();
		budget.note(answer(58, 40));
		expect(budget.remaining).toBe(58);
		expect(budget.resetIn).toBeGreaterThanOrEqual(40_000);
		advance(10_000);
		budget.note(answer(31, 30));
		expect(budget.remaining).toBe(31);
	});

	it('keeps the lowest count of a window when answers arrive out of order', () => {
		const { budget, advance } = budgetAt();
		budget.note(answer(3, 20));
		advance(200);
		budget.note(answer(5, 20));
		expect(budget.remaining).toBe(3);
	});

	it('starts over once the window has ended, by the clock or by the answers', () => {
		const { budget, advance } = budgetAt();
		budget.note(answer(0, 5));
		expect(budget.remaining).toBe(0);
		expect(budget.resetIn).toBeGreaterThan(5_000);
		advance(5_001);
		expect(budget.remaining).toBe(Infinity);
		expect(budget.resetIn).toBe(0);

		const next = budgetAt();
		next.budget.note(answer(0, 2));
		next.advance(1_500);
		/* The server's window ended before this clock thought: its new count stands. */
		next.budget.note(answer(59, 60));
		expect(next.budget.remaining).toBe(59);
	});

	it('ignores headers it cannot read', () => {
		const { budget } = budgetAt();
		budget.note(answer(10, 30));
		budget.note(answer('', 30));
		budget.note(answer('many', 30));
		budget.note(answer(-1, 30));
		expect(budget.remaining).toBe(10);
	});
});
