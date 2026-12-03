import type { IsoDate } from '#lib/format/days.ts';
import { hasStarted } from './editions.ts';
import type { Partition, PlanCourse, SavedCourse, SplitSelection } from './model.ts';

/** What the default selection needs to know of a course. */
export interface SelectableCourse extends Pick<PlanCourse, 'code' | 'status' | 'offerYear'> {
	/** Whether any edition of the course has partitions: none means no lessons at all. */
	hasLessons: boolean;
	/** The partitions of the current academic year's edition. */
	current: readonly Pick<Partition, 'start'>[];
}

/**
 * Whether a course is checked by default: not passed, with lessons, and either offered in
 * an earlier year (overdue), or offered this year in a semester that has started or starts
 * within two weeks. Later semesters and years stay unchecked.
 *
 * @param currentYear The current academic year.
 */
export function selectedByDefault(
	course: SelectableCourse,
	currentYear: number,
	today: IsoDate
): boolean {
	if (course.status === 'passed' || !course.hasLessons || course.offerYear <= 0) return false;
	if (course.offerYear < currentYear) return true;
	return course.offerYear === currentYear && hasStarted(course.current, today);
}

/** The default selection: the courses checked by default, no split chosen. */
export function defaultSelection(
	courses: readonly SelectableCourse[],
	currentYear: number,
	today: IsoDate
): SavedCourse[] {
	return courses
		.filter((course) => selectedByDefault(course, currentYear, today))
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

/** The saved selection out of storage: anything that isn't one reads as never saved. */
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
			savedCourse(adCod, {
				stream: code(item.stream),
				exerciseGroup: code(item.exerciseGroup),
				labGroup: code(item.labGroup)
			})
		);
	}
	return courses;
}

/** One entry of the saved selection, with only the parts of the split that were chosen. */
export function savedCourse(adCod: string, split: SplitSelection = {}): SavedCourse {
	return {
		adCod,
		...(split.stream === undefined ? {} : { stream: split.stream }),
		...(split.exerciseGroup === undefined ? {} : { exerciseGroup: split.exerciseGroup }),
		...(split.labGroup === undefined ? {} : { labGroup: split.labGroup })
	};
}
