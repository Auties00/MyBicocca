import type { SessionScope } from '#lib/data/session.svelte.ts';
import {
	activeSelection,
	fetchQuery,
	planCoursesQuery
} from '#lib/features/courseSelection/queries.ts';
import type { CourseLink } from './model.ts';

/**
 * The courses an event can be linked to: the ones the calendar shows lessons of, named as Esse3
 * names them. A course whose name is not known (the plan could not be read) is left out.
 */
export async function linkableCourses(scope: SessionScope): Promise<CourseLink[]> {
	const [selection, plan] = await Promise.all([
		activeSelection(scope),
		fetchQuery(planCoursesQuery(scope)).catch(() => [])
	]);
	const names = new Map(plan.map((course) => [course.code, course.name]));
	return selection
		.flatMap((saved) => {
			const name = saved.added?.name ?? names.get(saved.adCod);
			return name ? [{ activityCode: saved.adCod, name }] : [];
		})
		.sort((a, b) => a.name.localeCompare(b.name));
}
