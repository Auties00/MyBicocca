import { addDays, daysBetween, isIsoDate, type IsoDate } from '#lib/format/days.ts';
import {
	parseComponents,
	parseDateTime,
	parseDuration,
	properties,
	property,
	type IcsComponent,
	type IcsDateTime,
	type IcsProperty
} from '#lib/format/icsParse.ts';
import { unescapeText } from '#lib/format/icsText.ts';
import { resolveTimeZone, zonedInstant } from '#lib/format/icsZones.ts';
import { romeInstant, romeWallClock } from '#lib/format/rome.ts';
import { colorKeyFromName, snapToColorKey, type ColorKey } from './colors.ts';
import { eventStatus, isSystemEventUid, ROME_ZONE, type EventStatus } from './model.ts';
import {
	EXPANSION_CAP,
	expandIcsRule,
	formatRule,
	readIcsRule,
	supportedRule,
	weekdays,
	type IcsRule,
	type RecurrenceRule
} from './recurrence.ts';

/*
 * Reads an .ics file into the events an import would add. Everything is converted to Rome wall
 * time. Reading never throws: what can't be read is counted or reported as a warning.
 */

/** An event of the file, ready to become a series. */
export interface ImportedEvent {
	uid: string;
	/** For an edited occurrence of a recurring event (RECURRENCE-ID): the day it replaces. */
	recurrenceDate: IsoDate | null;
	title: string;
	notes: string | null;
	location: string | null;
	url: string | null;
	startDate: IsoDate;
	endDate: IsoDate;
	allDay: boolean;
	startTime: string | null;
	endTime: string | null;
	rrule: string | null;
	exDates: IsoDate[];
	status: EventStatus;
	sequence: number;
	/** LAST-MODIFIED, as an ISO instant. */
	lastModified: string | null;
}

export type ImportWarningCode =
	'unknown-time-zone' | 'floating-time' | 'expanded-rule' | 'invalid-rule' | 'too-many-events';

export interface ImportWarning {
	code: ImportWarningCode;
	/** The event's UID; empty for a warning about the whole file. */
	uid: string;
}

export interface ParsedCalendar {
	calendar: {
		/** X-WR-CALNAME, or RFC 7986's NAME. */
		name: string | null;
		prodId: string | null;
		colorKey: ColorKey | null;
	};
	events: ImportedEvent[];
	skipped: {
		/** Events without a UID or a readable start, ending before they start, or cut off. */
		malformed: number;
		/** To-dos, journal entries and free/busy blocks. */
		unsupportedComponents: number;
		/** Reminders, which the app doesn't keep. */
		alarms: number;
		/** The app's own university events, which the calendar shows already. */
		systemEvents: number;
	};
	warnings: ImportWarning[];
}

/** The largest file an import reads. */
export const MAX_ICS_BYTES = 2 * 1024 * 1024;
/** The most events an import reads from one file. */
export const MAX_ICS_EVENTS = 5000;

const UNSUPPORTED_COMPONENTS = new Set(['VTODO', 'VJOURNAL', 'VFREEBUSY']);

/** A wall-clock time in Rome, with the instant it stands for. */
interface RomeTime {
	date: IsoDate;
	minutes: number;
	epochMs: number;
}

/** One VEVENT, read but not yet resolved against the file's other events. */
interface Draft {
	uid: string;
	recurrenceDate: IsoDate | null;
	title: string;
	notes: string | null;
	location: string | null;
	url: string | null;
	startDate: IsoDate;
	/**
	 * The start's day in the zone the file gives it, which its rule's weekdays and days of the
	 * month are read in; the Rome day for an all-day, floating or Rome event.
	 */
	zoneDate: IsoDate;
	endDate: IsoDate;
	allDay: boolean;
	startMinutes: number | null;
	endMinutes: number | null;
	rule: IcsRule | null;
	invalidRule: boolean;
	rDates: IsoDate[];
	exDates: IsoDate[];
	status: EventStatus;
	sequence: number;
	lastModified: string | null;
	warnings: ImportWarningCode[];
}

