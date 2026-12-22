import type { CourseIndex, IndexedCourse } from '#lib/features/courseSelection/courseIndex.ts';
import { courseFamily } from '#lib/features/courseSelection/moodle.ts';
import type { EnrolledCourse } from './courses.ts';

/** Where a Moodle course belongs: a year of a career's degree, or an external calendar. */
export type CourseOwner =
	| {
			kind: 'career';
			careerId: number;
			/** The year of the degree the career's plan puts the course in; 0 for none. */
			courseYear: number;
			/** `adCod` of the career's course: a host's space is filed under the course it hosts. */
			code: string;
			/** Reached through the course that hosts it. */
			hosted: boolean;
	  }
	| { kind: 'calendar'; calendarId: string; code: string; hosted: boolean };

type Candidate = { id: number; shortName: string; name: string };

/**
 * Files each Moodle course by id: under the career whose plan has its `adCod`, its family matched
 * whole by the idnumber `<YY><YY+1>-<n>-<adCod>[-…]`; else under the career with a shared course
 * hosted by it in that academic year; else under a course added from another programme; else
 * under an external calendar the student added. The year comes from the plan, never from the
 * idnumber's `<n>`, which is the year in the host's own degree for a shared course. A course none
 * of them claims has no owner: it goes under "Other courses".
 */
export function courseOwners(
	courses: readonly EnrolledCourse[],
	index: Pick<CourseIndex, 'careers' | 'calendars'>
): Map<number, CourseOwner> {
	const candidates: Candidate[] = courses.map((course) => ({
		id: course.id,
		shortName: (course.idNumber ?? course.shortName).trim(),
		name: course.fullName
	}));
	const years = [
		...new Set(
			courses.flatMap(({ code }) => (code.academicYear === null ? [] : [code.academicYear]))
		)
	];
	const owners = new Map<number, CourseOwner>();
	const claim = (members: readonly { course: Candidate }[], owner: CourseOwner) => {
		for (const { course } of members) if (!owners.has(course.id)) owners.set(course.id, owner);
	};

	const own = (indexed: IndexedCourse) =>
		years.flatMap((year) =>
			courseFamily(
				candidates,
				year,
				indexed.code,
				indexed.courseYear > 0 ? indexed.courseYear : null
			)
		);
	const hosted = (indexed: IndexedCourse) =>
		indexed.hosts.flatMap((host) => courseFamily(candidates, host.year, host.code, null));
	const careerOwner = (careerId: number, indexed: IndexedCourse, via: boolean): CourseOwner => ({
		kind: 'career',
		careerId,
		courseYear: indexed.courseYear,
		code: indexed.code,
		hosted: via
	});

	const planned = index.careers.map(({ careerId, courses: list }) => ({
		careerId,
		plan: list.filter((indexed) => !indexed.added),
		added: list.filter((indexed) => indexed.added)
	}));
	for (const { careerId, plan } of planned) {
		for (const indexed of plan) claim(own(indexed), careerOwner(careerId, indexed, false));
	}
	for (const { careerId, plan } of planned) {
		for (const indexed of plan) claim(hosted(indexed), careerOwner(careerId, indexed, true));
	}
	for (const { careerId, added } of planned) {
		for (const indexed of added) claim(own(indexed), careerOwner(careerId, indexed, false));
	}
	for (const { calendarId, courses: list } of index.calendars) {
		for (const indexed of list) {
			claim(own(indexed), { kind: 'calendar', calendarId, code: indexed.code, hosted: false });
			claim(hosted(indexed), { kind: 'calendar', calendarId, code: indexed.code, hosted: true });
		}
	}
	return owners;
}
