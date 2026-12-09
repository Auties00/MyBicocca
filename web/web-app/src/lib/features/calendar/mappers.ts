import {
	AffluencesReservationState,
	type AffluencesMyReservation
} from '@mybicocca/data-api/affluences';
import type { Esse3ExamSessionEnrollment } from '@mybicocca/data-api/esse3';
import { esse3Date, esse3DateTime } from '#lib/data/esse3/dates.ts';
import type { Reservation } from '#lib/features/appointments/reservation.ts';
import { systemEventIds } from '#lib/features/calendars/model.ts';
import type { PublicExam } from '#lib/features/calendars/publicExams.ts';
import type { CourseDeadline } from '#lib/features/elearning/deadlines.ts';
import { romeWallClock } from '#lib/format/rome.ts';
import type { Partition, PlanCourse } from '#lib/features/courseSelection/model.ts';
import { isWholeCourse } from '#lib/features/courseSelection/partitions.ts';
import type { TimetableCell } from '#lib/features/courseSelection/timetable.ts';
import { shortLabelFor } from './labels.ts';
import type {
	AppointmentEvent,
	DeadlineEvent,
	EventLocation,
	ExamEvent,
	ExamListing,
	LessonEvent,
	LibraryEvent
} from './model.ts';

function location(
	room: string | null,
	building: string | null,
	mapsUrl: string | null = null
): EventLocation | null {
	const clean = (value: string | null) => (value?.trim() ? value.trim() : null);
	if (!clean(room) && !clean(building) && !clean(mapsUrl)) return null;
	return { room: clean(room), building: clean(building), mapsUrl: clean(mapsUrl) };
}

/**
 * A lesson of a selected course from an EasyStaff timetable cell matched to it. The lesson is
 * named after the course as the student's plan names it, whichever variant or host EasyStaff
 * lists it under, and carries its partition when that tells something: a stream or a group, not
 * `N0` or `TU`.
 */
export function lessonFromCell(
	cell: TimetableCell,
	course: Pick<PlanCourse, 'code' | 'name'>,
	partition: Pick<Partition, 'code' | 'description' | 'factor'> | null
): LessonEvent {
	return {
		id: `lesson_${cell.id}`,
		source: 'lesson',
		date: cell.date,
		start: cell.start,
		end: cell.end,
		title: course.name,
		shortLabel: shortLabelFor(course.name),
		location: location(cell.roomCode, cell.buildingCode, cell.mapsUrl),
		cancelled: cell.cancelled,
		activityCode: course.code,
		subjectCode: cell.subjectCode,
		partition:
			partition === null || isWholeCourse(partition.code)
				? null
				: {
						code: partition.code,
						description: partition.description,
						factor: partition.factor
					},
		teachers: cell.teachers
	};
}

/** Esse3 has no exam duration: a nominal two hours, clamped to 23:59. */
const NOMINAL_EXAM_MINUTES = 120;
const LAST_MINUTE = 23 * 60 + 59;

/** Italian, as Esse3 itself words it: the partial-call marker, then the mode. */
function examTypeLabel(booking: Esse3ExamSessionEnrollment): string | null {
	const modes: Record<string, string> = {
		S: 'Scritto',
		O: 'Orale',
		SOC: 'Scritto e orale',
		SOS: 'Scritto e orale'
	};
	const mode =
		booking.examTypeDescription?.trim() ||
		(booking.graduationTypeCode ? modes[booking.graduationTypeCode] : undefined);
	const parts = [booking.callTypeCode === 'PP' ? 'Prova parziale' : null, mode ?? null];
	return parts.filter(Boolean).join(' · ') || null;
}

/**
 * A booked exam; null without a date and time or a title. Its activity code (`adStuCod`) links
 * the exam to its e-learning course.
 */
export function examFromBooking(booking: Esse3ExamSessionEnrollment): ExamEvent | null {
	const when = esse3DateTime(booking.shiftDateTime);
	const title =
		booking.studentActivityDescription?.trim() || booking.examCallDescription?.trim() || '';
	const { courseOfStudyId, activityId, callId } = booking;
	if (!when || !title || courseOfStudyId === null || activityId === null || callId === null) {
		return null;
	}
	const start = when.hour * 60 + when.minute;
	return {
		id: systemEventIds.exam({ courseOfStudyId, activityId, callId }),
		source: 'exam',
		date: when.date.toString(),
		start,
		end: Math.min(start + NOMINAL_EXAM_MINUTES, LAST_MINUTE),
		title,
		shortLabel: shortLabelFor(title),
		location: location(booking.classroomDescription, booking.buildingDescription),
		cancelled: false,
		activityCode: booking.studentActivityCode?.trim() || null,
		examTypeLabel: examTypeLabel(booking),
		bookingPosition: booking.applicationPosition,
		bookedAt: esse3Date(booking.insertionDate)?.toString() ?? null,
		cancellableUntil: esse3Date(booking.enrollmentEndDate)?.toString() ?? null
	};
}

