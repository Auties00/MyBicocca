import { describe, expect, it } from 'vitest';
import { shortLabelFor } from './labels.ts';

describe('shortLabelFor', () => {
	it.each([
		['Algoritmi e Strutture Dati', 'ASD'],
		['Calcolo delle Probabilità', 'CP'],
		['Fondamenti di Informatica', 'FI'],
		['Analisi Matematica I', 'AM1'],
		['Programmazione 1', 'Prog1'],
		['Statistica', 'Stat'],
		['Lingua Inglese B2', 'LIB2'],
		['Analisi I (modulo A)', 'Anal1'],
		["Metodi Matematici per l'Ingegneria", 'MMI'],
		['BASI DI DATI', 'BD'],
		['SISTEMI OPERATIVI', 'SO'],
		['PROBABILITÀ E STATISTICA', 'PS'],
		['Sviluppo, Analisi, Progetto e Gestione di Sistemi Informativi Complessi', 'SAPGS']
	])('%s → %s', (name, label) => {
		expect(shortLabelFor(name)).toBe(label);
	});

	it('keeps a lone suffix, and gives up on nothing', () => {
		expect(shortLabelFor('Il 2')).toBe('2');
		expect(shortLabelFor('(solo note)')).toBeNull();
		expect(shortLabelFor('   ')).toBeNull();
	});
});
