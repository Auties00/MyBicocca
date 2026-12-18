import { describe, expect, it } from 'vitest';
import {
	courseYearOffered,
	groupByCourseYear,
	planCourses,
	type WireActivityKey,
	type WirePlanActivity,
	type WireTranscriptRow
} from './plan.ts';

const key = (code: string, year: number, name = code): WireActivityKey => ({
	activityCode: code,
	activityDescription: name,
	academicYearOfferId: year,
	courseOfStudyCode: 'E3101Q'
});

const activity = (
	code: string,
	year: number,
	courseYear: number,
	rowId: number | null,
	overrides: Partial<WirePlanActivity> = {}
): WirePlanActivity => ({
	contextualizedTeachingActivityKey: key(code, year),
	choiceActivityId: rowId,
	choiceFlag: 1,
	courseYear,
	activityTranscriptCode: code,
	activityTranscriptDescription: code,
	...overrides
});

const row = (
	id: number,
	code: string,
	year: number,
	state: string,
	overrides: Partial<WireTranscriptRow> = {}
): WireTranscriptRow => ({
	activityChoiceId: id,
	activityCode: code,
	activityDescription: code,
	courseYear: 0,
	state,
	contextualizedTeachingActivityKey: key(code, year),
	academicYearAttendanceId: year,
	outcome: null,
	...overrides
});

describe('planCourses', () => {
	it('joins a plan activity to its transcript row on adsceAttId', () => {
		const courses = planCourses(
			[activity('E3101Q100', 2023, 1, 11), activity('E3101Q113', 2025, 3, 12)],
			[
				row(11, 'E3101Q100', 2023, 'S', { outcome: { grade: 28, cumLaudeFlag: 0 } }),
				row(12, 'E3101Q113', 2025, 'F')
			]
		);
		expect(courses).toEqual([
			{
				code: 'E3101Q100',
				name: 'E3101Q100',
				courseYear: 1,
				offerYear: 2023,
				programCode: 'E3101Q',
				status: 'passed',
				grade: 28,
				cumLaude: false,
				rowId: 11
			},
			{
				code: 'E3101Q113',
				name: 'E3101Q113',
				courseYear: 3,
				offerYear: 2025,
				programCode: 'E3101Q',
				status: 'attended',
				grade: null,
				cumLaude: false,
				rowId: 12
			}
		]);
	});

	it('reads the four statuses, with the grade of a passed course only when it has one', () => {
		const courses = planCourses(
			[
				activity('PASSED', 2024, 2, 1),
				activity('LAUDE', 2024, 2, 2),
				activity('IDONEO', 2024, 2, 3),
				activity('PLANNED', 2025, 3, 4),
				activity('LATER', 2027, 2, null)
			],
			[
				row(1, 'PASSED', 2024, 'S', { outcome: { grade: 24, cumLaudeFlag: 0 } }),
				row(2, 'LAUDE', 2024, 'S', { outcome: { grade: 30, cumLaudeFlag: 1 } }),
				row(3, 'IDONEO', 2024, 'S', { outcome: { grade: null, cumLaudeFlag: 0 } }),
				row(4, 'PLANNED', 2025, 'P')
			]
		);
		expect(courses.map(({ status, grade, cumLaude }) => [status, grade, cumLaude])).toEqual([
			['passed', 24, false],
			['passed', 30, true],
			['passed', null, false],
			['planned', null, false],
			['not_started', null, false]
		]);
	});

	it('takes the offering year from the row, else from the activity', () => {
		const [overdue, later] = planCourses(
			[activity('E3101Q128', 2026, 3, 7), activity('F1802Q100', 2027, 2, null)],
			[row(7, 'E3101Q128', 2025, 'F')]
		);
		expect(overdue.offerYear).toBe(2025);
		expect(later).toMatchObject({ offerYear: 2027, rowId: null, status: 'not_started' });
	});

	it('never joins on adsceId, which is null on many activities', () => {
		/* A first-year plan: no activity is tied to a row yet, whatever ids the rows have. */
		const courses = planCourses(
			[activity('F1802Q101', 2026, 1, null)],
			[row(0, 'F1802Q101', 2026, 'F')]
		);
		expect(courses[0]).toMatchObject({ status: 'not_started', rowId: null });
	});

	it('leaves out transcript rows that are not in the plan, and alternatives not chosen', () => {
		const courses = planCourses(
			[activity('E3101Q113', 2025, 3, 1), activity('E3101Q999', 2025, 3, null, { choiceFlag: 0 })],
			[row(1, 'E3101Q113', 2025, 'F'), row(2, 'E3101Q130', 2024, 'F')]
		);
		expect(courses.map((course) => course.code)).toEqual(['E3101Q113']);
	});

	it('lists a course once when two approved plans hold it', () => {
		const courses = planCourses(
			[activity('E3101Q113', 2025, 3, 1), activity('E3101Q113', 2025, 3, 1)],
			[row(1, 'E3101Q113', 2025, 'F')]
		);
		expect(courses).toHaveLength(1);
	});

	it('falls back to the transcript rows of a career with no approved plan', () => {
		const courses = planCourses(
			[],
			[
				row(1, 'E3101Q100', 2023, 'S', { courseYear: 1 }),
				/* A row outside any offer names the course itself, with an empty key. */
				row(2, 'OBDGIC1', 0, 'S', {
					contextualizedTeachingActivityKey: {
						activityCode: '',
						activityDescription: '',
						academicYearOfferId: 0,
						courseOfStudyCode: 'E3101Q'
					},
					academicYearAttendanceId: 2024
				})
			]
		);
		expect(courses.map(({ code, courseYear, offerYear }) => [code, courseYear, offerYear])).toEqual(
			[
				['E3101Q100', 1, 2023],
				['OBDGIC1', 0, 2024]
			]
		);
	});
});

describe('groupByCourseYear', () => {
	const courses = planCourses(
		[
			activity('B', 2024, 2, null, { contextualizedTeachingActivityKey: key('B', 2024, 'BETA') }),
			activity('A', 2024, 2, null, { contextualizedTeachingActivityKey: key('A', 2024, 'ALFA') }),
			activity('C', 2025, 2, null, { contextualizedTeachingActivityKey: key('C', 2025, 'GAMMA') }),
			activity('Z', 2023, 1, null),
			activity('FREE', 2025, 0, null)
		],
		[]
	);

	it('groups by year of the degree, the activities tied to no year last', () => {
		const groups = groupByCourseYear(courses, () => 1);
		expect(groups.map((group) => [group.courseYear, group.academicYear])).toEqual([
			[1, 2023],
			[2, 2024],
			[0, 2025]
		]);
	});

	it('orders a year by semester, then by name', () => {
		const semester = new Map([
			['A', 3],
			['B', 1],
			['C', 1]
		]);
		const [, second] = groupByCourseYear(courses, (course) => semester.get(course.code) ?? 9);
		expect(second.courses.map((course) => course.name)).toEqual(['BETA', 'GAMMA', 'ALFA']);
	});

	it('lists a course of another programme under the year of the degree of its academic year', () => {
		const groups = groupByCourseYear(courses, () => 1);
		expect(courseYearOffered(groups, 2024)).toBe(2);
		expect(courseYearOffered(groups, 2023)).toBe(1);
		/* 2025 is the academic year of the activities tied to no year only. */
		expect(courseYearOffered(groups, 2025)).toBe(0);
		expect(courseYearOffered(groups, 2019)).toBe(0);
	});
});
