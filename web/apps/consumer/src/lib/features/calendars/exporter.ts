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
import { colorKeyCss, colorKeyHex, type ColorKey } from './colors.ts';
import { ROME_ZONE, systemEventUid } from './model.ts';

/*
 * Writes lessons and exams as .ics for Google, Apple and Outlook: a copy of what the calendar
 * shows over a stretch of time. Timed events keep Rome's wall clock (TZID=Europe/Rome with its
 * VTIMEZONE), so they keep their hour across daylight saving wherever the file is opened.
 */

/** One event as an .ics file writes it. */
export interface ExportEvent {
	id: string;
	/** The calendar event id, suffixed: a later snapshot updates what an earlier one added. */
	uid: string;
	title: string;
	notes: string | null;
	location: string | null;
	date: IsoDate;
	allDay: boolean;
	/** `HH:mm`; null all-day. */
	startTime: string | null;
	endTime: string | null;
	cancelled: boolean;
	sequence: number;
	/** LAST-MODIFIED, an ISO instant. */
	updatedAt: string;
}

export interface IcsExport {
	name: string;
	colorKey: ColorKey | null;
	/** In the order to write them. */
	events: readonly ExportEvent[];
	/** DTSTAMP, the time of the export: an ISO instant or epoch milliseconds. */
	dtstamp: string | number;
}

function minutesToTime(minutes: number): string {
	const clamped = Math.max(0, Math.min(minutes, 23 * 60 + 59));
	return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
}

function timeToMinutes(time: string | null): number {
	if (!time) return 0;
	const [hours, minutes] = time.split(':').map(Number);
	return hours * 60 + minutes;
}

function eventLines(event: ExportEvent, dtstamp: number): string[] {
	const lines = [`UID:${event.uid}`, `DTSTAMP:${utcStamp(dtstamp)}`];
	if (event.allDay) {
		lines.push(
			`DTSTART;VALUE=DATE:${compactDate(event.date)}`,
			`DTEND;VALUE=DATE:${compactDate(addDays(event.date, 1))}`
		);
	} else {
		const start = timeToMinutes(event.startTime);
		const end = timeToMinutes(event.endTime);
		lines.push(`DTSTART;TZID=${ROME_ZONE}:${compactDateTime(event.date, start)}`);
		if (end !== start) lines.push(`DTEND;TZID=${ROME_ZONE}:${compactDateTime(event.date, end)}`);
	}
	lines.push(`SUMMARY:${escapeText(event.title)}`);
	if (event.location?.trim()) lines.push(`LOCATION:${escapeText(event.location)}`);
	if (event.notes?.trim()) lines.push(`DESCRIPTION:${escapeText(event.notes)}`);
	lines.push(
		`STATUS:${event.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
		`SEQUENCE:${event.sequence}`,
		`LAST-MODIFIED:${utcStamp(Date.parse(event.updatedAt))}`
	);
	return lines;
}

/** One calendar's events as an .ics file. */
export function calendarIcs(input: IcsExport): string {
	const dtstamp = typeof input.dtstamp === 'number' ? input.dtstamp : Date.parse(input.dtstamp);
	return icsCalendar({
		publish: true,
		name: input.name,
		timeZone: ROME_ZONE,
		color: input.colorKey
			? { css: colorKeyCss(input.colorKey), hex: colorKeyHex(input.colorKey) }
			: null,
		components: input.events.some((event) => !event.allDay) ? [ROME_VTIMEZONE] : [],
		events: input.events.map((event) => eventLines(event, dtstamp))
	});
}

/** How far ahead a snapshot reaches. */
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
 * Lessons and exams as a snapshot writes them. Their UIDs are the calendar's event ids and their
 * SEQUENCE grows with time, so a later snapshot updates the events an earlier one added instead
 * of doubling them. A cancelled lesson goes out cancelled. Esse3 gives no duration, so an exam
 * takes its whole day, its start time in the notes.
 *
 * @param examStart Said under every exam: its start time, with `{time}` standing for it.
 */
export function snapshotEvents(
	events: readonly (LessonEvent | ExamEvent)[],
	options: { now: number; examStart: string }
): ExportEvent[] {
	const stamp = new Date(options.now).toISOString();
	const sequence = snapshotSequence(options.now);
	return events.map((event) => {
		const exam = event.source === 'exam';
		const start = exam && event.listing ? event.listing.time : minutesToTime(event.start);
		const notes = exam
			? [event.examTypeLabel, start ? options.examStart.replace('{time}', start) : null]
					.filter(Boolean)
					.join('\n')
			: event.teachers.map(personName).join(', ');
		return {
			id: event.id,
			uid: systemEventUid(event.id),
			title: displayTitle(event),
			notes: notes || null,
			location: locationLine(event) || null,
			date: event.date,
			allDay: exam,
			startTime: exam ? null : minutesToTime(event.start),
			endTime: exam ? null : minutesToTime(event.end),
			cancelled: event.cancelled,
			sequence,
			updatedAt: stamp
		};
	});
}

/** By day and time, then by id: one order, so two exports of the same events are equal. */
export function exportOrder(a: ExportEvent, b: ExportEvent): number {
	return (
		compareText(a.date, b.date) ||
		compareText(a.startTime ?? '', b.startTime ?? '') ||
		compareText(a.id, b.id)
	);
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** A feed on its way out: its name and colour, and its events. */
export interface ExportedCalendar {
	id: string;
	name: string;
	colorKey: ColorKey | null;
	events: readonly ExportEvent[];
}

export interface ExportFile {
	name: string;
	text: string;
	type: string;
}

const ICS_TYPE = 'text/calendar;charset=utf-8';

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
 * The events of several feeds as one file holds them: an event in two feeds (a lesson two folders
 * share) is written once, under the first.
 */
function once(calendars: readonly ExportedCalendar[]): ExportEvent[] {
	const seen = new Set<string>();
	return calendars.flatMap((calendar) =>
		calendar.events.filter((event) => !seen.has(event.uid) && seen.add(event.uid))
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
	const file = (name: string, colorKey: ColorKey | null, events: readonly ExportEvent[]) => ({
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
			file(options.single, calendars.length === 1 ? calendars[0].colorKey : null, once(calendars))
		];
	}
	return uniqueNames(
		calendars.map((calendar) => file(calendar.name, calendar.colorKey, calendar.events))
	);
}
