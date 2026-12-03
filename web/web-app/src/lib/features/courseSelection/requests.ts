import type { PlanCourse } from './model.ts';

/*
 * Which requests carry the logistics of a career's courses. Esse3 computes every `/logistica`
 * answer and counts it against the credential's 60 requests a minute, so one answer per programme
 * and year stands in for one per course wherever it can.
 */

/** Esse3 lists 100 rows a page at most; a longer page is refused. */
export const PAGE = 100;

/** No career is read further back than this, whatever its year of the degree says. */
const MAX_YEARS = 6;

/**
 * The academic years a career's courses were offered in, as far as the career alone tells: from
 * its first year to the one it is enrolled in, and the current one. Their logistics are asked
 * for while the plan and the transcript still load.
 */
export function careerYears(
	career: { academicYearEnrollmentId: number; courseYear?: number | null },
	currentYear: number
): number[] {
	const last = career.academicYearEnrollmentId > 0 ? career.academicYearEnrollmentId : currentYear;
	const span = Math.min(Math.max(career.courseYear ?? 1, 1), MAX_YEARS);
	const years = new Set([currentYear]);
	for (let year = last; year > last - span; year--) years.add(year);
	return [...years].sort((a, b) => b - a);
}

/**
 * The programme whose logistics list each course, by `adCod`: the one that offers it, else the
 * career's. Only programmes with two courses or more are worth a whole answer; a course of any
 * other, like one added from another programme, is asked by itself.
 */
export function bulkProgrammes(
	courses: readonly Pick<PlanCourse, 'code' | 'programCode' | 'added'>[],
	careerProgramme: string | null
): Map<string, string> {
	const programmes = new Map<string, string>();
	const counts = new Map<string, number>();
	for (const course of courses) {
		const programme = course.programCode ?? careerProgramme;
		if (course.added !== undefined || programme === null) continue;
		programmes.set(course.code, programme);
		counts.set(programme, (counts.get(programme) ?? 0) + 1);
	}
	for (const [code, programme] of programmes) {
		if ((counts.get(programme) ?? 0) < 2) programmes.delete(code);
	}
	return programmes;
}

/**
 * Whether the logistics of `adCod` in `year` are first looked for in its programme's answer.
 * Nothing is offered yet for a later year, so a whole answer would be a wasted request.
 */
export function bulkProgramme(
	programmes: ReadonlyMap<string, string>,
	adCod: string,
	year: number,
	currentYear: number
): string | undefined {
	return year <= currentYear ? programmes.get(adCod) : undefined;
}

/**
 * Every row of a paged list. The pages after the first are asked together, in rounds of 1, 2,
 * 4…: the usual list of a page or two costs no request more than it has pages, and a long one
 * takes few rounds.
 *
 * @param page Loads the page that starts at a row.
 */
export async function everyPage<T>(
	page: (start: number) => Promise<readonly T[]>,
	size = PAGE
): Promise<T[]> {
	const first = await page(0);
	const rows = [...first];
	if (first.length < size) return rows;
	for (let start = size, round = 1; ; start += round * size, round *= 2) {
		const from = start;
		const pages = await Promise.all(
			Array.from({ length: round }, (_, index) => page(from + index * size))
		);
		for (const list of pages) rows.push(...list);
		if (pages.some((list) => list.length < size)) return rows;
	}
}