/** Moodle names action events "<activity> è in scadenza" or "<activity> is due". */
const DUE_SUFFIXES = [' è in scadenza', ' is due'];

/**
 * An assignment's due date, as a point in time in Rome; null for quizzes, which the calendar
 * leaves to the course pages.
 */
export function deadlineFromCourseDeadline(deadline: CourseDeadline): DeadlineEvent | null {
	if (deadline.kind !== 'assign') return null;
	const clock = romeWallClock(deadline.dueAt);
	const trimmed = deadline.title.trim();
	const title =
		DUE_SUFFIXES.reduce(
			(text, suffix) => (text.endsWith(suffix) ? text.slice(0, -suffix.length) : text),
			trimmed
		) || deadline.title;
	return {
		id: `deadline_${deadline.eventId}`,
		source: 'deadline',
		date: clock.date,
		start: clock.minutes,
		end: clock.minutes,
		title,
		shortLabel: shortLabelFor(title),
		location: null,
		cancelled: false,
		activityCode: null,
		courseId: deadline.courseId,
		assignmentId: deadline.instanceId
	};
}

/** A library seat from Affluences, whose times are UTC; null when cancelled or undated. */
export function libraryFromReservation(reservation: AffluencesMyReservation): LibraryEvent | null {
	if (reservation.state === AffluencesReservationState.Cancelled || !reservation.startDateTime)
		return null;
	const startMs = Date.parse(reservation.startDateTime);
	const endMs = reservation.endDateTime ? Date.parse(reservation.endDateTime) : startMs;
	if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
	const start = romeWallClock(startMs);
	const end = romeWallClock(endMs);
	const title = reservation.siteName?.trim() || reservation.resourceName?.trim() || '';
	return {
		id: systemEventIds.library(reservation.reservationId),
		source: 'library',
		date: start.date,
		start: start.minutes,
		end: end.date === start.date ? Math.max(start.minutes, end.minutes) : 24 * 60,
		title,
		shortLabel: shortLabelFor(title),
		location: location(reservation.resourceName, reservation.siteSecondaryName),
		cancelled: false,
		activityCode: null,
		seatName: reservation.resourceName
	};
}

/** An information-desk appointment as the appointments feature keeps it on this browser. */
export function appointmentFromStore(appointment: Reservation): AppointmentEvent {
	const start = romeWallClock(appointment.start);
	const end = romeWallClock(appointment.end);
	return {
		id: systemEventIds.appointment(appointment.code),
		source: 'appointment',
		date: start.date,
		start: start.minutes,
		end: end.date === start.date ? Math.max(start.minutes, end.minutes) : 24 * 60,
		title: appointment.serviceName,
		shortLabel: shortLabelFor(appointment.serviceName),
		location: location(appointment.areaAddress, appointment.areaName),
		cancelled: false,
		activityCode: null,
		serviceGroup: appointment.serviceGroup
	};
}

/** The minutes of an `HH:mm` time; 0 for none. */
function minutesOf(time: string | null): number {
	const match = time === null ? null : /^(\d{1,2}):(\d{2})$/.exec(time);
	return match ? Number(match[1]) * 60 + Number(match[2]) : 0;
}

/**
 * A date of the public exam page, which fills its day: Esse3 tells when it starts, not how
 * long it lasts, and the student hasn't booked it. Named after the course, which a folder's own
 * name for it wins over.
 */
export function examFromListing(exam: PublicExam, courseName?: string): ExamEvent {
	const title = courseName?.trim() || exam.name;
	const start = minutesOf(exam.time);
	return {
		id: systemEventIds.examDate(exam),
		source: 'exam',
		date: exam.date,
		start,
		end: start,
		title,
		shortLabel: shortLabelFor(title),
		location: null,
		cancelled: false,
		activityCode: exam.code,
		examTypeLabel: exam.type,
		bookingPosition: null,
		bookedAt: null,
		cancellableUntil: null,
		allDay: true,
		listing: {
			time: exam.time,
			enrolFrom: exam.enrolFrom,
			enrolTo: exam.enrolTo,
			teachers: exam.teachers,
			cdsId: exam.cdsId,
			adId: exam.adId,
			appId: exam.appId
		}
	};
}

/** The id a booking of the same sitting as an exam date carries, for the booking to win. */
export function bookingIdOf(listing: Pick<ExamListing, 'cdsId' | 'adId' | 'appId'>): string {
	return systemEventIds.exam({
		courseOfStudyId: listing.cdsId,
		activityId: listing.adId,
		callId: listing.appId
	});
}
