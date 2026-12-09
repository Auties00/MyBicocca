import { describe, expect, it } from 'vitest';
import { courseFamily, courseSpaces, type MoodleCandidate } from './moodle.ts';

let nextId = 1;
const candidate = (shortName: string): MoodleCandidate => ({
	id: nextId++,
	shortName,
	name: shortName
});

const summary = (spaces: ReturnType<typeof courseSpaces>) =>
	spaces.map((space) => [space.course.shortName, space.role, space.suffix, space.own]);

describe('courseFamily', () => {
	it('matches the shortname exactly, for the edition year', () => {
		const candidates = [
			candidate('2627-3-E3101Q128'),
			candidate('2526-3-E3101Q128'),
			candidate('2627-3-E3101Q1280'),
			candidate('X2627-3-E3101Q128'),
			candidate('Ricerca Operativa E3101Q128')
		];
		expect(
			courseFamily(candidates, 2026, 'E3101Q128', 3).map((member) => member.course.shortName)
		).toEqual(['2627-3-E3101Q128']);
	});

	it('never matches by substring', () => {
		/* It holds E3303M024, but is the space of E3303M021's module E3303M024M. */
		const candidates = [candidate('2627-3-E3303M021-E3303M024M')];
		expect(courseFamily(candidates, 2026, 'E3303M024', 3)).toEqual([]);
		expect(courseFamily(candidates, 2026, 'E3303M021', 3)).toHaveLength(1);
	});

	it("prefers the course's year of course when the family exists under several", () => {
		const candidates = [candidate('2627-1-E3101Q142'), candidate('2627-2-E3101Q142')];
		const names = (courseYear: number | null) =>
			courseFamily(candidates, 2026, 'E3101Q142', courseYear).map(
				(member) => member.course.shortName
			);
		expect(names(2)).toEqual(['2627-2-E3101Q142']);
		/* Neither is the student's year: both are kept. */
		expect(names(3)).toEqual(['2627-1-E3101Q142', '2627-2-E3101Q142']);
		expect(names(null)).toEqual(['2627-1-E3101Q142', '2627-2-E3101Q142']);
		/* Under one year only, that one is the family whatever the student's year. */
		expect(
			courseFamily([candidates[0]], 2026, 'E3101Q142', 2).map((member) => member.course.shortName)
		).toEqual(['2627-1-E3101Q142']);
	});
});

describe('courseSpaces', () => {
	it("classifies a base space and the spaces of the course's own modules", () => {
		/* Modelli e Computazione 2026/27. */
		const candidates = [
			candidate('2627-1-F1802Q151-F1802Q15102'),
			candidate('2627-1-F1802Q151'),
			candidate('2627-1-F1802Q151-F1802Q15101'),
			candidate('2627-1-F1802Q101')
		];
		expect(
			summary(
				courseSpaces(candidates, {
					year: 2026,
					adCod: 'F1802Q151',
					courseYear: 1,
					ownUnitCodes: ['F1802Q15101', 'F1802Q15102']
				})
			)
		).toEqual([
			['2627-1-F1802Q151', 'base', null, true],
			['2627-1-F1802Q151-F1802Q15101', 'module', 'F1802Q15101', true],
			['2627-1-F1802Q151-F1802Q15102', 'module', 'F1802Q15102', true]
		]);
	});

	it("marks the variant of the chosen stream as the student's, and no other", () => {
		/* Basi di Dati 2024/25. */
		const candidates = [
			candidate('2425-2-E3101Q103'),
			candidate('2425-2-E3101Q103-T1'),
			candidate('2425-2-E3101Q103-T2'),
			candidate('2425-2-E3101Q103-AL')
		];
		const query = { year: 2024, adCod: 'E3101Q103', courseYear: 2, ownUnitCodes: [] };
		expect(summary(courseSpaces(candidates, { ...query, stream: 'T1' }))).toEqual([
			['2425-2-E3101Q103', 'base', null, true],
			['2425-2-E3101Q103-AL', 'variant', 'AL', false],
			['2425-2-E3101Q103-T1', 'variant', 'T1', true],
			['2425-2-E3101Q103-T2', 'variant', 'T2', false]
		]);
		/* No stream chosen: every variant is listed, none marked. */
		expect(
			courseSpaces(candidates, query)
				.filter((space) => space.role === 'variant')
				.every((space) => !space.own)
		).toBe(true);
		/* `A-L` is not `AL`: a suffix that isn't the stream's code can't be mapped. */
		expect(
			courseSpaces(candidates, { ...query, stream: 'A-L' }).find((space) => space.suffix === 'AL')
				?.own
		).toBe(false);
	});

	it("returns the host's family of a shared course, under any year of course", () => {
		/* Matematica II: its own space is an empty shell, the host's has the material. */
		const candidates = [
			candidate('2526-2-E3101Q142'),
			candidate('2526-1-ESM02Q005'),
			candidate('2425-1-ESM01Q005'),
			candidate('2526-1-ESM02Q005-T2')
		];
		expect(
			summary(
				courseSpaces(candidates, {
					year: 2025,
					adCod: 'E3101Q142',
					courseYear: 2,
					ownUnitCodes: ['E3101Q142M'],
					hosts: ['ESM02Q005']
				})
			)
		).toEqual([
			['2526-2-E3101Q142', 'base', null, true],
			['2526-1-ESM02Q005', 'host', null, true],
			['2526-1-ESM02Q005-T2', 'host', 'T2', false]
		]);
	});

	it('finds nothing for a course with no space that year', () => {
		expect(
			courseSpaces([candidate('2526-3-E3101Q135')], {
				year: 2026,
				adCod: 'E3101Q135',
				courseYear: 3,
				ownUnitCodes: []
			})
		).toEqual([]);
	});
});
