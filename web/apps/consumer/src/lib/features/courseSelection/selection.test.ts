import { describe, expect, it } from 'vitest';
import {
	addedPlanCourse,
	defaultSelection,
	parseSelection,
	savedAdded,
	savedCourse,
	selectedByDefault,
	splitEditionYear,
	type SelectableCourse
} from './selection.ts';

const CURRENT = 2026;

const course = (overrides: Partial<SelectableCourse> = {}): SelectableCourse => ({
	code: 'E3101Q113',
	status: 'attended',
	offerYear: 2026,
	hasLessons: true,
	...overrides
});

describe('selectedByDefault', () => {
	it('checks a course of this year, whichever semester it is taught in', () => {
		expect(selectedByDefault(course(), CURRENT)).toBe(true);
		expect(selectedByDefault(course({ status: 'planned' }), CURRENT)).toBe(true);
		expect(selectedByDefault(course({ status: 'not_started' }), CURRENT)).toBe(true);
	});

	it('checks an overdue course of an earlier year', () => {
		expect(selectedByDefault(course({ offerYear: 2025 }), CURRENT)).toBe(true);
		expect(selectedByDefault(course({ offerYear: 2023, status: 'planned' }), CURRENT)).toBe(true);
	});

	it('leaves out passed courses, courses without lessons and those of later years', () => {
		expect(selectedByDefault(course({ status: 'passed' }), CURRENT)).toBe(false);
		expect(selectedByDefault(course({ status: 'passed', offerYear: 2025 }), CURRENT)).toBe(false);
		expect(selectedByDefault(course({ hasLessons: false, offerYear: 2025 }), CURRENT)).toBe(false);
		expect(selectedByDefault(course({ offerYear: 2027 }), CURRENT)).toBe(false);
		expect(selectedByDefault(course({ offerYear: 0 }), CURRENT)).toBe(false);
	});

	it('gives the default selection with no split chosen', () => {
		expect(
			defaultSelection(
				[
					course({ code: 'A' }),
					course({ code: 'B', status: 'passed' }),
					course({ code: 'C', offerYear: 2025 }),
					course({ code: 'D', offerYear: 2027 })
				],
				CURRENT
			)
		).toEqual([{ adCod: 'A' }, { adCod: 'C' }]);
	});
});

describe('splitEditionYear', () => {
	it("offers this year's splits when the course is offered, else those of its own year", () => {
		expect(splitEditionYear({ offerYear: 2025 }, 2026, true)).toBe(2026);
		expect(splitEditionYear({ offerYear: 2024 }, 2026, false)).toBe(2024);
		expect(splitEditionYear({ offerYear: 0 }, 2026, false)).toBe(2026);
	});
});

describe('saved selection', () => {
	it('keeps only the parts of the split that were chosen', () => {
		expect(savedCourse('E3101Q128', { stream: 'T1' })).toEqual({
			adCod: 'E3101Q128',
			stream: 'T1'
		});
		expect(savedCourse('E3101Q128')).toEqual({ adCod: 'E3101Q128' });
	});

	it('reads what was stored, dropping what is not a course', () => {
		expect(
			parseSelection([
				{ adCod: 'E3101Q128', stream: 'T1', exerciseGroup: 'T1GEA', labGroup: '' },
				{ adCod: 'E3101Q113' },
				{ adCod: 'E3101Q113', stream: 'T2' },
				{ stream: 'T1' },
				null,
				'E3101Q100'
			])
		).toEqual([
			{ adCod: 'E3101Q128', stream: 'T1', exerciseGroup: 'T1GEA' },
			{ adCod: 'E3101Q113' }
		]);
		expect(parseSelection([])).toEqual([]);
	});

	it('keeps what names a course added from another programme', () => {
		const added = {
			name: 'BASI DI DATI',
			offerYear: 2026,
			programCode: 'E4104B',
			programName: 'STATISTICA E GESTIONE DELLE INFORMAZIONI'
		};
		expect(savedCourse('E4104B012', { stream: 'T1' }, added)).toEqual({
			adCod: 'E4104B012',
			stream: 'T1',
			added
		});
		expect(
			parseSelection([
				{ adCod: 'E4104B012', added },
				{ adCod: 'E4103B012', added: { name: 'BASI DI DATI', offerYear: 2025 } },
				{ adCod: 'E3101Q113', added: { name: 'NO YEAR' } },
				{ adCod: 'E3101Q114', added: 'E4104B' }
			])
		).toEqual([
			{ adCod: 'E4104B012', added },
			{
				adCod: 'E4103B012',
				added: { name: 'BASI DI DATI', offerYear: 2025, programCode: null, programName: null }
			},
			{ adCod: 'E3101Q113' },
			{ adCod: 'E3101Q114' }
		]);
	});

	it('reads an added course as a course with no row and no year of the degree', () => {
		const added = {
			name: 'BASI DI DATI',
			offerYear: 2026,
			programCode: 'E4104B',
			programName: null
		};
		expect(addedPlanCourse('E4104B012', added)).toEqual({
			code: 'E4104B012',
			name: 'BASI DI DATI',
			courseYear: 0,
			offerYear: 2026,
			programCode: 'E4104B',
			status: 'not_started',
			grade: null,
			cumLaude: false,
			rowId: null,
			added
		});
	});

	it('tells the saved courses of other programmes from those of the plan', () => {
		const added = {
			name: 'BASI DI DATI',
			offerYear: 2026,
			programCode: 'E4104B',
			programName: null
		};
		const saved = [
			{ adCod: 'E3101Q113' },
			{ adCod: 'E4104B012', stream: 'T1', added },
			{ adCod: 'E4103B012', added }
		];
		expect(savedAdded(saved, [{ code: 'E3101Q113' }, { code: 'E4103B012' }])).toEqual([
			{ adCod: 'E4104B012', stream: 'T1', added }
		]);
		expect(savedAdded(undefined, [])).toEqual([]);
	});

	it('reads anything else as never saved', () => {
		expect(parseSelection(undefined)).toBeUndefined();
		expect(parseSelection({ adCod: 'E3101Q128' })).toBeUndefined();
	});
});
