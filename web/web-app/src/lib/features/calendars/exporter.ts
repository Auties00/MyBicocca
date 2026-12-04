import { displayTitle, personName } from '#lib/features/calendar/format.ts';
import { locationLine, type ExamEvent, type LessonEvent } from '#lib/features/calendar/model.ts';
import {
	addDays,
	addMonths,
	lastOfMonth,
	monthOf,
	sameDayIn,
	type IsoDate,
	type YearMonth
} from '#lib/format/days.ts';
import { icsCalendar, snapshotSequence } from '#lib/format/ics.ts';
import { compactDate, compactDateTime, escapeText, utcStamp } from '#lib/format/icsText.ts';
import { ROME_VTIMEZONE } from '#lib/format/icsZones.ts';
import { romeInstant } from '#lib/format/rome.ts';
import { BUNDLE_EXTENSION, BUNDLE_FORMAT, BUNDLE_VERSION, type CalendarBundle } from './bundle.ts';
import { colorKeyCss, colorKeyHex, type ColorKey } from './colors.ts';
import type { CalendarsState } from './importer.ts';
import {
	isSystemCalendarId,
	ROME_ZONE,
	systemCalendarId,
	systemEventUid,
	type CalendarFolder,
	type CalendarId,
	type UserCalendar,
	type UserEventSeries
} from './model.ts';
import { minutesToTime, timeToMinutes } from './occurrences.ts';
import { TOMBSTONE_TTL_MS } from './records.ts';
import { formatRule, parseRule } from './recurrence.ts';

/*
 * Writes calendars as .ics for Google, Apple and Outlook. Timed events keep Rome's wall clock
 * (TZID=Europe/Rome with its VTIMEZONE), so a weekly event keeps its hour across daylight saving
 * wherever the file is opened.
 */

export interface IcsExport {
	name: string;
	colorKey: ColorKey | null;
	/** In the order to write them; deleted ones are left out. */
	events: readonly UserEventSeries[];
	/** DTSTAMP, the time of the export: an ISO instant or epoch milliseconds. */
	dtstamp: string | number;
}

function when(
	property: string,
	event: Pick<UserEventSeries, 'allDay'>,
	date: string,
	minutes: number
) {
	return event.allDay
		? `${property};VALUE=DATE:${compactDate(date)}`
		: `${property};TZID=${ROME_ZONE}:${compactDateTime(date, minutes)}`;
}

function ruleLine(event: UserEventSeries, start: number): string | null {
	if (!event.rrule) return null;
	const rule = parseRule(event.rrule);
	if (!rule) return `RRULE:${event.rrule}`;
	if (rule.until === null || event.allDay) return `RRULE:${formatRule(rule)}`;
	// RFC 5545 wants UNTIL in UTC when the start has a zone: the instant of the last start.
	const until = utcStamp(romeInstant({ date: rule.until, minutes: start }));
	return `RRULE:${formatRule({ ...rule, until: null })};UNTIL=${until}`;
}

