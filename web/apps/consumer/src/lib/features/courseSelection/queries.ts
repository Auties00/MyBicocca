import { EasyStaffScheduleSpan, type EasyStaffStudyProgram } from '@mybicocca/data-api/easystaff';
import {
	Esse3Error,
	Esse3State3,
	Esse3StudyPlanStateFilter,
	type Esse3StudyPlanHeader
} from '@mybicocca/data-api/esse3';
import { LocalDate } from '@mybicocca/data-api/runtime';
import { academicYear } from '#lib/data/academicYear.ts';
import { accountKey, careerKey, publicKey } from '#lib/data/keys.ts';
import {
	cache,
	policies,
	prefetch,
	type QueryKey,
	type QueryOptions
} from '#lib/data/query.svelte.ts';
import type { CareerScope, SessionScope } from '#lib/data/session.svelte.ts';
import { enrolledCoursesQuery } from '#lib/features/elearning/queries.ts';
import { addDays, toIsoDate, type IsoDate } from '#lib/format/days.ts';
import { recordBookRowsQuery } from '#lib/features/profile/queries.ts';
import { studentPlanQuery } from '#lib/features/services/sources.ts';
import {
	lecturersOf,
	ownPartitions,
	ownUnitIds,
	partitionsByCourse,
	partitionsFromRows,
	programmesOf,
	rankedPeriod,
	semesterRank,
	withHostDates,
	withUnitDetails,
	type WireLogisticsRow,
	type WireUnitDetail
} from './editions.ts';
import type {
	AddedCourse,
	OwnPartition,
	Partition,
	PlanCourse,
	SavedCourse,
	SplitSelection
} from './model.ts';
import { courseSpaces, type CourseSpace, type MoodleCandidate } from './moodle.ts';
import {
	distinctOptions,
	hasChoice,
	knownSplit,
	showsPartition,
	type SplitOption
} from './partitions.ts';
import { planCourses } from './plan.ts';
import { bulkProgramme, bulkProgrammes, careerYears, everyPage, PAGE } from './requests.ts';
import { foundCourses, type FoundCourse } from './search.ts';
import {
	addedPlanCourse,
	defaultSelection,
	selectedByDefault,
	splitEditionYear
} from './selection.ts';
import { selectionStore } from './store.svelte.ts';
import {
	lessonCodes,
	partitionsWithLessonCodes,
	timetableCells,
	type TimetableCell
} from './timetable.ts';

/*
 * The reads behind the course selection. Esse3's logistics and EasyStaff's timetables are the
 * same for everyone, so they are kept under public keys, cut down to what is read of them; what
 * depends on the student's plan is kept per career.
 *
 * Every course's reads run at once: the transport bounds how many requests each host has in
 * flight and holds Esse3's back when its quota runs out, so nothing here has to.
 */

/** Logistics of an edition barely change once published: kept for half a day. */
const LOGISTICS = policies.shared(12 * 60);
/** A programme's timetable is asked again after an hour. */
const TIMETABLE = policies.shared(60);
/** A week that is over hardly changes: kept for a day. */
const PAST_TIMETABLE = policies.shared(24 * 60);
/** Moodle is asked for the spaces of this many courses at once, no more. */
const FAN_OUT = 3;
/** Should Esse3 answer 429 all the same: wait this long, longer each time, before asking again. */
const RETRY_AFTER_MS = 2_000;
const RETRIES = 5;

export function fetchQuery<T>(options: QueryOptions<T>): Promise<T> {
	return cache.fetch(options.key, options.load, options.policy ?? policies.live);
}

/** Runs `run` again when Esse3 says it is asked too much. */
async function patient<T>(run: () => Promise<T>): Promise<T> {
	for (let attempt = 0; ; attempt++) {
		try {
			return await run();
		} catch (error) {
			if (!(error instanceof Esse3Error) || error.status !== 429 || attempt >= RETRIES) {
				throw error;
			}
			await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS * (attempt + 1)));
		}
	}
}

