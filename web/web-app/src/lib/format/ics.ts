import { addDays, type IsoDate } from './days.ts';
import { compactDate, escapeText, joinLines, utcStamp } from './icsText.ts';

/** One event for a calendar app, written by {@link icsFile}. */
export interface IcsEvent {
	/** Stable for the same event, so saving it again updates it in the calendar. */
	uid: string;
	title: string;
	/** An instant in epoch milliseconds, or a day when the time is unknown (an all-day event). */
	start: number | IsoDate;
	/**
	 * The end of a timed event, in epoch milliseconds. Without one the event has no length: Esse3
	 * never says how long an exam lasts, so the caller says so in the description rather than guess.
	 */
	end?: number;
	location?: string | null;
	description?: string | null;
	url?: string | null;
}

export const ICS_PRODUCT_ID = '-//MyBicocca//MyBicocca//IT';

const SEQUENCE_EPOCH = Date.UTC(2025, 0, 1);

/**
 * The SEQUENCE of a university event written at `now`: minutes since 2025, so each file supersedes
 * the ones saved before it in the calendar app that imported them, whichever button wrote them.
 */
export function snapshotSequence(now: number): number {
	return Math.floor((now - SEQUENCE_EPOCH) / 60_000);
}

/** A VCALENDAR as {@link icsCalendar} writes it. */
export interface IcsCalendar {
	/** METHOD:PUBLISH, which marks a file of events to add rather than an invitation. */
	publish?: boolean;
	/** X-WR-CALNAME, the name Google and Apple give the calendar. */
	name?: string;
	/** X-WR-TIMEZONE. */
	timeZone?: string;
	/** COLOR (an RFC 7986 CSS name) and X-APPLE-CALENDAR-COLOR (`#RRGGBB`). */
	color?: { css: string; hex: string } | null;
	/** Whole components written before the events, such as a VTIMEZONE, one line per entry. */
	components?: readonly (readonly string[])[];
	/** Each event's properties, unfolded, without its BEGIN and END lines. */
	events: readonly (readonly string[])[];
}

/** An iCalendar file: CRLF line endings, lines folded at 75 octets. */
export function icsCalendar(calendar: IcsCalendar): string {
	const lines = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		`PRODID:${ICS_PRODUCT_ID}`,
		'CALSCALE:GREGORIAN',
		...(calendar.publish ? ['METHOD:PUBLISH'] : []),
		...(calendar.name !== undefined ? [`X-WR-CALNAME:${escapeText(calendar.name)}`] : []),
		...(calendar.timeZone ? [`X-WR-TIMEZONE:${calendar.timeZone}`] : []),
		...(calendar.color
			? [`COLOR:${calendar.color.css}`, `X-APPLE-CALENDAR-COLOR:${calendar.color.hex}`]
			: []),
		...(calendar.components ?? []).flat(),
		...calendar.events.flatMap((event) => ['BEGIN:VEVENT', ...event, 'END:VEVENT']),
		'END:VCALENDAR'
	];
	return joinLines(lines);
}

function when(event: IcsEvent): string[] {
	if (typeof event.start === 'string') {
		return [
			`DTSTART;VALUE=DATE:${compactDate(event.start)}`,
			`DTEND;VALUE=DATE:${compactDate(addDays(event.start, 1))}`
		];
	}
	const start = `DTSTART:${utcStamp(event.start)}`;
	return event.end === undefined
		? [start]
		: [start, `DTEND:${utcStamp(Math.max(event.end, event.start))}`];
}

/**
 * An iCalendar file holding `event`, which calendar apps open as "add this event". Its UID is the
 * one a snapshot of the calendar writes, so the SEQUENCE grows the same way.
 */
export function icsFile(event: IcsEvent, now = Date.now()): string {
	return icsCalendar({
		events: [
			[
				`UID:${event.uid}`,
				`DTSTAMP:${utcStamp(now)}`,
				...when(event),
				`SUMMARY:${escapeText(event.title)}`,
				...(event.location ? [`LOCATION:${escapeText(event.location)}`] : []),
				...(event.description ? [`DESCRIPTION:${escapeText(event.description)}`] : []),
				...(event.url ? [`URL:${event.url}`] : []),
				`SEQUENCE:${snapshotSequence(now)}`,
				`LAST-MODIFIED:${utcStamp(now)}`
			]
		]
	});
}
