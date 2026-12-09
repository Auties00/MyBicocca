import { describe, expect, it } from 'vitest';
import type { SpaceRole } from './moodle.ts';
import { holdsMaterial, isShared, orderSpaces, spaceTitle } from './spaces.ts';

const space = (id: number, role: SpaceRole, own: boolean) => ({
	course: { id, shortName: `space-${id}`, name: `Space ${id}` },
	role,
	own
});

describe('spaceTitle', () => {
	it('keeps what the space adds to the name of its course', () => {
		const course = 'LINGUAGGI DI PROGRAMMAZIONE';
		expect(spaceTitle(course, 'Linguaggi di Programmazione - Turno 1')).toBe('Turno 1');
		expect(spaceTitle(course, 'Linguaggi di  programmazione: Laboratorio')).toBe('Laboratorio');
		expect(spaceTitle(course, 'Linguaggi di Programmazione (A-L)')).toBe('A-L');
	});

	it('is null for a space named as its course', () => {
		expect(spaceTitle('Basi di Dati', ' BASI DI DATI ')).toBeNull();
		expect(spaceTitle('Basi di Dati', 'Basi di Dati - ')).toBeNull();
	});

	it('keeps whole a name that is not the course name with something added', () => {
		expect(spaceTitle('Analisi Matematica I', 'Analisi Matematica II')).toBe(
			'Analisi Matematica II'
		);
		expect(spaceTitle('Basi di Dati', 'Laboratorio SQL')).toBe('Laboratorio SQL');
	});
});

describe('orderSpaces', () => {
	it('lists the spaces to follow first, the host of a shared course before its own', () => {
		const spaces = [
			space(1, 'base', true),
			space(2, 'variant', false),
			space(3, 'variant', true),
			space(4, 'host', true),
			space(5, 'host', false)
		];
		expect(orderSpaces(spaces).map(({ course }) => course.id)).toEqual([4, 1, 3, 2, 5]);
		expect(spaces.map(({ course }) => course.id)).toEqual([1, 2, 3, 4, 5]);
	});
});

describe('shared courses', () => {
	it('are the ones with a space of their host', () => {
		expect(isShared([space(1, 'base', true), space(2, 'host', false)])).toBe(true);
		expect(isShared([space(1, 'base', true), space(2, 'module', true)])).toBe(false);
	});

	it('have their material in the host space of the student split', () => {
		expect(holdsMaterial(space(1, 'host', true))).toBe(true);
		expect(holdsMaterial(space(2, 'host', false))).toBe(false);
		expect(holdsMaterial(space(3, 'base', true))).toBe(false);
	});
});