/** `run` over `items`, at most `limit` at a time, results in the items' order. */
async function pooled<T, R>(
	items: readonly T[],
	limit: number,
	run: (item: T) => Promise<R>
): Promise<R[]> {
	const results = new Array<R>(items.length);
	let next = 0;
	const worker = async () => {
		while (next < items.length) {
			const index = next++;
			results[index] = await run(items[index]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
	return results;
}

/** The headers of the career's approved plans: Esse3 leaves the others out itself. */
function approvedPlansQuery(scope: CareerScope): QueryOptions<Esse3StudyPlanHeader[]> {
	const studentId = scope.career.id;
	return {
		key: careerKey(scope, 'courses', 'approvedPlans', studentId),
		load: () =>
			patient(() =>
				scope.api.esse3.plans.getStudentPlanHeaders(studentId, {
					planState: Esse3StudyPlanStateFilter.A
				})
			),
		policy: policies.fresh(30)
	};
}

/**
 * The courses of the career: its approved plans joined to the transcript, or the
 * transcript alone when no plan is approved yet.
 */
export function planCoursesQuery(scope: CareerScope): QueryOptions<PlanCourse[]> {
	return {
		key: careerKey(scope, 'courses', 'plan'),
		load: async () => {
			const [headers, rows] = await Promise.all([
				fetchQuery(approvedPlansQuery(scope)),
				fetchQuery(recordBookRowsQuery(scope))
			]);
			const approved = headers
				.filter((header) => header.state === Esse3State3.Approved && header.planId !== null)
				.sort((a, b) => (b.planId ?? 0) - (a.planId ?? 0));
			const plans = await Promise.all(
				approved.map((header) => fetchQuery(studentPlanQuery(scope, header.planId ?? 0)))
			);
			return planCourses(
				plans.flatMap((plan) => plan.activity),
				rows
			);
		},
		policy: policies.fresh(10)
	};
}

/**
 * The partitions the student's transcript names, every row's in one answer. Esse3 names one only
 * for the courses that aren't split, and for the shared ones.
 */
export function ownPartitionsQuery(scope: CareerScope): QueryOptions<OwnPartition[]> {
	const matId = scope.career.enrollmentTraitId;
	return {
		key: careerKey(scope, 'courses', 'ownPartitions', matId),
		load: async () =>
			ownPartitions(
				await everyPage((start) =>
					patient(() =>
						scope.api.esse3.transcript.getRecordBookPartitions(matId, { start, limit: PAGE })
					)
				)
			),
		policy: policies.fresh(60)
	};
}

/**
 * What {@link planCoursesQuery} and {@link ownPartitionsQuery} are read from: four requests a
 * career, one more for each further approved plan.
 */
export function planKeys(scope: CareerScope): QueryKey[] {
	return [
		approvedPlansQuery(scope).key,
		careerKey(scope, 'esse3.plans.getStudentPlan'),
		recordBookRowsQuery(scope).key,
		planCoursesQuery(scope).key,
		ownPartitionsQuery(scope).key
	];
}

/** The partitions Esse3's logistics list for `adCod` offered in `year`. */
function logisticsQuery(
	scope: SessionScope,
	adCod: string,
	year: number
): QueryOptions<Partition[]> {
	return {
		key: publicKey('courses', 'logistics', adCod, year),
		load: async () => {
			const rows: WireLogisticsRow[] = await everyPage((start) =>
				patient(() =>
					scope.api.esse3.logistics.getLogistics({
						activityCode: adCod,
						academicYearOfferId: year,
						start,
						limit: PAGE
					})
				)
			);
			return partitionsFromRows(rows, year);
		},
		policy: LOGISTICS
	};
}

/**
 * The partitions of every course a programme offers in `year`, by `adCod`: a whole programme
 * comes in a page or two (five for the largest), where its courses one by one take a request
 * each, all of them counted against the quota.
 */
function programmeLogisticsQuery(
	scope: SessionScope,
	programme: string,
	year: number
): QueryOptions<Record<string, Partition[]>> {
	return {
		key: publicKey('courses', 'programmeLogistics', programme, year),
		load: async () => {
			const rows: WireLogisticsRow[] = await everyPage((start) =>
				patient(() =>
					scope.api.esse3.logistics.getLogistics({
						courseOfStudyCode: programme,
						academicYearOfferId: year,
						start,
						limit: PAGE
					})
				)
			);
			return partitionsByCourse(rows, year);
		},
		policy: LOGISTICS
	};
}

/** The programme whose logistics list each course of a plan, by `adCod` (see `bulkProgrammes`). */
export type Programmes = ReadonlyMap<string, string>;

/** For a course no plan lists: its logistics are asked by `adCod`. */
const NO_PROGRAMMES: Programmes = new Map();

/** The programmes that list the courses of the career's plan. */
function programmesOfPlan(scope: CareerScope, courses: readonly PlanCourse[]): Programmes {
	return bulkProgrammes(courses, scope.career.easyStaffProgramCode);
}

/**
 * The partitions Esse3's logistics list for `adCod` in `year`. A course its programme's answer
 * lists is taken from there, whole; one it doesn't list is taught by another programme or has no
 * lessons, and is asked by itself.
 */
async function listedPartitions(
	scope: SessionScope,
	programmes: Programmes,
	adCod: string,
	year: number
): Promise<Partition[]> {
	const programme = bulkProgramme(programmes, adCod, year, academicYear());
	if (programme !== undefined) {
		const listed = (await fetchQuery(programmeLogisticsQuery(scope, programme, year)))[adCod];
		if (listed !== undefined) return listed;
	}
	return fetchQuery(logisticsQuery(scope, adCod, year));
}

/** The teaching units and the lecturers of each partition of a logistic unit, without their syllabus. */
export function unitQuery(scope: SessionScope, unitId: number): QueryOptions<WireUnitDetail[]> {
	return {
		key: publicKey('courses', 'unit.v2', unitId),
		load: async () => {
			const entries = await patient(() =>
				scope.api.esse3.logistics.getTeachingUnitLogWithDetails(unitId)
			);
			return entries.map(({ uGovAreaId, partitionKey, syllabusTeachingUnit, teachingLoad }) => ({
				uGovAreaId,
				lecturers: teachingLoad.map(({ lecturerName, lecturerSurname }) => ({
					name: lecturerName,
					surname: lecturerSurname
				})),
				partitionKey:
					partitionKey === null
						? null
						: {
								academicYearOfferId: partitionKey.academicYearOfferId,
								activityLogId: partitionKey.activityLogId,
								domicilePartialCode: partitionKey.domicilePartialCode,
								domicilePartialDescription: partitionKey.domicilePartialDescription,
								invoicePartialCode: partitionKey.invoicePartialCode,
								partialCode: partitionKey.partialCode
							},
				syllabusTeachingUnit: syllabusTeachingUnit.map((unit) => ({
					masterFlag: unit.masterFlag,
					contextualizedTeachingUnitKey: {
						teachingUnitCode: unit.contextualizedTeachingUnitKey.teachingUnitCode,
						contextualizedTeachingActivityKey: {
							activityCode:
								unit.contextualizedTeachingUnitKey.contextualizedTeachingActivityKey.activityCode,
							courseOfStudyCode:
								unit.contextualizedTeachingUnitKey.contextualizedTeachingActivityKey
									.courseOfStudyCode
						}
					}
				}))
			}));
		},
		policy: LOGISTICS
	};
}

type EditionCourse = Pick<PlanCourse, 'code' | 'rowId'>;

/**
 * The partitions of the edition of `course` in `year`: those Esse3 lists for its `adCod`, plus
 * the units the student's own partitions of that year point at. A shared (mutuato) course is
 * listed in logistics only under the course that hosts it, and the host can change from year to
 * year, so the student's partition is the only way to its unit; its dates then come from the
 * host's logistics.
 *
 * @param programmes Where the logistics of the plan's courses are listed.
 * @param detailed Whether to read every unit's details (`uGovArId`, `udCod`s, hosts), which the
 * timetable and the e-learning matching need; the units of the student's partitions always are.
 */
export async function loadEdition(
	scope: SessionScope,
	course: EditionCourse,
	year: number,
	own: readonly OwnPartition[],
	programmes: Programmes,
	detailed: boolean
): Promise<Partition[]> {
	const listed = await listedPartitions(scope, programmes, course.code, year);
	const reached = ownUnitIds(own, course.rowId, year).filter(
		(unitId) => !listed.some((partition) => partition.unitId === unitId)
	);
	const unitIds = detailed
		? [...new Set([...listed.map((partition) => partition.unitId), ...reached])]
		: reached;
	if (unitIds.length === 0) return listed;
	const details = new Map(
		await Promise.all(
			unitIds.map(async (unitId) => [unitId, await fetchQuery(unitQuery(scope, unitId))] as const)
		)
	);
	let partitions = withUnitDetails(listed, details, course.code, year);
	const hosts = new Set(
		partitions.filter((partition) => partition.start === null).flatMap(({ hosts }) => hosts)
	);
	for (const host of hosts) {
		partitions = withHostDates(partitions, await listedPartitions(scope, programmes, host, year));
	}
	return partitions;
}

/**
 * The edition a course is taught in now: this academic year's, else the one of the year the
 * student was offered it in. A course no plan of the career lists is asked by its `adCod` alone.
 */
async function teachingEdition(scope: CareerScope, adCod: string): Promise<Partition[]> {
	const [courses, own] = await Promise.all([
		fetchQuery(planCoursesQuery(scope)),
		fetchQuery(ownPartitionsQuery(scope))
	]);
	const course = courses.find(({ code }) => code === adCod) ?? {
		code: adCod,
		rowId: null,
		offerYear: 0
	};
	const programmes = programmesOfPlan(scope, courses);
	const year = academicYear();
	const current = await loadEdition(scope, course, year, own, programmes, false);
	if (current.length > 0 || course.offerYear <= 0 || course.offerYear === year) return current;
	return loadEdition(scope, course, course.offerYear, own, programmes, false);
}

/**
 * The period (`S1`, `S2`, `A1`) each course is first taught in, by `adCod`, as Esse3's logistics
 * tell it; a course with no lessons has none.
 */
export async function coursePeriods(
	scope: CareerScope,
	adCods: readonly string[]
): Promise<Map<string, string>> {
	const periods = new Map<string, string>();
	await Promise.all(
		[...new Set(adCods)].map(async (adCod) => {
			const period = rankedPeriod(semesterRank(await teachingEdition(scope, adCod)));
			if (period !== undefined) periods.set(adCod, period);
		})
	);
	return periods;
}

/**
 * Who teaches a course, as Esse3's logistics tell it: the lecturers of the partitions the
 * student's saved split shows, or of every partition without one.
 */
export async function courseLecturers(scope: CareerScope, adCod: string): Promise<string[]> {
	const [partitions, saved] = await Promise.all([
		teachingEdition(scope, adCod),
		selectionStore(scope).load()
	]);
	const split = saved?.find((course) => course.adCod === adCod) ?? {};
	const codes = partitions.map(({ code }) => code);
	const details = await Promise.all(
		[...new Set(partitions.map(({ unitId }) => unitId))].map((unitId) =>
			fetchQuery(unitQuery(scope, unitId))
		)
	);
	return lecturersOf(details.flat(), (code) => showsPartition(code, split, codes));
}

/** Every degree programme EasyStaff knows in `year`: a large page, kept for the visit only. */
export function studyProgramsQuery(
	scope: SessionScope,
	year: string
): QueryOptions<EasyStaffStudyProgram[]> {
	return {
		key: publicKey('easystaff.core.getStudyPrograms', year),
		load: () => scope.api.easyStaff.core.getStudyPrograms(year),
		policy: policies.memory(30)
	};
}

/** The year labels of every programme of an academic year (`GGG T1|3`), by `cdsCod`. */
function programmeYearsQuery(
	scope: SessionScope,
	year: number
): QueryOptions<Record<string, string[]>> {
	return {
		key: publicKey('courses', 'programmeYears', year),
		load: async () => {
			const programmes = await fetchQuery(studyProgramsQuery(scope, String(year)));
			return Object.fromEntries(
				programmes.map((programme) => [programme.code, programme.years.map(({ code }) => code)])
			);
		},
		policy: { ...policies.shared(24 * 60), staleWhen: (years) => Object.keys(years).length === 0 }
	};
}

const TIMETABLE_KEY = ['courses', 'timetable'] as const;

/**
 * The lessons of a programme in the week of `monday`, as the timetable of an academic year lists
 * them: a small answer, where the whole year takes megabytes. Empty for a programme EasyStaff
 * doesn't list that year.
 */
function timetableWeekQuery(
	scope: SessionScope,
	year: number,
	programme: string,
	monday: IsoDate
): QueryOptions<TimetableCell[]> {
	return {
		key: publicKey(...TIMETABLE_KEY, year, programme, monday),
		load: async () => {
			const years = (await fetchQuery(programmeYearsQuery(scope, year)))[programme] ?? [];
			const week = LocalDate.parse(monday);
			if (years.length === 0 || week === undefined) return [];
			return timetableCells(
				await scope.api.easyStaffWeeks.schedule.getScheduleByProgram(
					String(year),
					programme,
					years,
					week,
					{ span: EasyStaffScheduleSpan.Week }
				)
			);
		},
		policy: addDays(monday, 7) <= toIsoDate(new Date()) ? PAST_TIMETABLE : TIMETABLE
	};
}

/**
 * The subject codes with lessons in a programme's timetable of an academic year, from its weekly
 * slots: a tenth of the grid, and all the split picker needs to tell which partitions have
 * lessons. Asked for the week of 1 October with every year of the programme. The programme's
 * subject list is no index of it: it drops the subjects whose period has ended.
 */
function lessonCodesQuery(
	scope: CareerScope,
	year: number,
	programme: string
): QueryOptions<string[]> {
	return {
		key: publicKey('courses', 'lessonCodes', year, programme),
		load: async () => {
			const years = (await fetchQuery(programmeYearsQuery(scope, year)))[programme] ?? [];
			if (years.length === 0) return [];
			return lessonCodes(
				await scope.api.easyStaff.schedule.getScheduleSlotsByProgram(
					String(year),
					programme,
					years,
					new LocalDate(year, 10, 1)
				)
			);
		},
		policy: TIMETABLE
	};
}

/** Marks every timetable stale, so the next month load asks EasyStaff again. */
export function staleTimetable(): void {
	cache.invalidate(publicKey(...TIMETABLE_KEY));
}

/**
 * The lessons of `programmes` in the weeks of `mondays`, as the timetables of the academic year
 * `year` list them; each programme's week is asked once.
 */
export async function programmeCells(
	scope: SessionScope,
	year: number,
	programmes: readonly string[],
	mondays: readonly IsoDate[]
): Promise<TimetableCell[]> {
	const lists = await Promise.all(
		[...new Set(programmes)].flatMap((programme) =>
			mondays.map((monday) => fetchQuery(timetableWeekQuery(scope, year, programme, monday)))
		)
	);
	return lists.flat();
}

/**
 * The programmes whose EasyStaff timetables hold a course's lessons: the career's, or the
 * course's own when it was added from another programme, and those that teach its partitions.
 */
export function lessonProgrammes(
	scope: CareerScope,
	course: Pick<PlanCourse, 'added' | 'programCode'>,
	partitions: readonly Pick<Partition, 'programCode'>[]
): string[] {
	return programmesOf(
		course.added === undefined ? scope.career.easyStaffProgramCode : course.programCode,
		partitions
	);
}

/** A course as the Courses step lists it. */
export interface CatalogCourse extends PlanCourse {
	/** Whether any edition has partitions; a final exam, an internship or a language test has none. */
	hasLessons: boolean;
	/** The rank of its semester within the year: the order of the list. */
	semester: number;
	/** The year of the edition whose splits are offered. */
	splitYear: number;
	/** The partitions of that edition the student may choose among. */
	options: SplitOption[];
	/** The split Esse3 itself names for the student, if any. */
	known: SplitSelection;
	/** Whether the default selection checks it. */
	selectedByDefault: boolean;
	/**
	 * Whether `options` are every partition of the edition, still to be narrowed to those with
	 * lessons (see {@link offeredSplitQuery}); false once narrowed, or with nothing to choose.
	 */
	unfiltered: boolean;
}

export interface CourseCatalog {
	/** The academic year running now. */
	currentYear: number;
	courses: CatalogCourse[];
}

/** What the split picker offers of a course once EasyStaff has said which partitions have lessons. */
export type OfferedSplit = Pick<CatalogCourse, 'options' | 'known'>;

type OfferedCourse = EditionCourse & Pick<PlanCourse, 'added' | 'programCode'>;

/**
 * The partitions the split picker offers: those with lessons on EasyStaff when the course has
 * any published for the edition, else all of them. A timetable that can't be read hides
 * nothing.
 */
async function offeredPartitions(
	scope: CareerScope,
	course: OfferedCourse,
	year: number,
	own: readonly OwnPartition[],
	programmes: Programmes,
	partitions: readonly Partition[]
): Promise<readonly Partition[]> {
	if (!hasChoice(partitions)) return partitions;
	try {
		const detailed = await loadEdition(scope, course, year, own, programmes, true);
		const codes = await Promise.all(
			lessonProgrammes(scope, course, detailed).map((programme) =>
				fetchQuery(lessonCodesQuery(scope, year, programme))
			)
		);
		const withLessons = partitionsWithLessonCodes(detailed, codes.flat());
		return withLessons === undefined
			? partitions
			: partitions.filter(({ code }) => withLessons.has(code));
	} catch {
		return partitions;
	}
}

/** The codes of the student's own partitions of a course's edition. */
const ownCodes = (own: readonly OwnPartition[], rowId: number | null, year: number): string[] =>
	own.filter((entry) => entry.rowId === rowId && entry.year === year).map((entry) => entry.code);

/**
 * What the Courses step shows of one course, as far as Esse3 tells: whether it has lessons, its
 * default check, and every partition of its edition as its split.
 */
async function catalogCourse(
	scope: CareerScope,
	course: PlanCourse,
	currentYear: number,
	own: readonly OwnPartition[],
	programmes: Programmes
): Promise<CatalogCourse> {
	const current = await loadEdition(scope, course, currentYear, own, programmes, false);
	const splitYear = splitEditionYear(course, currentYear, current.length > 0);
	const edition =
		splitYear === currentYear
			? current
			: await loadEdition(scope, course, splitYear, own, programmes, false);
	const options = distinctOptions(edition);
	const hasLessons = current.length > 0 || edition.length > 0;
	return {
		...course,
		hasLessons,
		semester: semesterRank(edition),
		splitYear,
		options,
		known: knownSplit(options, ownCodes(own, course.rowId, splitYear)),
		selectedByDefault: selectedByDefault({ ...course, hasLessons }, currentYear),
		unfiltered: hasChoice(edition)
	};
}

/** The split of a course with only the partitions that have lessons. */
async function offeredSplit(
	scope: CareerScope,
	course: OfferedCourse & Pick<CatalogCourse, 'splitYear'>,
	own: readonly OwnPartition[],
	programmes: Programmes
): Promise<OfferedSplit> {
	const year = course.splitYear;
	const edition = await loadEdition(scope, course, year, own, programmes, false);
	const options = distinctOptions(
		await offeredPartitions(scope, course, year, own, programmes, edition)
	);
	return { options, known: knownSplit(options, ownCodes(own, course.rowId, year)) };
}

/**
 * The split of a plan course narrowed to the partitions with lessons: the part of the Courses
 * step that waits for EasyStaff, kept apart so the list never does.
 */
export function offeredSplitQuery(
	scope: CareerScope,
	course: Pick<CatalogCourse, 'code' | 'rowId' | 'programCode' | 'splitYear'>
): QueryOptions<OfferedSplit> {
	return {
		key: careerKey(scope, 'courses', 'offered', course.code, course.splitYear),
		load: async () => {
			const [courses, own] = await Promise.all([
				fetchQuery(planCoursesQuery(scope)),
				fetchQuery(ownPartitionsQuery(scope))
			]);
			return offeredSplit(scope, course, own, programmesOfPlan(scope, courses));
		},
		policy: policies.memory(10)
	};
}

/**
 * Everything the Courses step shows for a career as soon as Esse3 has answered: its courses with
 * their status, whether they have lessons, the default checks and the split each offers, still
 * {@link CatalogCourse.unfiltered}. A failure of any course fails the whole, since a course shown
 * without its lessons would be shown wrong.
 */
export function courseCatalogQuery(scope: CareerScope): QueryOptions<CourseCatalog> {
	return {
		key: careerKey(scope, 'courses', 'catalog'),
		load: async () => {
			const { currentYear, courses } = await fetchQuery(courseOutlineQuery(scope));
			return { currentYear, courses: await catalogCourses(scope, courses, currentYear) };
		},
		policy: policies.memory(10)
	};
}

/** The plan of a career before any of its courses' lessons are read, and the year running now. */
export interface CourseOutline {
	currentYear: number;
	courses: PlanCourse[];
}

/**
 * The career's courses as the plan lists them, the quick part of the catalog: enough to know
 * every year of the degree at once, while each year's lessons and splits load
 * ({@link courseYearQuery}). What every year will need starts loading meanwhile.
 */
export function courseOutlineQuery(scope: CareerScope): QueryOptions<CourseOutline> {
	return {
		key: careerKey(scope, 'courses', 'outline'),
		load: async () => {
			const currentYear = academicYear();
			const programme = scope.career.easyStaffProgramCode;
			if (programme !== null) {
				/* All these need is the career: they load while the plan and the transcript do. */
				for (const year of careerYears(scope.career, currentYear)) {
					void prefetch(programmeLogisticsQuery(scope, programme, year));
				}
				void prefetch(lessonCodesQuery(scope, currentYear, programme));
			}
			void prefetch(ownPartitionsQuery(scope));
			return { currentYear, courses: await fetchQuery(planCoursesQuery(scope)) };
		},
		policy: policies.memory(10)
	};
}

/** The courses of one year of the degree (`courseYear`, 0 for those tied to none) as the Courses step lists them. */
export function courseYearQuery(
	scope: CareerScope,
	courseYear: number
): QueryOptions<CatalogCourse[]> {
	return {
		key: careerKey(scope, 'courses', 'catalog', 'year', courseYear),
		load: async () => {
			const { currentYear, courses } = await fetchQuery(courseOutlineQuery(scope));
			return catalogCourses(
				scope,
				courses.filter((course) => course.courseYear === courseYear),
				currentYear,
				courses
			);
		},
		policy: policies.memory(10)
	};
}

/**
 * `courses` as the Courses step lists them, in their order. A failure of any course fails the
 * whole, since a course shown without its lessons would be shown wrong.
 *
 * @param plan The whole plan, whose programmes the courses' lessons are looked up in.
 */
async function catalogCourses(
	scope: CareerScope,
	courses: readonly PlanCourse[],
	currentYear: number,
	plan: readonly PlanCourse[] = courses
): Promise<CatalogCourse[]> {
	const own = await fetchQuery(ownPartitionsQuery(scope));
	const programmes = programmesOfPlan(scope, plan);
	const catalog = new Array<CatalogCourse>(courses.length);
	/* The courses still to pass are the ones the student is here for: theirs go out first. */
	const passedLast = [...courses.keys()].sort(
		(a, b) =>
			Number(courses[a].status === 'passed') - Number(courses[b].status === 'passed') || a - b
	);
	await Promise.all(
		passedLast.map(async (index) => {
			const course = await catalogCourse(scope, courses[index], currentYear, own, programmes);
			catalog[index] = course;
			if (course.unfiltered && course.status !== 'passed') {
				void prefetch(offeredSplitQuery(scope, course));
			}
		})
	);
	return catalog;
}

/**
 * A course of another programme as the Courses step lists it, its split already narrowed.
 * Nothing of it depends on the student, whose transcript names no partition of it, so it is the
 * same for everyone.
 */
export function addedCourseQuery(
	scope: CareerScope,
	adCod: string,
	added: AddedCourse
): QueryOptions<CatalogCourse> {
	return {
		key: publicKey('courses', 'added', adCod, added.offerYear),
		load: async () => {
			const course = await catalogCourse(
				scope,
				addedPlanCourse(adCod, added),
				academicYear(),
				[],
				NO_PROGRAMMES
			);
			if (!course.unfiltered) return course;
			const offered = await offeredSplit(scope, course, [], NO_PROGRAMMES);
			return { ...course, ...offered, unfiltered: false };
		},
		policy: policies.memory(10)
	};
}

/** A degree programme a folder takes its courses from. */
export interface ProgrammeRef {
	/** `cdsId`, as the public offer gives it. */
	id: number;
	/** `cdsCod`. */
	code: string;
	name: string;
}

/** A programme's course as the folder's list keeps it: of another programme than the career's. */
function programmeCourse(
	code: string,
	name: string,
	programme: ProgrammeRef,
	year: number,
	courseYear: number
): PlanCourse {
	return {
		...addedPlanCourse(code, {
			name,
			offerYear: year,
			programCode: programme.code,
			programName: null
		}),
		courseYear
	};
}

/**
 * Every course a programme offers in `year`, as the Courses step lists them, for a folder of
 * another programme: the public offer names them, one logistics answer for the whole programme
 * tells which have lessons and their splits, still {@link CatalogCourse.unfiltered}. Nothing of
 * it depends on the student. Every course goes under `courseYear`, the year the folder is for.
 */
export function programmeCatalogQuery(
	scope: CareerScope,
	programme: ProgrammeRef,
	year: number,
	courseYear: number
): QueryOptions<CourseCatalog> {
	return {
		key: publicKey('courses', 'programmeCatalog', programme.code, year, courseYear),
		load: async () => {
			const [offered, byCourse] = await Promise.all([
				everyPage((start) =>
					patient(() =>
						scope.api.esse3Public.offer.getTeachingActivityOffers(year, programme.id, {
							start,
							limit: PAGE
						})
					)
				),
				fetchQuery(programmeLogisticsQuery(scope, programme.code, year))
			]);
			const names = new Map<string, string>();
			for (const { contextualizedTeachingActivityKey: key } of offered) {
				if (key.activityCode && !names.has(key.activityCode)) {
					names.set(key.activityCode, key.activityDescription ?? key.activityCode);
				}
			}
			const courses = [...names].map(([code, name]): CatalogCourse => {
				const partitions = byCourse[code] ?? [];
				const options = distinctOptions(partitions);
				return {
					...programmeCourse(code, name, programme, year, courseYear),
					hasLessons: partitions.length > 0,
					semester: semesterRank(partitions),
					splitYear: year,
					options,
					known: {},
					selectedByDefault: false,
					unfiltered: hasChoice(partitions)
				};
			});
			return { currentYear: year, courses };
		},
		policy: policies.memory(30)
	};
}

/** The split of a programme's course narrowed to the partitions with lessons on EasyStaff. */
export function programmeSplitQuery(
	scope: CareerScope,
	course: Pick<CatalogCourse, 'code' | 'splitYear' | 'added' | 'programCode'>
): QueryOptions<OfferedSplit> {
	return {
		key: publicKey('courses', 'programmeSplit', course.code, course.splitYear),
		load: () => {
			const programmes: Programmes = new Map(
				course.programCode === null ? [] : [[course.code, course.programCode]]
			);
			return offeredSplit(scope, { ...course, rowId: null }, [], programmes);
		},
		policy: policies.memory(10)
	};
}

/** What a search for courses of other programmes found. */
export interface CourseSearch {
	courses: FoundCourse[];
	/** Whether Esse3 had more rows than it gave: the name is to be made more precise. */
	more: boolean;
}

/**
 * The courses offered in `year` whose name matches `pattern` (see `searchPattern`), in every
 * degree programme: one page of logistics rows by name, which is some forty to ninety courses.
 * Kept for the visit only: a search is typed once.
 *
 * @param listed The `adCod`s the student already has in the list: left out of the answer.
 */
export async function searchCourses(
	scope: CareerScope,
	year: number,
	pattern: string,
	listed: ReadonlySet<string>
): Promise<CourseSearch> {
	const rows = await fetchQuery({
		key: publicKey('courses', 'search', year, pattern),
		load: async () => {
			const page = await patient(() =>
				scope.api.esse3.logistics.getLogistics({
					academicYearOfferId: year,
					activityDescription: pattern,
					limit: PAGE,
					order: '+adDes'
				})
			);
			return page.map(({ physicalTeachingActivityKey: key, partitionKey }) => ({
				physicalTeachingActivityKey:
					key === null
						? null
						: {
								activityCode: key.activityCode,
								activityDescription: key.activityDescription,
								courseOfStudyCode: key.courseOfStudyCode,
								courseOfStudyDescription: key.courseOfStudyDescription
							},
				/* The SDK types it as always there, but decodes a row without one. */
				partitionKey: (partitionKey as typeof partitionKey | null) && {
					academicYearOfferId: partitionKey.academicYearOfferId,
					activityLogId: partitionKey.activityLogId,
					domicilePartialCode: partitionKey.domicilePartialCode,
					domicilePartialDescription: partitionKey.domicilePartialDescription,
					invoicePartialCode: partitionKey.invoicePartialCode,
					partialCode: partitionKey.partialCode
				}
			}));
		},
		policy: policies.memory(10)
	});
	return { courses: foundCourses(rows, year, listed), more: rows.length >= PAGE };
}

/**
 * The default selection of a career, for one that never saved its own: only the courses
 * not passed and already offered are looked up.
 */
function defaultSelectionQuery(scope: CareerScope): QueryOptions<SavedCourse[]> {
	return {
		key: careerKey(scope, 'courses', 'default'),
		load: async () => {
			const currentYear = academicYear();
			const [courses, own] = await Promise.all([
				fetchQuery(planCoursesQuery(scope)),
				fetchQuery(ownPartitionsQuery(scope))
			]);
			const pending = courses.filter(
				({ status, offerYear }) => status !== 'passed' && offerYear > 0 && offerYear <= currentYear
			);
			const programmes = programmesOfPlan(scope, courses);
			const edition = (course: PlanCourse, year: number) =>
				loadEdition(scope, course, year, own, programmes, false);
			const selectable = await Promise.all(
				pending.map(async (course) => {
					const hasLessons =
						(await edition(course, currentYear)).length > 0 ||
						(course.offerYear !== currentYear &&
							(await edition(course, course.offerYear)).length > 0);
					return { ...course, hasLessons };
				})
			);
			return defaultSelection(selectable, currentYear);
		},
		policy: policies.fresh(60)
	};
}

/**
 * The selection the calendar shows: the one the student saved, else the default one, computed
 * when first needed and never stored, so it follows the semesters until the student chooses.
 */
export async function activeSelection(scope: CareerScope): Promise<SavedCourse[]> {
	const saved = await selectionStore(scope).load();
	return saved ?? fetchQuery(defaultSelectionQuery(scope));
}

/** A selected course with the partitions of the edition of one academic year. */
export interface SelectedEdition {
	saved: SavedCourse;
	course: PlanCourse;
	partitions: Partition[];
}

/**
 * The edition of each selected course in `year`, units included. A course of another programme
 * is read from what was saved of it; any other course no longer in the plan is left out.
 */
export async function selectedEditions(
	scope: CareerScope,
	selection: readonly SavedCourse[],
	year: number
): Promise<SelectedEdition[]> {
	if (selection.length === 0) return [];
	const [courses, own] = await Promise.all([
		fetchQuery(planCoursesQuery(scope)),
		fetchQuery(ownPartitionsQuery(scope))
	]);
	const byCode = new Map(courses.map((course) => [course.code, course]));
	const programmes = programmesOfPlan(scope, courses);
	const editions = await Promise.all(
		selection.map(async (saved) => {
			const course =
				byCode.get(saved.adCod) ?? (saved.added && addedPlanCourse(saved.adCod, saved.added));
			if (course === undefined) return undefined;
			const partitions = await loadEdition(scope, course, year, own, programmes, true);
			return { saved, course, partitions };
		})
	);
	return editions.filter((edition) => edition !== undefined);
}

/** A Moodle course a search found, with whether it lists a self-enrolment method. */
export interface SearchedCourse extends MoodleCandidate {
	selfEnrolment: boolean;
}

/** The Moodle courses a search for `adCod` finds: candidates, matched by shortname. */
function moodleSearchQuery(scope: CareerScope, adCod: string): QueryOptions<SearchedCourse[]> {
	return {
		key: accountKey(scope.account, 'courses', 'moodleSearch', adCod),
		load: () =>
			scope.api.moodle(async (moodle, auth) => {
				const found = await moodle.course.searchCourses('search', adCod, auth, { perPage: 200 });
				return found.courses.map((course) => ({
					id: course.id,
					shortName: course.shortName,
					name: course.displayName.trim() || course.fullName,
					selfEnrolment: course.enrollmentMethods.includes('self')
				}));
			}),
		policy: policies.memory(15)
	};
}

/** How a student stands with a Moodle space. */
export type EnrolmentState = 'enrolled' | 'open' | 'closed';

export interface SpaceEntry extends CourseSpace<SearchedCourse> {
	state: EnrolmentState;
	/** The self-enrolment instance to subscribe through, when it is open. */
	instanceId: number | null;
}

/** The e-learning spaces of one selected course. */
export interface CourseSpaces {
	course: PlanCourse;
	/** The academic year of the edition the spaces belong to. */
	year: number;
	spaces: SpaceEntry[];
}

/** The open self-enrolment instance of a course, if it has one. */
async function openInstance(scope: CareerScope, courseId: number): Promise<number | null> {
	const methods = await scope.api.moodle((moodle, auth) =>
		moodle.course.getCourseEnrolmentMethods(courseId, auth)
	);
	const open = methods.find(
		(method) => method.type === 'self' && (method.status === 'true' || method.status === '1')
	);
	return open?.id ?? null;
}

/**
 * The Moodle spaces of each selected course, for the edition the Courses step shows, with
 * how the student stands with each: enrolled, free to subscribe, or closed. A course whose
 * enrolment methods can't be read counts as closed; the search and the enrolled list must
 * answer.
 */
export async function loadCourseSpaces(
	scope: CareerScope,
	selection: readonly SavedCourse[]
): Promise<CourseSpaces[]> {
	const currentYear = academicYear();
	const [enrolled, current] = await Promise.all([
		fetchQuery(enrolledCoursesQuery(scope)),
		selectedEditions(scope, selection, currentYear)
	]);
	const enrolledIds = new Set(enrolled.map((course) => course.id));
	return pooled(current, FAN_OUT, async ({ saved, course, partitions }) => {
		const year = splitEditionYear(course, currentYear, partitions.length > 0);
		const edition =
			year === currentYear
				? partitions
				: ((await selectedEditions(scope, [saved], year))[0]?.partitions ?? []);
		const hosts = [...new Set(edition.flatMap((partition) => partition.hosts))];
		const candidates = (
			await Promise.all(
				[course.code, ...hosts].map((adCod) => fetchQuery(moodleSearchQuery(scope, adCod)))
			)
		).flat();
		const spaces = courseSpaces(candidates, {
			year,
			adCod: course.code,
			courseYear: course.courseYear > 0 ? course.courseYear : null,
			ownUnitCodes: edition.flatMap((partition) => partition.ownUnitCodes),
			stream: saved.stream,
			hosts
		});
		const entries = await Promise.all(
			spaces.map(async (space): Promise<SpaceEntry> => {
				if (enrolledIds.has(space.course.id)) {
					return { ...space, state: 'enrolled', instanceId: null };
				}
				const instanceId = space.course.selfEnrolment
					? await openInstance(scope, space.course.id).catch(() => null)
					: null;
				return { ...space, state: instanceId === null ? 'closed' : 'open', instanceId };
			})
		);
		return { course, year, spaces: entries };
	});
}

/**
 * Subscribes the student to a space through its open self-enrolment. False when Moodle
 * refuses, as for a course that asks an enrolment key: the course page takes over then.
 */
export async function subscribe(scope: CareerScope, space: SpaceEntry): Promise<boolean> {
	if (space.instanceId === null) return false;
	const instanceId = space.instanceId;
	try {
		const answer = await scope.api.moodle((moodle, auth) =>
			moodle.course.enrolUser(space.course.id, auth, { instanceId })
		);
		return answer.status;
	} catch {
		return false;
	} finally {
		cache.invalidate(accountKey(scope.account, 'moodle.course.getUsersCourses'));
	}
}

/** An e-learning course the student follows that belongs to a calendar event's course. */
export interface EnrolledSpace {
	id: number;
	name: string;
	/** The academic year of the edition. */
	year: number;
	role: CourseSpace['role'];
	suffix: string | null;
	hidden: boolean;
}

/**
 * The e-learning courses the student is enrolled in that belong to the course `adCod`,
 * for "Open course": those of the edition of `year`, else of the year the student was offered
 * the course. The student's own spaces come first.
 */
export function enrolledSpacesQuery(
	scope: CareerScope,
	adCod: string,
	year: number
): QueryOptions<EnrolledSpace[]> {
	return {
		key: careerKey(scope, 'courses', 'enrolledSpaces', adCod, year),
		load: async () => {
			const [enrolled, courses, own, selection] = await Promise.all([
				fetchQuery(enrolledCoursesQuery(scope)),
				fetchQuery(planCoursesQuery(scope)).catch(() => []),
				fetchQuery(ownPartitionsQuery(scope)).catch(() => []),
				activeSelection(scope).catch(() => [])
			]);
			const saved = selection.find((item) => item.adCod === adCod);
			const course =
				courses.find((item) => item.code === adCod) ??
				(saved?.added && addedPlanCourse(adCod, saved.added));
			const stream = saved?.stream;
			const candidates = enrolled.map((item) => ({
				id: item.id,
				shortName: item.shortName,
				name: item.displayName?.trim() || item.fullName,
				hidden: item.hidden === true
			}));
			const years = [...new Set([year, course?.offerYear ?? 0])].filter((value) => value > 0);
			const programmes = programmesOfPlan(scope, courses);
			for (const edition of years) {
				/* The modules and the hosts come from the logistics: without them, the family alone. */
				const partitions =
					course === undefined
						? []
						: await loadEdition(scope, course, edition, own, programmes, true).catch(() => []);
				const spaces = courseSpaces(candidates, {
					year: edition,
					adCod,
					courseYear: course !== undefined && course.courseYear > 0 ? course.courseYear : null,
					ownUnitCodes: partitions.flatMap((partition) => partition.ownUnitCodes),
					stream,
					hosts: [...new Set(partitions.flatMap((partition) => partition.hosts))]
				});
				if (spaces.length > 0) {
					return [...spaces]
						.sort((a, b) => Number(b.own) - Number(a.own))
						.map((space) => ({
							id: space.course.id,
							name: space.course.name,
							year: edition,
							role: space.role,
							suffix: space.suffix,
							hidden: space.course.hidden
						}));
				}
			}
			return [];
		},
		policy: policies.memory(1)
	};
}
