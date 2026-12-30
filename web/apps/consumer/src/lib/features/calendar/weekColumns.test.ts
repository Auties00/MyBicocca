import { describe, expect, it } from 'vitest';
import { monthWeeks, weekDays, type IsoDate } from '#lib/format/days.ts';
import type { CalendarEvent } from './model.ts';
import { EMPTY_WEEKEND, weekendWeight } from './weekColumns.ts';

const event = {} as CalendarEvent;
const on = (...days: IsoDate[]) => new Map(days.map((day) => [day, [event]] as const));

describe('weekendWeight', () => {
	const week = weekDays('2026-11-18');

	it('narrows the weekend while nothing is on it', () => {
		expect(weekendWeight(week, new Map())).toBe(EMPTY_WEEKEND);
		expect(weekendWeight(week, on('2026-11-18'))).toBe(EMPTY_WEEKEND);
	});

	it('gives both days a full column when one of them has an event', () => {
		expect(weekendWeight(week, on('2026-11-21'))).toBe(1);
		expect(weekendWeight(week, on('2026-11-22'))).toBe(1);
	});

	it('over a month, one event on any Saturday widens every weekend', () => {
		expect(weekendWeight(monthWeeks('2026-11').flat(), on('2026-11-28'))).toBe(1);
	});
});