const pad = (value: number) => String(value).padStart(2, '0');
const hhmm = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

function addYears(date: IsoDate, years: number): IsoDate {
	const year = Number(date.slice(0, 4)) + years;
	const shifted = `${year}${date.slice(4)}`;
	// 29 February becomes the 28th in a common year.
	return isIsoDate(shifted) ? shifted : `${year}-02-28`;
}

function text(component: IcsComponent, name: string): string | null {
	const found = property(component, name);
	if (!found) return null;
	const value = unescapeText(found.value).trim();
	return value || null;
}

/**
 * Reads `input`, the file's bytes or text. Rules outside the supported subset become one-off
 * events from a year before `today` to two years after it.
 */
export function parseIcs(input: Uint8Array | string, today: IsoDate): ParsedCalendar {
	const root = parseComponents(input);
	const calendars = root.components.filter((component) => component.name === 'VCALENDAR');
	const sources = calendars.length ? calendars : [root];
	const head = sources[0];

	const result: ParsedCalendar = {
		calendar: {
			name: text(head, 'X-WR-CALNAME') ?? text(head, 'NAME'),
			prodId: property(head, 'PRODID')?.value.trim() || null,
			colorKey: calendarColor(head)
		},
		events: [],
		skipped: { malformed: 0, unsupportedComponents: 0, alarms: 0, systemEvents: 0 },
		warnings: []
	};

	const drafts: Draft[] = [];
	let read = 0;
	for (const component of sources.flatMap((source) => source.components)) {
		if (UNSUPPORTED_COMPONENTS.has(component.name)) {
			result.skipped.unsupportedComponents++;
			continue;
		}
		if (component.name !== 'VEVENT') continue;
		if (++read > MAX_ICS_EVENTS) {
			result.warnings.push({ code: 'too-many-events', uid: '' });
			break;
		}
		result.skipped.alarms += component.components.filter((child) => child.name === 'VALARM').length;
		const uid = property(component, 'UID')?.value.trim();
		if (component.closed && uid && isSystemEventUid(uid)) {
			result.skipped.systemEvents++;
			continue;
		}
		const draft = readEvent(component);
		if (draft) drafts.push(draft);
		else result.skipped.malformed++;
	}

	resolve(drafts, today, result);
	return result;
}

function calendarColor(calendar: IcsComponent): ColorKey | null {
	const named = property(calendar, 'COLOR');
	const key = named ? colorKeyFromName(named.value) : null;
	if (key) return key;
	const apple = property(calendar, 'X-APPLE-CALENDAR-COLOR');
	return apple ? snapToColorKey(apple.value) : null;
}

