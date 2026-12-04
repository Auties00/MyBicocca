import { addDays, daysBetween, isIsoDate, weekdayIndex, type IsoDate } from '#lib/format/days.ts';
import {
	isEditable,
	ROME_ZONE,
	type CalendarId,
	type CourseLink,
	type UserCalendar,
	type UserEventSeries
} from './model.ts';
import { DAY_MINUTES, occurrenceId, parseOccurrenceId, timeToMinutes } from './occurrences.ts';
import {
	formatRule,
	occurrenceDates,
	parseRule,
	weekdays,
	type RecurrenceRule,
	type Weekday
} from './recurrence.ts';
import type { EventDraft } from './records.ts';

/*
 * The event editor's logic, apart from any component: the form for a new event, a series or one
 * occurrence of it, what saving or deleting it writes, and what a form gets wrong. Repeats offer
 * the presets Android does; a rule an import brought that fits none of them is kept as it is.
 */

export const TITLE_MAX = 200;
export const LOCATION_MAX = 200;
export const NOTES_MAX = 4000;
export const COUNT_MAX = 999;

export type RepeatPreset =
	'none' | 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'yearly' | 'custom';
export type RepeatEnd = 'never' | 'until' | 'count';

/** "Solo questo" or "Tutta la serie". */
export type EditScope = 'only' | 'all';

export interface EventForm {
	title: string;
	/** Empty for the calendar saving creates, when the user has none that takes events. */
	calendarId: CalendarId;
	allDay: boolean;
	startDate: IsoDate;
	/** `HH:mm`; kept while all-day, so turning it off brings the times back. */
	startTime: string;
	endDate: IsoDate;
	endTime: string;
	repeat: RepeatPreset;
	/**
	 * The days a weekly repeat falls on, Monday first. The start's weekday is one of them whatever
	 * this says, as calendar apps want the first occurrence to follow the rule.
	 */
	weekdays: Weekday[];
	ends: RepeatEnd;
	until: IsoDate;
	/** As typed. */
	count: string;
	/** The rule `custom` keeps: one no preset covers. */
	custom: RecurrenceRule | null;
	course: CourseLink | null;
	location: string;
	notes: string;
}

/**
 * What the editor changes: a new event, a whole series (a one-off is a series of one), or one
 * occurrence of a repeating series, edited on its own already or not yet.
 */
export type EditTarget =
	| { kind: 'new' }
	/**
	 * `slotDate`: the occurrence it was opened from, when it was; `override`, that occurrence's row
	 * when it was edited on its own before.
	 */
	| {
			kind: 'series';
			row: UserEventSeries;
			slotDate?: IsoDate;
			override?: UserEventSeries | null;
	  }
	| {
			kind: 'occurrence';
			master: UserEventSeries;
			slotDate: IsoDate;
			override: UserEventSeries | null;
	  };

/** Whether `row` repeats, as the calendar draws it. */
export function repeats(row: Pick<UserEventSeries, 'rrule'>): boolean {
	return row.rrule !== null && parseRule(row.rrule) !== null;
}

const pad = (value: number) => String(value).padStart(2, '0');

function clock(minutes: number): string {
	return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

/** Minutes from the start's midnight to `date` at `time`. */
function minutesFrom(origin: IsoDate, date: IsoDate, time: string): number {
	return daysBetween(origin, date) * DAY_MINUTES + timeToMinutes(time);
}

/** `origin` plus `minutes`, as a day and a time. */
function at(origin: IsoDate, minutes: number): { date: IsoDate; time: string } {
	const days = Math.floor(minutes / DAY_MINUTES);
	return { date: addDays(origin, days), time: clock(minutes - days * DAY_MINUTES) };
}

const weekdayOf = (date: IsoDate): Weekday => weekdays[weekdayIndex(date)];

/** `HH:mm`, as a time field gives it (some add seconds). */
const isTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value.slice(0, 5));

