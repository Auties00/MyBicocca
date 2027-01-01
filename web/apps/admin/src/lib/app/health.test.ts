import type { ServiceReport, Tally } from '@mybicocca/lab-server/protocol';
import { expect, test } from 'vitest';
import { byHealth, everyDay, everyHour, lastDays, stateOf, usedPerDay } from './health.ts';
import { duration, percent } from './words.ts';

const HOUR = 3_600_000;
const NOW = Date.UTC(2026, 11, 31, 14, 20);
/** One that began `ago` hours before the one that runs. */
const hour = (ago: number, all: number, failed: number, hit = failed): Tally => ({
	at: Math.floor(NOW / HOUR) * HOUR - ago * HOUR,
	all,
	failed,
	installs: all,
	hit
});
const report = (...hours: Tally[]): ServiceReport => ({
	service: 'x',
	hours,
	days: [],
	medianMs: null,
	faults: []
});
const health = (...hours: Tally[]) => stateOf(report(...hours), NOW).health;

test('a service is judged by the last two hours, and by enough installs', () => {
	expect(health()).toBe('quiet');
	expect(health(hour(5, 100, 90))).toBe('quiet');
	expect(health(hour(1, 100, 2))).toBe('works');
	expect(health(hour(1, 100, 30))).toBe('troubled');
	expect(health(hour(0, 100, 60))).toBe('down');
	// One phone that tries again and again, and a handful of failures at night.
	expect(health(hour(0, 100, 60, 1))).toBe('works');
	expect(health(hour(0, 4, 4))).toBe('works');
});

test('trouble is told from the hour it began', () => {
	const since = (...hours: Tally[]) => stateOf(report(...hours), NOW).sinceMs;
	expect(since(hour(4, 50, 0), hour(3, 50, 40), hour(2, 50, 30), hour(1, 50, 40))).toBe(
		hour(3, 0, 0).at
	);
	// It may just have got better.
	expect(since(hour(3, 50, 0), hour(1, 50, 40), hour(0, 10, 0))).toBe(hour(1, 0, 0).at);
	expect(since(hour(1, 50, 0))).toBeNull();
});

test('the worst come first, then those that are asked the most', () => {
	const named = (service: string, ...hours: Tally[]) => ({ ...report(...hours), service });
	const reports = [
		named('quiet'),
		named('small', hour(1, 10, 0)),
		named('big', hour(1, 90, 0)),
		named('troubled', hour(1, 40, 10)),
		named('down', hour(1, 20, 19))
	];
	expect(byHealth(reports, NOW).map((r) => r.report.service)).toEqual([
		'down',
		'troubled',
		'big',
		'small',
		'quiet'
	]);
});

test('hours and days without requests are filled in', () => {
	const hours = everyHour([hour(1, 7, 1)], 3, NOW);
	expect(hours.map((h) => h.all)).toEqual([0, 7, 0]);
	// Rome is an hour ahead, so its last day of the year began in UTC's day before.
	expect(lastDays(3, Date.UTC(2026, 11, 30, 23, 30))).toEqual([
		'2026-12-29',
		'2026-12-30',
		'2026-12-31'
	]);
	expect(everyDay([{ ...hour(0, 5, 0), at: '2026-12-30' }], 2, NOW).map((d) => d.all)).toEqual([
		5, 0
	]);
});

test('shares never hide what happened, and times stay short', () => {
	expect([percent(0, 0), percent(0, 9), percent(1, 9999), percent(9999, 10_000)]).toEqual([
		'–',
		'0%',
		'<0.1%',
		'>99.9%'
	]);
	expect([percent(1, 250), percent(44, 100), percent(12, 12)]).toEqual(['0.4%', '44%', '100%']);
	expect([duration(341.6), duration(1240), duration(30_400)]).toEqual(['342 ms', '1.2 s', '30 s']);
});

test('days without use count as none, and today is left out', () => {
	const on = (day: string, android: number) => ({ day, android, ios: 1, web: 0 });
	const used = usedPerDay(
		[on('2026-12-27', 3), on('2026-12-30', 5), on('2026-12-31', 9)],
		Date.UTC(2026, 11, 31, 12)
	);
	expect(used).toHaveLength(29);
	expect(used.slice(-5)).toEqual([0, 4, 0, 0, 6]);
});
