import { describe, expect, it } from 'vitest';
import type { IndexedCourse } from '#lib/features/courseSelection/courseIndex.ts';
import { parseCourseCode } from './courseCode.ts';
import {
	filterCourses,
	groupEditions,
	parseFilter,
	filterToken,
	type CourseShelves,
	type EnrolledCourse
} from './courses.ts';
import { courseOwners } from './owners.ts';

function course(id: number, idNumber: string | null, fullName = `Course ${id}`): EnrolledCourse {
	return {
		id,
		shortName: idNumber ?? `S${id}`,
		fullName,
		displayName: fullName,
		idNumber,
		code: parseCourseCode(idNumber),
		progress: null,
		moodleFavourite: false,
		hidden: false,
		order: id,
		lastAccess: null
	};
}

const indexed = (
	code: string,
	courseYear: number,
	hosts: IndexedCourse['hosts'] = [],
	added = false
): IndexedCourse => ({ code, courseYear, hosts, added });

const ids = (groups: { editions: EnrolledCourse[] }[]) =>
	groups.map((group) => group.editions.map((edition) => edition.id));

const BACHELOR = 1;
const MASTER = 2;
const ENDED = 3;

/* Informatica L (E3101Q), with Matematica II shared by Matematica, and Informatica LM (F1801Q). */
const index = {
	careers: [
		{ careerId: MASTER, courses: [indexed('F1801Q001', 1)] },
		{
			careerId: BACHELOR,
			courses: [
				indexed('E3101Q101', 1),
				indexed('E3101Q105', 2),
				indexed('E3101Q142', 2, [
					{ year: 2024, code: 'ESM01Q005' },
					{ year: 2025, code: 'ESM02Q005' }
				]),
				indexed('E3101Q116', 3),
				indexed('E4104B012', 2, [], true),
				indexed('E3101Q117', 0)
			]
		},
		{ careerId: ENDED, courses: [indexed('E3005Q001', 1)] }
	],
	calendars: [{ calendarId: 'f0', courses: [indexed('F9101Q004', 1)] }]
};

describe('courseOwners', () => {
	it("files a course by its plan's year, not by the idnumber's", () => {
		const owners = courseOwners(
			[course(1, '2526-1-ESM02Q005', 'Matematica'), course(2, '2526-2-E3101Q142', 'Mat II')],
			index
		);
		expect(owners.get(1)).toEqual({
			kind: 'career',
			careerId: BACHELOR,
			courseYear: 2,
			code: 'E3101Q142',
			hosted: true
		});
		expect(owners.get(2)).toMatchObject({ careerId: BACHELOR, courseYear: 2, hosted: false });
	});

	it('takes a host only in the academic year it hosts the course', () => {
		const owners = courseOwners(
			[course(1, '2425-1-ESM01Q005'), course(2, '2526-1-ESM01Q005'), course(3, '2324-1-ESM02Q005')],
			index
		);
		expect(owners.get(1)).toMatchObject({ code: 'E3101Q142' });
		expect(owners.has(2)).toBe(false);
		expect(owners.has(3)).toBe(false);
	});

	it('matches the whole code, never a part of it', () => {
		const owners = courseOwners(
			[course(1, '2526-2-E3101Q1050'), course(2, '2526-2-E3101Q105-T1'), course(3, 'E3101Q105')],
			index
		);
		expect(owners.has(1)).toBe(false);
		expect(owners.get(2)).toMatchObject({ careerId: BACHELOR, courseYear: 2 });
		expect(owners.has(3)).toBe(false);
	});

	it('files added courses, closed careers and external calendars, each by id', () => {
		const owners = courseOwners(
			[
				course(1, '2526-1-E4104B012'),
				course(2, '2223-1-E3005Q001'),
				course(3, '2627-1-F9101Q004'),
				course(4, '2526-1-F1801Q001')
			],
			index
		);
		expect(owners.get(1)).toMatchObject({ careerId: BACHELOR, courseYear: 2 });
		expect(owners.get(2)).toMatchObject({ careerId: ENDED, courseYear: 1 });
		expect(owners.get(3)).toEqual({
			kind: 'calendar',
			calendarId: 'f0',
			code: 'F9101Q004',
			hosted: false
		});
		expect(owners.get(4)).toMatchObject({ careerId: MASTER, courseYear: 1 });
	});
});

