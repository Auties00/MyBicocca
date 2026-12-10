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

/** A course of another degree programme, as the search for courses to add finds it. */
export interface DemoOtherCourse {
	/** `adId`, and the course's part of its `adLogId`. */
	id: number;
	code: string;
	name: string;
	programCode: string;
	programName: string;
	period: 'S1' | 'S2';
	/** `domPartCod` of each partition; one alone means the course isn't split. */
	partitions: readonly string[];
}

const other = (
	id: number,
	code: string,
	name: string,
	programme: readonly [string, string],
	period: 'S1' | 'S2',
	partitions: readonly string[] = ['N0']
): DemoOtherCourse => ({
	id,
	code,
	name,
	programCode: programme[0],
	programName: programme[1],
	period,
	partitions
});

const STATISTICS = ['E4104B', 'STATISTICA E GESTIONE DELLE INFORMAZIONI'] as const;
const ECONOMICS = ['E4103B', 'SCIENZE STATISTICHE ED ECONOMICHE'] as const;
const PHYSICS = ['E3005Q', 'FISICA'] as const;
const MATHEMATICS = ['E3501Q', 'MATEMATICA'] as const;
const PSYCHOLOGY = ['E2401P', 'SCIENZE E TECNICHE PSICOLOGICHE'] as const;
const LAW = ['E1401A', 'SCIENZE DEI SERVIZI GIURIDICI'] as const;
const DATA_SCIENCE = ['F9101Q', 'DATA SCIENCE'] as const;

/** What the other programmes offer every year: the courses a search for one to add can find. */
export const demoOtherCourses: readonly DemoOtherCourse[] = [
	other(30001, 'E4104B012', 'BASI DI DATI', STATISTICS, 'S1'),
	other(30002, 'E4103B012', 'BASI DI DATI', ECONOMICS, 'S1'),
	other(30003, 'E4104B005', 'ANALISI MATEMATICA I', STATISTICS, 'S1', ['T1', 'T2']),
	other(30004, 'E3501Q001', 'ANALISI MATEMATICA I', MATHEMATICS, 'S1'),
	other(30005, 'E3501Q014', 'ANALISI NUMERICA', MATHEMATICS, 'S2'),
	other(30006, 'E3005Q003', 'FISICA I', PHYSICS, 'S1', ['A-L', 'M-Z']),
	other(30007, 'E3005Q021', 'LABORATORIO DI FISICA COMPUTAZIONALE', PHYSICS, 'S2', [
		'TU',
		'TUGLA',
		'TUGLB'
	]),
	other(30008, 'E4104B020', 'STATISTICA COMPUTAZIONALE', STATISTICS, 'S2'),
	other(30009, 'E2401P011', 'PSICOLOGIA COGNITIVA', PSYCHOLOGY, 'S1', ['T1', 'T2']),
	other(30010, 'E2401P030', 'PSICOLOGIA DEL LAVORO', PSYCHOLOGY, 'S2'),
	other(30011, 'E1401A052', "DIRITTO DELL'INFORMATICA", LAW, 'S2'),
	other(30012, 'E1401A007', 'DIRITTO PRIVATO', LAW, 'S1'),
	other(30013, 'F9101Q004', 'MACHINE LEARNING', DATA_SCIENCE, 'S1'),
	other(30014, 'F9101Q010', 'DATA MANAGEMENT', DATA_SCIENCE, 'S1'),
	other(30015, 'F9101Q016', 'TEXT MINING AND SEARCH', DATA_SCIENCE, 'S2')
];

const PARTITION_NAMES: Readonly<Record<string, string>> = {
	N0: 'Nessun partizionamento',
	TU: 'TU FRONTALE TURNO UNICO',
	T1: 'T1 FRONTALE TURNO 1',
	T2: 'T2 FRONTALE TURNO 2',
	'A-L': 'Cognomi A-L',
	'M-Z': 'Cognomi M-Z',
	TUGLA: 'TUGLA LAB TURNO UNICO GRUPPO A',
	TUGLB: 'TUGLB LAB TURNO UNICO GRUPPO B'
};

/** The logistics rows of another programme's course in `year`, one per partition. */
export function demoOtherRows(course: DemoOtherCourse, year: number) {
	const first = course.period === 'S1';
	const start = new Date(first ? year : year + 1, first ? 8 : 1, 28);
	const end = new Date(year + 1, first ? 0 : 5, 15);
	return course.partitions.map((code) => ({
		chiaveADFisica: {
			cdsId: 10_000 + Math.floor(course.id / 3),
			cdsCod: course.programCode,
			cdsDes: course.programName,
			aaOrdId: year,
			pdsId: 9999,
			pdsCod: 'GGG',
			pdsDes: 'PERCORSO COMUNE',
			aaOffId: year,
			adId: course.id,
			adCod: course.code,
			adDes: course.name
		},
		chiavePartizione: {
			aaOffId: year,
			adLogId: (year - 2000) * 100_000 + course.id,
			fatPartCod: code === 'N0' ? 'N0' : code.includes('-') ? 'A1' : 'CLA',
			fatPartDes: code === 'N0' ? 'Nessun partizionamento' : 'Classi',
			domPartCod: code,
			domPartDes: PARTITION_NAMES[code] ?? code,
			partCod: course.period,
			partDes: first ? 'Primo Semestre' : 'Secondo Semestre'
		},
		dataInizio: esse3DateTime(start),
		dataFine: esse3DateTime(end),
		linguaDidCod: 'ita',
		linguaDidDes: 'ITALIANO',
		tipoDidCod: 'C',
		tipoDidDes: 'Convenzionale'
	}));
}

/** The other programmes' course a logistic unit belongs to, with its year. */
export function demoOtherUnit(
	unitId: number
): { course: DemoOtherCourse; year: number } | undefined {
	const course = demoOtherCourses.find((item) => item.id === unitId % 100_000);
	return course && { course, year: 2000 + Math.floor(unitId / 100_000) };
}
