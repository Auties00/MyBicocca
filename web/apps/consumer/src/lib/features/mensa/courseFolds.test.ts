import { afterEach, expect, it, vi } from 'vitest';
import { CourseFolds, firstColumn, TWO_COLUMNS } from './courseFolds.svelte.ts';

afterEach(() => vi.unstubAllGlobals());

it('in one column only the first kind is open, until the student opens or closes one', () => {
	const folds = new CourseFolds((index) => index === 0);
	folds.width = TWO_COLUMNS - 1;
	expect([7, 8, 9].map((id, index) => folds.isOpen(id, index))).toEqual([true, false, false]);
	folds.set(8, true);
	folds.set(7, false);
	expect([7, 8, 9].map((id, index) => folds.isOpen(id, index))).toEqual([false, true, false]);
	// Another day: a kind opened is open there too, wherever it stands.
	expect(folds.isOpen(8, 4)).toBe(true);
	folds.reset();
	expect(folds.isOpen(7, 0)).toBe(true);
	expect(folds.isOpen(8, 1)).toBe(false);
});

it('in two columns every kind is open, and what was closed is closed again in one', () => {
	const folds = new CourseFolds(() => true);
	folds.width = 390;
	folds.set(1, false);
	expect(folds.isOpen(1, 0)).toBe(false);
	folds.width = TWO_COLUMNS;
	expect(folds.folding).toBe(false);
	expect(folds.isOpen(1, 0)).toBe(true);
	folds.width = 390;
	expect(folds.isOpen(1, 0)).toBe(false);
});

it('with text at twice its size two columns need more room', () => {
	vi.stubGlobal('document', { documentElement: {} });
	vi.stubGlobal('getComputedStyle', () => ({ fontSize: '32px' }));
	const folds = new CourseFolds(() => true);
	folds.width = 740;
	expect(folds.folding).toBe(true);
	folds.width = 930;
	expect(folds.folding).toBe(false);
});

it('the two columns end as near to each other as the order allows', () => {
	// The kinds of a lunch: the fourth, of eight dishes, stands under the first three.
	expect(firstColumn([1, 2, 13, 8, 4, 4, 7, 6])).toBe(4);
	expect(firstColumn([5, 5])).toBe(1);
	expect(firstColumn([24, 1, 1])).toBe(1);
	expect(firstColumn([1, 1, 24])).toBe(2);
	expect(firstColumn([3])).toBe(1);
	expect(firstColumn([])).toBe(0);
});
