import { v4 as randomUUID } from 'uuid';
import type { SystemSource } from '#lib/features/calendar/model.ts';
import type { ColorKey } from './colors.ts';
import type { SharedCalendar } from './link.ts';

/*
 * The calendar's groups. An external calendar is a definition; its events always come from live
 * data:
 *
 *   Account (one per account)
 *   ├── a group per career: Lezioni, Esami, Scadenze
 *   ├── Appuntamenti, Biblioteca
 *   └── Altre scadenze (Moodle deadlines of no career; listed only when there are some)
 *   a followed programme: its lessons and exam dates
 *   a shared calendar from a friend: its lessons, and exam dates when the link has them
 *
 * Only the external calendars are stored, with how the user sees every group and feed.
 * Timestamps are ISO instants.
 */

export type { SystemSource };

/** The account's group, which holds the careers' and the account's own feeds. */
export const ACCOUNT_CALENDAR = 'account';

export function careerCalendarId(careerId: number): string {
	return `career:${careerId}`;
}

/** Storage id for an external calendar; keeps the persisted `folder:` prefix for compatibility. */
export function externalCalendarId(id: string): string {
	return `folder:${id}`;
}

/** One feed of a group: `career:700001/lesson`, `account/library`, `folder:<uuid>/exam`. */
export function entryId(groupId: string, source: SystemSource): string {
	return `${groupId}/${source}`;
}

/** An external calendar added by the user: another programme's, or one a friend shared. */
export type ExternalCalendarKind = 'programme' | 'imported';

/** An external calendar the user follows or imported, defined as a share link defines it. */
export interface ExternalCalendar extends SharedCalendar {
	/** A lowercase UUID. */
	id: string;
	kind: ExternalCalendarKind;
	/** The programme's name, as the public offer gave it when the calendar was added. */
	programName: string | null;
	sortOrder: number;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

/**
 * How the user sees a group or a feed, by its id. A field left out keeps its default: shown, the
 * source's colour, unfolded; a closed career starts hidden and folded.
 */
export interface ViewSettings {
	id: string;
	visible?: boolean;
	colorKey?: ColorKey | null;
	collapsed?: boolean;
	updatedAt: string;
}

/** The UID of a built-in event in every .ics the app writes: its calendar event id, suffixed. */
export function systemEventUid(eventId: string): string {
	return `${eventId}@mybicocca`;
}

/** The calendar event ids of the built-in feeds, which their UIDs carry too. */
export const systemEventIds = {
	exam: (key: { courseOfStudyId: number; activityId: number; callId: number }) =>
		`exam_${key.courseOfStudyId}_${key.activityId}_${key.callId}`,
	/** A date from the public exam page, not a booking. */
	examDate: (key: { cdsId: number; adId: number; appId: number; appLogId: number }) =>
		`pubexam_${key.cdsId}_${key.adId}_${key.appId}_${key.appLogId}`,
	appointment: (code: string) => `appointment_${code}`,
	library: (reservationId: number | string) => `library_${reservationId}`
};

export const ROME_ZONE = 'Europe/Rome';

export function newId(): string {
	return randomUUID();
}

/**
 * When a record changes: now, or just after its last change when the clock is behind, so a
 * record's updatedAt only ever grows and the newer of two copies always wins.
 */
export function nextUpdatedAt(previous: string | null | undefined, now: number): string {
	const last = previous ? Date.parse(previous) : Number.NaN;
	return new Date(Number.isNaN(last) ? now : Math.max(now, last + 1)).toISOString();
}
