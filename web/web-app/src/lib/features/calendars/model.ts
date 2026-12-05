import type { SystemSource } from '#lib/features/calendar/model.ts';
import type { ColorKey } from './colors.ts';
import type { SharedFolder } from './link.ts';

/*
 * The calendar's folders. A folder is a definition; its events always come from live data:
 *
 *   Account (one per account)
 *   ├── a folder per career: Lezioni, Esami, Scadenze
 *   ├── Appuntamenti, Biblioteca
 *   └── Altre scadenze (Moodle deadlines of no career; listed only when there are some)
 *   a folder of another programme: its lessons and exam dates
 *   a folder a friend shared: its lessons, and exam dates when the link has them
 *
 * Only the folders the user made are stored, with how the user sees every folder and feed.
 * Timestamps are ISO instants.
 */

export type { SystemSource };

/** The account's folder, which holds the careers' and the account's own feeds. */
export const ACCOUNT_FOLDER = 'account';

export function careerFolderId(careerId: number): string {
	return `career:${careerId}`;
}

export function userFolderId(id: string): string {
	return `folder:${id}`;
}

/** One feed of a folder: `career:700001/lesson`, `account/library`, `folder:<uuid>/exam`. */
export function entryId(folderId: string, source: SystemSource): string {
	return `${folderId}/${source}`;
}

/** A folder made by the user: another programme's, or one a friend shared. */
export type UserFolderKind = 'programme' | 'imported';

/** A folder the user made, defined as a share link defines it. */
export interface UserFolder extends SharedFolder {
	/** A lowercase UUID. */
	id: string;
	kind: UserFolderKind;
	/** The programme's name, as the public offer gave it when the folder was made. */
	programName: string | null;
	sortOrder: number;
	createdAt: string;
	updatedAt: string;
	deletedAt: string | null;
}

/**
 * How the user sees a folder or a feed, by its id. A field left out keeps its default: shown, the
 * source's colour, unfolded; a closed career's folder starts hidden and folded.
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
	return crypto.randomUUID();
}

/**
 * When a record changes: now, or just after its last change when the clock is behind, so a
 * record's updatedAt only ever grows and the newer of two copies always wins.
 */
export function nextUpdatedAt(previous: string | null | undefined, now: number): string {
	const last = previous ? Date.parse(previous) : Number.NaN;
	return new Date(Number.isNaN(last) ? now : Math.max(now, last + 1)).toISOString();
}
