import { describe, expect, it } from 'vitest';
import type { IndexedCourse } from '#lib/features/courseSelection/courseIndex.ts';
import { parseCourseCode } from './courseCode.ts';
import {
	coursesBeside,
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
	offerYear = 2025
): IndexedCourse => ({ code, courseYear, offerYear, hosts });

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
				indexed('E4104B012', 2),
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

	it('files nothing by the shape of its idnumber alone', () => {
		const owners = courseOwners(
			[course(1, '2526-1-F1801Q999'), course(2, 'ANNUNCI-INFORMATICA'), course(3, null)],
			index
		);
		expect(owners.size).toBe(0);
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
			code: 'F9101Q004'
		});
		expect(owners.get(4)).toMatchObject({ careerId: MASTER, courseYear: 1 });
	});
});

describe('courseOwners, as Android files them', () => {
	const files = (courses: EnrolledCourse[], ...careers: IndexedCourse[][]) => {
		const owners = courseOwners(courses, {
			careers: careers.map((list, position) => ({ careerId: position + 1, courses: list })),
			calendars: [{ calendarId: 'f0', courses: [{ code: 'F9101Q004' }] }]
		});
		return courses.map(({ id }) => {
			const owner = owners.get(id);
			return owner?.kind === 'career'
				? `${owner.careerId}:${owner.code}:${owner.courseYear}`
				: owner?.calendarId;
		});
	};

	it('takes the career offered the course that year when two have it, else the first', () => {
		const courses = [
			course(1, '2223-1-E3101Q101'),
			course(2, '2526-1-E3101Q101'),
			course(3, '2324-1-E3101Q101')
		];
		expect(
			files(courses, [indexed('E3101Q101', 1, [], 2025)], [indexed('E3101Q101', 2, [], 2022)])
		).toEqual(['2:E3101Q101:2', '1:E3101Q101:1', '1:E3101Q101:1']);
	});

	it('takes a course added from another programme before one it hosts', () => {
		const host = { year: 2023, code: 'ESM01Q005' };
		expect(
			files(
				[course(1, '2324-1-ESM01Q005'), course(2, '2324-2-E3101Q142')],
				[indexed('E3101Q142', 2, [host]), indexed('ESM01Q005', 3)]
			)
		).toEqual(['1:ESM01Q005:3', '1:E3101Q142:2']);
	});

	it('takes the first career, then its lowest year, among the courses one hosts', () => {
		const host = { year: 2025, code: 'ESM02Q005' };
		expect(
			files(
				[course(1, '2526-1-ESM02Q005')],
				[indexed('A', 3, [host]), indexed('B', 2, [host])],
				[indexed('C', 1, [host])]
			)
		).toEqual(['1:B:2']);
	});

	it('reads the shortname of a course without an idnumber', () => {
		const unnumbered = { ...course(1, null), shortName: ' 2526-1-E3101Q101-T1 ' };
		expect(files([unnumbered], [indexed('E3101Q101', 1)])).toEqual(['1:E3101Q101:1']);
	});

	it('leaves out a plan course without a year of the degree', () => {
		expect(files([course(1, '2526-1-E3101Q117')], [indexed('E3101Q117', 0)])).toEqual([undefined]);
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
		expect(ids(groups)).toEqual([[1], [2], [3]]);
	});

	it('keeps a course filed under nothing apart from one filed that shares its code or name', () => {
		const filed = new Map([
			[2, 'career:1:E3101Q107'],
			[4, 'career:1:E3101Q107']
		]);
		const groups = groupEditions(
			[
				course(1, '2223-2-E3101Q107', 'Basi di Dati'),
				course(2, '2526-2-E3101Q107', 'Basi di Dati'),
				course(3, null, 'Basi di Dati'),
				course(4, '2425-2-E3101Q107', 'Basi di Dati')
			],
			(item) => filed.get(item.id) ?? null
		);
		expect(ids(groups)).toEqual([
			[1, 3],
			[2, 4]
		]);
		expect(groups.map((group) => group.key)).toEqual(['code:E3101Q107', 'career:1:E3101Q107']);
	});

	it('leaves blank names and codes alone', () => {
		expect(ids(groupEditions([course(1, null, ' '), course(2, null, ' ')]))).toEqual([[1], [2]]);
	});
});

