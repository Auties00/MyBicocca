import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Career } from '#lib/data/account.ts';
import {
	bookingBuilding,
	bookingPlace,
	bookingZone,
	buildingLine,
	compactLibraryName,
	libraryBuilding,
	libraryWebsite,
	preferredCampus,
	rememberLibrary,
	sortForCampus
} from './catalog.ts';
import type { Library, Reservation } from './model.ts';

const CENTRALE = '4912615d-501b-4c4e-a2a7-ccaec81c5429';
const MEDICINA = '455e0d1d-2236-4e49-8e76-f1b931b08974';

const library = (id: string, place: string | null = null) =>
	({ id, name: id, place, picture: null, open: null, occupancy: null }) satisfies Library;

const booked = (name: string, place: string | null) =>
	({ library: name, place }) as unknown as Reservation;

const career = (description: string, extra: Partial<Career> = {}) =>
	({
		id: 1,
		description,
		status: 'active',
		academicYear: 2025,
		academicYearEnrollmentId: 2025,
		...extra
	}) as Career;

const stored = new Map<string, string>();
beforeEach(() => {
	stored.clear();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => stored.set(key, value)
	});
});

describe('the building line', () => {
	it('adds the floor of a library the app knows', () => {
		expect(buildingLine(library(CENTRALE, 'Ed. U6 Agorà'))).toMatch(/^Ed\. U6 Agorà · /);
		expect(buildingLine(library('other', 'Ed. U1'))).toBe('Ed. U1');
		expect(buildingLine(library('other'))).toBeNull();
	});
});

describe('the short name', () => {
	it('finds the library by its name or its building', () => {
		expect(compactLibraryName(booked('Biblioteca Centrale', null))).toBe('Centrale');
		expect(compactLibraryName(booked('Biblioteca', 'Ed. U08 Asclepio'))).toBe('Medicina');
		expect(compactLibraryName(booked('Sala studio', 'Ed. U6 Agorà'))).toBe('Centrale');
	});

	it('keeps the name of any other library', () => {
		expect(compactLibraryName(booked('Polo di Lecco', 'Ed. U16'))).toBe('Polo di Lecco');
	});
});

describe('a booking’s library', () => {
	it('has its floor and its building on the map', () => {
		const centrale = booked('Biblioteca Centrale', 'Ed. U6 Agorà');
		expect(bookingPlace(centrale)).toMatch(/^Ed\. U6 Agorà · /);
		expect(bookingBuilding(centrale)).toBe('U06');
		expect(bookingBuilding(booked('Biblioteca di Medicina', null))).toBe('U08');
	});

	it('of another site keeps what the booking says', () => {
		const lecco = booked('Polo di Lecco', 'Ed. U16');
		expect(bookingPlace(lecco)).toBe('Ed. U16');
		expect(bookingBuilding(lecco)).toBe('U16');
		expect(bookingBuilding(booked('Sala studio', null))).toBeUndefined();
	});
});

describe('the zone of a seat', () => {
	const zone = (seatShort: string, name = 'Biblioteca Centrale') =>
		bookingZone({ ...booked(name, null), seatShort });

	it('is the letter of the main library’s seats', () => {
		expect(zone('R 42')).toBe('red');
		expect(zone('g12')).toBe('yellow');
		expect(zone('A')).toBe('orange');
	});

	it('is not read into a carrel, another name or another library', () => {
		for (const seat of ['Carrel 3', 'Aula 2', 'Posto 101', '']) expect(zone(seat)).toBeUndefined();
		expect(zone('R 42', 'Biblioteca di Medicina')).toBeUndefined();
	});
});

describe('the contacts of a library', () => {
	it('of the university lead to its own pages', () => {
		expect(libraryWebsite(CENTRALE, null)?.label).toBe('biblio.unimib.it');
		expect(libraryBuilding(MEDICINA, null)).toBe('U08');
	});

	it('of any other are Affluences’, a web address only', () => {
		expect(libraryWebsite('other', 'https://www.example.org/')).toEqual({
			href: 'https://www.example.org/',
			label: 'example.org'
		});
		expect(libraryWebsite('other', 'javascript:alert(1)')).toBeUndefined();
		expect(libraryBuilding('other', 'Ed. U1')).toBe('U1');
	});
});

describe('the campus that comes first', () => {
	it('is the last library used, before the degree programme', () => {
		rememberLibrary('a', MEDICINA);
		expect(preferredCampus({ id: 'a', careers: [career('INFORMATICA')] })).toBe('monza');
		expect(preferredCampus({ id: 'b', careers: [career('INFORMATICA')] })).toBe('milano');
	});

	it('leaves out a library it does not know', () => {
		rememberLibrary('a', 'elsewhere');
		expect(stored.size).toBe(0);
	});

	it('reads the programme whole word by whole word, accents and case aside', () => {
		const of = (name: string) => preferredCampus({ id: 'a', careers: [career(name)] });
		expect(of('FISIOTERAPIA (ABILITANTE)')).toBe('monza');
		expect(of('Terapia della neuro e psicomotricità dell’età evolutiva')).toBe('monza');
		expect(of('BIOTECNOLOGIE')).toBe('milano');
		expect(of('BIOTECNOLOGIE MEDICHE')).toBe('monza');
		expect(of('  ')).toBeUndefined();
	});

	it('follows the career the student is in now', () => {
		const careers = [
			career('OSTETRICIA', { id: 1, status: 'graduated', academicYear: 2020 }),
			career('INFORMATICA', { id: 2 })
		];
		expect(preferredCampus({ id: 'a', careers })).toBe('milano');
		expect(preferredCampus({ id: 'a', careers: [] })).toBeUndefined();
	});

	it('works without storage', () => {
		vi.stubGlobal('localStorage', undefined);
		rememberLibrary('a', MEDICINA);
		expect(preferredCampus({ id: 'a', careers: [career('INFORMATICA')] })).toBe('milano');
	});
});

describe('the order of the libraries', () => {
	const ids = (list: Library[]) => list.map((item) => item.id);
	const all = [library('other'), library(MEDICINA), library(CENTRALE)];

	it('puts the campus first, then the main library', () => {
		expect(ids(sortForCampus(all, 'monza'))).toEqual([MEDICINA, CENTRALE, 'other']);
		expect(ids(sortForCampus(all))).toEqual([CENTRALE, 'other', MEDICINA]);
	});
});
