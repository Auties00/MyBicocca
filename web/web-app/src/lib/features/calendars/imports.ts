import type { CalendarEvent } from '#lib/features/calendar/model.ts';
import type { IsoDate } from '#lib/format/days.ts';
import { decodeBundle, type BundleSkips, type CalendarBundle } from './bundle.ts';
import {
	importedCalendar,
	planBundleCopy,
	planBundleRestore,
	planIcsImport,
	type BundlePlan,
	type CalendarsState,
	type IcsImportPlan,
	type SystemEventKey
} from './importer.ts';
import { canAddEvents, isSystemCalendarId, type CalendarId, type UserCalendar } from './model.ts';
import { minutesToTime } from './occurrences.ts';
import { MAX_ICS_BYTES, parseIcs, type ParsedCalendar } from './parse.ts';

/*
 * The files an import reads, and what each would write: an .ics into a new calendar or one of the
 * user's, a backup restored or a bundle copied. Nothing here writes; the store applies the plans.
 */

/** The largest bundle an import reads; a backup of years of events stays far below it. */
export const MAX_BUNDLE_BYTES = 20 * 1024 * 1024;

/** The extensions the file picker offers. */
export const IMPORT_ACCEPT = '.ics,.ical,.icalendar,.ifb,.json,text/calendar,application/json';

export type ImportProblem = 'too-large' | 'not-a-calendar' | 'unsupported-version';

export type ImportSource =
	| { kind: 'ics'; parsed: ParsedCalendar }
	| { kind: 'bundle'; bundle: CalendarBundle; skipped: BundleSkips }
	| { kind: 'problem'; problem: ImportProblem };

const decoder = new TextDecoder();

/** The first character of the file that isn't blank; the decoder drops a byte order mark. */
function opening(bytes: Uint8Array): string {
	return decoder.decode(bytes.subarray(0, 64)).trimStart().charAt(0);
}

/** Reads a file the user picked: an .ics, a MyBicocca bundle, or neither. */
export function readImportFile(name: string, bytes: Uint8Array, today: IsoDate): ImportSource {
	if (/\.json$/i.test(name) || opening(bytes) === '{') {
		if (bytes.length > MAX_BUNDLE_BYTES) return { kind: 'problem', problem: 'too-large' };
		const decoded = decodeBundle(decoder.decode(bytes));
		if (decoded.error === 'unsupported-version') {
			return { kind: 'problem', problem: 'unsupported-version' };
		}
		if (decoded.error !== null) return { kind: 'problem', problem: 'not-a-calendar' };
		return { kind: 'bundle', bundle: decoded.bundle, skipped: decoded.skipped };
	}
	if (bytes.length > MAX_ICS_BYTES) return { kind: 'problem', problem: 'too-large' };
	if (!/BEGIN:VCALENDAR/i.test(decoder.decode(bytes.subarray(0, 4096)))) {
		return { kind: 'problem', problem: 'not-a-calendar' };
	}
	return { kind: 'ics', parsed: parseIcs(bytes, today) };
}