/** Reads one VEVENT; null when it is malformed. */
function readEvent(component: IcsComponent): Draft | null {
	const uid = property(component, 'UID')?.value.trim();
	const startProperty = property(component, 'DTSTART');
	if (!component.closed || !uid || !startProperty) return null;
	const warnings: ImportWarningCode[] = [];
	const toRome = (value: IcsDateTime): RomeTime => romeTime(value, warnings);

	const start = parseDateTime(startProperty.value, startProperty.params);
	if (!start) return null;
	const allDay = start.kind === 'date';
	const endProperty = property(component, 'DTEND');
	const end = endProperty ? parseDateTime(endProperty.value, endProperty.params) : null;
	if (endProperty && !end) return null;
	const durationProperty = endProperty ? undefined : property(component, 'DURATION');
	const duration = durationProperty ? parseDuration(durationProperty.value) : null;
	if (durationProperty && !duration) return null;

	let startDate: IsoDate;
	let zoneDate: IsoDate;
	let endDate: IsoDate;
	let startMinutes: number | null = null;
	let endMinutes: number | null = null;
	if (start.kind === 'date') {
		startDate = start.date;
		zoneDate = start.date;
		const exclusive = end
			? end.kind === 'date'
				? end.date
				: toRome(end).date
			: duration
				? addDays(start.date, duration.days + Math.floor(duration.seconds / 86_400))
				: addDays(start.date, 1);
		endDate = exclusive > startDate ? addDays(exclusive, -1) : startDate;
	} else {
		const from = toRome(start);
		let to = from;
		if (end) {
			to = end.kind === 'date' ? romeWall(end.date, 0) : toRome(end);
		} else if (duration) {
			const nominal = romeWall(addDays(from.date, duration.days), from.minutes);
			const epochMs = nominal.epochMs + duration.seconds * 1000;
			to = { ...romeWallClock(epochMs), epochMs };
		}
		if (to.epochMs < from.epochMs) return null;
		startDate = from.date;
		zoneDate =
			start.kind === 'utc' ? new Date(start.epochMs).toISOString().slice(0, 10) : start.date;
		endDate = to.date;
		startMinutes = from.minutes;
		endMinutes = to.minutes;
	}

	let recurrenceDate: IsoDate | null = null;
	const recurrence = property(component, 'RECURRENCE-ID');
	if (recurrence) {
		const value = parseDateTime(recurrence.value, recurrence.params);
		if (!value) return null;
		recurrenceDate = value.kind === 'date' ? value.date : toRome(value).date;
	}

	const ruleProperty = property(component, 'RRULE');
	const rule = ruleProperty ? readIcsRule(ruleProperty.value) : null;
	const sequence = property(component, 'SEQUENCE')?.value.trim() ?? '';
	const exDates = dateList(properties(component, 'EXDATE'), toRome);

	return {
		uid,
		recurrenceDate,
		title: text(component, 'SUMMARY') ?? '',
		notes: text(component, 'DESCRIPTION'),
		location: text(component, 'LOCATION'),
		url: property(component, 'URL')?.value.trim() || null,
		startDate,
		zoneDate,
		endDate,
		allDay,
		startMinutes,
		endMinutes,
		rule,
		invalidRule: ruleProperty !== undefined && rule === null,
		rDates: recurrenceDate === null ? dateList(properties(component, 'RDATE'), toRome) : [],
		exDates,
		status: eventStatus(property(component, 'STATUS')?.value),
		sequence: /^\d{1,9}$/.test(sequence) ? Number(sequence) : 0,
		lastModified: instant(property(component, 'LAST-MODIFIED')),
		warnings
	};
}

function romeWall(date: IsoDate, minutes: number): RomeTime {
	return { date, minutes, epochMs: romeInstant({ date, minutes }) };
}

/** `value` on Rome's clock. Floating times and unknown zones are read as Rome's, with a warning. */
function romeTime(value: IcsDateTime, warnings: ImportWarningCode[]): RomeTime {
	switch (value.kind) {
		case 'date':
			return romeWall(value.date, 0);
		case 'utc':
			return { ...romeWallClock(value.epochMs), epochMs: value.epochMs };
		case 'local': {
			const minutes = Math.floor(value.seconds / 60);
			const zone = value.tzid === null ? null : resolveTimeZone(value.tzid);
			if (value.tzid === null) warnings.push('floating-time');
			else if (zone === null) warnings.push('unknown-time-zone');
			if (zone === null || zone === ROME_ZONE) return romeWall(value.date, minutes);
			const epochMs = zonedInstant(value.date, value.seconds, zone);
			return { ...romeWallClock(epochMs), epochMs };
		}
	}
}

/** The Rome days of EXDATE or RDATE lines, each a comma list; periods count by their start. */
function dateList(lines: IcsProperty[], toRome: (value: IcsDateTime) => RomeTime): IsoDate[] {
	const dates: IsoDate[] = [];
	for (const line of lines) {
		for (const part of line.value.split(',')) {
			const value = parseDateTime(part.split('/')[0], line.params);
			if (value) dates.push(value.kind === 'date' ? value.date : toRome(value).date);
		}
	}
	return dates;
}

