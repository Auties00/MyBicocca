import type { SystemSource } from '#lib/features/calendar/model.ts';
import type { IsoDate } from '#lib/format/days.ts';
import type { ColorKey } from './colors.ts';

export type { SystemSource };

/*
 * The user's calendars, folders and events. Names and id strings match Android's, and match the
 * .mybicocca.json bundle, so a backup made on one platform restores on the other. Timestamps are
 * ISO instants (`2026-10-19T17:45:12.345Z`); days are `yyyy-MM-dd`; times are `HH:mm`, Rome wall
 * time.
 */

/** `system:<source>` for a built-in feed, a lowercase UUID for the user's own. */
export type CalendarId = string;

export interface SystemCalendar {
	id: CalendarId;
	source: SystemSource;
	sortOrder: number;
	/** `courseHash` colours each lesson by its course; the others name a fixed swatch. */
	defaultColor: 'courseHash' | Exclude<SystemSource, 'lesson'>;
	recolorable: boolean;
}

export const systemCalendars: readonly SystemCalendar[] = [
	{
		id: 'system:lesson',
		source: 'lesson',
		sortOrder: 0,
		defaultColor: 'courseHash',
		recolorable: true
	},
	{ id: 'system:exam', source: 'exam', sortOrder: 1, defaultColor: 'exam', recolorable: false },
	{
		id: 'system:deadline',
		source: 'deadline',
		sortOrder: 2,
		defaultColor: 'deadline',
		recolorable: true
	},
	{
		id: 'system:appointment',
		source: 'appointment',
		sortOrder: 3,
		defaultColor: 'appointment',
		recolorable: true
	},
	{
		id: 'system:library',
		source: 'library',
		sortOrder: 4,
		defaultColor: 'library',
		recolorable: true
	}
];

export function systemCalendarId(source: SystemSource): CalendarId {
	return `system:${source}`;
}

/**
 * Whether `id` is a system calendar's, one this app knows or one a newer app may add. Such ids
 * never belong to the user's calendars.
 */
export function isSystemCalendarId(id: CalendarId): boolean {
	return id.startsWith('system:');
}

/** The feed a system calendar shows; null for the user's calendars. */
export function systemSourceOf(id: CalendarId): SystemSource | null {
	return systemCalendars.find((calendar) => calendar.id === id)?.source ?? null;
}

/**
 * Open: a file from a newer app may carry a kind this one doesn't know, which then reads as
 * read-only. SUBSCRIBED, SHARED and STUDY_GROUP are reserved for the server.
 */
export type CalendarKind =
	'LOCAL' | 'IMPORTED' | 'SUBSCRIBED' | 'SHARED' | 'STUDY_GROUP' | (string & {});

/** Where an imported calendar came from. */
export interface CalendarOrigin {
	fileName: string | null;
	/** The name the file gave the calendar. */
	icsName: string | null;
	prodId: string | null;
	/** The id of the calendar this one is a copy of, for a shared bundle imported as a copy. */
	copiedFrom: string | null;
	importedAt: string | null;
}