/** The user's calendars an import can add events to, by name. */
export function importTargets(state: CalendarsState): UserCalendar[] {
	return state.calendars
		.filter((calendar) => calendar.deletedAt === null && canAddEvents(calendar))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/** Where an .ics goes: a calendar made for it, or one the user has. */
export type IcsTarget =
	| { kind: 'new'; name: string; folderId: string | null }
	| { kind: 'existing'; calendarId: CalendarId };

/**
 * The calendar a file imported before went into, found by its file name, else by its calendar's
 * name, so that importing it again updates that calendar; otherwise a new one named as the file
 * names it. A file name match needs the calendar names to agree too: Google hands out every
 * calendar's private address as "basic.ics".
 */
export function defaultIcsTarget(
	parsed: ParsedCalendar,
	fileName: string,
	state: CalendarsState,
	fallbackName: string
): IcsTarget {
	const icsName = parsed.calendar.name;
	const targets = importTargets(state);
	const earlier =
		targets.find(
			(calendar) =>
				calendar.origin?.fileName === fileName &&
				(icsName === null || (calendar.origin.icsName ?? icsName) === icsName)
		) ?? targets.find((calendar) => icsName !== null && calendar.origin?.icsName === icsName);
	if (earlier) return { kind: 'existing', calendarId: earlier.id };
	return { kind: 'new', name: newCalendarName(parsed, fileName, fallbackName), folderId: null };
}

/** The name a calendar made for the file takes: the file's own, else the file name. */
export function newCalendarName(
	parsed: ParsedCalendar,
	fileName: string,
	fallbackName: string
): string {
	const fromFile = fileName.replace(/\.(ics|ical|ifb|icalendar)$/i, '').trim();
	return parsed.calendar.name?.trim() || fromFile || fallbackName;
}

export interface IcsCommit {
	/** What the import does to the events, for the preview. */
	plan: IcsImportPlan;
	/** The records to write; nothing when the file adds and changes nothing. */
	write: Partial<BundlePlan>;
}

/**
 * Plans importing a parsed .ics into `target`. A new calendar is made only when the file has
 * events to put in it.
 */
export function planIcsFile(input: {
	parsed: ParsedCalendar;
	fileName: string;
	target: IcsTarget;
	state: CalendarsState;
	systemEvents: readonly SystemEventKey[];
	keepDuplicates: boolean;
	fallbackName: string;
	now: number;
	newId?: () => string;
}): IcsCommit {
	const { parsed, target, state } = input;
	const common = {
		parsed,
		systemEvents: input.systemEvents,
		keepDuplicates: input.keepDuplicates,
		now: input.now,
		newId: input.newId
	};
	if (target.kind === 'existing') {
		const plan = planIcsImport({
			...common,
			calendarId: target.calendarId,
			existing: state.events.filter((event) => event.calendarId === target.calendarId)
		});
		return { plan, write: plan.writes.length > 0 ? { events: plan.writes } : {} };
	}
	const live = new Set(
		state.calendars.filter((calendar) => calendar.deletedAt === null).map((calendar) => calendar.id)
	);
	const rows = state.settings.filter((row) => live.has(row.calendarId));
	const folder = state.folders.find(
		(item) => item.id === target.folderId && item.deletedAt === null
	);
	const { calendar, settings } = importedCalendar({
		parsed,
		fileName: input.fileName,
		fallbackName: input.fallbackName,
		usedColors: rows.map((row) => row.colorKey),
		folderId: folder?.id ?? null,
		sortOrder: Math.max(-1, ...rows.map((row) => row.sortOrder)) + 1,
		now: input.now,
		id: input.newId?.()
	});
	calendar.name = target.name.trim() || calendar.name;
	const plan = planIcsImport({ ...common, calendarId: calendar.id, existing: [] });
	return {
		plan,
		write:
			plan.writes.length > 0
				? { calendars: [calendar], settings: [settings], events: plan.writes }
				: {}
	};
}

/** A backup restores into the account; a copy gets new ids and leaves the account's alone. */
export type BundleMode = 'restore' | 'copy';

/** Plans a bundle's import: a shared one is always a copy. */
export function planBundleFile(input: {
	bundle: CalendarBundle;
	mode: BundleMode;
	state: CalendarsState;
	applySystemSettings: boolean;
	fileName: string;
	now: number;
	newId?: () => string;
}): BundlePlan {
	if (input.mode === 'restore' && input.bundle.purpose === 'backup') {
		return planBundleRestore(input.bundle, input.state, {
			applySystemSettings: input.applySystemSettings
		});
	}
	return planBundleCopy(input.bundle, input.state, {
		now: input.now,
		fileName: input.fileName,
		newId: input.newId
	});
}

/** What a bundle holds, for the preview: the user's calendars, folders and events in it. */
export function bundleContents(bundle: CalendarBundle): {
	calendars: string[];
	folders: number;
	events: number;
} {
	const live = <T extends { deletedAt: string | null }>(records: readonly T[]) =>
		records.filter((record) => record.deletedAt === null);
	return {
		calendars: live(bundle.calendars)
			.filter((calendar) => !isSystemCalendarId(calendar.id))
			.map((calendar) => calendar.name),
		folders: live(bundle.folders).length,
		events: live(bundle.events).filter((event) => event.seriesId === null).length
	};
}

/** How many events of a bundle plan are added or changed; deletions it carries are not counted. */
export function plannedEvents(plan: Partial<BundlePlan>): number {
	return (plan.events ?? []).filter((event) => event.seriesId === null && event.deletedAt === null)
		.length;
}

/** Whether a plan writes anything. */
export function writesAnything(plan: Partial<BundlePlan>): boolean {
	return (
		(plan.folders?.length ?? 0) +
			(plan.calendars?.length ?? 0) +
			(plan.settings?.length ?? 0) +
			(plan.events?.length ?? 0) >
		0
	);
}

/**
 * The lessons and exams an imported event may repeat: the university's own .ics, re-imported,
 * has the same days, times and titles under UIDs of its own. Cancelled lessons count too, as on
 * Android: the timetable they come from may still list them.
 */
export function systemEventKeys(events: readonly CalendarEvent[]): SystemEventKey[] {
	return events.flatMap((event) =>
		event.source === 'lesson' || event.source === 'exam'
			? [
					{
						id: event.id,
						title: event.title,
						date: event.date,
						startTime: minutesToTime(event.start),
						endTime: minutesToTime(event.end)
					}
				]
			: []
	);
}
