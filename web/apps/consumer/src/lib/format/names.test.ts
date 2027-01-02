import { describe, expect, it } from 'vitest';
import { italianTitleCase, personName, sentenceCase } from './names.ts';

describe('italianTitleCase', () => {
	it('capitalizes words and keeps minor words lowercase', () => {
		expect(italianTitleCase('ALGORITMI E STRUTTURE DATI')).toBe('Algoritmi e Strutture Dati');
		expect(italianTitleCase('BASI DI DATI')).toBe('Basi di Dati');
		expect(italianTitleCase('ANALISI DELLE RETI SOCIALI')).toBe('Analisi delle Reti Sociali');
	});

	it('capitalizes a minor word that opens the title', () => {
		expect(italianTitleCase('IL LABORATORIO')).toBe('Il Laboratorio');
		expect(italianTitleCase('E-LEARNING E DIDATTICA')).toBe('E-learning e Didattica');
	});

	it('restores final accents written as apostrophes', () => {
		expect(italianTitleCase("AFFIDABILITA' DEI SISTEMI")).toBe('Affidabilità dei Sistemi');
		expect(italianTitleCase('PROBABILITÀ E STATISTICA')).toBe('Probabilità e Statistica');
	});

	it('handles elided articles and prepositions', () => {
		expect(italianTitleCase("FONDAMENTI DELL'INFORMATICA")).toBe("Fondamenti dell'Informatica");
		expect(italianTitleCase("L'ANALISI MATEMATICA")).toBe("L'Analisi Matematica");
		expect(italianTitleCase('STORIA DELL’ARTE')).toBe("Storia dell'Arte");
	});

	it('keeps roman numerals in capitals', () => {
		expect(italianTitleCase('ANALISI MATEMATICA II')).toBe('Analisi Matematica II');
		expect(italianTitleCase('FISICA I')).toBe('Fisica I');
		expect(italianTitleCase('I SISTEMI E I LINGUAGGI')).toBe('I Sistemi e i Linguaggi');
	});

	it('collapses whitespace and capitalizes after punctuation', () => {
		expect(italianTitleCase('  LINGUA   INGLESE (B2)  ')).toBe('Lingua Inglese (B2)');
	});

	it.each([
		['Programmazione in MATLAB', 'Programmazione in MATLAB'],
		['Test INVALSI: teoria e pratica', 'Test INVALSI: teoria e pratica'],
		['ICT per la PA', 'ICT per la PA'],
		['Analisi dei dati', 'Analisi dei dati'],
		['analisi dei dati', 'Analisi dei dati']
	])('leaves what someone typed in small letters: %s', (name, shown) => {
		expect(italianTitleCase(name)).toBe(shown);
	});

	it.each([
		['LABORATORIO DI PROGRAMMAZIONE Web-scritto', 'Laboratorio di Programmazione Web-scritto'],
		['ANALISI E PROGETTO DI ALGORITMI-compitino', 'Analisi e Progetto di Algoritmi-compitino'],
		['BASI DI DATI E SISTEMI (a scelta)', 'Basi di Dati e Sistemi (a scelta)'],
		["L'INFORMATICA nella scuola primaria", "L'Informatica nella scuola primaria"],
		["LA CITTA' e il territorio nella storia", 'La Città e il territorio nella storia'],
		[
			'STATISTICA — con applicazioni alle scienze sociali',
			'Statistica — con applicazioni alle scienze sociali'
		],
		[
			'Modulo avanzato di informatica — LABORATORIO DI RETI',
			'Modulo avanzato di informatica — Laboratorio di Reti'
		]
	])('lowers the words in capitals of a name written in them: %s', (name, shown) => {
		expect(italianTitleCase(name)).toBe(shown);
	});

	it.each([
		['Dottorato in Informatica - XXXVIII ciclo', 'Dottorato in Informatica - XXXVIII ciclo'],
		['STORIA CONTEMPORANEA XX SECOLO', 'Storia Contemporanea XX Secolo'],
		['MIX DI DATI', 'Mix di Dati'],
		['INTELLIGENZA ARTIFICIALE (AI) e medicina', 'Intelligenza Artificiale (AI) e medicina']
	])('keeps a numeral of any length and a short word alone in brackets: %s', (name, shown) => {
		expect(italianTitleCase(name)).toBe(shown);
	});

	it.each([
		['TURNO E (mattina)', 'Turno E (mattina)'],
		['GRUPPO A', 'Gruppo A'],
		['CANALE E-O', 'Canale E-O'],
		['FISICA I (a scelta)', 'Fisica I (a scelta)'],
		['RETI E SISTEMI', 'Reti e Sistemi']
	])('keeps the letter of a group, not the word "e": %s', (name, shown) => {
		expect(italianTitleCase(name)).toBe(shown);
	});

	it('takes the end of a quote for no accent', () => {
		expect(italianTitleCase("LABORATORIO 'ANDREA'")).toBe("Laboratorio 'Andrea'");
	});
});

describe('personName', () => {
	it('capitalizes every part of a name, particles and elisions included', () => {
		expect(personName('ALESSANDRO AUTIERO')).toBe('Alessandro Autiero');
		expect(personName("MARIA D'ANGELO-ROSSI")).toBe("Maria D'Angelo-Rossi");
		expect(personName('PAOLO DELLA VALLE')).toBe('Paolo Della Valle');
	});
});

describe('sentenceCase', () => {
	it('lowers a label in capitals but for its roman numerals and accents', () => {
		expect(sentenceCase('II APPELLO')).toBe('II appello');
		expect(sentenceCase('PROVA INTERMEDIA I')).toBe('Prova intermedia I');
		expect(sentenceCase("PROVA DI META'")).toBe('Prova di metà');
	});

	it('only raises the first letter of a label typed in mixed case', () => {
		expect(sentenceCase('compitino del 12/11')).toBe('Compitino del 12/11');
		expect(sentenceCase('VI appello completo')).toBe('VI appello completo');
	});
});
