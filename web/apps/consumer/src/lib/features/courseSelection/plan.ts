import type { CourseStatus, PlanCourse } from './model.ts';

/** `chiaveADContestualizzata`, as the SDK decodes it: a missing `aaOffId` reads as 0. */
export interface WireActivityKey {
	activityCode: string | null;
	activityDescription: string | null;
	academicYearOfferId: number;
	courseOfStudyCode: string | null;
}

/** What the plan join reads of a study plan activity (`attivita[]`). */
export interface WirePlanActivity {
	contextualizedTeachingActivityKey: WireActivityKey | null;
	/** `adsceAttId`: the transcript row the activity became. */
	choiceActivityId: number | null;
	/** `sceltaFlg`: 0 on the alternatives of a group the student didn't pick. */
	choiceFlag: number | null;
	courseYear: number | null;
	activityTranscriptCode: string | null;
	activityTranscriptDescription: string | null;
}

/** What the plan join reads of a transcript row (`righe/`). */
export interface WireTranscriptRow {
	/** `adsceId`. */
	activityChoiceId: number;
	activityCode: string | null;
	activityDescription: string;
	courseYear: number;
	/** `stato.value`: `S` passed, `F` attended, `P` planned. */
	state: string;
	contextualizedTeachingActivityKey: WireActivityKey | null;
	academicYearAttendanceId: number | null;
	outcome: { grade: number | null; cumLaudeFlag: number | null } | null;
}

function statusOf(row: WireTranscriptRow | undefined): CourseStatus {
	if (row === undefined) return 'not_started';
	if (row.state === 'S') return 'passed';
	return row.state === 'F' ? 'attended' : 'planned';
}

const text = (value: string | null | undefined): string => value?.trim() ?? '';

function course(
	activity: WirePlanActivity | undefined,
	row: WireTranscriptRow | undefined
): PlanCourse | undefined {
	const rowKey = row?.contextualizedTeachingActivityKey ?? null;
	const activityKey = activity?.contextualizedTeachingActivityKey ?? null;
	/* The row's key, when it names the course: rows outside an offer carry an empty one. */
	const key = text(rowKey?.activityCode) !== '' ? rowKey : (activityKey ?? rowKey);
	const code =
		text(key?.activityCode) || text(row?.activityCode) || text(activity?.activityTranscriptCode);
	if (code === '') return undefined;
	const status = statusOf(row);
	const grade = status === 'passed' ? (row?.outcome?.grade ?? null) : null;
	return {
		code,
		name:
			text(key?.activityDescription) ||
			text(row?.activityDescription) ||
			text(activity?.activityTranscriptDescription) ||
			code,
		courseYear: activity?.courseYear ?? row?.courseYear ?? 0,
		offerYear:
			rowKey?.academicYearOfferId ||
			activityKey?.academicYearOfferId ||
			0 ||
			(row?.academicYearAttendanceId ?? 0),
		programCode: text(key?.courseOfStudyCode) || text(rowKey?.courseOfStudyCode) || null,
		status,
		grade: grade !== null && grade > 0 ? grade : null,
		cumLaude: grade !== null && row?.outcome?.cumLaudeFlag === 1,
		rowId: row?.activityChoiceId ?? null
	};
}

function distinct(courses: readonly (PlanCourse | undefined)[]): PlanCourse[] {
	const seen = new Set<string>();
	return courses.filter((item): item is PlanCourse => {
		if (item === undefined || seen.has(item.code)) return false;
		seen.add(item.code);
		return true;
	});
}

/**
 * The courses of a career: the activities of its approved plans, each joined to its transcript
 * row. The join is on the activity's `adsceAttId`, not its `adsceId`: Esse3 leaves `adsceId`
 * null on many activities, on every one of a first-year plan. Rows outside the plan are
 * electives attended and then dropped, so they are left out; activities of later years have no
 * row yet. Without an approved plan the transcript rows stand in.
 *
 * @param activities The activities of every approved plan, the newest plan first.
 */
export function planCourses(
	activities: readonly WirePlanActivity[],
	rows: readonly WireTranscriptRow[]
): PlanCourse[] {
	if (activities.length === 0) return distinct(rows.map((row) => course(undefined, row)));
	const byId = new Map(rows.map((row) => [row.activityChoiceId, row]));
	return distinct(
		activities
			.filter((activity) => activity.choiceFlag !== 0)
			.map((activity) =>
				course(
					activity,
					activity.choiceActivityId === null ? undefined : byId.get(activity.choiceActivityId)
				)
			)
	);
}

/** The courses of one year of the degree, under one header. */
export interface CourseYearGroup<T extends PlanCourse = PlanCourse> {
	/** `annoCorso`; 0 for the activities tied to no year. */
	courseYear: number;
	/** The academic year most of its courses were offered in; 0 when none says. */
	academicYear: number;
	courses: T[];
}

/** The value most of `values` share, zeros aside: the earliest on a tie, 0 for none. */
function mostCommon(values: readonly number[]): number {
	const counts = new Map<number, number>();
	for (const value of values) if (value !== 0) counts.set(value, (counts.get(value) ?? 0) + 1);
	let best = 0;
	for (const [value, count] of counts) {
		const lead = counts.get(best) ?? 0;
		if (count > lead || (count === lead && value < best)) best = value;
	}
	return best;
}

/**
 * The courses grouped by year of the degree, the activities tied to no year last; within a year
 * by semester, then by name.
 *
 * @param semester The rank of the semester a course is taught in (lower first).
 */
export function groupByCourseYear<T extends PlanCourse>(
	courses: readonly T[],
	semester: (course: T) => number
): CourseYearGroup<T>[] {
	const years = new Map<number, T[]>();
	for (const item of courses) {
		const list = years.get(item.courseYear);
		if (list) list.push(item);
		else years.set(item.courseYear, [item]);
	}
	return [...years]
		.sort(([a], [b]) => (a === 0 ? Infinity : a) - (b === 0 ? Infinity : b))
		.map(([courseYear, list]) => ({
			courseYear,
			academicYear: mostCommon(list.map((item) => item.offerYear)),
			courses: [...list].sort(
				(a, b) => semester(a) - semester(b) || a.name.localeCompare(b.name, 'it')
			)
		}));
}

/**
 * The year of the degree a course offered in `offerYear` is listed under: the first whose
 * academic year it is; 0, the activities tied to no year, when none is.
 */
export function courseYearOffered(
	groups: readonly Pick<CourseYearGroup, 'courseYear' | 'academicYear'>[],
	offerYear: number
): number {
	return (
		groups.find((group) => group.courseYear > 0 && group.academicYear === offerYear)?.courseYear ??
		0
	);
}