/** Where a new event starts on `date`: the next hour today, else nine in the morning. */
export function defaultStart(date: IsoDate, today: IsoDate, nowMinutes: number): number {
	if (date !== today) return 9 * 60;
	return Math.min(Math.ceil((nowMinutes + 1) / 60) * 60, 23 * 60);
}

/** The preset `rule` reads as on a series starting on `startDate`. */
export function presetOf(rule: RecurrenceRule | null, startDate: IsoDate): RepeatPreset {
	if (!rule) return 'none';
	const { freq, interval } = rule;
	if (freq === 'DAILY' && interval === 1) return 'daily';
	// A weekly rule that skips the start's own weekday is kept as imported.
	const startsOnRule = !rule.byDay.length || rule.byDay.includes(weekdayOf(startDate));
	if (freq === 'WEEKLY' && interval <= 2 && startsOnRule) {
		return interval === 1 ? 'weekly' : 'biweekly';
	}
	const day = Number(startDate.slice(8));
	if (freq === 'MONTHLY' && interval === 1 && (rule.byMonthDay ?? day) === day) return 'monthly';
	if (freq === 'YEARLY' && interval === 1) return 'yearly';
	return 'custom';
}

/** A one-hour event on `date` from `startMinutes`, in `calendarId`. */
export function newEventForm(input: {
	date: IsoDate;
	startMinutes: number;
	calendarId: CalendarId;
}): EventForm {
	const end = at(input.date, input.startMinutes + 60);
	return {
		title: '',
		calendarId: input.calendarId,
		allDay: false,
		startDate: input.date,
		startTime: clock(input.startMinutes),
		endDate: end.date,
		endTime: end.time,
		repeat: 'none',
		weekdays: [weekdayOf(input.date)],
		ends: 'never',
		until: addDays(input.date, 30),
		count: '10',
		custom: null,
		course: null,
		location: '',
		notes: ''
	};
}

/** The form of `row` with its first occurrence on `startDate` and the repeat of `rrule`. */
function formOf(row: UserEventSeries, startDate: IsoDate, rrule: string | null): EventForm {
	const rule = rrule ? parseRule(rrule) : null;
	const repeat = presetOf(rule, startDate);
	const end = addDays(startDate, daysBetween(row.startDate, row.endDate));
	const fallback = newEventForm({ date: startDate, startMinutes: 9 * 60, calendarId: '' });
	return {
		title: row.title,
		calendarId: row.calendarId,
		allDay: row.allDay,
		startDate,
		startTime: row.startTime ?? fallback.startTime,
		endDate: end,
		endTime: row.endTime ?? fallback.endTime,
		repeat,
		weekdays: rule?.byDay.length ? [...rule.byDay] : [weekdayOf(startDate)],
		ends: rule?.count != null ? 'count' : rule?.until ? 'until' : 'never',
		until: rule?.until ?? fallback.until,
		count: String(rule?.count ?? fallback.count),
		custom: repeat === 'custom' ? rule : null,
		course: row.course ? { ...row.course } : null,
		location: row.location ?? '',
		notes: row.notes ?? ''
	};
}

/** The form the editor opens on for `target`. */
export function formFor(target: Exclude<EditTarget, { kind: 'new' }>): EventForm {
	if (target.kind === 'series') return formOf(target.row, target.row.startDate, target.row.rrule);
	const { master, slotDate, override } = target;
	return override ? formOf(override, override.startDate, null) : formOf(master, slotDate, null);
}

/**
 * A new event like `occurrence`: its content and times, on its first day, with the series' repeat
 * from that day.
 */
export function duplicateForm(
	rows: readonly UserEventSeries[],
	occurrence: { occurrenceId: string; firstDate: IsoDate }
): EventForm | null {
	const found = findOccurrence(rows, occurrence.occurrenceId);
	if (!found) return null;
	const source = found.override ?? found.master;
	return formOf(source, occurrence.firstDate, found.master.rrule);
}

/**
 * `form` starting on `date` at `time`: the end keeps the event's length, and the repeat's weekdays
 * take the new start's.
 */
