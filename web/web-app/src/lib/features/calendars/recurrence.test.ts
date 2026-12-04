import { describe, expect, it } from 'vitest';
import { fixtureJson } from '#lib/testing/fixtures.ts';
import {
	expandIcsRule,
	formatRule,
	lastDateOf,
	occurrenceDates,
	parseRule,
	readIcsRule,
	supportedRule,
	type SeriesTiming
} from './recurrence.ts';

interface Case {
	name: string;
	series: SeriesTiming;
	rangeStart: string;
	rangeEnd: string;
	expected?: string[];
	expectedCount?: number;
	expectedFirst?: string;
	expectedLast?: string;
	lastDate: string | null;
}

const { cases } = fixtureJson<{ cases: Case[] }>('calendar/recurrence/cases.json');

describe('occurrenceDates on the shared cases', () => {
	it.each(cases.map((entry) => [entry.name, entry] as const))('%s', (_, entry) => {
		const dates = occurrenceDates(entry.series, entry.rangeStart, entry.rangeEnd);
		if (entry.expected) {
			expect(dates).toEqual(entry.expected);
		} else {
			expect(dates).toHaveLength(entry.expectedCount!);
			expect(dates[0]).toBe(entry.expectedFirst);
			expect(dates.at(-1)).toBe(entry.expectedLast);
		}
		expect(lastDateOf(entry.series)).toBe(entry.lastDate);
	});
});

interface ExpandCase {
	name: string;
	start: string;
	rrule: string;
	windowStart: string;
	windowEnd: string;
	kept?: boolean;
	expected?: string[];
	invalid?: boolean;
}

const expandCases = fixtureJson<{ cases: ExpandCase[] }>(
	'calendar/recurrence/expand-cases.json'
).cases;

describe('imported rules on the shared cases', () => {
	it.each(expandCases.map((entry) => [entry.name, entry] as const))('%s', (_, entry) => {
		const rule = readIcsRule(entry.rrule);
		if (entry.invalid) {
			expect(rule).toBeNull();
			return;
		}
		expect(rule).not.toBeNull();
		const until = rule!.until
			? `${rule!.until.slice(0, 4)}-${rule!.until.slice(4, 6)}-${rule!.until.slice(6, 8)}`
			: null;
		expect(supportedRule(rule!, until) !== null).toBe(entry.kept);
		const dates = expandIcsRule(
			rule!,
			entry.start,
			until,
			entry.windowStart,
			entry.windowEnd,
			Number.POSITIVE_INFINITY
		);
		expect(dates).toEqual(entry.expected);
	});
});

describe('stored rules', () => {
	it('round-trip in the canonical order', () => {
		for (const text of [
			'FREQ=WEEKLY;BYDAY=MO,WE;UNTIL=20261216',
			'FREQ=WEEKLY;INTERVAL=2;BYDAY=FR;COUNT=5',
			'FREQ=MONTHLY;BYMONTHDAY=31',
			'FREQ=YEARLY'
		]) {
			expect(formatRule(parseRule(text)!)).toBe(text);
		}
		expect(formatRule(parseRule('until=20261231;byday=FR,MO;freq=weekly;interval=1')!)).toBe(
			'FREQ=WEEKLY;BYDAY=MO,FR;UNTIL=20261231'
		);
	});

	it('refuse what is outside the subset', () => {
		for (const text of [
			'FREQ=MONTHLY;BYDAY=-1FR',
			'FREQ=MONTHLY;BYMONTHDAY=1,15',
			'FREQ=YEARLY;BYMONTH=3',
			'FREQ=WEEKLY;INTERVAL=2;WKST=SU',
			'FREQ=HOURLY',
			'FREQ=WEEKLY;UNTIL=20261216T080000Z',
			'COUNT=3'
		]) {
			expect(parseRule(text), text).toBeNull();
		}
	});

	it('show the first occurrence alone when unreadable', () => {
		const series = {
			startDate: '2026-10-05',
			endDate: '2026-10-05',
			rrule: 'nonsense',
			exDates: []
		};
		expect(occurrenceDates(series, '2026-10-01', '2026-12-31')).toEqual(['2026-10-05']);
	});

	it('jump to a far range without walking every day', () => {
		const series = {
			startDate: '1990-01-01',
			endDate: '1990-01-01',
			rrule: 'FREQ=DAILY',
			exDates: []
		};
		expect(occurrenceDates(series, '2030-06-01', '2030-06-03')).toEqual([
			'2030-06-01',
			'2030-06-02',
			'2030-06-03'
		]);
	});

	it('give up on a rule that matches no day', () => {
		const series = {
			startDate: '2026-02-01',
			endDate: '2026-02-01',
			rrule: 'FREQ=MONTHLY;INTERVAL=12;BYMONTHDAY=30;COUNT=2',
			exDates: []
		};
		expect(occurrenceDates(series, '2026-01-01', '2027-12-31')).toEqual(['2026-02-01']);
	});
});

describe('expandIcsRule', () => {
	const expand = (rule: string, start: string, until: string | null = null) =>
		expandIcsRule(readIcsRule(rule)!, start, until, '2026-01-01', '2028-12-31');

	it('picks the nth weekday of the month and of the year', () => {
		expect(expand('FREQ=MONTHLY;BYDAY=2TU;COUNT=3', '2026-10-13')).toEqual([
			'2026-10-13',
			'2026-11-10',
			'2026-12-08'
		]);
		expect(expand('FREQ=YEARLY;BYDAY=1MO;COUNT=2', '2026-01-05')).toEqual([
			'2026-01-05',
			'2027-01-04'
		]);
	});

	it('limits days by month and by day of the year', () => {
		expect(expand('FREQ=DAILY;BYMONTH=2;COUNT=3', '2027-01-30')).toEqual([
			'2027-01-30',
			'2027-02-01',
			'2027-02-02'
		]);
		expect(expand('FREQ=YEARLY;BYYEARDAY=1,-1;COUNT=3', '2026-01-01')).toEqual([
			'2026-01-01',
			'2026-12-31',
			'2027-01-01'
		]);
	});

	it('stops at UNTIL and keeps only the window', () => {
		expect(expand('FREQ=MONTHLY;BYMONTHDAY=-1', '2025-10-31', '2026-03-01')).toEqual([
			'2026-01-31',
			'2026-02-28'
		]);
	});
});
