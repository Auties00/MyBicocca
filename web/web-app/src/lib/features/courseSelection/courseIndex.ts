import type { Career } from '#lib/data/account.ts';
import { accountKey, careerKey } from '#lib/data/keys.ts';
import { policies, type QueryOptions } from '#lib/data/query.svelte.ts';
import type { CareerScope, SessionScope } from '#lib/data/session.svelte.ts';
import type { ExternalCalendar } from '#lib/features/calendars/model.ts';
import { withUnitDetails } from './editions.ts';
import { courseYearOffered, groupByCourseYear } from './plan.ts';
import { fetchQuery, ownPartitionsQuery, planCoursesQuery, unitQuery } from './queries.ts';
import { selectionStore } from './store.svelte.ts';

/*
 * What the e-learning list needs to file the student's Moodle courses by id, never by name: the
 * courses of each career with their year of the degree, the hosts of the shared ones, and the
 * courses of the external calendars the student added.
 */

/** A course of a career or of an external calendar, as the e-learning list files it. */
export interface IndexedCourse {
	/** `adCod`. */
	code: string;
	/** `annoCorso` in the plan, or the year an added course was put under; 0 for none. */
	courseYear: number;
	/**
	 * The courses hosting a shared ("mutuato") course, each in the academic year a unit of it
	 * names: a host's code changes from one year to the next.
	 */
	hosts: { year: number; code: string }[];
	/** Added from another programme: matched after the plan's courses and their hosts. */
	added: boolean;
}

/** The hosts of `code` the details of its logistic units name, by academic year. */
async function unitHosts(
	scope: SessionScope,
	code: string,
	units: readonly { unitId: number; year: number }[]
): Promise<IndexedCourse['hosts']> {
	const years = [...new Set(units.map(({ year }) => year))];
	const found = await Promise.all(
		years.map(async (year) => {
			const ids = [...new Set(units.filter((unit) => unit.year === year).map((u) => u.unitId))];
			const details = new Map(
				await Promise.all(
					ids.map(async (unitId) => [unitId, await fetchQuery(unitQuery(scope, unitId))] as const)
				)
			);
			const hosts = withUnitDetails([], details, code, year).flatMap((part) => part.hosts);
			return [...new Set(hosts)].map((host) => ({ year, code: host }));
		})
	);
	return found.flat();
}

/**
 * A career's courses for the e-learning list: its plan's, each with the year of the degree the
 * plan puts it in and, when the student's own partition of it reaches another course's unit, the
 * host; then the courses the student added from other programmes.
 */
export function careerIndexQuery(scope: CareerScope): QueryOptions<IndexedCourse[]> {
	return {
		key: careerKey(scope, 'courses', 'index'),
		load: async () => {
			const [plan, own, saved] = await Promise.all([
				fetchQuery(planCoursesQuery(scope)),
				fetchQuery(ownPartitionsQuery(scope)),
				selectionStore(scope).load()
			]);
			const planned = await Promise.all(
				plan.map(async (course): Promise<IndexedCourse> => ({
					code: course.code,
					courseYear: course.courseYear,
					hosts:
						course.rowId === null
							? []
							: await unitHosts(
									scope,
									course.code,
									own.filter((entry) => entry.rowId === course.rowId)
								),
					added: false
				}))
			);
			const years = groupByCourseYear(plan, () => 0);
			const added = (saved ?? []).flatMap((course): IndexedCourse[] =>
				course.added === undefined || plan.some((item) => item.code === course.adCod)
					? []
					: [
							{
								code: course.adCod,
								courseYear: courseYearOffered(years, course.added.offerYear),
								hosts: [],
								added: true
							}
						]
			);
			return [...planned, ...added];
		},
		policy: policies.fresh(60)
	};
}

/** An external calendar's courses: its own year of the degree, and the hosts its sharer's units name. */
export async function calendarIndex(
	scope: SessionScope,
	calendar: Pick<ExternalCalendar, 'courses'>
): Promise<IndexedCourse[]> {
	return Promise.all(
		calendar.courses.map(async (course) => ({
			code: course.adCod,
			courseYear: course.courseYear,
			hosts: await unitHosts(
				scope,
				course.adCod,
				course.unitIds.map((unitId) => ({ unitId, year: course.offerYear }))
			),
			added: false
		}))
	);
}

/** Every career's and external calendar's courses, for the e-learning list's chips. */
export interface CourseIndex {
	careers: { careerId: number; courses: IndexedCourse[] }[];
	calendars: { calendarId: string; courses: IndexedCourse[] }[];
	/** Some part couldn't be read: its courses fall to "Other courses" until it can. */
	partial: boolean;
}

/**
 * The courses of every career of the account and of every external calendar it added. A career or
 * a calendar that can't be read leaves its courses unfiled rather than failing the list, and the
 * index is asked again next time.
 */
export function courseIndexQuery(
	scope: SessionScope,
	careers: readonly Career[],
	externalCalendars: readonly ExternalCalendar[]
): QueryOptions<CourseIndex> {
	return {
		key: accountKey(
			scope.account,
			'elearning',
			'index',
			...careers.map((career) => career.id),
			...externalCalendars.map((calendar) => `${calendar.id}@${calendar.updatedAt}`)
		),
		load: async () => {
			let partial = false;
			const failed = <T>(empty: T) => {
				partial = true;
				return empty;
			};
			const [byCareer, byCalendar] = await Promise.all([
				Promise.all(
					careers.map(async (career) => ({
						careerId: career.id,
						courses: await fetchQuery(
							careerIndexQuery({ account: scope.account, api: scope.api, career })
						).catch(() => failed<IndexedCourse[]>([]))
					}))
				),
				Promise.all(
					externalCalendars.map(async (calendar) => ({
						calendarId: calendar.id,
						courses: await calendarIndex(scope, calendar).catch(() => failed<IndexedCourse[]>([]))
					}))
				)
			]);
			return { careers: byCareer, calendars: byCalendar, partial };
		},
		policy: { ...policies.fresh(60), staleWhen: (index) => index.partial }
	};
}