function eventLines(event: UserEventSeries, all: readonly UserEventSeries[], dtstamp: number) {
	const start = timeToMinutes(event.startTime);
	const end = timeToMinutes(event.endTime);
	const master = event.seriesId
		? all.find((candidate) => candidate.id === event.seriesId)
		: undefined;
	const lines = [`UID:${event.uid}`, `DTSTAMP:${utcStamp(dtstamp)}`];
	if (event.recurrenceDate) {
		const slot = master ?? event;
		lines.push(when('RECURRENCE-ID', slot, event.recurrenceDate, timeToMinutes(slot.startTime)));
	}
	lines.push(when('DTSTART', event, event.startDate, start));
	if (event.allDay) {
		lines.push(when('DTEND', event, addDays(event.endDate, 1), 0));
	} else if (event.endDate !== event.startDate || end !== start) {
		lines.push(when('DTEND', event, event.endDate, end));
	}
	if (!event.recurrenceDate) {
		const rule = ruleLine(event, start);
		if (rule) lines.push(rule);
		const replaced = new Set(
			all.filter((other) => other.seriesId === event.id).map((other) => other.recurrenceDate)
		);
		const excluded = [...new Set(event.exDates)].filter((date) => !replaced.has(date)).sort();
		if (event.rrule && excluded.length) {
			lines.push(
				event.allDay
					? `EXDATE;VALUE=DATE:${excluded.map(compactDate).join(',')}`
					: `EXDATE;TZID=${ROME_ZONE}:${excluded.map((date) => compactDateTime(date, start)).join(',')}`
			);
		}
	}
	lines.push(`SUMMARY:${escapeText(event.title)}`);
	if (event.location?.trim()) lines.push(`LOCATION:${escapeText(event.location)}`);
	const description = [event.notes, event.course?.name].filter((part) => part?.trim()).join('\n\n');
	if (description) lines.push(`DESCRIPTION:${escapeText(description)}`);
	if (event.url?.trim()) lines.push(`URL:${event.url}`);
	lines.push(
		`STATUS:${event.status}`,
		`SEQUENCE:${event.sequence}`,
		`LAST-MODIFIED:${utcStamp(Date.parse(event.updatedAt))}`
	);
	return lines;
}

/** One calendar's events as an .ics file. */
export function calendarIcs(input: IcsExport): string {
	const events = input.events.filter((event) => event.deletedAt === null);
	const dtstamp = typeof input.dtstamp === 'number' ? input.dtstamp : Date.parse(input.dtstamp);
	return icsCalendar({
		publish: true,
		name: input.name,
		timeZone: ROME_ZONE,
		color: input.colorKey
			? { css: colorKeyCss(input.colorKey), hex: colorKeyHex(input.colorKey) }
			: null,
		components: events.some((event) => !event.allDay) ? [ROME_VTIMEZONE] : [],
		events: events.map((event) => eventLines(event, events, dtstamp))
	});
}

/** How far ahead a snapshot of the university calendars reaches. */
export type SnapshotRange = 'semester' | 'three-months' | 'six-months';

/**
 * The days a snapshot covers, from today: to the end of the semester (February's for the first,
 * with its exam session, August's for the second), or three or six months on.
 */
export function snapshotDates(
	range: SnapshotRange,
	today: IsoDate
): { first: IsoDate; last: IsoDate } {
	const month = monthOf(today);
	if (range !== 'semester') {
		const ahead = addMonths(month, range === 'three-months' ? 3 : 6);
		return { first: today, last: addDays(sameDayIn(today, ahead), -1) };
	}
	const year = Number(today.slice(0, 4));
	const number = Number(today.slice(5, 7));
	const end = number <= 2 ? `${year}-02` : number <= 8 ? `${year}-08` : `${year + 1}-02`;
	return { first: today, last: lastOfMonth(end) };
}

/** The months from `first` to `last`, both included. */
export function monthsBetween(first: IsoDate, last: IsoDate): YearMonth[] {
	const months: YearMonth[] = [];
	for (let month = monthOf(first); month <= monthOf(last); month = addMonths(month, 1)) {
		months.push(month);
	}
	return months;
}

/**
 * Lessons and booked exams as the series an .ics snapshot writes. Their UIDs are the calendar's
 * event ids and their SEQUENCE grows with time, so a later snapshot updates the events an earlier
 * one added instead of doubling them. A cancelled lesson goes out cancelled. Esse3 gives no
 * duration, so an exam takes its whole day.
 *
 * @param examStart Said under every exam: its start time, with `{time}` standing for it.
 */