export function withStart(form: EventForm, date: IsoDate, time: string): EventForm {
	const next = { ...form, startDate: date, startTime: time };
	if (!isIsoDate(date) || !isIsoDate(form.startDate) || !isIsoDate(form.endDate)) return next;
	const before = weekdayOf(form.startDate);
	const after = weekdayOf(date);
	if (form.weekdays.length === 1 && form.weekdays[0] === before) {
		next.weekdays = [after];
	} else if (!form.weekdays.includes(after)) {
		next.weekdays = weekdays.filter((day) => day === after || form.weekdays.includes(day));
	}
	if (form.allDay) {
		next.endDate = addDays(date, daysBetween(form.startDate, form.endDate));
		return next;
	}
	if (!isTime(time) || !isTime(form.startTime) || !isTime(form.endTime)) return next;
	const length =
		minutesFrom(form.startDate, form.endDate, form.endTime) - timeToMinutes(form.startTime);
	const end = at(date, timeToMinutes(time) + Math.max(0, length));
	next.endDate = end.date;
	next.endTime = end.time;
	return next;
}

/** What a form gets wrong, by field. */
export interface EventProblems {
	title?: 'required' | 'too-long';
	start?: 'invalid';
	end?: 'invalid' | 'before-start';
	until?: 'invalid' | 'before-start';
	count?: 'invalid';
}

export function eventProblems(form: EventForm): EventProblems {
	const problems: EventProblems = {};
	const title = form.title.trim();
	if (title === '') problems.title = 'required';
	else if (title.length > TITLE_MAX) problems.title = 'too-long';
	const timed = !form.allDay;
	if (!isIsoDate(form.startDate) || (timed && !isTime(form.startTime))) problems.start = 'invalid';
	if (!isIsoDate(form.endDate) || (timed && !isTime(form.endTime))) problems.end = 'invalid';
	if (!problems.start && !problems.end) {
		const before = timed
			? minutesFrom(form.startDate, form.endDate, form.endTime) <
				timeToMinutes(form.startTime.slice(0, 5))
			: form.endDate < form.startDate;
		if (before) problems.end = 'before-start';
	}
	if (form.repeat !== 'none' && form.ends === 'until') {
		if (!isIsoDate(form.until)) problems.until = 'invalid';
		else if (isIsoDate(form.startDate) && form.until < form.startDate) {
			problems.until = 'before-start';
		}
	}
	if (form.repeat !== 'none' && form.ends === 'count' && countOf(form.count) === null) {
		problems.count = 'invalid';
	}
	return problems;
}

export function hasProblems(problems: EventProblems): boolean {
	return Object.keys(problems).length > 0;
}

function countOf(text: string): number | null {
	if (!/^\s*\d+\s*$/.test(text)) return null;
	const count = Number(text);
	return count >= 1 && count <= COUNT_MAX ? count : null;
}

/** The rule `form` repeats by, or null. */
export function ruleOf(form: EventForm): RecurrenceRule | null {
	const ends = {
		count: form.ends === 'count' ? countOf(form.count) : null,
		until: form.ends === 'until' && isIsoDate(form.until) ? form.until : null
	};
	const plain = { interval: 1, byDay: [] as Weekday[], byMonthDay: null, ...ends };
	switch (form.repeat) {
		case 'none':
			return null;
		case 'daily':
			return { ...plain, freq: 'DAILY' };
		case 'weekly':
		case 'biweekly': {
			const start = isIsoDate(form.startDate) ? [weekdayOf(form.startDate)] : [];
			const days = [...form.weekdays, ...start];
			return {
				...plain,
				freq: 'WEEKLY',
				interval: form.repeat === 'weekly' ? 1 : 2,
				byDay: weekdays.filter((day) => days.includes(day))
			};
		}
		case 'monthly':
			return { ...plain, freq: 'MONTHLY' };
		case 'yearly':
			return { ...plain, freq: 'YEARLY' };
		case 'custom':
			return form.custom ? { ...form.custom, ...ends } : null;
	}
}

