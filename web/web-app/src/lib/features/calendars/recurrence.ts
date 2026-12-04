import { addDays, daysBetween, isIsoDate, weekdayIndex, type IsoDate } from '#lib/format/days.ts';

/*
 * Recurrence rules. Events keep a live rule only within a subset that Android, the web and every
 * calendar app agree on: DAILY, WEEKLY (with weekdays), MONTHLY (with one day of the month) and
 * YEARLY, every INTERVAL, ending by COUNT or UNTIL. Imports expand any other RFC 5545 rule into
 * one-off events with {@link expandIcsRule}.
 *
 * Occurrences fall on days: the time of day stays the series' Rome wall time, so a weekly event
 * keeps its hour across daylight saving. The first occurrence is always the series' start.
 */

export type Frequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
export type Weekday = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

/** Monday first, as `weekdayIndex` counts. */
export const weekdays: readonly Weekday[] = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

const frequencies: readonly string[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'];

/** A rule of the supported subset, as series store it. */
export interface RecurrenceRule {
	freq: Frequency;
	interval: number;
	/** WEEKLY only; empty means the start's weekday. Sorted Monday first. */
	byDay: Weekday[];
	/** MONTHLY only; null means the start's day. */
	byMonthDay: number | null;
	count: number | null;
	/** The last day an occurrence may start on. */
	until: IsoDate | null;
}

/**
 * The canonical text of `rule`: FREQ, INTERVAL (left out when 1), BYDAY, BYMONTHDAY, COUNT, UNTIL
 * (a date), in this order.
 */
export function formatRule(rule: RecurrenceRule): string {
	return [
		`FREQ=${rule.freq}`,
		rule.interval > 1 ? `INTERVAL=${rule.interval}` : null,
		rule.byDay.length ? `BYDAY=${sortWeekdays(rule.byDay).join(',')}` : null,
		rule.byMonthDay !== null ? `BYMONTHDAY=${rule.byMonthDay}` : null,
		rule.count !== null ? `COUNT=${rule.count}` : null,
		rule.until !== null ? `UNTIL=${rule.until.replaceAll('-', '')}` : null
	]
		.filter(Boolean)
		.join(';');
}

function sortWeekdays(days: readonly Weekday[]): Weekday[] {
	return [...new Set(days)].sort((a, b) => weekdays.indexOf(a) - weekdays.indexOf(b));
}

/** A stored rule; null when it is outside the supported subset or malformed. */
export function parseRule(text: string): RecurrenceRule | null {
	const rule = readIcsRule(text);
	if (!rule || (rule.until !== null && !/^\d{8}$/.test(rule.until))) return null;
	return supportedRule(rule, rule.until ? compactToIso(rule.until) : null);
}

function compactToIso(value: string): IsoDate {
	return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

/** A BYDAY entry: `-1SU` is the last Sunday; ordinal 0 means every such weekday. */
export interface IcsWeekday {
	ordinal: number;
	day: Weekday;
}

/** Any RFC 5545 rule this app can expand to days. */
export interface IcsRule {
	freq: Frequency;
	interval: number;
	count: number | null;
	/** As written: a date, or a date-time in UTC or floating. */
	until: string | null;
	byDay: IcsWeekday[];
	byMonthDay: number[];
	byMonth: number[];
	byYearDay: number[];
	/** YEARLY only. */
	byWeekNo: number[];
	bySetPos: number[];
	wkst: Weekday;
}

const integer = (text: string) => (/^[+-]?\d+$/.test(text) ? Number(text) : Number.NaN);

function integers(text: string, min: number, max: number, signed: boolean): number[] | null {
	const values = text.split(',').map((part) => integer(part.trim()));
	const valid = values.every(
		(value) =>
			Number.isInteger(value) &&
			Math.abs(value) >= min &&
			Math.abs(value) <= max &&
			(signed || value > 0)
	);
	return valid ? values : null;
}

/**
 * Reads an RRULE value; part names and values are case-insensitive. Null when it is malformed or
 * repeats within the day (HOURLY, BYHOUR and the like), which events of whole days can't follow.
 */
export function readIcsRule(text: string): IcsRule | null {
	const rule: IcsRule = {
		freq: 'DAILY',
		interval: 1,
		count: null,
		until: null,
		byDay: [],
		byMonthDay: [],
		byMonth: [],
		byYearDay: [],
		byWeekNo: [],
		bySetPos: [],
		wkst: 'MO'
	};
	let freq: string | null = null;
	for (const part of text.trim().split(';')) {
		if (!part) continue;
		const equals = part.indexOf('=');
		if (equals < 0) return null;
		const name = part.slice(0, equals).trim().toUpperCase();
		const value = part
			.slice(equals + 1)
			.trim()
			.toUpperCase();
		switch (name) {
			case 'FREQ':
				freq = value;
				break;
			case 'INTERVAL': {
				const interval = integer(value);
				if (!(interval >= 1)) return null;
				rule.interval = interval;
				break;
			}
			case 'COUNT': {
				const count = integer(value);
				if (!(count >= 1)) return null;
				rule.count = count;
				break;
			}
			case 'UNTIL': {
				const until = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/.exec(value);
				if (!until || !isIsoDate(`${until[1]}-${until[2]}-${until[3]}`)) return null;
				if (until[4] && (+until[4] > 23 || +until[5] > 59 || +until[6] > 60)) return null;
				rule.until = value;
				break;
			}
			case 'BYDAY': {
				const days: IcsWeekday[] = [];
				for (const entry of value.split(',')) {
					const match = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(entry.trim());
					if (!match) return null;
					const ordinal = match[1] ? Number(match[1]) : 0;
					if (Math.abs(ordinal) > 53 || (match[1] && ordinal === 0)) return null;
					days.push({ ordinal, day: match[2] as Weekday });
				}
				rule.byDay = days;
				break;
			}
			case 'BYMONTHDAY': {
				const days = integers(value, 1, 31, true);
				if (!days) return null;
				rule.byMonthDay = days;
				break;
			}
			case 'BYMONTH': {
				const months = integers(value, 1, 12, false);
				if (!months) return null;
				rule.byMonth = months;
				break;
			}
			case 'BYYEARDAY': {
				const days = integers(value, 1, 366, true);
				if (!days) return null;
				rule.byYearDay = days;
				break;
			}
			case 'BYWEEKNO': {
				const weeks = integers(value, 1, 53, true);
				if (!weeks) return null;
				rule.byWeekNo = weeks;
				break;
			}
			case 'BYSETPOS': {
				const positions = integers(value, 1, 366, true);
				if (!positions) return null;
				rule.bySetPos = positions;
				break;
			}
			case 'WKST':
				if (!(weekdays as readonly string[]).includes(value)) return null;
				rule.wkst = value as Weekday;
				break;
			case 'BYHOUR':
			case 'BYMINUTE':
			case 'BYSECOND':
				return null;
			default:
				// X- parts and future ones.
				break;
		}
	}
	if (freq === null || !frequencies.includes(freq)) return null;
	rule.freq = freq as Frequency;
	// RFC 5545 allows week numbers in yearly rules only.
	if (rule.byWeekNo.length && rule.freq !== 'YEARLY') return null;
	return rule;
}

/**
 * `rule` as a stored rule, with `until` already turned into the last day an occurrence may start
 * on; null when it is outside the supported subset.
 */
export function supportedRule(rule: IcsRule, until: IsoDate | null): RecurrenceRule | null {
	if (
		rule.byMonth.length ||
		rule.byYearDay.length ||
		rule.byWeekNo.length ||
		rule.bySetPos.length
	) {
		return null;
	}
	if (
		rule.byDay.length &&
		(rule.freq !== 'WEEKLY' || rule.byDay.some((day) => day.ordinal !== 0))
	) {
		return null;
	}
	if (
		rule.byMonthDay.length &&
		(rule.freq !== 'MONTHLY' || rule.byMonthDay.length > 1 || rule.byMonthDay[0] < 1)
	) {
		return null;
	}
	if (rule.freq === 'WEEKLY' && rule.interval > 1 && rule.wkst !== 'MO') return null;
	return {
		freq: rule.freq,
		interval: rule.interval,
		byDay: sortWeekdays(rule.byDay.map(({ day }) => day)),
		byMonthDay: rule.byMonthDay[0] ?? null,
		count: rule.count,
		until
	};
}

const pad = (value: number) => String(value).padStart(2, '0');

function dateOf(year: number, month: number, day: number): IsoDate | null {
	if (day < 1 || day > daysInMonth(year, month)) return null;
	return `${year}-${pad(month)}-${pad(day)}`;
}

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function parts(date: IsoDate): [number, number, number] {
	return [Number(date.slice(0, 4)), Number(date.slice(5, 7)), Number(date.slice(8, 10))];
}

/** After this many periods without reaching the end, a rule that matches nothing gives up. */
const MAX_PERIODS = 200_000;

/**
 * The start days of a supported rule's occurrences, from `start` on, up to `limit` at the latest.
 * `skipTo` lets an endless rule (no COUNT) jump close to a far range: occurrences before it are
 * left out.
 */
function* ruleDates(
	rule: RecurrenceRule,
	start: IsoDate,
	limit: IsoDate,
	skipTo: IsoDate | null = null
): Generator<IsoDate> {
	// COUNT counts from the start, so a counted rule is walked in full.
	if (rule.count !== null) skipTo = null;
	const last = rule.until !== null && rule.until < limit ? rule.until : limit;
	let produced = 0;
	const emit = (date: IsoDate) => {
		produced++;
		return date;
	};
	if (start > last) return;
	yield emit(start);
	if (rule.count !== null && produced >= rule.count) return;

	const [year, month, day] = parts(start);
	const weekStart = addDays(start, -weekdayIndex(start));
	const days = rule.byDay.length
		? rule.byDay.map((entry) => weekdays.indexOf(entry))
		: [weekdayIndex(start)];
	const monthDay = rule.byMonthDay ?? day;

	let first = 0;
	if (skipTo !== null && skipTo > start) {
		const span = rule.freq === 'DAILY' ? 1 : rule.freq === 'WEEKLY' ? 7 : 0;
		const gap = span
			? Math.floor(daysBetween(rule.freq === 'WEEKLY' ? weekStart : start, skipTo) / span)
			: rule.freq === 'MONTHLY'
				? (parts(skipTo)[0] - year) * 12 + parts(skipTo)[1] - month
				: parts(skipTo)[0] - year;
		first = Math.max(0, Math.floor(gap / rule.interval) - 1);
	}

	for (let period = first; period < first + MAX_PERIODS; period++) {
		const step = period * rule.interval;
		let candidates: (IsoDate | null)[];
		let periodStart: IsoDate;
		switch (rule.freq) {
			case 'DAILY':
				periodStart = addDays(start, step);
				candidates = [periodStart];
				break;
			case 'WEEKLY':
				periodStart = addDays(weekStart, step * 7);
				candidates = days.map((index) => addDays(periodStart, index));
				break;
			case 'MONTHLY': {
				const index = year * 12 + month - 1 + step;
				const [y, m] = [Math.floor(index / 12), (index % 12) + 1];
				periodStart = `${y}-${pad(m)}-01`;
				candidates = [dateOf(y, m, monthDay)];
				break;
			}
			case 'YEARLY':
				periodStart = `${year + step}-01-01`;
				candidates = [dateOf(year + step, month, day)];
				break;
		}
		if (periodStart > last) return;
		for (const date of candidates) {
			if (date === null || date <= start) continue;
			if (date > last) return;
			if (skipTo !== null && date < skipTo) continue;
			yield emit(date);
			if (rule.count !== null && produced >= rule.count) return;
		}
	}
}

/** The timing of a series, as {@link occurrenceDates} reads it. */
export interface SeriesTiming {
	startDate: IsoDate;
	endDate: IsoDate;
	rrule: string | null;
	exDates: readonly IsoDate[];
}

/** At most this many occurrences of one series per query. */
export const OCCURRENCE_CAP = 1000;

/**
 * The start days of the occurrences of `series` that overlap `rangeStart`..`rangeEnd` (inclusive),
 * excluded days left out, the first {@link OCCURRENCE_CAP} at most. An unreadable rule shows the
 * first occurrence alone.
 */
export function occurrenceDates(
	series: SeriesTiming,
	rangeStart: IsoDate,
	rangeEnd: IsoDate,
	cap = OCCURRENCE_CAP
): IsoDate[] {
	const span = daysBetween(series.startDate, series.endDate);
	const excluded = new Set(series.exDates);
	const rule = series.rrule ? parseRule(series.rrule) : null;
	const dates = rule
		? ruleDates(rule, series.startDate, rangeEnd, addDays(rangeStart, -span))
		: [series.startDate];
	const found: IsoDate[] = [];
	for (const date of dates) {
		if (date > rangeEnd) break;
		if (addDays(date, span) < rangeStart || excluded.has(date)) continue;
		found.push(date);
		if (found.length >= cap) break;
	}
	return found;
}

/**
 * The end day of a bounded series' last occurrence, excluded days counted; null for a one-off or
 * a series that never ends. Storage uses it to skip series that end before a range.
 */
export function lastDateOf(series: SeriesTiming): IsoDate | null {
	const rule = series.rrule ? parseRule(series.rrule) : null;
	if (!rule || (rule.count === null && rule.until === null)) return null;
	let last = series.startDate;
	for (const date of ruleDates(rule, series.startDate, '9999-12-31')) last = date;
	return addDays(last, daysBetween(series.startDate, series.endDate));
}

/** At most this many one-offs from one expanded rule. */
export const EXPANSION_CAP = 500;

/**
 * The start days of `rule`'s occurrences that fall in `windowStart`..`windowEnd`, for a rule
 * outside the supported subset. COUNT counts from `start`, whether in the window or not. `until`
 * is the last day an occurrence may start on.
 */
export function expandIcsRule(
	rule: IcsRule,
	start: IsoDate,
	until: IsoDate | null,
	windowStart: IsoDate,
	windowEnd: IsoDate,
	cap = EXPANSION_CAP
): IsoDate[] {
	const last = until !== null && until < windowEnd ? until : windowEnd;
	const found: IsoDate[] = [];
	let produced = 0;
	const take = (date: IsoDate) => {
		produced++;
		if (date >= windowStart && found.length < cap) found.push(date);
		return (rule.count !== null && produced >= rule.count) || found.length >= cap;
	};
	if (start > last || take(start)) return found;

	const [year, month, day] = parts(start);
	const wkst = weekdays.indexOf(rule.wkst);
	const weekStart = addDays(start, -((weekdayIndex(start) - wkst + 7) % 7));
	for (let period = 0; period < MAX_PERIODS; period++) {
		const step = period * rule.interval;
		let periodStart: IsoDate;
		let candidates: IsoDate[];
		switch (rule.freq) {
			case 'DAILY':
				periodStart = addDays(start, step);
				candidates = [periodStart].filter((date) => matchesLimits(rule, date, true));
				break;
			case 'WEEKLY': {
				periodStart = addDays(weekStart, step * 7);
				const days = rule.byDay.length
					? rule.byDay.map(({ day: weekday }) => weekdays.indexOf(weekday))
					: [weekdayIndex(start)];
				candidates = Array.from({ length: 7 }, (_, offset) => addDays(periodStart, offset))
					.filter((date) => days.includes(weekdayIndex(date)))
					.filter((date) => !rule.byMonth.length || rule.byMonth.includes(parts(date)[1]));
				break;
			}
			case 'MONTHLY': {
				const index = year * 12 + month - 1 + step;
				const [y, m] = [Math.floor(index / 12), (index % 12) + 1];
				periodStart = `${y}-${pad(m)}-01`;
				candidates =
					rule.byMonth.length && !rule.byMonth.includes(m) ? [] : monthDays(rule, y, m, day);
				break;
			}
			case 'YEARLY':
				periodStart = `${year + step}-01-01`;
				candidates = yearDays(rule, year + step, start);
				break;
		}
		if (periodStart > last) break;
		for (const date of setPositions(rule, [...new Set(candidates)].sort())) {
			if (date <= start) continue;
			if (date > last) return found;
			if (take(date)) return found;
		}
	}
	return found;
}

/** Whether `date` passes BYMONTH, BYMONTHDAY, BYYEARDAY and, when `weekdaysToo`, BYDAY. */
function matchesLimits(rule: IcsRule, date: IsoDate, weekdaysToo: boolean): boolean {
	const [year, month, day] = parts(date);
	if (rule.byMonth.length && !rule.byMonth.includes(month)) return false;
	if (rule.byMonthDay.length) {
		const length = daysInMonth(year, month);
		if (!rule.byMonthDay.some((value) => (value > 0 ? value : length + value + 1) === day))
			return false;
	}
	if (rule.byYearDay.length) {
		const ordinal = daysBetween(`${year}-01-01`, date) + 1;
		const length = daysBetween(`${year}-01-01`, `${year + 1}-01-01`);
		if (!rule.byYearDay.some((value) => (value > 0 ? value : length + value + 1) === ordinal)) {
			return false;
		}
	}
	if (weekdaysToo && rule.byDay.length) {
		const weekday = weekdays[weekdayIndex(date)];
		if (!rule.byDay.some((entry) => entry.day === weekday)) return false;
	}
	return true;
}

/** The days `byDay` picks between `first` and `last`; ordinals count within that stretch. */
function weekdaysBetween(byDay: readonly IcsWeekday[], first: IsoDate, last: IsoDate): IsoDate[] {
	const length = daysBetween(first, last) + 1;
	const all = Array.from({ length }, (_, offset) => addDays(first, offset));
	return byDay.flatMap(({ ordinal, day }) => {
		const matching = all.filter((date) => weekdays[weekdayIndex(date)] === day);
		if (ordinal === 0) return matching;
		const picked = ordinal > 0 ? matching[ordinal - 1] : matching[matching.length + ordinal];
		return picked ? [picked] : [];
	});
}

function monthDays(rule: IcsRule, year: number, month: number, startDay: number): IsoDate[] {
	const length = daysInMonth(year, month);
	const first = `${year}-${pad(month)}-01`;
	const last = `${year}-${pad(month)}-${pad(length)}`;
	if (rule.byDay.length) {
		return weekdaysBetween(rule.byDay, first, last).filter((date) =>
			matchesLimits({ ...rule, byMonth: [], byYearDay: [] }, date, false)
		);
	}
	if (rule.byMonthDay.length) {
		return rule.byMonthDay
			.map((value) => (value > 0 ? value : length + value + 1))
			.map((value) => dateOf(year, month, value))
			.filter((date): date is IsoDate => date !== null);
	}
	const date = dateOf(year, month, startDay);
	return date ? [date] : [];
}

/**
 * The days of week `number` of `year`, counting back from the last week when negative. Week 1 is
 * the first that has at least four days in the year, weeks starting on `wkst`.
 */
function weekOfYear(year: number, number: number, wkst: number): IsoDate[] {
	const firstWeek = (of: number) => {
		const janFirst = `${of}-01-01`;
		const weekStart = addDays(janFirst, -((weekdayIndex(janFirst) - wkst + 7) % 7));
		return daysBetween(weekStart, janFirst) <= 3 ? weekStart : addDays(weekStart, 7);
	};
	const first = firstWeek(year);
	const weeks = daysBetween(first, firstWeek(year + 1)) / 7;
	const index = number > 0 ? number - 1 : weeks + number;
	if (index < 0 || index >= weeks) return [];
	return Array.from({ length: 7 }, (_, offset) => addDays(first, index * 7 + offset));
}

function yearDays(rule: IcsRule, year: number, start: IsoDate): IsoDate[] {
	const [, startMonth, startDay] = parts(start);
	if (rule.byWeekNo.length) {
		const days = rule.byDay.length
			? rule.byDay.map(({ day }) => weekdays.indexOf(day))
			: [weekdayIndex(start)];
		const wkst = weekdays.indexOf(rule.wkst);
		return rule.byWeekNo
			.flatMap((number) => weekOfYear(year, number, wkst))
			.filter((date) => days.includes(weekdayIndex(date)) && matchesLimits(rule, date, false));
	}
	if (rule.byYearDay.length) {
		const first = `${year}-01-01`;
		const length = daysBetween(first, `${year + 1}-01-01`);
		return rule.byYearDay
			.map((value) => (value > 0 ? value : length + value + 1))
			.filter((ordinal) => ordinal >= 1 && ordinal <= length)
			.map((ordinal) => addDays(first, ordinal - 1))
			.filter((date) => matchesLimits({ ...rule, byYearDay: [] }, date, true));
	}
	if (rule.byDay.length && !rule.byMonth.length && !rule.byMonthDay.length) {
		return weekdaysBetween(rule.byDay, `${year}-01-01`, `${year}-12-31`);
	}
	const months = rule.byMonth.length
		? rule.byMonth
		: rule.byMonthDay.length || rule.byDay.length
			? Array.from({ length: 12 }, (_, index) => index + 1)
			: [startMonth];
	return months.flatMap((month) =>
		rule.byDay.length || rule.byMonthDay.length
			? monthDays(rule, year, month, startDay)
			: (dateOf(year, month, startDay) ?? [])
	);
}

/** BYSETPOS: the 1st, 2nd or, counting back, -1st of a period's sorted days. */
function setPositions(rule: IcsRule, days: IsoDate[]): IsoDate[] {
	if (!rule.bySetPos.length) return days;
	const picked = rule.bySetPos
		.map((position) => (position > 0 ? days[position - 1] : days[days.length + position]))
		.filter((date): date is IsoDate => date !== undefined);
	return [...new Set(picked)].sort();
}
