import { expect, test } from 'vitest';
import { ask, taken } from './asked.ts';

test('a code is looked up once, not again when someone comes back', () => {
	expect(taken()).toBe('');
	ask('ABCDE-12345');
	expect(taken()).toBe('ABCDE-12345');
	expect(taken()).toBe('');
});