/** What a form says, whatever it keeps for fields that do not apply: dirty checks compare these. */
function meaning(form: EventForm) {
	const rule = ruleOf(form);
	return {
		title: form.title.trim(),
		calendarId: form.calendarId,
		allDay: form.allDay,
		startDate: form.startDate,
		endDate: form.endDate,
		startTime: form.allDay ? null : form.startTime.slice(0, 5),
		endTime: form.allDay ? null : form.endTime.slice(0, 5),
		rule: rule ? formatRule(rule) : null,
		course: form.course?.activityCode ?? null,
		location: form.location.trim(),
		notes: form.notes.trim()
	};
}

export function sameEventForm(a: EventForm, b: EventForm): boolean {
	return JSON.stringify(meaning(a)) === JSON.stringify(meaning(b));
}

/** The draft of a stored row, saved again as it is. */
export function draftOf(row: UserEventSeries): EventDraft {
	return {
		id: row.id,
		calendarId: row.calendarId,
		uid: row.uid,
		title: row.title,
		notes: row.notes,
		location: row.location,
		url: row.url,
		course: row.course ? { ...row.course } : null,
		startDate: row.startDate,
		endDate: row.endDate,
		allDay: row.allDay,
		startTime: row.startTime,
		endTime: row.endTime,
		timeZone: row.timeZone,
		rrule: row.rrule,
		exDates: [...row.exDates],
		seriesId: row.seriesId,
		recurrenceDate: row.recurrenceDate,
		status: row.status
	};
}

/** The fields of a series the form sets. */
function contentOf(form: EventForm) {
	const rule = ruleOf(form);
	return {
		title: form.title.trim(),
		notes: form.notes.trim() || null,
		location: form.location.trim() || null,
		course: form.course ? { ...form.course } : null,
		startDate: form.startDate,
		endDate: form.endDate,
		allDay: form.allDay,
		startTime: form.allDay ? null : form.startTime.slice(0, 5),
		endTime: form.allDay ? null : form.endTime.slice(0, 5),
		rrule: rule ? formatRule(rule) : null
	};
}

/**
 * What saving `form` over `target` writes, in one call to the store. A new event goes into
 * `calendarId` (the form's, or the one just created for it). Editing one occurrence writes it as an
 * edited occurrence of its own and has its series skip that day.
 */
export function eventDrafts(
	target: EditTarget,
	form: EventForm,
	options: { newId: () => string; calendarId: CalendarId }
): EventDraft[] {
	const content = contentOf(form);
	switch (target.kind) {
		case 'new':
			return [
				{
					id: options.newId(),
					calendarId: options.calendarId,
					...content,
					url: null,
					timeZone: ROME_ZONE,
					exDates: [],
					seriesId: null,
					recurrenceDate: null,
					status: 'CONFIRMED'
				}
			];
		case 'series':
			return [{ ...draftOf(target.row), ...content, calendarId: options.calendarId }];
		case 'occurrence': {
			const { master, slotDate, override } = target;
			const base = override ?? master;
			const drafts: EventDraft[] = [
				{
					...draftOf(base),
					...content,
					id: override?.id ?? options.newId(),
					calendarId: master.calendarId,
					rrule: null,
					exDates: [],
					seriesId: master.id,
					recurrenceDate: slotDate
				}
			];
			if (!master.exDates.includes(slotDate)) {
				drafts.unshift({ ...draftOf(master), exDates: [...master.exDates, slotDate] });
			}
			return drafts;
		}
	}
}

/** The stored rows behind an occurrence: its series, and the row that replaces it, if any. */
export function findOccurrence(
	rows: readonly UserEventSeries[],
	id: string
): { master: UserEventSeries; slotDate: IsoDate; override: UserEventSeries | null } | null {
	const parsed = parseOccurrenceId(id);
	if (!parsed) return null;
	const live = rows.filter((row) => row.deletedAt === null);
	const master = live.find((row) => row.id === parsed.seriesId && row.seriesId === null);
	if (!master) return null;
	const override =
		live.find((row) => row.seriesId === master.id && row.recurrenceDate === parsed.slotDate) ??
		null;
	return { master, slotDate: parsed.slotDate, override };
}

