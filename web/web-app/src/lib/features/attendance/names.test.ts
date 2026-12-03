import { describe, expect, it } from 'vitest';
import { normalizeSubjectName } from './names.ts';

describe('normalizeSubjectName', () => {
	it('trims, collapses blanks and uppercases', () => {
		expect(normalizeSubjectName('  Basi   di\tdati ')).toBe('BASI DI DATI');
	});
});