describe('one course hosting two of a plan', () => {
	const courses = [
		course(1, '2324-1-ESM01Q005', 'A'),
		course(2, '2425-1-ESM01Q005', 'B'),
		course(3, '2324-2-E3101Q142', 'C'),
		course(4, '2425-1-E3101Q150', 'D')
	];
	const hosted = (year: number) => [{ year, code: 'ESM01Q005' }];
	const shelves: CourseShelves = {
		owners: courseOwners(courses, {
			careers: [
				{
					careerId: BACHELOR,
					courses: [indexed('E3101Q142', 2, hosted(2023)), indexed('E3101Q150', 1, hosted(2024))]
				}
			],
			calendars: []
		}),
		careers: [BACHELOR],
		calendars: [],
		lead: BACHELOR
	};

	it('makes a group of each, with a key of its own, in both lists', () => {
		for (const groups of [
			filterCourses(courses, { kind: 'all' }, shelves, () => false).groups,
			coursesBeside(courses, 1, shelves, '')
		]) {
			expect(ids(groups)).toEqual([
				[1, 3],
				[2, 4]
			]);
			expect(new Set(groups.map((group) => group.key)).size).toBe(2);
		}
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

	it('keeps every course in its place when it is starred, on the page and beside a course', () => {
		const all = { kind: 'all' } as const;
		const before = ids(filterCourses(courses, all, shelves, none).groups);
		for (const { id } of courses) {
			const starred = (item: EnrolledCourse) => item.id === id;
			expect(ids(filterCourses(courses, all, shelves, starred).groups)).toEqual(before);
			const flagged = courses.map((item) => ({ ...item, moodleFavourite: starred(item) }));
			expect(ids(coursesBeside(flagged, 1, shelves, ''))).toEqual(before);
		}
	});

	it("keeps Moodle's order under a chip", () => {
		const starred = [9, 2, 1];
		const result = filterCourses(courses, { kind: 'favourites' }, shelves, (item) =>
			starred.includes(item.id)
		);
		expect(ids(result.groups)).toEqual([[1], [2], [9]]);
	});

	it('takes an older year filter to All when the newest open career has no such year', () => {
		expect(filterCourses(courses, parseFilter('year:2')!, shelves, none).filter).toEqual({
			kind: 'all'
		});
	});

	it('takes Other courses to All when every course has a place', () => {
		const filed = courses.filter(({ id }) => shelves.owners.has(id) && id !== 10);
		expect(filterCourses(filed, { kind: 'other' }, shelves, none).filter).toEqual({ kind: 'all' });
	});

	it('offers no chip for a hidden course', () => {
		const hidden = courses.map((item) => ({ ...item, hidden: item.hidden || item.id === 9 }));
		const { options } = filterCourses(hidden, { kind: 'all' }, shelves, none);
		expect(options.map(filterToken)).not.toContain('ext:f0');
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

describe('a course of no career that shares its name with one of a career', () => {
	const courses = [
		course(1, null, 'Algoritmi'),
		course(2, '2526-2-E3101Q105', 'Algoritmi'),
		course(3, '2425-2-E3101Q105', 'Algoritmi')
	];
	const shelves: CourseShelves = {
		owners: courseOwners(courses, index),
		careers: [BACHELOR],
		calendars: [],
		lead: BACHELOR
	};
	const shown = (filter: string, starred: number[] = []) =>
		ids(
			filterCourses(courses, parseFilter(filter)!, shelves, ({ id }) => starred.includes(id)).groups
		);

	it('is a card of its own under All, and each is under its own chip alone', () => {
		expect(shown('all')).toEqual([[2, 3], [1]]);
		expect(shown(`year:${BACHELOR}:2`)).toEqual([[2, 3]]);
		expect(shown('other')).toEqual([[1]]);
	});

	it('is among the favourites only when it is starred itself', () => {
		expect(shown('favourites', [2, 3])).toEqual([[2, 3]]);
		expect(shown('favourites', [1])).toEqual([[1]]);
		expect(shown('favourites', [1, 2, 3])).toEqual([[1], [2, 3]]);
	});

	it('is found by a search beside a course, each once', () => {
		expect(ids(coursesBeside(courses, 1, shelves, 'algoritmi'))).toEqual([[2, 3], [1]]);
		expect(ids(coursesBeside(courses, 1, shelves, 'e3101q105'))).toEqual([[2, 3]]);
	});
});

describe('coursesBeside', () => {
	const courses = [
		course(1, null, 'Notice board'),
		course(2, '2223-1-E3101Q101', 'Programmazione'),
		course(3, '2526-2-E3101Q105', 'Algoritmi'),
		course(4, '2425-2-E3101Q105', 'Algoritmi'),
		{ ...course(5, '2526-3-E3101Q116', 'Hidden'), hidden: true },
		course(6, '2526-1-ESM02Q005', 'Matematica'),
		course(7, '2526-2-E3101Q142', 'Matematica II')
	];
	const shelves: CourseShelves = {
		owners: courseOwners(courses, index),
		careers: [MASTER, BACHELOR],
		calendars: [],
		lead: MASTER
	};

	it("has the page's order and editions", () => {
		const page = filterCourses(courses, { kind: 'all' }, shelves, () => false).groups;
		expect(coursesBeside(courses, 3, shelves, '')).toEqual(page);
		expect(ids(page)).toEqual([[3, 4], [6, 7], [2], [1]]);
	});

	it('lists the open course where it belongs even when hidden', () => {
		expect(ids(coursesBeside(courses, 5, shelves, ''))).toEqual([[5], [3, 4], [6, 7], [2], [1]]);
	});

	it('keeps the order of what a search finds', () => {
		expect(ids(coursesBeside(courses, 3, shelves, ' MATE '))).toEqual([[6, 7]]);
		expect(ids(coursesBeside(courses, 3, shelves, 'e3101q1'))).toEqual([[3, 4], [7], [2]]);
		expect(ids(coursesBeside(courses, 3, shelves, 'algoritmi 2425'))).toEqual([[4]]);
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