function instant(line: IcsProperty | undefined): string | null {
	const value = line ? parseDateTime(line.value, line.params) : null;
	if (!value || value.kind === 'date') return null;
	const epochMs =
		value.kind === 'utc'
			? value.epochMs
			: zonedInstant(value.date, value.seconds, resolveTimeZone(value.tzid ?? '') ?? ROME_ZONE);
	return new Date(epochMs).toISOString();
}

/**
 * The last day an occurrence may start on, from an UNTIL that may be a date-time: the last day
 * whose occurrence, at `startMinutes` in Rome, starts no later than it. A floating UNTIL is Rome's.
 */
function untilDate(until: string | null, startMinutes: number | null): IsoDate | null {
	if (until === null) return null;
	const date = `${until.slice(0, 4)}-${until.slice(4, 6)}-${until.slice(6, 8)}`;
	if (until.length === 8) return date;
	const seconds =
		Number(until.slice(9, 11)) * 3600 +
		Number(until.slice(11, 13)) * 60 +
		Math.min(Number(until.slice(13, 15)), 59);
	const limit = until.endsWith('Z')
		? Date.parse(`${date}T00:00:00Z`) + seconds * 1000
		: romeInstant({ date, minutes: Math.floor(seconds / 60) }) + (seconds % 60) * 1000;
	const day = romeWallClock(limit).date;
	return romeInstant({ date: day, minutes: startMinutes ?? 0 }) <= limit ? day : addDays(day, -1);
}

function compact(date: IsoDate): string {
	return date.replaceAll('-', '');
}

/**
 * Turns the drafts into events, in file order: edited occurrences join their master's excluded
 * days, and a rule outside the subset becomes its one-offs, at the master's place.
 */
