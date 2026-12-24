import type { CourseIndex, IndexedCourse } from '#lib/features/courseSelection/courseIndex.ts';
import type { EnrolledCourse } from './courses.ts';

/** Where a Moodle course belongs: a year of a career's degree, or an external calendar. */
export type CourseOwner =
	| {
			kind: 'career';
			careerId: number;
			/** The year of the degree the career's plan puts the course in. */
			courseYear: number;
			/** `adCod` of the career's course: a host's space is filed under the course it hosts. */
			code: string;
			/** Reached through the course that hosts it. */
			hosted: boolean;
	  }
	| { kind: 'calendar'; calendarId: string; code: string };

/** `<YY><YY+1>-<n>-<adCod>[-…]`: the academic year and the whole `adCod`. */
const MOODLE_ID = /^(\d{2})\d{2}-\d+-([^-]+)(?:-.*)?$/;

interface Filed {
	careerId: number;
	course: IndexedCourse;
}

/**
 * Files each Moodle course by id, as Android's `CourseIndex.placeOf` does. The `adCod` of its
 * idnumber, or of its shortname without one, is looked up among the careers' courses with a year of
 * the degree, those added from another programme included: the one offered in the idnumber's year
 * first, then the first career's; else among the hosts of shared courses in that academic year;
 * else among the external calendars' courses. The year comes from the plan, never from the
 * idnumber's `<n>`, which is the year in the host's own degree for a shared course. A course none
 * of them claims has no owner: it goes under "Other courses".
 */
export function courseOwners(
	courses: readonly EnrolledCourse[],
	index: Pick<CourseIndex, 'careers' | 'calendars'>
): Map<number, CourseOwner> {
	const all = index.careers.flatMap(({ careerId, courses: list }) =>
		list.filter((course) => course.courseYear > 0).map((course): Filed => ({ careerId, course }))
	);
	/* Stable: the careers' order, each one's plan before what it added. */
	const byCode = Map.groupBy(all, ({ course }) => course.code);
	const byHost = Map.groupBy(
		all.flatMap((filed) =>
			filed.course.hosts.map((host) => ({ ...filed, host: `${host.year}:${host.code}` }))
		),
		({ host }) => host
	);
	const ofCareer = ({ careerId, course }: Filed, hosted: boolean): CourseOwner => ({
		kind: 'career',
		careerId,
		courseYear: course.courseYear,
		code: course.code,
		hosted
	});

	const ownerOf = (course: EnrolledCourse): CourseOwner | undefined => {
		const match = MOODLE_ID.exec((course.idNumber?.trim() || course.shortName).trim());
		if (!match) return undefined;
		const year = 2000 + Number(match[1]);
		const code = match[2];
		const own = byCode.get(code);
		if (own) return ofCareer(own.find((filed) => filed.course.offerYear === year) ?? own[0], false);
		const hosted = byHost.get(`${year}:${code}`);
		if (hosted) {
			const inCareer = hosted.filter(({ careerId }) => careerId === hosted[0].careerId);
			const lowest = Math.min(...inCareer.map((filed) => filed.course.courseYear));
			return ofCareer(
				inCareer.find((filed) => filed.course.courseYear === lowest)!,
				true
			);
		}
		const calendar = index.calendars.find((item) => item.courses.some((c) => c.code === code));
		return calendar && { kind: 'calendar', calendarId: calendar.calendarId, code };
	};

	const owners = new Map<number, CourseOwner>();
	for (const course of courses) {
		const owner = ownerOf(course);
		if (owner) owners.set(course.id, owner);
	}
	return owners;
}
