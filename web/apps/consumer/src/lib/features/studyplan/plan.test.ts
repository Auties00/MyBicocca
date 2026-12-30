import {
	decodeEsse3StudyPlan,
	decodeEsse3StudyPlanHeader,
	type Esse3StudyPlanHeader
} from '@mybicocca/data-api/esse3';
import { describe, expect, it } from 'vitest';
import { groupByYear, openYears, pickPlanHeader, sentenceCase, toStudyPlan } from './plan.ts';

function wire<T>(decode: (json: unknown) => T | undefined, json: unknown): T {
	const value = decode(json);
	if (value === undefined) throw new Error('not an object');
	return value;
}

const header = wire(decodeEsse3StudyPlanHeader, {
	stuId: 1,
	pianoId: 2,
	tipoPiano: 'S',
	stato: 'A',
	dataUltimaVarStato: '14/10/2025',
	regsceId: 3,
	schemaId: 4
});

describe('toStudyPlan', () => {
	it('keeps only the chosen activities of the choice tree, with their fallbacks', () => {
		const plan = toStudyPlan(
			header,
			wire(decodeEsse3StudyPlan, {
				attivita: [
					{ adsceId: 10, sceltaFlg: 1, adLibCod: 'A1', adLibDes: 'ALGEBRA', peso: 8, annoCorso: 1 },
					{ adsceId: 11, sceltaFlg: 0, adLibCod: 'A2', adLibDes: 'NOT CHOSEN', peso: 6 },
					{
						sceltaAdId: 12,
						chiaveADContestualizzata: { adCod: 'A3', adDes: 'FISICA' },
						peso: 6,
						annoCorso: 2
					},
					{ adsceId: 13, sceltaFlg: 1, peso: 6 }
				]
			})
		);
		expect(plan).toMatchObject({ planId: 2, studentId: 1, type: 'standard', state: 'A' });
		expect(plan.lastChange?.toString()).toBe('2025-10-14');
		expect(plan.courses).toEqual([
			{ id: 10, name: 'ALGEBRA', code: 'A1', credits: 8, year: 1 },
			{ id: 12, name: 'FISICA', code: 'A3', credits: 6, year: 2 }
		]);
	});
});

describe('groupByYear', () => {
	const course = (id: number, year: number, credits: number) => ({
		id,
		name: `C${id}`,
		code: null,
		credits,
		year
	});
	const courses = [course(1, 2, 6), course(2, 0, 3), course(3, 1, 8), course(4, 2, 7.5)];

	it('orders the years with the year-less activities last and sums their credits', () => {
		const years = groupByYear(courses);
		expect(years.map((year) => [year.year, year.courses.length, year.credits])).toEqual([
			[1, 1, 8],
			[2, 2, 13.5],
			[0, 1, 3]
		]);
		expect(years.every((year) => year.earned === 0)).toBe(true);
	});

	it('counts the credits of the passed activities per year', () => {
		const years = groupByYear(courses, (item) => item.id !== 1);
		expect(years.map((year) => year.earned)).toEqual([8, 7.5, 3]);
		expect(years.map((year) => year.passed)).toEqual([1, 1, 1]);
	});
});

describe('openYears', () => {
	const plan = (perYear: number, passedUpTo: number) =>
		groupByYear(
			[1, 2, 3].flatMap((year) =>
				Array.from({ length: perYear }, (_, i) => ({
					id: year * 100 + i,
					name: `C${year}${i}`,
					code: null,
					credits: 8,
					year
				}))
			),
			(course) => course.year <= passedUpTo
		);

	it('opens the year the student is in, and no other', () => {
		expect([...openYears(plan(7, 1), 2)]).toEqual([2]);
		expect([...openYears(plan(7, 0), 3)]).toEqual([3]);
	});

	it('goes on to the first year with something left where that one is done, or not known', () => {
		expect([...openYears(plan(7, 1), 1)]).toEqual([2]);
		expect([...openYears(plan(7, 1), null)]).toEqual([2]);
	});

	it('opens the last year of a plan with all passed, and every year of a short one', () => {
		expect([...openYears(plan(7, 3), 3)]).toEqual([3]);
		expect([...openYears(plan(4, 1), 2)]).toEqual([1, 2, 3]);
		expect([...openYears([], 2)]).toEqual([]);
	});
});

describe('sentenceCase', () => {
	it('turns capitals into a sentence and leaves mixed case alone', () => {
		expect(sentenceCase('PERCORSO COMUNE')).toBe('Percorso comune');
		expect(sentenceCase('Data Science')).toBe('Data Science');
	});
});

describe('pickPlanHeader', () => {
	const planHeader = (planId: number, state: string) => ({ planId, state }) as Esse3StudyPlanHeader;

	it('prefers the approved plan, else the latest', () => {
		expect(pickPlanHeader([planHeader(1, 'A'), planHeader(2, 'P')])?.planId).toBe(1);
		expect(
			pickPlanHeader([planHeader(1, 'P'), planHeader(3, 'B'), planHeader(2, 'P')])?.planId
		).toBe(3);
		expect(pickPlanHeader([])).toBeUndefined();
	});
});