/** What the editor opens on for an occurrence and the scope chosen; null once it is gone. */
export function editTarget(
	rows: readonly UserEventSeries[],
	occurrenceId: string,
	scope: EditScope
): Exclude<EditTarget, { kind: 'new' }> | null {
	const found = findOccurrence(rows, occurrenceId);
	if (!found) return null;
	if (scope === 'all' || !repeats(found.master)) {
		return {
			kind: 'series',
			row: found.master,
			slotDate: found.slotDate,
			override: found.override
		};
	}
	return { kind: 'occurrence', ...found };
}

/**
 * What deleting an occurrence writes: the whole series, or only that day, which the series then
 * skips. Null once it is gone.
 */
export function eventDeletion(
	rows: readonly UserEventSeries[],
	occurrenceId: string,
	scope: EditScope
): { save: EventDraft[]; remove: string[] } | null {
	const found = findOccurrence(rows, occurrenceId);
	if (!found) return null;
	const { master, slotDate, override } = found;
	if (scope === 'all' || !repeats(master)) return { save: [], remove: [master.id] };
	if (override) return { save: [], remove: [override.id] };
	return { save: [{ ...draftOf(master), exDates: [...master.exDates, slotDate] }], remove: [] };
}

/** The series and its edited occurrences, as one .ics file holds them. */
export function seriesRows(
	rows: readonly UserEventSeries[],
	occurrenceId: string
): UserEventSeries[] {
	const found = findOccurrence(rows, occurrenceId);
	if (!found) return [];
	return [
		found.master,
		...rows.filter((row) => row.deletedAt === null && row.seriesId === found.master.id)
	];
}

/**
 * The calendar a new event goes into: the one the user's latest event went into, else their first
 * that takes events, else none (saving creates one).
 */
export function defaultCalendarId(
	calendars: readonly Pick<UserCalendar, 'id' | 'kind'>[],
	events: readonly Pick<UserEventSeries, 'calendarId' | 'updatedAt' | 'deletedAt'>[]
): CalendarId {
	const usable = new Set(calendars.filter(isEditable).map((calendar) => calendar.id));
	let latest: { calendarId: string; updatedAt: string } | null = null;
	for (const event of events) {
		if (event.deletedAt !== null || !usable.has(event.calendarId)) continue;
		if (!latest || event.updatedAt > latest.updatedAt) latest = event;
	}
	return latest?.calendarId ?? calendars.find(isEditable)?.id ?? '';
}

/**
 * Where the occurrence a save wrote now is: its first day and its id, for opening it again. A series
 * edited from one of its occurrences shows that one, or the next one when the edit moved it.
 */
export function savedOccurrence(
	target: EditTarget,
	saved: readonly UserEventSeries[]
): { date: IsoDate; occurrenceId: string } | null {
	if (target.kind === 'occurrence') {
		const row = saved.find((item) => item.seriesId === target.master.id);
		if (!row) return null;
		const slot = row.recurrenceDate ?? row.startDate;
		return { date: row.startDate, occurrenceId: occurrenceId(target.master.id, slot) };
	}
	const row = saved.find((item) => item.seriesId === null);
	if (!row) return null;
	const from = target.kind === 'series' ? target.slotDate : undefined;
	// An occurrence edited on its own before stays, while the series still falls on its day.
	const override = target.kind === 'series' ? target.override : null;
	if (from && override && repeats(row)) {
		const slots = occurrenceDates({ ...row, exDates: [] }, from, from);
		if (slots.includes(from)) {
			return { date: override.startDate, occurrenceId: occurrenceId(row.id, from) };
		}
	}
	const date =
		(from && from > row.startDate
			? occurrenceDates(row, from, addDays(from, 366)).find((day) => day >= from)
			: undefined) ?? row.startDate;
	return { date, occurrenceId: occurrenceId(row.id, date) };
}