export function snapshotSeries(
	events: readonly (LessonEvent | ExamEvent)[],
	options: { now: number; examStart: string }
): UserEventSeries[] {
	const stamp = new Date(options.now).toISOString();
	const sequence = snapshotSequence(options.now);
	return events.map((event) => {
		const start = minutesToTime(event.start);
		const notes =
			event.source === 'exam'
				? [event.examTypeLabel, options.examStart.replace('{time}', start)]
						.filter(Boolean)
						.join('\n')
				: event.teachers.map(personName).join(', ');
		return {
			id: event.id,
			calendarId: systemCalendarId(event.source),
			uid: systemEventUid(event.id),
			title: displayTitle(event),
			notes: notes || null,
			location: locationLine(event) || null,
			url: null,
			course: null,
			startDate: event.date,
			endDate: event.date,
			allDay: event.source === 'exam',
			startTime: event.source === 'exam' ? null : start,
			endTime: event.source === 'exam' ? null : minutesToTime(event.end),
			timeZone: ROME_ZONE,
			rrule: null,
			exDates: [],
			seriesId: null,
			recurrenceDate: null,
			status: event.cancelled ? 'CANCELLED' : 'CONFIRMED',
			sequence,
			createdAt: stamp,
			updatedAt: stamp,
			deletedAt: null
		};
	});
}

/**
 * The order an export lists events in, as Android's does: by day and time, a series before its
 * edited occurrences, then by id. Any order imports the same; one order makes the files equal.
 */
