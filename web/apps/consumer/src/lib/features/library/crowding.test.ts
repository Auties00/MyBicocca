import type { AffluencesLiveData } from '@mybicocca/data-api/affluences';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '#lib/format/days.ts';
import {
	crowdingHistory,
	crowdingWeek,
	halfHours,
	hourTicks,
	rememberForecast
} from './crowding.ts';
import type { DayHours, ForecastSlot, LiveStatus } from './model.ts';

const at = (hour: number, minute = 0) => hour * 60 + minute;
const slot = (start: number, end: number, occupancy: number): ForecastSlot => ({
	start,
	end,
	occupancy
});

const THURSDAY = '2026-06-18';
const MONDAY = '2026-06-15';

const status = (open: boolean, occupancy: number | null): LiveStatus => ({
	open,
	occupancy,
	closes: undefined,
	opens: undefined,
	text: null
});

const hours = (closed: string[] = []): DayHours[] =>
	Array.from({ length: 7 }, (_, index) => {
		const day = addDays(MONDAY, index);
		return {
			day,
			today: day === THURSDAY,
			ranges: closed.includes(day) ? [] : [{ open: at(8, 30), close: at(22) }]
		};
	});

const stored = new Map<string, string>();
beforeEach(() => {
	stored.clear();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => stored.set(key, value)
	});
});

/** A live answer as Affluences sends it: today's day of forecasts, with its whole-day summary. */
function live(day: string, ranges: [string, string, number][]): AffluencesLiveData {
	const entry = (hourRange: string[], occupancyPercentage: number) => ({
		hourRange,
		occupancyPercentage
	});
	return {
		todayForecasts: [],
		forecasts: [
			{
				day,
				todayOffset: 0,
				forecasts: [
					entry([], 40),
					...ranges.map(([from, to, occupancy]) =>
						entry([`${day} ${from}:00`, `${day} ${to}:00`], occupancy)
					)
				]
			}
		]
	} as unknown as AffluencesLiveData;
}

describe('the half hours of a day', () => {
	it('cuts uneven slots alike and leaves the gaps without a figure', () => {
		const buckets = halfHours(
			[slot(at(8, 30), at(9, 30), 20), slot(at(9, 30), at(10), 35), slot(at(20), at(21), 0)],
			[{ open: at(8, 30), close: at(22) }]
		);
		expect(buckets).toHaveLength(27);
		const of = (start: number) => buckets.find((bucket) => bucket.start === start)?.occupancy;
		expect(of(at(9))).toBe(20);
		expect(of(at(9, 30))).toBe(35);
		expect(of(at(10))).toBeNull();
		expect(of(at(20, 30))).toBe(0);
		expect(of(at(21))).toBeNull();
	});

	it('ends the last one at closing time, midnight included', () => {
		const saturday = halfHours([slot(at(9), at(14), 30)], [{ open: at(9), close: at(13, 45) }]);
		expect(saturday).toHaveLength(10);
		expect(saturday.at(-1)).toEqual({ start: at(13, 30), end: at(13, 45), occupancy: 30 });
		expect(halfHours([slot(at(22), at(24), 5)], [{ open: at(22), close: 0 }])).toHaveLength(4);
	});

	it('spans the forecast itself without opening hours, and nothing without either', () => {
		expect(halfHours([slot(at(9), at(10), 30)])).toHaveLength(2);
		expect(halfHours([])).toEqual([]);
	});
});

describe('the time axis', () => {
	const ticks = (open: number, close: number) => {
		return hourTicks(halfHours([slot(open, close, 10)])).map((tick) => tick.time / 60);
	};

	it('names whole hours, fewer on a long day', () => {
		expect(ticks(at(9), at(12, 30))).toEqual([9, 10, 11, 12]);
		expect(ticks(at(8, 30), at(17))).toEqual([9, 11, 13, 15]);
		expect(ticks(at(8, 30), at(22))).toEqual([9, 12, 15, 18, 21]);
	});

	it('names them for a library that opens at a quarter to', () => {
		expect(ticks(at(8, 45), at(19))).toEqual([9, 12, 15, 18]);
		expect(hourTicks(halfHours([slot(at(8, 45), at(10), 10)]))).toEqual([
			{ index: 0, time: at(9) }
		]);
	});
});

