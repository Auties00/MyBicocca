import { m } from '#lib/paraglide/messages.js';
import type { SavedCourse } from './model.ts';

/**
 * Whether two selections hold the same courses with the same splits, in any order. A course of
 * another programme added again from another edition counts as changed.
 */
export function sameSelection(a: readonly SavedCourse[], b: readonly SavedCourse[]): boolean {
	if (a.length !== b.length) return false;
	const byCode = new Map(a.map((course) => [course.adCod, course]));
	return b.every((course) => {
		const other = byCode.get(course.adCod);
		return (
			other !== undefined &&
			other.stream === course.stream &&
			other.exerciseGroup === course.exerciseGroup &&
			other.labGroup === course.labGroup &&
			other.added?.offerYear === course.added?.offerYear &&
			other.added?.programCode === course.added?.programCode
		);
	});
}

/**
 * The line under "Manage courses": whose courses these are and how many are checked,
 * "Informatica · 5 corsi selezionati". The count is undefined until the courses are in.
 */
export function manageSubtitle(career: string | undefined, count: number | undefined): string {
	return [career, count === undefined ? undefined : m.courses_selected_count({ count })]
		.filter((part) => part)
		.join(' · ');
}
