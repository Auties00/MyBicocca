import type { CompassAllergen } from '@mybicocca/data-api/compass';
import { LocalDate } from '@mybicocca/data-api/runtime';
import { addDays, startOfWeek, type IsoDate } from '#lib/format/days.ts';
import type { WallClock } from '#lib/format/rome.ts';
import { groupByDay, type CalendarEvent } from '#lib/features/calendar/model.ts';
import { parseCourseCode } from '#lib/features/elearning/courseCode.ts';
import type { CourseGroup, EnrolledCourse } from '#lib/features/elearning/courses.ts';
import type { CourseDeadline } from '#lib/features/elearning/deadlines.ts';
import type { Library, Reservation } from '#lib/features/library/model.ts';
import {
	gradeRollup,
	groupByYear,
	trendPoints,
	type CareerStats,
	type LibrettoRow
} from '#lib/features/profile/transcript.ts';

export const PREVIEW_STUDENT = {
	accountId: 'onboarding-preview-marco',
	name: 'Marco Rossi',
	username: 'm.rossi',
	email: 'm.rossi@campus.unimib.it',
	studentNumber: '900123',
	programme: 'Informatica'
} as const;

/* -------------------------------------------------------------------------- */
/* Calendar (Welcome, Theme, Protection backdrop, Complete)                   */
/* -------------------------------------------------------------------------- */

const PREVIEW_WEEK_MONDAY: IsoDate = '2026-10-26';
export const PREVIEW_TODAY: IsoDate = '2026-10-28'; // Wednesday
export const PREVIEW_NOW: WallClock = { date: PREVIEW_TODAY, minutes: 10 * 60 + 45 };
export const PREVIEW_WEEK_DAYS: IsoDate[] = Array.from({ length: 7 }, (_, i) =>
	addDays(PREVIEW_WEEK_MONDAY, i)
);

const d = (offset: number): IsoDate => addDays(PREVIEW_WEEK_MONDAY, offset);

