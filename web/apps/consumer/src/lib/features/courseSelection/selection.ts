import type { AddedCourse, PlanCourse, SavedCourse, SplitSelection } from './model.ts';

/** What the default selection needs to know of a course. */
export interface SelectableCourse extends Pick<PlanCourse, 'code' | 'status' | 'offerYear'> {
	/** Whether any edition of the course has partitions: none means no lessons at all. */
	hasLessons: boolean;
}

/**
 * Whether a course is checked by default: not passed, with lessons, and offered this academic
 * year, in either semester, or in an earlier one (overdue). Later years stay unchecked.
 *
 * @param currentYear The current academic year.
 */
export function selectedByDefault(course: SelectableCourse, currentYear: number): boolean {
	return (
		course.status !== 'passed' &&
		course.hasLessons &&
		course.offerYear > 0 &&
		course.offerYear <= currentYear
	);
}

/** The default selection: the courses checked by default, no split chosen. */
export function defaultSelection(
	courses: readonly SelectableCourse[],
	currentYear: number
): SavedCourse[] {
	return courses
		.filter((course) => selectedByDefault(course, currentYear))
		.map(({ code }) => ({ adCod: code }));
}

/**
 * The edition whose splits the Courses step offers: the current year's when the course is
 * offered in it, else the one of the year the student was offered the course.
 */
export function splitEditionYear(
	course: Pick<PlanCourse, 'offerYear'>,
	currentYear: number,
	offeredThisYear: boolean
): number {
	return offeredThisYear || course.offerYear <= 0 ? currentYear : course.offerYear;
}

const code = (value: unknown): string | undefined =>
	typeof value === 'string' && value.trim() !== '' ? value : undefined;

/** What was stored of a course of another programme; undefined unless it names it and its year. */
function addedCourse(stored: unknown): AddedCourse | undefined {
	if (stored === null || typeof stored !== 'object') return undefined;
	const item = stored as Record<string, unknown>;
	const name = code(item.name);
	const offerYear = item.offerYear;
	if (name === undefined || typeof offerYear !== 'number' || !(offerYear > 0)) return undefined;
	return {
		name,
		offerYear,
		programCode: code(item.programCode) ?? null,
		programName: code(item.programName) ?? null
	};
}

/**
 * The saved selection out of storage: anything that isn't one reads as never saved. Selections
 * saved before courses of other programmes could be added carry none, and read as they did.
 */
export function parseSelection(stored: unknown): SavedCourse[] | undefined {
	if (!Array.isArray(stored)) return undefined;
	const seen = new Set<string>();
	const courses: SavedCourse[] = [];
	for (const entry of stored as unknown[]) {
		if (entry === null || typeof entry !== 'object') continue;
		const item = entry as Record<string, unknown>;
		const adCod = code(item.adCod);
		if (adCod === undefined || seen.has(adCod)) continue;
		seen.add(adCod);
		courses.push(
			savedCourse(
				adCod,
				{
					stream: code(item.stream),
					exerciseGroup: code(item.exerciseGroup),
					labGroup: code(item.labGroup)
				},
				addedCourse(item.added)
			)
		);
	}
	return courses;
}

/** One entry of the saved selection, with only the parts of the split that were chosen. */
export function savedCourse(
	adCod: string,
	split: SplitSelection = {},
	added?: AddedCourse
): SavedCourse {
	return {
		adCod,
		...(split.stream === undefined ? {} : { stream: split.stream }),
		...(split.exerciseGroup === undefined ? {} : { exerciseGroup: split.exerciseGroup }),
		...(split.labGroup === undefined ? {} : { labGroup: split.labGroup }),
		...(added === undefined ? {} : { added })
	};
}

/**
 * A course of another programme as the calendar and e-learning read a plan course: never in the
 * transcript, so with no row, no status to speak of and no year of the degree.
 */
export function addedPlanCourse(adCod: string, added: AddedCourse): PlanCourse {
	return {
		code: adCod,
		name: added.name,
		courseYear: 0,
		offerYear: added.offerYear,
		programCode: added.programCode,
		status: 'not_started',
		grade: null,
		cumLaude: false,
		rowId: null,
		added
	};
}

/**
 * The saved courses of other programmes that the plan doesn't list. One the plan lists by now
 * (the student put it in their plan since) is the plan's own again.
 */
export function savedAdded(
	saved: readonly SavedCourse[] | undefined,
	plan: readonly Pick<PlanCourse, 'code'>[]
): (SavedCourse & { added: AddedCourse })[] {
	const planned = new Set(plan.map((course) => course.code));
	return (saved ?? []).filter(
		(course): course is SavedCourse & { added: AddedCourse } =>
			course.added !== undefined && !planned.has(course.adCod)
	);
}
