import { describe, expect, it } from 'vitest';
import { normalizeSubjectName, subjectBase } from './names.ts';

describe('normalizeSubjectName', () => {
	it('trims, collapses blanks and uppercases', () => {
		expect(normalizeSubjectName('  Basi   di\tdati ')).toBe('BASI DI DATI');
	});
});

describe('subjectBase', () => {
	it('strips the turno and group EasyStaff appends to a course name', () => {
		expect(subjectBase('ANALISI E PROGETTO DI ALGORITMI (T1 LEZ + ESE + LAB)')).toBe(
			'ANALISI E PROGETTO DI ALGORITMI'
		);
		expect(subjectBase('INGEGNERIA DEL SOFTWARE - LAB')).toBe('INGEGNERIA DEL SOFTWARE');
		expect(subjectBase('INTERAZIONE UOMO - MACCHINA')).toBe('INTERAZIONE UOMO - MACCHINA');
		expect(subjectBase('BASI DI DATI')).toBe('BASI DI DATI');
	});
});
