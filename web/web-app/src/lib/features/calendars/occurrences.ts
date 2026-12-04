import { addDays, daysBetween, type IsoDate } from '#lib/format/days.ts';
import type { CalendarId, CourseLink, EventStatus, UserEventSeries } from './model.ts';
import { occurrenceDates, parseRule } from './recurrence.ts';

/*
 * The user's series as the calendar draws them: one entry per occurrence per day, like the
 * university's events. A timed event that crosses midnight runs to the end of its first day, fills
 * the days between as all-day, and starts its last day at 00:00.
 */

export interface UserOccurrence {
	/** Unique per day: the occurrence id, plus the day for the second day on. */
	id: string;
	/**
	 * `user_<series id>_<yyyymmdd>` of the occurrence's slot in its series, so it stays the same when
	 * a one-off gains a rule or a second day, and when one occurrence is edited on its own.
	 */
	occurrenceId: string;
	/** The series the occurrence belongs to: its master for an edited occurrence. */
	seriesId: string;
	/** The stored row it comes from: the master, or the override that replaces this occurrence. */
	rowId: string;
	calendarId: CalendarId;
	/** The slot in the series: the day it was due on, before any edit moved it. */
	slotDate: IsoDate;
	date: IsoDate;
	/** Minutes from midnight, Rome wall time; an all-day piece runs from 0 to 1440. */
	start: number;
	end: number;
	allDay: boolean;
	recurring: boolean;
	continuesBefore: boolean;
	continuesAfter: boolean;
	/** The occurrence's first and last day, and its times (null all-day), whichever piece this is. */
	firstDate: IsoDate;
	lastDate: IsoDate;
	startTime: string | null;
	endTime: string | null;
	title: string;
	notes: string | null;
	location: string | null;
	url: string | null;
	course: CourseLink | null;
	status: EventStatus;
	cancelled: boolean;
}

export const DAY_MINUTES = 24 * 60;

/** `HH:mm` as minutes from midnight. */
export function timeToMinutes(time: string | null): number {
	if (!time) return 0;
	const [hours, minutes] = time.split(':').map(Number);
	return hours * 60 + minutes;
}

/** Minutes from midnight as `HH:mm`. */
export function minutesToTime(minutes: number): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function occurrenceId(seriesId: string, date: IsoDate): string {
	return `user_${seriesId}_${date.replaceAll('-', '')}`;
}

const OCCURRENCE_ID = /^user_([0-9a-f-]+)_(\d{4})(\d{2})(\d{2})(?:_\d{8})?$/;

/** The series and slot an occurrence id names; null for anything else. */
export function parseOccurrenceId(id: string): { seriesId: string; slotDate: IsoDate } | null {
	const match = OCCURRENCE_ID.exec(id);
	return match ? { seriesId: match[1], slotDate: `${match[2]}-${match[3]}-${match[4]}` } : null;
}

interface Piece {
	date: IsoDate;
	start: number;
	end: number;
	allDay: boolean;
	continuesBefore: boolean;
	continuesAfter: boolean;
}

/** One occurrence starting on `date`, cut into days. An end at 00:00 adds no empty last day. */
function pieces(row: UserEventSeries, date: IsoDate): Piece[] {
	const span = daysBetween(row.startDate, row.endDate);
	const start = timeToMinutes(row.startTime);
	const end = timeToMinutes(row.endTime);
	if (row.allDay || span === 0) {
		return Array.from({ length: span + 1 }, (_, offset) => ({
			date: addDays(date, offset),
			start: row.allDay ? 0 : start,
			end: row.allDay ? DAY_MINUTES : Math.max(start, end),
			allDay: row.allDay,
			continuesBefore: offset > 0,
			continuesAfter: offset < span
		}));
	}
	const days = end === 0 ? span : span + 1;
	return Array.from({ length: days }, (_, offset) => {
		const first = offset === 0;
		const last = offset === span;
		return {
			date: addDays(date, offset),
			start: first ? start : 0,
			end: last ? end : DAY_MINUTES,
			allDay: !first && !last,
			continuesBefore: !first,
			continuesAfter: offset < days - 1
		};
	});
}

/**
 * The occurrences of `rows` on the days `rangeStart`..`rangeEnd`, sorted by day, start, end and id. Deleted
 * rows are left out; a master skips its excluded days and the days its overrides among `rows`
 * replace, even ones its exDates miss.
 */
export function userOccurrences(
	rows: readonly UserEventSeries[],
	rangeStart: IsoDate,
	rangeEnd: IsoDate
): UserOccurrence[] {
	const live = rows.filter((row) => row.deletedAt === null);
	const replaced = new Map<string, IsoDate[]>();
	for (const row of live) {
		if (row.seriesId === null || row.recurrenceDate === null) continue;
		replaced.set(row.seriesId, [...(replaced.get(row.seriesId) ?? []), row.recurrenceDate]);
	}
	const found: UserOccurrence[] = [];
	for (const row of live) {
		const override = row.seriesId !== null && row.recurrenceDate !== null;
		const seriesId = override ? row.seriesId! : row.id;
		const starts = override
			? occurrenceDates({ ...row, rrule: null, exDates: [] }, rangeStart, rangeEnd)
			: occurrenceDates(
					{ ...row, exDates: [...row.exDates, ...(replaced.get(row.id) ?? [])] },
					rangeStart,
					rangeEnd
				);
		const span = daysBetween(row.startDate, row.endDate);
		for (const date of starts) {
			const slotDate = override ? row.recurrenceDate! : date;
			const id = occurrenceId(seriesId, slotDate);
			for (const piece of pieces(row, date)) {
				if (piece.date < rangeStart || piece.date > rangeEnd) continue;
				found.push({
					...piece,
					id: piece.date === date ? id : `${id}_${piece.date.replaceAll('-', '')}`,
					occurrenceId: id,
					seriesId,
					rowId: row.id,
					calendarId: row.calendarId,
					slotDate,
					firstDate: date,
					lastDate: addDays(date, span),
					startTime: row.allDay ? null : row.startTime,
					endTime: row.allDay ? null : row.endTime,
					recurring: override || (row.rrule !== null && parseRule(row.rrule) !== null),
					title: row.title,
					notes: row.notes,
					location: row.location,
					url: row.url,
					course: row.course,
					status: row.status,
					cancelled: row.status === 'CANCELLED'
				});
			}
		}
	}
	return found.sort((a, b) =>
		a.date !== b.date
			? a.date < b.date
				? -1
				: 1
			: a.start - b.start || a.end - b.end || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}
