import type { AffluencesMyReservation } from '@mybicocca/data-api/affluences';
import type { Esse3ExamSessionEnrollment } from '@mybicocca/data-api/esse3';
import type { TimetableCell } from '#lib/features/courseSelection/timetable.ts';
import type { CourseDeadline } from '#lib/features/elearning/deadlines.ts';
import { describe, expect, it } from 'vitest';
import { busyLevel } from './busy.ts';
import {
	deadlineFromCourseDeadline,
	examFromBooking,
	lessonFromCell,
	libraryFromReservation
} from './mappers.ts';
import type { CalendarEvent } from './model.ts';

const cell = (overrides: Partial<TimetableCell> = {}): TimetableCell => ({
	id: '991',
	subjectCode: 'EC509287',
	generalCode: 'E3101Q107',
	date: '2026-06-18',
	start: 570,
	end: 690,
	roomCode: 'U24-C2',
	buildingCode: 'U24',
	mapsUrl: null,
	cancelled: false,
	teachers: ['Paolo Ferri'],
	...overrides
});

const course = { code: 'E3101Q107', name: 'BASI DI DATI' };

describe('lessonFromCell', () => {
	it("names the lesson after the plan's course, with the cell's codes as location", () => {
		expect(lessonFromCell(cell(), course, null)).toEqual({
			id: 'lesson_991',
			source: 'lesson',
			date: '2026-06-18',
			start: 570,
			end: 690,
			title: 'BASI DI DATI',
			shortLabel: 'BD',
			location: { building: 'U24', room: 'U24-C2', mapsUrl: null },
			cancelled: false,
			activityCode: 'E3101Q107',
			subjectCode: 'EC509287',
			partition: null,
			teachers: ['Paolo Ferri']
		});
	});

	it('carries the partition of a split course, and none for N0 or TU', () => {
		const partition = (code: string, description: string) => ({ code, description, factor: 'CLA' });
		expect(
			lessonFromCell(cell(), course, partition('T1GEA', 'T1GEA ESER TURNO 1 GRUPPO A')).partition
		).toEqual({ code: 'T1GEA', description: 'T1GEA ESER TURNO 1 GRUPPO A', factor: 'CLA' });
		expect(
			lessonFromCell(cell(), course, partition('TU', 'TU FRONTALE TURNO UNICO')).partition
		).toBeNull();
		expect(
			lessonFromCell(cell(), course, partition('N0', 'Nessun partizionamento')).partition
		).toBeNull();
	});

	it('keeps a cancelled lesson, flagged', () => {
		expect(lessonFromCell(cell({ cancelled: true }), course, null).cancelled).toBe(true);
	});
});

const booking = (overrides: Partial<Esse3ExamSessionEnrollment> = {}) =>
	({
		courseOfStudyId: 10001,
		activityId: 25102,
		callId: 3,
		shiftDateTime: '26/06/2026 09:00:00',
		studentActivityCode: 'E3101Q107',
		studentActivityDescription: 'BASI DI DATI',
		examCallDescription: 'Appello estivo',
		classroomDescription: 'Aula U6-08',
		buildingDescription: 'U6',
		examTypeDescription: null,
		graduationTypeCode: 'S',
		callTypeCode: 'PP',
		applicationPosition: 12,
		insertionDate: '02/06/2026',
		enrollmentEndDate: '22/06/2026 23:59:59',
		...overrides
	}) as Esse3ExamSessionEnrollment;

describe('examFromBooking', () => {
	it('maps a booked exam as a nominal two-hour block', () => {
		expect(examFromBooking(booking())).toMatchObject({
			id: 'exam_10001_25102_3',
			date: '2026-06-26',
			start: 540,
			end: 660,
			examTypeLabel: 'Prova parziale · Scritto',
			activityCode: 'E3101Q107',
			bookingPosition: 12,
			bookedAt: '2026-06-02',
			cancellableUntil: '2026-06-22'
		});
	});

	it('clamps a late exam to 23:59 and prefers Esse3’s own mode', () => {
		const late = examFromBooking(
			booking({
				shiftDateTime: '26/06/2026 22:30',
				callTypeCode: null,
				examTypeDescription: 'Orale',
				studentActivityCode: null
			})
		);
		expect(late).toMatchObject({ end: 23 * 60 + 59, examTypeLabel: 'Orale', activityCode: null });
	});

	it('needs a date and a title', () => {
		expect(examFromBooking(booking({ shiftDateTime: null }))).toBeNull();
		expect(
			examFromBooking(booking({ studentActivityDescription: ' ', examCallDescription: null }))
		).toBeNull();
	});
});

const deadline = (overrides: Partial<CourseDeadline> = {}): CourseDeadline => ({
	eventId: 77,
	courseId: 5105,
	kind: 'assign',
	instanceId: 51050,
	cmId: 510580,
	title: 'Progetto: interprete',
	dueAt: Date.UTC(2026, 10, 11, 22, 59),
	...overrides
});

describe('deadlineFromCourseDeadline', () => {
	it('maps an assignment due at 23:59 in Rome as a point in time', () => {
		expect(deadlineFromCourseDeadline(deadline())).toMatchObject({
			id: 'deadline_77',
			title: 'Progetto: interprete',
			date: '2026-11-11',
			start: 23 * 60 + 59,
			end: 23 * 60 + 59,
			courseId: 5105,
			assignmentId: 51050
		});
	});

	it('strips the due suffix Moodle adds to bare event names, and leaves quizzes out', () => {
		expect(deadlineFromCourseDeadline(deadline({ title: 'Report is due' }))?.title).toBe('Report');
		expect(deadlineFromCourseDeadline(deadline({ title: 'Relazione è in scadenza' }))?.title).toBe(
			'Relazione'
		);
		expect(deadlineFromCourseDeadline(deadline({ kind: 'quiz' }))).toBeNull();
	});
});

describe('libraryFromReservation', () => {
	const reservation = {
		reservationId: 8,
		resourceName: 'Posto 42',
		siteName: 'Biblioteca di Ateneo',
		siteSecondaryName: 'Sede Centrale',
		startDateTime: '2026-06-18T14:00:00Z',
		endDateTime: '2026-06-18T16:30:00Z',
		state: 'UPCOMING'
	} as AffluencesMyReservation;

	it('shows UTC times in Rome and drops cancelled seats', () => {
		expect(libraryFromReservation(reservation)).toMatchObject({
			start: 16 * 60,
			end: 18 * 60 + 30,
			title: 'Biblioteca di Ateneo',
			location: { building: 'Sede Centrale', room: 'Posto 42' },
			seatName: 'Posto 42'
		});
		expect(libraryFromReservation({ ...reservation, state: 'CANCELLED' })).toBeNull();
	});
});

describe('busyLevel', () => {
	const event = (start: number, end: number) => ({ start, end }) as CalendarEvent;

	it('buckets the scheduled hours of a day', () => {
		expect(busyLevel([])).toBe(0);
		expect(busyLevel([event(1439, 1439)])).toBe(1);
		expect(busyLevel([event(540, 660), event(600, 720)])).toBe(2);
		expect(busyLevel([event(480, 840)])).toBe(3);
		expect(busyLevel([event(480, 900)])).toBe(4);
	});
});
