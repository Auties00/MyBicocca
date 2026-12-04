import { addDays } from '#lib/format/days.ts';
import { icsCalendar } from '#lib/format/ics.ts';
import { compactDate, compactDateTime, escapeText, utcStamp } from '#lib/format/icsText.ts';
import { ROME_VTIMEZONE } from '#lib/format/icsZones.ts';
import { romeInstant } from '#lib/format/rome.ts';
import { colorKeyCss, colorKeyHex, type ColorKey } from './colors.ts';
import { ROME_ZONE, type UserEventSeries } from './model.ts';
import { timeToMinutes } from './occurrences.ts';
import { formatRule, parseRule } from './recurrence.ts';

/*
 * Writes calendars as .ics for Google, Apple and Outlook. Timed events keep Rome's wall clock
 * (TZID=Europe/Rome with its VTIMEZONE), so a weekly event keeps its hour across daylight saving
 * wherever the file is opened.
 */

const SNAPSHOT_EPOCH = Date.UTC(2025, 0, 1);

/**
 * The SEQUENCE of a snapshot of university events: minutes since 2025, so each export supersedes
 * the previous one in the calendar app that imported it.
 */
export function snapshotSequence(now: number): number {
	return Math.floor((now - SNAPSHOT_EPOCH) / 60_000);
}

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