function resolve(drafts: Draft[], today: IsoDate, result: ParsedCalendar): void {
	const windowStart = addYears(today, -1);
	const windowEnd = addYears(today, 2);
	const seen = new Set<string>();
	const warn = (code: ImportWarningCode, uid: string) => {
		const key = `${code} ${uid}`;
		if (seen.has(key)) return;
		seen.add(key);
		result.warnings.push({ code, uid });
	};

	const overridden = new Map<string, IsoDate[]>();
	for (const draft of drafts) {
		if (draft.recurrenceDate === null) continue;
		overridden.set(draft.uid, [...(overridden.get(draft.uid) ?? []), draft.recurrenceDate]);
	}
	// Expanded masters, with the last day their rule may start an occurrence on.
	const expanded = new Map<Draft, IsoDate | null>();
	const live = new Map<Draft, string>();
	for (const draft of drafts) {
		if (draft.recurrenceDate !== null || (!draft.rule && !draft.rDates.length)) continue;
		const until = draft.rule
			? untilDate(draft.rule.until, draft.allDay ? null : draft.startMinutes)
			: null;
		const supported = draft.rule ? supportedRule(draft.rule, until) : null;
		const rome = supported ? romeRule(supported, draft) : null;
		if (rome && !draft.rDates.length) live.set(draft, formatRule(rome));
		else expanded.set(draft, until);
	}
	const expandedUids = new Set([...expanded.keys()].map((draft) => draft.uid));

	const event = (draft: Draft, overrides: Partial<ImportedEvent>): ImportedEvent => ({
		uid: draft.uid,
		recurrenceDate: draft.recurrenceDate,
		title: draft.title,
		notes: draft.notes,
		location: draft.location,
		url: draft.url,
		startDate: draft.startDate,
		endDate: draft.endDate,
		allDay: draft.allDay,
		startTime: draft.startMinutes === null ? null : hhmm(draft.startMinutes),
		endTime: draft.endMinutes === null ? null : hhmm(draft.endMinutes),
		rrule: null,
		exDates: [],
		status: draft.status,
		sequence: draft.sequence,
		lastModified: draft.lastModified,
		...overrides
	});

	for (const draft of drafts) {
		for (const code of draft.warnings) warn(code, draft.uid);
		if (draft.invalidRule && draft.recurrenceDate === null) warn('invalid-rule', draft.uid);

		if (draft.recurrenceDate !== null) {
			result.events.push(
				expandedUids.has(draft.uid)
					? event(draft, {
							uid: `${draft.uid}#${compact(draft.recurrenceDate)}`,
							recurrenceDate: null
						})
					: event(draft, {})
			);
			continue;
		}
		const excluded = [...draft.exDates, ...(overridden.get(draft.uid) ?? [])];
		const rule = live.get(draft);
		if (rule) {
			result.events.push(event(draft, { rrule: rule, exDates: [...new Set(excluded)].sort() }));
		} else if (expanded.has(draft)) {
			warn('expanded-rule', draft.uid);
			const until = expanded.get(draft) ?? null;
			const skip = new Set(excluded);
			// The rule runs on the days of its own zone; its occurrences then move to Rome's.
			const shift = daysBetween(draft.zoneDate, draft.startDate);
			const ruled = draft.rule
				? expandIcsRule(
						draft.rule,
						draft.zoneDate,
						until === null ? null : addDays(until, -shift),
						addDays(windowStart, -shift),
						addDays(windowEnd, -shift),
						// Excluded days must not use up the cap, so the rule gives that many more.
						EXPANSION_CAP + skip.size
					).map((date) => addDays(date, shift))
				: draft.startDate >= windowStart && draft.startDate <= windowEnd
					? [draft.startDate]
					: [];
			const extra = draft.rDates.filter((date) => date >= windowStart && date <= windowEnd);
			const span = daysBetween(draft.startDate, draft.endDate);
			const dates = [...new Set([...ruled, ...extra])]
				.filter((date) => !skip.has(date))
				.sort()
				.slice(0, EXPANSION_CAP);
			for (const date of dates) {
				result.events.push(
					event(draft, {
						uid: `${draft.uid}#${compact(date)}`,
						startDate: date,
						endDate: addDays(date, span)
					})
				);
			}
		} else {
			result.events.push(event(draft, {}));
		}
	}
}

/**
 * `rule`, written for the days of the start's own zone, as the same rule on Rome's days: when the
 * start falls on another day in Rome (an evening in New York is the next morning here), its
 * weekdays and day of the month move with it. Null when no rule of the subset says the same, and
 * the series is expanded instead.
 */
function romeRule(rule: RecurrenceRule, draft: Draft): RecurrenceRule | null {
	const shift = daysBetween(draft.zoneDate, draft.startDate);
	if (shift === 0) return rule;
	const dayOf = (date: IsoDate) => Number(date.slice(8, 10));
	const plainDay = (day: number) => day >= 1 && day <= 28;
	switch (rule.freq) {
		case 'DAILY':
			return rule;
		case 'WEEKLY': {
			if (!rule.byDay.length) return rule;
			const moved = rule.byDay.map((day) => weekdays.indexOf(day) + shift);
			// Every other week or more, a day moved past Sunday night would land in another week.
			if (rule.interval > 1 && moved.some((index) => index < 0 || index > 6)) return null;
			return { ...rule, byDay: moved.map((index) => weekdays[(index + 7) % 7]) };
		}
		case 'MONTHLY': {
			const day = rule.byMonthDay ?? dayOf(draft.zoneDate);
			if (!plainDay(day) || !plainDay(day + shift)) return null;
			return { ...rule, byMonthDay: rule.byMonthDay === null ? null : day + shift };
		}
		case 'YEARLY': {
			const sameMonth = draft.zoneDate.slice(0, 7) === draft.startDate.slice(0, 7);
			return sameMonth && plainDay(dayOf(draft.zoneDate)) && plainDay(dayOf(draft.startDate))
				? rule
				: null;
		}
	}
}