export function exportOrder(a: UserEventSeries, b: UserEventSeries): number {
	return (
		compareText(a.startDate, b.startDate) ||
		compareText(a.startTime ?? '', b.startTime ?? '') ||
		Number(a.recurrenceDate !== null) - Number(b.recurrenceDate !== null) ||
		compareText(a.id, b.id)
	);
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

const byFolderOrder = (a: CalendarFolder, b: CalendarFolder) =>
	a.sortOrder - b.sortOrder || compareText(a.id, b.id);
const byCreation = (a: UserCalendar, b: UserCalendar) =>
	Date.parse(a.createdAt) - Date.parse(b.createdAt) || compareText(a.id, b.id);

/** A calendar on its way out: its name and colour, and its events. */
export interface ExportedCalendar {
	id: CalendarId;
	name: string;
	colorKey: ColorKey | null;
	events: readonly UserEventSeries[];
}

export interface ExportFile {
	name: string;
	text: string;
	type: string;
}

const ICS_TYPE = 'text/calendar;charset=utf-8';
const BUNDLE_TYPE = 'application/json;charset=utf-8';

/** `name` kept to letters and digits, as a file name every system takes. */
export function fileBase(name: string): string {
	return name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'MyBicocca';
}

/** Gives each name a number when another file has it already: "Studio.ics", "Studio-2.ics". */
function uniqueNames(files: ExportFile[]): ExportFile[] {
	const taken = new Set<string>();
	return files.map((file) => {
		const dot = file.name.indexOf('.');
		const base = file.name.slice(0, dot);
		const extension = file.name.slice(dot);
		let name = file.name;
		for (let copy = 2; taken.has(name.toLowerCase()); copy++) name = `${base}-${copy}${extension}`;
		taken.add(name.toLowerCase());
		return { ...file, name };
	});
}

/**
 * The events of several calendars as one file holds them. A UID is unique only within its
 * calendar, and an importing app takes a second event under it for an update of the first, so
 * the first calendar listed keeps it and a later one's events under it, edited occurrences
 * included, are written as `<calendar id>.<uid>`, as Android writes them.
 */
function withUniqueUids(calendars: readonly ExportedCalendar[]): UserEventSeries[] {
	const owners = new Map<string, CalendarId>();
	for (const calendar of calendars) {
		for (const event of calendar.events) {
			if (!owners.has(event.uid)) owners.set(event.uid, calendar.id);
		}
	}
	return calendars.flatMap((calendar) =>
		calendar.events.map((event) =>
			owners.get(event.uid) === calendar.id
				? event
				: { ...event, uid: `${calendar.id}.${event.uid}` }
		)
	);
}

/**
 * The .ics files of `calendars`: one each, or a single calendar named `single` holding them all.
 * Google, Apple and Outlook import a file into one calendar of theirs, so one file mixes them.
 */
export function icsFiles(
	calendars: readonly ExportedCalendar[],
	options: { dtstamp: number; single?: string }
): ExportFile[] {
	const file = (name: string, colorKey: ColorKey | null, events: readonly UserEventSeries[]) => ({
		name: `${fileBase(name)}.ics`,
		text: calendarIcs({
			name,
			colorKey,
			events: [...events].sort(exportOrder),
			dtstamp: options.dtstamp
		}),
		type: ICS_TYPE
	});
	if (options.single !== undefined) {
		return [
			file(
				options.single,
				calendars.length === 1 ? calendars[0].colorKey : null,
				withUniqueUids(calendars)
			)
		];
	}
	return uniqueNames(
		calendars.map((calendar) => file(calendar.name, calendar.colorKey, calendar.events))
	);
}

function bundleOf(
	purpose: CalendarBundle['purpose'],
	parts: Pick<CalendarBundle, 'folders' | 'calendars' | 'settings' | 'events'>,
	options: { now: number; appVersion: string }
): CalendarBundle {
	return {
		format: BUNDLE_FORMAT,
		version: BUNDLE_VERSION,
		purpose,
		exportedAt: new Date(options.now).toISOString(),
		generator: { platform: 'web', appVersion: options.appVersion },
		timeZone: ROME_ZONE,
		...parts
	};
}

/**
 * Everything of the account, to restore here or on another device: the university calendars'
 * colours and visibility too, and what was deleted in the last {@link TOMBSTONE_TTL_MS}, so the
 * deletion carries over instead of the record coming back.
 */
export function backupBundle(
	state: CalendarsState,
	options: { now: number; appVersion: string }
): CalendarBundle {
	const cutoff = options.now - TOMBSTONE_TTL_MS;
	const kept = <T extends { deletedAt: string | null }>(records: readonly T[]) =>
		records.filter((record) => record.deletedAt === null || Date.parse(record.deletedAt) >= cutoff);
	return bundleOf(
		'backup',
		{
			folders: kept(state.folders).sort(byFolderOrder),
			calendars: kept(state.calendars).sort(byCreation),
			settings: [...state.settings].sort((a, b) => compareText(a.calendarId, b.calendarId)),
			events: kept(state.events).sort(exportOrder)
		},
		options
	);
}

/**
 * The user's calendars `ids` as a file for a friend, who imports it as a copy: their events, their
 * colours and the folders they are in, nothing deleted and nothing of the university's.
 */
export function shareBundle(
	state: CalendarsState,
	ids: readonly CalendarId[],
	options: { now: number; appVersion: string }
): CalendarBundle {
	const wanted = new Set(ids.filter((id) => !isSystemCalendarId(id)));
	const calendars = state.calendars
		.filter((calendar) => calendar.deletedAt === null && wanted.has(calendar.id))
		.sort(byCreation);
	const shared = new Set(calendars.map((calendar) => calendar.id));
	const settings = state.settings
		.filter((row) => shared.has(row.calendarId))
		.sort((a, b) => a.sortOrder - b.sortOrder || compareText(a.calendarId, b.calendarId));
	const folderIds = new Set(settings.map((row) => row.folderId));
	return bundleOf(
		'share',
		{
			folders: state.folders
				.filter((folder) => folder.deletedAt === null && folderIds.has(folder.id))
				.sort(byFolderOrder),
			calendars,
			settings,
			events: state.events
				.filter((event) => event.deletedAt === null && shared.has(event.calendarId))
				.sort(exportOrder)
		},
		options
	);
}

/** A bundle as the file to save, named `<name>.mybicocca.json`. */
export function bundleFile(text: string, name: string): ExportFile {
	return { name: `${fileBase(name)}${BUNDLE_EXTENSION}`, text, type: BUNDLE_TYPE };
}
