import { academicYear } from '#lib/data/academicYear.ts';
import { days, esse3DateTime } from '../../dates.ts';
import { DemoCareer, DemoCourses, DemoStudent, type DemoActivity } from '../../persona.ts';
import { demoSubjects } from '../easystaff/schedule.calendar.ts';

/**
 * What Esse3's logistics say of the persona's courses, shared by the plan, transcript and
 * logistics fixtures: when each course is offered, its partitions and the `uGovArId`s EasyStaff
 * codes their lessons by. No routes here.
 */

/** Activities with no lessons: an internship, the final exam, a language test. */
const NO_LESSONS = new Set(['E3101Q112', 'E3101Q190', 'E3101Q199']);

const current = new Set<string>(DemoCourses.current.map((course) => course.code));

/**
 * The academic year an activity is offered to the student in: this one for the second year the
 * student is in, the one before for the first, the next for the third still to come.
 */
export function demoOfferYear(activity: Pick<DemoActivity, 'year'>): number {
	return academicYear() + Math.min(Math.max(activity.year, 1), 3) - 2;
}

/** `chiaveADContestualizzata` of an activity offered in `year`. */
export function demoActivityKey(
	activity: Pick<DemoActivity, 'id' | 'code' | 'name'>,
	year: number
) {
	const { career } = DemoStudent;
	return {
		cdsId: DemoCareer.courseOfStudyId,
		cdsCod: career.easyStaffProgramCode,
		cdsDes: career.description,
		aaOrdId: career.academicYear,
		pdsId: 9999,
		pdsCod: 'GGG',
		pdsDes: 'PERCORSO COMUNE',
		aaOffId: year,
		adId: activity.id,
		adCod: activity.code,
		adDes: activity.name
	};
}

export interface DemoPartition {
	/** `domPartCod`. */
	code: string;
	/** `domPartDes`. */
	description: string;
	/** `fatPartCod`. */
	factor: string;
	/** `uGovArId`. */
	areaId: number;
}

/**
 * The partitions of a course: those of its EasyStaff variants where it is taught this semester
 * (two turni for programming languages, a lab group for operating systems), else a single one.
 */
export function demoPartitions(activity: DemoActivity, year: number): DemoPartition[] {
	if (NO_LESSONS.has(activity.code)) return [];
	const variants = Object.values(demoSubjects).filter(
		(subject) => subject.course.code === activity.code
	);
	/* Only this year's lessons are on EasyStaff: other editions have ids of their own. */
	const shift = (academicYear() - year) * 10_000;
	if (variants.length > 0) {
		return variants.map((subject) => ({
			code: subject.section,
			description: subject.name.slice(subject.name.indexOf('(') + 1, -1),
			factor: 'CLA',
			areaId: Number(subject.code.slice(2)) - shift
		}));
	}
	return [
		{
			code: 'N0',
			description: 'Nessun partizionamento',
			factor: 'N0',
			areaId: 500_000 + activity.id - shift
		}
	];
}

/** Whether the semester running now is the first: September to January. */
const firstSemesterNow = () => [8, 9, 10, 11, 0].includes(new Date().getMonth());

/**
 * The period a course is taught in during `year`: the courses attended now in the semester
 * around today, as the timetable fixture lays it out, the others in the other one.
 */
export function demoPeriod(activity: DemoActivity, year: number) {
	const now = current.has(activity.code);
	const first = now === firstSemesterNow();
	const weeks = (now ? 0 : first ? -24 : 24) + (year - academicYear()) * 52;
	return {
		code: first ? 'S1' : 'S2',
		description: first ? 'Primo Semestre' : 'Secondo Semestre',
		start: esse3DateTime(days(weeks * 7 - 28)),
		end: esse3DateTime(days(weeks * 7 + 63))
	};
}

/** `adLogId` of a course's logistic unit in `year`, and back. */
export const demoUnitId = (activity: DemoActivity, year: number) =>
	(year - 2000) * 100_000 + activity.id;

export function demoUnit(unitId: number): { activity: DemoActivity; year: number } | undefined {
	const year = 2000 + Math.floor(unitId / 100_000);
	const activity = DemoCareer.activities().find((item) => item.id === unitId % 100_000);
	return activity && { activity, year };
}

/** Whether Esse3 lists logistics for the course in `year`: from the career's start to this year. */
export function demoOffered(year: number): boolean {
	return year >= DemoStudent.career.academicYear && year <= academicYear();
}

/** `chiavePartizione` of a partition of a course's unit. */
export function demoPartitionKey(activity: DemoActivity, year: number, partition: DemoPartition) {
	const period = demoPeriod(activity, year);
	return {
		aaOffId: year,
		adLogId: demoUnitId(activity, year),
		fatPartCod: partition.factor,
		fatPartDes: partition.factor === 'N0' ? 'Nessun partizionamento' : 'Classi',
		domPartCod: partition.code,
		domPartDes: partition.description,
		partCod: period.code,
		partDes: period.description
	};
}