describe('the week', () => {
	const today = { day: THURSDAY, slots: [slot(at(8, 30), at(12), 50), slot(at(12), at(14), 80)] };
	const history = [{ day: MONDAY, slots: [slot(at(9), at(12), 30)] }];
	const week = (changes: Partial<Parameters<typeof crowdingWeek>[0]> = {}) =>
		crowdingWeek({
			today: THURSDAY,
			now: at(10, 10),
			status: status(true, 64),
			answered: { day: THURSDAY, minutes: at(10, 9), live: true },
			forecast: today,
			hours: hours([addDays(MONDAY, 6)]),
			history,
			...changes
		});

	it('shows today live, the days seen before, and says which are closed or not known yet', () => {
		const days = week();
		expect(days.map((day) => day.state)).toEqual([
			'data',
			'unavailable',
			'unavailable',
			'data',
			'unavailable',
			'unavailable',
			'closed'
		]);
		expect(days[3]).toMatchObject({
			today: true,
			source: THURSDAY,
			reading: { index: 3, occupancy: 64, minutes: at(10, 10), live: true },
			peak: { start: at(12), occupancy: 80 }
		});
		expect(days[0]).toMatchObject({ today: false, source: MONDAY, reading: undefined });
	});

	it('marks nothing as live while the library is closed or gives no figure', () => {
		expect(week({ status: status(false, 64) })[3]).toMatchObject({ reading: undefined });
		expect(week({ status: status(true, null) })[3]).toMatchObject({ reading: undefined });
		expect(week({ status: undefined })[3]).toMatchObject({ reading: undefined });
	});

	it('says of an answer kept from this morning when it was, never that it is live', () => {
		const answered = { day: THURSDAY, minutes: at(9, 5), live: false };
		expect(week({ now: at(12, 10), answered })[3]).toMatchObject({
			reading: { index: 1, occupancy: 64, minutes: at(9, 5), live: false }
		});
	});

	it('leaves yesterday’s answer to yesterday', () => {
		const tuesday = addDays(MONDAY, 1);
		const lastTuesday = { day: addDays(tuesday, -7), slots: [slot(at(9), at(12), 10)] };
		const monday = history[0];
		const days = week({
			today: tuesday,
			answered: { day: MONDAY, minutes: at(10, 5), live: false },
			forecast: monday,
			history: [monday, lastTuesday]
		});
		expect(days[1]).toMatchObject({ source: lastTuesday.day, reading: undefined });
		expect(days[0]).toMatchObject({
			source: MONDAY,
			reading: { occupancy: 64, minutes: at(10, 5), live: false }
		});
		const closed = week({
			today: tuesday,
			answered: { day: MONDAY, minutes: at(10, 5), live: false },
			forecast: monday,
			hours: hours([tuesday]),
			history: []
		});
		expect(closed[1].state).toBe('closed');
	});

	it('falls back on what it saw earlier today, or last week, when the forecast is missing', () => {
		const lastWeek = { day: addDays(THURSDAY, -7), slots: today.slots };
		const days = week({
			forecast: undefined,
			history: [undefined, undefined, undefined, lastWeek]
		});
		expect(days[3]).toMatchObject({ state: 'data', source: addDays(THURSDAY, -7) });
	});

	it('trusts the timetable over an older forecast, but not over a library that is open', () => {
		const holiday = { forecast: undefined, hours: hours([THURSDAY, MONDAY]) };
		const days = week({ ...holiday, status: status(false, null) });
		expect(days[0].state).toBe('closed');
		expect(days[3].state).toBe('closed');
		expect(week({ ...holiday, status: status(true, 20) })[3].state).toBe('unavailable');
		expect(week({ hours: hours([THURSDAY]) })[3].state).toBe('data');
	});
});

describe('what the device remembers', () => {
	const day = (weeks: number) => addDays(THURSDAY, 7 * weeks);

	it('keeps the latest forecast of each weekday, library by library', () => {
		rememberForecast('a', live(day(-1), [['09:00', '10:00', 10]]));
		rememberForecast('a', live(THURSDAY, [['09:00', '10:00', 70]]));
		rememberForecast('b', live(addDays(THURSDAY, 1), [['09:00', '10:00', 5]]));
		const history = crowdingHistory('a', THURSDAY);
		expect(history).toHaveLength(7);
		expect(history[3]).toEqual({ day: THURSDAY, slots: [slot(at(9), at(10), 70)] });
		expect(history[4]).toBeUndefined();
		expect(crowdingHistory('b', addDays(THURSDAY, 1))[4]?.slots[0].occupancy).toBe(5);
	});

	it('keeps the start of the day when a later answer has only the rest', () => {
		rememberForecast(
			'a',
			live(THURSDAY, [
				['09:00', '12:00', 10],
				['12:00', '14:00', 40]
			])
		);
		rememberForecast('a', live(THURSDAY, [['11:00', '14:00', 60]]));
		expect(crowdingHistory('a', THURSDAY)[3]?.slots).toEqual([
			slot(at(9), at(11), 10),
			slot(at(11), at(14), 60)
		]);
	});

	it('forgets a forecast after four weeks', () => {
		rememberForecast('a', live(THURSDAY, [['09:00', '10:00', 10]]));
		expect(crowdingHistory('a', day(4))[3]).toBeDefined();
		expect(crowdingHistory('a', addDays(day(4), 1))[3]).toBeUndefined();
	});

	it('leaves out an answer without a forecast and anything it cannot read', () => {
		rememberForecast('a', live(THURSDAY, []));
		expect(stored.size).toBe(0);
		for (const text of ['{', 'null', '[1]', '{"a":7}', '{"a":[null,{"day":"x","slots":[]}]}']) {
			stored.set('mybicocca:library-crowding', text);
			expect(crowdingHistory('a', THURSDAY).filter(Boolean)).toEqual([]);
			rememberForecast('a', live(THURSDAY, [['09:00', '10:00', 10]]));
			expect(crowdingHistory('a', THURSDAY)[3]).toBeDefined();
		}
	});

	it('works without storage', () => {
		vi.stubGlobal('localStorage', {
			getItem: () => {
				throw new Error('blocked');
			},
			setItem: () => {
				throw new Error('blocked');
			}
		});
		rememberForecast('a', live(THURSDAY, [['09:00', '10:00', 10]]));
		expect(crowdingHistory('a', THURSDAY).filter(Boolean)).toEqual([]);
	});
});