/** A calendar's content: what a share would hand to someone else. */
export interface UserCalendar {
	id: CalendarId;
	kind: CalendarKind;
	name: string;
	description: string | null;
	/** Null for the user's own; a server stamps it later. */
	ownerId: string | null;
	origin: CalendarOrigin | null;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

/**
 * Whether the user can rename, recolour the content of, or delete `calendar`. Derived from the
 * kind alone for now; a server role joins it once calendars are shared.
 */
export function isEditable(calendar: Pick<UserCalendar, 'kind'>): boolean {
	return calendar.kind === 'LOCAL' || calendar.kind === 'IMPORTED';
}

/** Whether the user can add events to `calendar` and import into it. */
export function canAddEvents(calendar: Pick<UserCalendar, 'kind'>): boolean {
	return isEditable(calendar);
}

/** How one viewer sees a calendar, system calendars included. A missing row means the defaults. */
export interface CalendarSettings {
	calendarId: CalendarId;
	colorKey: ColorKey | null;
	visible: boolean;
	folderId: string | null;
	sortOrder: number;
	updatedAt: string;
}

export function defaultSettings(calendarId: CalendarId, updatedAt: string): CalendarSettings {
	return { calendarId, colorKey: null, visible: true, folderId: null, sortOrder: 0, updatedAt };
}

/** A private, flat folder of calendars ("Cartelle"). */
export interface CalendarFolder {
	id: string;
	name: string;
	sortOrder: number;
	collapsed: boolean;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

/** What files bring is read through {@link eventStatus}, so stored values are one of the three. */
export type EventStatus = 'CONFIRMED' | 'CANCELLED' | 'TENTATIVE' | (string & {});

const statuses: readonly string[] = ['CONFIRMED', 'CANCELLED', 'TENTATIVE'];

/** `value` in any case as one of the three statuses an iCalendar event may have; CONFIRMED else. */
export function eventStatus(value: string | null | undefined): EventStatus {
	const status = value?.trim().toUpperCase() ?? '';
	return statuses.includes(status) ? status : 'CONFIRMED';
}

/** A course an event is about. The name is a snapshot, since activity codes are per career. */
export interface CourseLink {
	activityCode: string;
	name: string;
}

/**
 * A series of the user's events: a one-off, a recurring master, or an override that replaces one
 * occurrence of a master (`seriesId` and `recurrenceDate` set). Android stores "" for a master's
 * recurrenceDate so that its unique index works; here a master has null.
 */
export interface UserEventSeries {
	id: string;
	calendarId: CalendarId;
	/** iCalendar's UID: `<id>@mybicocca` for events made here, the original for imported ones. */
	uid: string;
	title: string;
	notes: string | null;
	location: string | null;
	url: string | null;
	course: CourseLink | null;
	startDate: IsoDate;
	/** Inclusive. */
	endDate: IsoDate;
	allDay: boolean;
	/** Null for all-day events; equal to `startTime` on a single day for a point in time. */
	startTime: string | null;
	endTime: string | null;
	/** Always Europe/Rome for now. */
	timeZone: string;
	/** See recurrence.ts for the supported subset. */
	rrule: string | null;
	exDates: IsoDate[];
	seriesId: string | null;
	recurrenceDate: IsoDate | null;
	status: EventStatus;
	sequence: number;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

export const ROME_ZONE = 'Europe/Rome';

const SYSTEM_EVENT_UID = /^(lesson|exam|deadline|appointment|library)_.+@mybicocca$/;

/** The UID of a built-in event in every .ics the app writes: its calendar event id, suffixed. */
export function systemEventUid(eventId: string): string {
	return `${eventId}@mybicocca`;
}

/** Whether `uid` is a built-in event's, which an import skips: the calendar already shows it. */
export function isSystemEventUid(uid: string): boolean {
	return SYSTEM_EVENT_UID.test(uid);
}

/** The calendar event ids of the built-in feeds, which their UIDs carry too. */
export const systemEventIds = {
	exam: (key: { courseOfStudyId: number; activityId: number; callId: number }) =>
		`exam_${key.courseOfStudyId}_${key.activityId}_${key.callId}`,
	appointment: (code: string) => `appointment_${code}`,
	library: (reservationId: number | string) => `library_${reservationId}`
};

export function newId(): string {
	return crypto.randomUUID();
}

/**
 * When a record changes: now, or just after its last change when the clock is behind, so a
 * record's updatedAt only ever grows and last-writer-wins merges stay ordered.
 */
export function nextUpdatedAt(previous: string | null | undefined, now: number): string {
	const last = previous ? Date.parse(previous) : Number.NaN;
	return new Date(Number.isNaN(last) ? now : Math.max(now, last + 1)).toISOString();
}

/** Whether `a` was changed after `b`, by updatedAt and then by id so every device agrees. */
export function isNewer(
	a: { updatedAt: string; id?: string },
	b: { updatedAt: string; id?: string }
): boolean {
	const left = Date.parse(a.updatedAt);
	const right = Date.parse(b.updatedAt);
	if (left !== right) return left > right;
	return (a.id ?? '') > (b.id ?? '');
}
