import {
	AffluencesReservationState,
	type AffluencesMyReservation
} from '@mybicocca/data-api/affluences';
import type { Esse3ExamSessionEnrollment } from '@mybicocca/data-api/esse3';
import { esse3Date, esse3DateTime } from '#lib/data/esse3/dates.ts';
import type { Reservation } from '#lib/features/appointments/reservation.ts';
import type { CalendarCatalog } from '#lib/features/calendars/catalog.ts';
import { systemEventIds, type UserEventSeries } from '#lib/features/calendars/model.ts';
import { userOccurrences, type UserOccurrence } from '#lib/features/calendars/occurrences.ts';
import type { IsoDate } from '#lib/format/days.ts';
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
	LessonEvent,
	LibraryEvent,
	UserEvent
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

/** A day of an occurrence of the user's own series, in the calendar named `calendarName`. */
export function userEventFromOccurrence(
	occurrence: UserOccurrence,
	calendarName: string
): UserEvent {
	return {
		id: occurrence.id,
		source: 'user',
		date: occurrence.date,
		start: occurrence.start,
		end: occurrence.end,
		title: occurrence.title,
		shortLabel: shortLabelFor(occurrence.title),
		location: location(null, occurrence.location),
		cancelled: occurrence.cancelled,
		activityCode: occurrence.course?.activityCode ?? null,
		calendarId: occurrence.calendarId,
		calendarName,
		seriesId: occurrence.seriesId,
		occurrenceId: occurrence.occurrenceId,
		allDay: occurrence.allDay,
		recurring: occurrence.recurring,
		continuesBefore: occurrence.continuesBefore,
		continuesAfter: occurrence.continuesAfter,
		firstDate: occurrence.firstDate,
		lastDate: occurrence.lastDate,
		startTime: occurrence.startTime,
		endTime: occurrence.endTime,
		notes: occurrence.notes,
		url: occurrence.url,
		courseName: occurrence.course?.name ?? null
	};
}

/**
 * The user's events on the days `first`..`last`, every calendar of `catalog` included, hidden
 * ones too; a series whose calendar isn't in the catalog is left out.
 */
export function userEvents(
	series: readonly UserEventSeries[],
	catalog: CalendarCatalog,
	first: IsoDate,
	last: IsoDate
): UserEvent[] {
	return userOccurrences(series, first, last).flatMap((occurrence) => {
		const calendar = catalog.byId.get(occurrence.calendarId)?.calendar;
		return calendar ? [userEventFromOccurrence(occurrence, calendar.name)] : [];
	});
}