describe('groupEditions', () => {
	it('joins editions by code or by name, transitively, latest first', () => {
		const groups = groupEditions([
			course(10, '2425-2-E3101Q107', 'Basi di Dati'),
			course(11, '2526-2-E3101Q106', 'Algoritmi'),
			course(12, '2526-2-E3101Q107', 'Basi di Dati e Laboratorio'),
			course(13, '2324-2-E3101Q999', 'Basi di Dati'),
			course(14, null, 'Comunicazioni')
		]);
		expect(ids(groups)).toEqual([[12, 10, 13], [11], [14]]);
		expect(groups[0].key).toBe('code:E3101Q107');
		expect(groups[2].key).toBe('id:14');
	});

	it('puts the base course before its streams, and editions without a year last', () => {
		const groups = groupEditions([
			course(1, '2526-2-E3101Q130-T2', 'Reti'),
			course(2, null, 'Reti'),
			course(3, '2526-2-E3101Q130', 'Reti'),
			course(4, '2526-2-E3101Q130-T1', 'Reti')
		]);
		expect(ids(groups)).toEqual([[3, 4, 1, 2]]);
	});

	it('keeps apart courses filed under different courses, whatever their names', () => {
		const filed = new Map([
			[1, 'career:2:E3501Q001'],
			[2, 'career:3:E3005Q001']
		]);
		const groups = groupEditions(
			[
				course(1, '2425-1-E3501Q001', 'Analisi Matematica I'),
				course(2, '2324-1-E3005Q001', 'Analisi Matematica I'),
				course(3, null, 'Analisi Matematica I')
			],
			(item) => filed.get(item.id) ?? null
		);
		expect(ids(groups)).toEqual([[1, 3], [2]]);
	});

	it('leaves blank names and codes alone', () => {
		expect(ids(groupEditions([course(1, null, ' '), course(2, null, ' ')]))).toEqual([[1], [2]]);
	});
});

describe('filterCourses', () => {
	const courses = [
		course(1, '2526-1-F1801Q001', 'Master course'),
		course(2, '2324-2-E3101Q105', 'Year two'),
		course(3, '2223-1-E3101Q101', 'Year one'),
		course(4, null, 'Notice board'),
		{ ...course(5, '2526-3-E3101Q116', 'Hidden'), hidden: true },
		course(6, '2425-3-E3101Q116', 'Year three'),
		course(7, '2526-2-E3101Q142', 'Matematica II'),
		course(8, '2526-1-ESM02Q005', 'Matematica'),
		course(9, '2627-1-F9101Q004', 'Machine Learning'),
		course(10, '2526-2-E3101Q117', 'No year')
	];
	const shelves: CourseShelves = {
		owners: courseOwners(courses, index),
		careers: [MASTER, BACHELOR, ENDED],
		calendars: ['f0'],
		lead: MASTER
	};
	const none = () => false;

	it("offers each career's years, the latest first, then the external calendars and the rest", () => {
		const result = filterCourses(courses, { kind: 'all' }, shelves, none);
		expect(result.options.map(filterToken)).toEqual([
			`year:${MASTER}:1`,
			`year:${BACHELOR}:3`,
			`year:${BACHELOR}:2`,
			`year:${BACHELOR}:1`,
			'ext:f0',
			'other'
		]);
		expect(ids(result.groups)).toEqual([[1], [6], [2], [8, 7], [3], [9], [4], [10]]);
	});

	it("keeps one year of a career, a shared course's own space under its host's", () => {
		const result = filterCourses(
			courses,
			{ kind: 'year', careerId: BACHELOR, year: 2 },
			shelves,
			none
		);
		expect(ids(result.groups)).toEqual([[2], [8, 7]]);
		expect(result.groups[1].editions[0].idNumber).toBe('2526-1-ESM02Q005');
	});

	it('keeps an external calendar, and the courses nothing files', () => {
		expect(
			ids(filterCourses(courses, { kind: 'calendar', calendarId: 'f0' }, shelves, none).groups)
		).toEqual([[9]]);
		expect(ids(filterCourses(courses, { kind: 'other' }, shelves, none).groups)).toEqual([
			[4],
			[10]
		]);
	});

	it('reads an older year filter as the newest open career', () => {
		const result = filterCourses(courses, parseFilter('year:1')!, shelves, none);
		expect(result.filter).toEqual({ kind: 'year', careerId: MASTER, year: 1 });
		expect(ids(result.groups)).toEqual([[1]]);
	});

	it('keeps favourites, from the local choice', () => {
		const result = filterCourses(
			courses,
			{ kind: 'favourites' },
			shelves,
			(course) => course.id === 6
		);
		expect(ids(result.groups)).toEqual([[6]]);
	});

	it('falls back to All when the chip is gone', () => {
		expect(
			filterCourses(courses, { kind: 'year', careerId: BACHELOR, year: 5 }, shelves, none).filter
		).toEqual({ kind: 'all' });
		expect(
			filterCourses(courses, { kind: 'calendar', calendarId: 'gone' }, shelves, none).filter
		).toEqual({ kind: 'all' });
	});
});

describe('filter tokens', () => {
	it('round-trips every filter and accepts legacy folder tokens', () => {
		for (const token of ['all', 'favourites', 'other', 'year:2', 'year:700001:2', 'ext:ab-12']) {
			const filter = parseFilter(token);
			expect(filter && filterToken(filter)).toBe(token);
		}
		expect(parseFilter('folder:ab-12')).toEqual({ kind: 'calendar', calendarId: 'ab-12' });
		expect(parseFilter('year:x')).toBeNull();
		expect(parseFilter('career:700001')).toBeNull();
		expect(parseFilter(null)).toBeNull();
	});
});
