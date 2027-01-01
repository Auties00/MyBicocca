import { expect, test } from 'vitest';
import { shortly } from './when.ts';

test('a short time says the hour today, and the day before that', () => {
	const now = new Date(2027, 0, 1, 9, 30).getTime();
	expect(shortly(new Date(2027, 0, 1, 2, 14).getTime(), now)).toBe('02:14');
	expect(shortly(new Date(2026, 11, 31, 23, 59).getTime(), now)).toBe('Yesterday');
	expect(shortly(new Date(2026, 11, 29, 12).getTime(), now)).toBe('29 Dec');
});
