import { describe, expect, it } from 'vitest';
import {
	defaultSelection,
	parseSelection,
	savedCourse,
	selectedByDefault,
	splitEditionYear,
	type SelectableCourse
} from './selection.ts';

const TODAY = '2026-12-03';
const CURRENT = 2026;

const course = (overrides: Partial<SelectableCourse> = {}): SelectableCourse => ({
	code: 'E3101Q113',
	status: 'attended',
	offerYear: 2026,
	hasLessons: true,
	current: [{ start: '2026-09-28' }],
	...overrides
});

describe('selectedByDefault', () => {
	it('checks a course of this year whose semester has started, or is over', () => {
		expect(selectedByDefault(course(), CURRENT, TODAY)).toBe(true);
		expect(selectedByDefault(course({ status: 'planned' }), CURRENT, TODAY)).toBe(true);
		expect(selectedByDefault(course({ status: 'not_started' }), CURRENT, TODAY)).toBe(true);
	});

	it('checks a course starting within two weeks, and no later one', () => {
		expect(selectedByDefault(course({ current: [{ start: '2026-12-17' }] }), CURRENT, TODAY)).toBe(
			true
		);
		expect(selectedByDefault(course({ current: [{ start: '2027-03-01' }] }), CURRENT, TODAY)).toBe(
			false
		);
	});

	it('checks an overdue course of an earlier year, whatever its dates this year', () => {
		expect(
			selectedByDefault(
				course({ offerYear: 2025, current: [{ start: '2027-03-01' }] }),
				CURRENT,
				TODAY
			)
		).toBe(true);
		expect(selectedByDefault(course({ offerYear: 2025, current: [] }), CURRENT, TODAY)).toBe(true);
	});

	it('leaves out passed courses, courses without lessons and those of later years', () => {
		expect(selectedByDefault(course({ status: 'passed' }), CURRENT, TODAY)).toBe(false);
		expect(
			selectedByDefault(course({ hasLessons: false, current: [], offerYear: 2025 }), CURRENT, TODAY)
		).toBe(false);
		expect(selectedByDefault(course({ offerYear: 2027 }), CURRENT, TODAY)).toBe(false);
		expect(selectedByDefault(course({ offerYear: 0 }), CURRENT, TODAY)).toBe(false);
	});

	it('gives the default selection with no split chosen', () => {
		expect(
			defaultSelection(
				[
					course({ code: 'A' }),
					course({ code: 'B', status: 'passed' }),
					course({ code: 'C', offerYear: 2025 })
				],
				CURRENT,
				TODAY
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

	it('reads anything else as never saved', () => {
		expect(parseSelection(undefined)).toBeUndefined();
		expect(parseSelection({ adCod: 'E3101Q128' })).toBeUndefined();
	});
});