export const PREVIEW_CALENDAR_EVENTS: readonly CalendarEvent[] = [
	// Monday 26
	{
		id: 'lesson_101',
		source: 'lesson',
		date: d(0),
		start: 8 * 60 + 30,
		end: 10 * 60 + 30,
		title: 'Basi di Dati',
		shortLabel: 'BDD',
		location: { building: 'U24', room: 'U24-C02', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q112',
		subjectCode: 'E3101Q112',
		partition: { code: 'T1', description: 'T1 FRONTALE TURNO 1', factor: 'CLA' },
		teachers: ['Maurino Andrea']
	},
	{
		id: 'lesson_102',
		source: 'lesson',
		date: d(0),
		start: 11 * 60,
		end: 13 * 60,
		title: 'Sistemi Operativi',
		shortLabel: 'SO',
		location: { building: 'U14', room: 'U14-T024', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q114',
		subjectCode: 'E3101Q114',
		partition: { code: 'T1', description: 'T1 FRONTALE TURNO 1', factor: 'CLA' },
		teachers: ['Fersini Elisabetta']
	},
	{
		id: 'lesson_103',
		source: 'lesson',
		date: d(0),
		start: 14 * 60 + 30,
		end: 16 * 60 + 30,
		title: 'Algoritmi e Strutture Dati',
		shortLabel: 'ASD',
		location: { building: 'U7', room: 'Aula 08', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q109',
		subjectCode: 'E3101Q109',
		partition: { code: 'TUGLA', description: 'TUGLA LAB TURNO UNICO GRUPPO A', factor: 'CLA' },
		teachers: ['Della Vedova Gianluca']
	},
	// Tuesday 27
	{
		id: 'lesson_201',
		source: 'lesson',
		date: d(1),
		start: 9 * 60 + 30,
		end: 11 * 60 + 30,
		title: 'Reti di Calcolatori',
		shortLabel: 'RETI',
		location: { building: 'U14', room: 'Lab 104', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q118',
		subjectCode: 'E3101Q118',
		partition: null,
		teachers: ['Palmonari Matteo']
	},
	{
		id: 'library_201',
		source: 'library',
		date: d(1),
		start: 13 * 60 + 30,
		end: 16 * 60,
		title: 'Biblioteca Centrale',
		shortLabel: 'U6',
		location: { building: 'U6', room: 'R 42', mapsUrl: null },
		cancelled: false,
		activityCode: null,
		seatName: 'R 42 - Posto con presa elettrica'
	},
	// Wednesday 28 (Today — 10:45 now marker cuts across Sistemi Operativi!)
	{
		id: 'lesson_301',
		source: 'lesson',
		date: d(2),
		start: 9 * 60 + 30,
		end: 11 * 60 + 30,
		title: 'Sistemi Operativi',
		shortLabel: 'SO',
		location: { building: 'U14', room: 'U14-T024', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q114',
		subjectCode: 'E3101Q114',
		partition: { code: 'T1', description: 'T1 FRONTALE TURNO 1', factor: 'CLA' },
		teachers: ['Fersini Elisabetta']
	},
	{
		id: 'lesson_302',
		source: 'lesson',
		date: d(2),
		start: 12 * 60 + 30,
		end: 14 * 60 + 30,
		title: 'Basi di Dati',
		shortLabel: 'BDD',
		location: { building: 'U24', room: 'U24-C02', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q112',
		subjectCode: 'E3101Q112',
		partition: { code: 'T1', description: 'T1 FRONTALE TURNO 1', factor: 'CLA' },
		teachers: ['Maurino Andrea']
	},
	{
		id: 'library_301',
		source: 'library',
		date: d(2),
		start: 15 * 60,
		end: 17 * 60 + 30,
		title: 'Biblioteca Centrale',
		shortLabel: 'U6',
		location: { building: 'U6', room: 'R 42', mapsUrl: null },
		cancelled: false,
		activityCode: null,
		seatName: 'R 42'
	},
	// Thursday 29
	{
		id: 'lesson_401',
		source: 'lesson',
		date: d(3),
		start: 8 * 60 + 30,
		end: 10 * 60 + 30,
		title: 'Ingegneria del Software',
		shortLabel: 'IDS',
		location: { building: 'U14', room: 'U14-T014', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q121',
		subjectCode: 'E3101Q121',
		partition: null,
		teachers: ['Mariani Leonardo']
	},
	{
		id: 'lesson_402',
		source: 'lesson',
		date: d(3),
		start: 11 * 60,
		end: 13 * 60,
		title: 'Algoritmi e Strutture Dati',
		shortLabel: 'ASD',
		location: { building: 'U7', room: 'Aula 08', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q109',
		subjectCode: 'E3101Q109',
		partition: null,
		teachers: ['Della Vedova Gianluca']
	},
	{
		id: 'deadline_401',
		source: 'deadline',
		date: d(3),
		start: 16 * 60,
		end: 16 * 60,
		title: 'Consegna Lab 03 · SQL',
		shortLabel: 'LAB3',
		location: null,
		cancelled: false,
		activityCode: 'E3101Q112',
		courseId: 4012,
		assignmentId: 901
	},
	// Friday 30
	{
		id: 'exam_501',
		source: 'exam',
		date: d(4),
		start: 9 * 60,
		end: 11 * 60,
		title: 'Reti di Calcolatori',
		shortLabel: 'RETI',
		location: { building: 'U7', room: 'Aula 12', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q118',
		examTypeLabel: 'Prova parziale · Scritto',
		bookingPosition: 14,
		bookedAt: '2026-10-18',
		cancellableUntil: '2026-10-28'
	},
	{
		id: 'lesson_502',
		source: 'lesson',
		date: d(4),
		start: 13 * 60 + 30,
		end: 15 * 60 + 30,
		title: 'Intelligenza Artificiale',
		shortLabel: 'IA',
		location: { building: 'U14', room: 'Lab 206', mapsUrl: null },
		cancelled: false,
		activityCode: 'E3101Q125',
		subjectCode: 'E3101Q125',
		partition: null,
		teachers: ['Bandini Stefania']
	}
];

export const PREVIEW_CALENDAR_BY_DAY: ReadonlyMap<IsoDate, readonly CalendarEvent[]> =
	groupByDay(PREVIEW_CALENDAR_EVENTS);

export const PREVIEW_WEEK_START: IsoDate = startOfWeek(PREVIEW_TODAY);

/* -------------------------------------------------------------------------- */
/* Profile / ESSE3                                                            */
/* -------------------------------------------------------------------------- */

function localDate(iso: string): LocalDate {
	return LocalDate.parse(iso)!;
}

export const PREVIEW_LIBRETTO_ROWS: readonly LibrettoRow[] = [
	{
		id: 1,
		code: 'E3101Q101',
		name: 'PROGRAMMAZIONE 1',
		year: 1,
		credits: 12,
		state: 'passed',
		grade: { value: 28, cumLaude: false },
		date: localDate('2024-02-12'),
		academicYear: 2023,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 2,
		code: 'E3101Q102',
		name: 'ARCHITETTURA DEGLI ELABORATORI',
		year: 1,
		credits: 8,
		state: 'passed',
		grade: { value: 26, cumLaude: false },
		date: localDate('2024-06-18'),
		academicYear: 2023,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 3,
		code: 'E3101Q103',
		name: 'ANALISI MATEMATICA',
		year: 1,
		credits: 8,
		state: 'passed',
		grade: { value: 27, cumLaude: false },
		date: localDate('2024-07-04'),
		academicYear: 2023,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 4,
		code: 'E3101Q104',
		name: 'ALGEBRA LINEARE E GEOMETRIA',
		year: 1,
		credits: 8,
		state: 'passed',
		grade: { value: 29, cumLaude: false },
		date: localDate('2024-09-11'),
		academicYear: 2023,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 5,
		code: 'E3101Q105',
		name: 'MATEMATICA DISCRETA',
		year: 1,
		credits: 8,
		state: 'passed',
		grade: { value: 28, cumLaude: false },
		date: localDate('2024-09-24'),
		academicYear: 2023,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 6,
		code: 'E3101Q106',
		name: 'LINGUAGGI E COMPUTABILITÀ',
		year: 1,
		credits: 8,
		state: 'passed',
		grade: { value: 30, cumLaude: false },
		date: localDate('2025-01-22'),
		academicYear: 2024,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 7,
		code: 'E3101Q109',
		name: 'ALGORITMI E STRUTTURE DATI',
		year: 2,
		credits: 12,
		state: 'passed',
		grade: { value: 30, cumLaude: true },
		date: localDate('2025-02-14'),
		academicYear: 2024,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 8,
		code: 'E3101Q112',
		name: 'BASI DI DATI',
		year: 2,
		credits: 8,
		state: 'passed',
		grade: { value: 29, cumLaude: false },
		date: localDate('2025-06-19'),
		academicYear: 2024,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 9,
		code: 'E3101Q114',
		name: 'SISTEMI OPERATIVI',
		year: 2,
		credits: 8,
		state: 'passed',
		grade: { value: 27, cumLaude: false },
		date: localDate('2025-07-08'),
		academicYear: 2024,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 10,
		code: 'E3101Q115',
		name: 'PROBABILITÀ E STATISTICA',
		year: 2,
		credits: 8,
		state: 'passed',
		grade: { value: 28, cumLaude: false },
		date: localDate('2025-09-15'),
		academicYear: 2024,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 11,
		code: 'E3101Q118',
		name: 'RETI DI CALCOLATORI',
		year: 2,
		credits: 8,
		state: 'passed',
		grade: { value: 30, cumLaude: true },
		date: localDate('2026-01-27'),
		academicYear: 2025,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 12,
		code: 'E3101Q120',
		name: 'SISTEMI DISTRIBUITI',
		year: 3,
		credits: 8,
		state: 'passed',
		grade: { value: 29, cumLaude: false },
		date: localDate('2026-06-16'),
		academicYear: 2025,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 13,
		code: 'E3101Q121',
		name: 'INGEGNERIA DEL SOFTWARE',
		year: 3,
		credits: 8,
		state: 'passed',
		grade: { value: 30, cumLaude: false },
		date: localDate('2026-07-10'),
		academicYear: 2025,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 14,
		code: 'E3101Q125',
		name: 'INTELLIGENZA ARTIFICIALE',
		year: 3,
		credits: 8,
		state: 'attended',
		grade: null,
		date: null,
		academicYear: 2026,
		inStudyPlan: true,
		bookableCalls: 1
	},
	{
		id: 15,
		code: 'E3101Q126',
		name: 'SICUREZZA INFORMATICA',
		year: 3,
		credits: 8,
		state: 'attended',
		grade: null,
		date: null,
		academicYear: 2026,
		inStudyPlan: true,
		bookableCalls: 1
	},
	{
		id: 16,
		code: 'E3101Q129',
		name: 'INTERAZIONE UOMO-MACCHINA',
		year: 3,
		credits: 6,
		state: 'planned',
		grade: null,
		date: null,
		academicYear: 2026,
		inStudyPlan: true,
		bookableCalls: 0
	},
	{
		id: 17,
		code: 'E3101Q199',
		name: 'PROVA FINALE',
		year: 3,
		credits: 6,
		state: 'planned',
		grade: null,
		date: null,
		academicYear: 2026,
		inStudyPlan: true,
		bookableCalls: 0
	}
];

export const PREVIEW_PROFILE_ROLLUP = gradeRollup(PREVIEW_LIBRETTO_ROWS);
export const PREVIEW_PROFILE_POINTS = trendPoints(PREVIEW_LIBRETTO_ROWS);
export const PREVIEW_PROFILE_GROUPS = groupByYear(PREVIEW_LIBRETTO_ROWS);
export const PREVIEW_PROFILE_STATS: CareerStats = {
	passedCredits: 112,
	totalCredits: 180,
	arithmeticAverage: 28.54,
	weightedAverage: 28.61,
	weightedAverage110: 104.9,
	passedExams: 13,
	plannedExams: 17
};

/* -------------------------------------------------------------------------- */
/* E-Learning (Moodle)                                                        */
/* -------------------------------------------------------------------------- */

function makeCourse(
	id: number,
	idNumber: string,
	fullName: string,
	progress: number | null,
	moodleFavourite: boolean,
	order: number
): EnrolledCourse {
	return {
		id,
		shortName: idNumber,
		fullName,
		displayName: fullName,
		idNumber,
		code: parseCourseCode(idNumber),
		progress,
		moodleFavourite,
		hidden: false,
		order,
		lastAccess: null
	};
}

export const PREVIEW_COURSE_GROUPS: readonly CourseGroup[] = [
	{
		key: 'code:E3101Q112',
		editions: [
			makeCourse(4012, '2526-2-E3101Q112-T1', 'Basi di Dati', 78, true, 0),
			makeCourse(3012, '2425-2-E3101Q112-T1', 'Basi di Dati', 100, false, 1)
		]
	},
	{
		key: 'code:E3101Q114',
		editions: [makeCourse(4014, '2526-2-E3101Q114-T1', 'Sistemi Operativi', 64, true, 2)]
	},
	{
		key: 'code:E3101Q109',
		editions: [
			makeCourse(4009, '2526-2-E3101Q109', 'Algoritmi e Strutture Dati', 92, true, 3),
			makeCourse(3009, '2425-2-E3101Q109', 'Algoritmi e Strutture Dati', 100, false, 4)
		]
	},
	{
		key: 'code:E3101Q118',
		editions: [makeCourse(4018, '2526-2-E3101Q118', 'Reti di Calcolatori', 55, false, 5)]
	},
	{
		key: 'code:E3101Q121',
		editions: [makeCourse(4021, '2526-3-E3101Q121', 'Ingegneria del Software', 42, false, 6)]
	},
	{
		key: 'code:E3101Q125',
		editions: [makeCourse(4025, '2526-3-E3101Q125', 'Intelligenza Artificiale', 30, false, 7)]
	}
];

const DAY_MS = 24 * 60 * 60 * 1000;
export const PREVIEW_ELEARNING_NOW = new Date(2026, 9, 28, 10, 45);

export const PREVIEW_DEADLINES_BY_COURSE: ReadonlyMap<number, CourseDeadline[]> = new Map([
	[
		4012,
		[
			{
				eventId: 901,
				courseId: 4012,
				kind: 'assign',
				instanceId: 101,
				cmId: 501,
				title: 'Esercitazione 3 · Query SQL',
				dueAt: PREVIEW_ELEARNING_NOW.getTime() + 1 * DAY_MS
			},
			{
				eventId: 902,
				courseId: 4012,
				kind: 'quiz',
				instanceId: 102,
				cmId: 502,
				title: 'Quiz Normalizzazione',
				dueAt: PREVIEW_ELEARNING_NOW.getTime() + 5 * DAY_MS
			}
		]
	],
	[
		4014,
		[
			{
				eventId: 903,
				courseId: 4014,
				kind: 'assign',
				instanceId: 103,
				cmId: 503,
				title: 'Progetto Scheduling POSIX',
				dueAt: PREVIEW_ELEARNING_NOW.getTime() + 2 * DAY_MS
			}
		]
	],
	[
		4009,
		[
			{
				eventId: 904,
				courseId: 4009,
				kind: 'quiz',
				instanceId: 104,
				cmId: 504,
				title: 'Verifica Grafi e Alberi',
				dueAt: PREVIEW_ELEARNING_NOW.getTime() + 6 * DAY_MS
			}
		]
	],
	[
		4021,
		[
			{
				eventId: 905,
				courseId: 4021,
				kind: 'assign',
				instanceId: 105,
				cmId: 505,
				title: 'Sprint 2 · Architettura',
				dueAt: PREVIEW_ELEARNING_NOW.getTime() + 4 * DAY_MS
			}
		]
	]
]);

/* -------------------------------------------------------------------------- */
/* Library (Affluences)                                                       */
/* -------------------------------------------------------------------------- */

const libBase = new Date(2026, 9, 28, 10, 45).getTime();

export const PREVIEW_LIBRARY_NOW = libBase;

export const PREVIEW_RESERVATIONS: readonly Reservation[] = [
	{
		id: 501,
		library: 'Biblioteca Centrale',
		place: 'Ed. U6 Agorà',
		seat: 'R 42 - Posto con presa elettrica',
		seatShort: 'R 42',
		outlet: true,
		startsAt: libBase - 45 * 60_000,
		endsAt: libBase + 135 * 60_000,
		start: new Date(2026, 9, 28, 10, 0),
		end: new Date(2026, 9, 28, 13, 0),
		note: null,
		code: '4829',
		cancellationToken: null,
		state: 'ongoing',
		checkedIn: true
	},
	{
		id: 502,
		library: 'Biblioteca di Scienze',
		place: 'Ed. U2',
		seat: 'S 14 - Posto con presa elettrica',
		seatShort: 'S 14',
		outlet: true,
		startsAt: libBase + 26 * 60 * 60_000,
		endsAt: libBase + 29 * 60 * 60_000,
		start: new Date(2026, 9, 29, 14, 0),
		end: new Date(2026, 9, 29, 17, 0),
		note: null,
		code: '7193',
		cancellationToken: null,
		state: 'upcoming',
		checkedIn: false
	}
];

export const PREVIEW_LIBRARIES: readonly Library[] = [
	{
		id: 'preview-central',
		name: 'Biblioteca Centrale',
		place: 'Ed. U6 Agorà',
		picture: 'https://static.affluences.media/sites-pictures/sites/PR_gUgzUN.jpeg',
		open: true,
		occupancy: 35
	},
	{
		id: 'preview-sciences',
		name: 'Biblioteca di Scienze',
		place: 'Ed. U2',
		picture: 'https://static.affluences.media/sites-pictures/sites/ktdmpsvtG.jpeg',
		open: true,
		occupancy: 62
	},
	{
		id: 'preview-medicine',
		name: 'Biblioteca di Medicina',
		place: 'Ed. U8 · Monza',
		picture: null,
		open: true,
		occupancy: 25
	}
];

/* -------------------------------------------------------------------------- */
/* Mensa (Fresh & Natural / Compass)                                          */
/* -------------------------------------------------------------------------- */

export interface PreviewMensaDish {
	id: number;
	name: string;
	courseId: number;
	kcal: string;
	kcalColor: string;
	tags: readonly string[];
	allergens: CompassAllergen[];
	inCart?: boolean;
	starred?: boolean;
}

export interface PreviewMensaCourse {
	id: number;
	name: string;
	dishes: readonly PreviewMensaDish[];
}

function allergen(id: number, name: string): CompassAllergen {
	return {
		id,
		name,
		shortName: null,
		required: null,
		image: null,
		type: null,
		group: null
	};
}

export const PREVIEW_MENSA_COURSES: readonly PreviewMensaCourse[] = [
	{
		id: 1,
		name: 'Primi piatti',
		dishes: [
			{
				id: 1001,
				name: 'Trofie al pesto genovese',
				courseId: 1,
				kcal: '420 kcal',
				kcalColor: '#2e9e5b',
				tags: ['Vegetariano'],
				allergens: [allergen(37, 'Frumento'), allergen(7, 'Latte')],
				inCart: true,
				starred: true
			},
			{
				id: 1002,
				name: 'Risotto allo zafferano',
				courseId: 1,
				kcal: '380 kcal',
				kcalColor: '#2e9e5b',
				tags: ['Senza glutine'],
				allergens: [allergen(7, 'Latte')],
				starred: false
			},
			{
				id: 1003,
				name: 'Pasta al pomodoro e basilico',
				courseId: 1,
				kcal: '360 kcal',
				kcalColor: '#2e9e5b',
				tags: ['Vegano'],
				allergens: [allergen(37, 'Frumento')]
			}
		]
	},
	{
		id: 2,
		name: 'Secondi piatti',
		dishes: [
			{
				id: 1004,
				name: 'Petto di pollo alle erbe',
				courseId: 2,
				kcal: '290 kcal',
				kcalColor: '#2e9e5b',
				tags: ['Alto contenuto proteico'],
				allergens: [],
				inCart: true,
				starred: true
			},
			{
				id: 1005,
				name: 'Filetto di salmone al forno',
				courseId: 2,
				kcal: '340 kcal',
				kcalColor: '#d98a1f',
				tags: ['Senza glutine'],
				allergens: [allergen(4, 'Pesce')]
			}
		]
	},
	{
		id: 4,
		name: 'Contorni',
		dishes: [
			{
				id: 1006,
				name: 'Patate arrosto al rosmarino',
				courseId: 4,
				kcal: '210 kcal',
				kcalColor: '#2e9e5b',
				tags: ['Vegano'],
				allergens: []
			},
			{
				id: 1007,
				name: 'Verdure grigliate di stagione',
				courseId: 4,
				kcal: '115 kcal',
				kcalColor: '#2e9e5b',
				tags: ['Vegano'],
				allergens: []
			}
		]
	}
];
