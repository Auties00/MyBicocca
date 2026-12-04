import type { IsoDate } from '#lib/format/days.ts';
import type { CalendarBundle } from './bundle.ts';
import { nextFreeColorKey, type ColorKey } from './colors.ts';
import {
	isNewer,
	newId as randomId,
	nextUpdatedAt,
	ROME_ZONE,
	systemSourceOf,
	type CalendarFolder,
	type CalendarId,
	type CalendarSettings,
	type UserCalendar,
	type UserEventSeries
} from './model.ts';
import type { ImportedEvent, ParsedCalendar } from './parse.ts';
import { lastDateOf } from './recurrence.ts';

/*
 * What an import would write, worked out before anything is written so the preview can show it.
 * The store applies a plan as it is; applying the same file twice changes nothing the second time.
 */

/** A university event already in the calendar, as the content check compares it. */
export interface SystemEventKey {
	id: string;
	title: string;
	date: IsoDate;
	startTime: string;
	endTime: string;
}

export interface ContentDuplicate {
	uid: string;
	/** The id of the university event it repeats. */
	matches: string;
}

/** Trimmed, lower case, runs of blanks as one space. */
export function normalizeTitle(title: string): string {
	return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * The timed one-off events of a file that repeat a university event: same day, start, end and
 * title. That is what re-importing the university's own EasyStaff or Esse3 export looks like,
 * whose UIDs are not the app's.
 */
export function findContentDuplicates(
	events: readonly ImportedEvent[],
	systemEvents: readonly SystemEventKey[]
): ContentDuplicate[] {
	const byKey = new Map<string, SystemEventKey>();
	for (const event of systemEvents) {
		const key = [event.date, event.startTime, event.endTime, normalizeTitle(event.title)].join('|');
		if (!byKey.has(key)) byKey.set(key, event);
	}
	return events.flatMap((event) => {
		if (event.allDay || event.rrule !== null || event.startDate !== event.endDate) return [];
		const key = [event.startDate, event.startTime, event.endTime, normalizeTitle(event.title)].join(
			'|'
		);
		const match = byKey.get(key);
		return match ? [{ uid: event.uid, matches: match.id }] : [];
	});
}

export interface IcsImportInput {
	parsed: ParsedCalendar;
	/** The calendar to import into. */
	calendarId: CalendarId;
	/** That calendar's rows, deleted ones included. */
	existing: readonly UserEventSeries[];
	/** The university events loaded for the file's dates, for the content check. */
	systemEvents?: readonly SystemEventKey[];
	/** Imports the events that repeat a university event too. */
	keepDuplicates?: boolean;
	now: number;
	newId?: () => string;
}

export interface IcsImportPlan {
	/** The rows to write: new ones, and existing ones with their new content. */
	writes: UserEventSeries[];
	inserted: number;
	updated: number;
	/** Deleted rows the file brings back, being newer than the deletion. */
	revived: number;
	unchanged: number;
	/** Rows changed here since the file's copy, which the import leaves alone. */
	older: number;
	duplicates: ContentDuplicate[];
	summary: {
		events: number;
		recurring: number;
		allDay: number;
		firstDate: IsoDate | null;
		/** Null when the file has no events or a rule that never ends. */
		lastDate: IsoDate | null;
	};
}

const key = (uid: string, recurrenceDate: IsoDate | null) => `${uid}\n${recurrenceDate ?? ''}`;

function sameContent(row: UserEventSeries, event: ImportedEvent): boolean {
	return (
		row.title === event.title &&
		row.notes === event.notes &&
		row.location === event.location &&
		row.url === event.url &&
		row.startDate === event.startDate &&
		row.endDate === event.endDate &&
		row.allDay === event.allDay &&
		row.startTime === event.startTime &&
		row.endTime === event.endTime &&
		row.rrule === event.rrule &&
		row.status === event.status &&
		row.exDates.join() === event.exDates.join()
	);
}

/** Whether the file's copy is newer: a higher SEQUENCE, then a later LAST-MODIFIED. */
function isNewerCopy(event: ImportedEvent, row: UserEventSeries): boolean {
	if (event.sequence !== row.sequence) return event.sequence > row.sequence;
	return event.lastModified !== null && Date.parse(event.lastModified) > Date.parse(row.updatedAt);
}

function content(event: ImportedEvent) {
	return {
		title: event.title,
		notes: event.notes,
		location: event.location,
		url: event.url,
		startDate: event.startDate,
		endDate: event.endDate,
		allDay: event.allDay,
		startTime: event.startTime,
		endTime: event.endTime,
		rrule: event.rrule,
		exDates: [...event.exDates],
		status: event.status,
		sequence: event.sequence
	};
}

/**
 * Plans importing a parsed .ics into `calendarId`. Events match the calendar's rows by UID and
 * replaced day: a newer copy updates its row, an identical one is skipped, and a deleted row comes
 * back only when the file's copy is newer than the deletion.
 */
export function planIcsImport(input: IcsImportInput): IcsImportPlan {
	const { parsed, calendarId, now } = input;
	const makeId = input.newId ?? randomId;
	const stamp = new Date(now).toISOString();
	const rows = new Map(input.existing.map((row) => [key(row.uid, row.recurrenceDate), row]));
	const duplicates = input.keepDuplicates
		? []
		: findContentDuplicates(parsed.events, input.systemEvents ?? []);
	const duplicateUids = new Set(duplicates.map(({ uid }) => uid));

	const plan: IcsImportPlan = {
		writes: [],
		inserted: 0,
		updated: 0,
		revived: 0,
		unchanged: 0,
		older: 0,
		duplicates,
		summary: summarize(parsed.events)
	};
	const written = new Map<string, UserEventSeries>();
	const write = (row: UserEventSeries) => {
		const id = key(row.uid, row.recurrenceDate);
		if (!written.has(id)) plan.writes.push(row);
		else plan.writes[plan.writes.indexOf(written.get(id)!)] = row;
		written.set(id, row);
		rows.set(id, row);
	};

	for (const event of parsed.events) {
		if (event.recurrenceDate === null && duplicateUids.has(event.uid)) continue;
		const row = rows.get(key(event.uid, event.recurrenceDate));
		if (!row) {
			write({
				id: makeId(),
				calendarId,
				uid: event.uid,
				...content(event),
				course: null,
				timeZone: ROME_ZONE,
				seriesId: null,
				recurrenceDate: event.recurrenceDate,
				createdAt: stamp,
				updatedAt: stamp,
				deletedAt: null
			});
			plan.inserted++;
		} else if (sameContent(row, event)) {
			plan.unchanged++;
		} else if (isNewerCopy(event, row)) {
			write({
				...row,
				...content(event),
				updatedAt: nextUpdatedAt(row.updatedAt, now),
				deletedAt: null
			});
			if (row.deletedAt !== null) plan.revived++;
			else plan.updated++;
		} else {
			plan.older++;
		}
	}

	// Edited occurrences point at their master, which may already be in the calendar.
	for (const row of [...plan.writes]) {
		if (row.recurrenceDate === null) continue;
		const master = rows.get(key(row.uid, null));
		if (!master) continue;
		if (row.seriesId !== master.id) write({ ...row, seriesId: master.id });
		if (!master.exDates.includes(row.recurrenceDate)) {
			write({
				...master,
				exDates: [...master.exDates, row.recurrenceDate].sort(),
				updatedAt: nextUpdatedAt(master.updatedAt, now)
			});
		}
	}
	return plan;
}

function summarize(events: readonly ImportedEvent[]): IcsImportPlan['summary'] {
	let firstDate: IsoDate | null = null;
	let lastDate: IsoDate | null = null;
	let endless = false;
	for (const event of events) {
		if (firstDate === null || event.startDate < firstDate) firstDate = event.startDate;
		const end = event.rrule ? lastDateOf(event) : event.endDate;
		if (end === null) endless = true;
		else if (lastDate === null || end > lastDate) lastDate = end;
	}
	return {
		events: events.length,
		recurring: events.filter((event) => event.rrule !== null).length,
		allDay: events.filter((event) => event.allDay).length,
		firstDate,
		lastDate: endless ? null : lastDate
	};
}

/**
 * A new calendar for an imported file: named as the file names it, or after the file, coloured as
 * the file says or with a colour no other calendar has.
 */
export function importedCalendar(input: {
	parsed: ParsedCalendar;
	fileName: string;
	/** For a file that names no calendar and whose name is empty too. */
	fallbackName: string;
	usedColors: Iterable<ColorKey | null>;
	folderId?: string | null;
	sortOrder?: number;
	now: number;
	id?: string;
}): { calendar: UserCalendar; settings: CalendarSettings } {
	const stamp = new Date(input.now).toISOString();
	const id = input.id ?? randomId();
	const fromFile = input.fileName.replace(/\.(ics|ical|ifb|icalendar)$/i, '').trim();
	return {
		calendar: {
			id,
			kind: 'IMPORTED',
			name: input.parsed.calendar.name ?? (fromFile || input.fallbackName),
			description: null,
			ownerId: null,
			origin: {
				fileName: input.fileName,
				icsName: input.parsed.calendar.name,
				prodId: input.parsed.calendar.prodId,
				copiedFrom: null,
				importedAt: stamp
			},
			createdAt: stamp,
			updatedAt: stamp,
			deletedAt: null
		},
		settings: {
			calendarId: id,
			colorKey: input.parsed.calendar.colorKey ?? nextFreeColorKey(input.usedColors),
			visible: true,
			folderId: input.folderId ?? null,
			sortOrder: input.sortOrder ?? 0,
			updatedAt: stamp
		}
	};
}

/** Everything of one account, deleted records included. */
export interface CalendarsState {
	folders: readonly CalendarFolder[];
	calendars: readonly UserCalendar[];
	settings: readonly CalendarSettings[];
	events: readonly UserEventSeries[];
}

/** The records a bundle import writes. */
export interface BundlePlan {
	folders: CalendarFolder[];
	calendars: UserCalendar[];
	settings: CalendarSettings[];
	events: UserEventSeries[];
}

/**
 * Plans restoring a backup into the account it came from: records merge by id, the newer
 * updatedAt wins and deletions apply. The university calendars' colours and visibility are
 * restored only when `applySystemSettings`.
 */
export function planBundleRestore(
	bundle: CalendarBundle,
	state: CalendarsState,
	options: { applySystemSettings: boolean }
): BundlePlan {
	const newer = <T extends { updatedAt: string }>(
		incoming: readonly T[],
		current: readonly T[],
		idOf: (record: T) => string
	): T[] => {
		const byId = new Map(current.map((record) => [idOf(record), record]));
		return incoming.filter((record) => {
			const existing = byId.get(idOf(record));
			return !existing || isNewer(record, existing);
		});
	};
	const folders = newer(bundle.folders, state.folders, (folder) => folder.id);
	const calendars = newer(bundle.calendars, state.calendars, (calendar) => calendar.id);
	const folderIds = new Set([...state.folders, ...folders].map((folder) => folder.id));
	const calendarIds = new Set([...state.calendars, ...calendars].map((calendar) => calendar.id));
	const settings = newer(
		bundle.settings.filter((row) =>
			systemSourceOf(row.calendarId) ? options.applySystemSettings : calendarIds.has(row.calendarId)
		),
		state.settings,
		(row) => row.calendarId
	).map((row) => (row.folderId && !folderIds.has(row.folderId) ? { ...row, folderId: null } : row));
	const events = newer(
		bundle.events.filter((event) => calendarIds.has(event.calendarId)),
		state.events,
		(event) => event.id
	);
	return { folders, calendars, settings, events };
}

/**
 * Plans importing a bundle as a copy, as every shared bundle is: fresh ids, so nothing of the
 * account is overwritten. A folder with the same name is reused, a calendar whose name is taken
 * gets " (2)", and the sender's settings for the university calendars are never applied.
 */
export function planBundleCopy(
	bundle: CalendarBundle,
	state: CalendarsState,
	options: { now: number; fileName: string | null; newId?: () => string }
): BundlePlan {
	const makeId = options.newId ?? randomId;
	const stamp = new Date(options.now).toISOString();
	const alive = <T extends { deletedAt: string | null }>(records: readonly T[]) =>
		records.filter((record) => record.deletedAt === null);
	const plan: BundlePlan = { folders: [], calendars: [], settings: [], events: [] };

	const folderIds = new Map<string, string>();
	const existingFolders = new Map(
		alive(state.folders).map((folder) => [folder.name.trim().toLowerCase(), folder.id])
	);
	let folderOrder = Math.max(-1, ...state.folders.map((folder) => folder.sortOrder));
	for (const folder of alive(bundle.folders)) {
		const name = folder.name.trim().toLowerCase();
		let id = existingFolders.get(name);
		if (!id) {
			id = makeId();
			existingFolders.set(name, id);
			plan.folders.push({
				...folder,
				id,
				sortOrder: ++folderOrder,
				createdAt: stamp,
				updatedAt: stamp,
				deletedAt: null
			});
		}
		folderIds.set(folder.id, id);
	}

	const names = new Set(
		alive(state.calendars).map((calendar) => calendar.name.trim().toLowerCase())
	);
	const uniqueName = (name: string) => {
		let candidate = name;
		for (let copy = 2; names.has(candidate.trim().toLowerCase()); copy++)
			candidate = `${name} (${copy})`;
		names.add(candidate.trim().toLowerCase());
		return candidate;
	};
	const used: (ColorKey | null)[] = state.settings.map((row) => row.colorKey);
	let calendarOrder = Math.max(-1, ...state.settings.map((row) => row.sortOrder));
	const calendarIds = new Map<string, string>();
	for (const calendar of alive(bundle.calendars)) {
		if (systemSourceOf(calendar.id)) continue;
		const id = makeId();
		calendarIds.set(calendar.id, id);
		plan.calendars.push({
			...calendar,
			id,
			kind: 'IMPORTED',
			name: uniqueName(calendar.name),
			ownerId: null,
			origin: {
				fileName: options.fileName,
				icsName: null,
				prodId: null,
				copiedFrom: calendar.id,
				importedAt: stamp
			},
			createdAt: stamp,
			updatedAt: stamp,
			deletedAt: null
		});
		const sent = bundle.settings.find((row) => row.calendarId === calendar.id);
		const colorKey = sent?.colorKey ?? nextFreeColorKey(used);
		used.push(colorKey);
		plan.settings.push({
			calendarId: id,
			colorKey,
			visible: true,
			folderId: sent?.folderId ? (folderIds.get(sent.folderId) ?? null) : null,
			sortOrder: ++calendarOrder,
			updatedAt: stamp
		});
	}

	const eventIds = new Map<string, string>();
	const events = alive(bundle.events).filter((event) => calendarIds.has(event.calendarId));
	for (const event of events) eventIds.set(event.id, makeId());
	for (const event of events) {
		const seriesId = event.seriesId === null ? null : (eventIds.get(event.seriesId) ?? null);
		// An edited occurrence whose series didn't come along has nothing to replace.
		if (event.seriesId !== null && seriesId === null) continue;
		plan.events.push({
			...event,
			id: eventIds.get(event.id)!,
			calendarId: calendarIds.get(event.calendarId)!,
			seriesId,
			createdAt: stamp,
			updatedAt: stamp,
			deletedAt: null
		});
	}
	return plan;
}
