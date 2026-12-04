import { beforeEach, describe, expect, it } from 'vitest';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { detailKind, detailTime, kindLabel, timeRange } from './format.ts';
import type { UserEvent } from './model.ts';

const SERIES = '0b7c2c3e-5d0a-4a43-9f3e-1d5a6c7b8e9f';

function user(fields: Partial<UserEvent> = {}): UserEvent {
	return {
		id: `user_${SERIES}_20261204`,
		source: 'user',
		date: '2026-12-04',
		start: 17 * 60,
		end: 19 * 60,
		title: 'Studio Algoritmi',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: null,
		calendarId: SERIES,
		calendarName: 'Studio',
		seriesId: SERIES,
		occurrenceId: `user_${SERIES}_20261204`,
		allDay: false,
		recurring: false,
		continuesBefore: false,
		continuesAfter: false,
		firstDate: '2026-12-04',
		lastDate: '2026-12-04',
		startTime: '17:00',
		endTime: '19:00',
		notes: null,
		url: null,
		courseName: null,
		...fields
	};
}

beforeEach(() => overwriteGetLocale(() => 'it'));

describe('the user events, as the calendar words them', () => {
	it('names the calendar on cards, unless the title already does', () => {
		expect(kindLabel(user())).toBe('Studio');
		expect(kindLabel(user({ title: 'Palestra', calendarName: 'palestra' }))).toBe('Evento');
	});

	it('says whether the event repeats in the detail', () => {
		expect(detailKind(user())).toBe('Evento');
		expect(detailKind(user({ recurring: true }))).toBe('Evento ricorrente');
	});

	it('words the time of all-day, multi-day and point-in-time events', () => {
		expect(detailTime(user())).toBe('17:00–19:00 · 2 h');
		expect(timeRange(user({ allDay: true, start: 0, end: 1440 }))).toBe('Tutto il giorno');
		expect(detailTime(user({ allDay: true, startTime: null, endTime: null }))).toBe(
			'Tutto il giorno'
		);
		expect(detailTime(user({ start: 600, end: 600 }))).toBe('10:00');
		expect(
			detailTime(
				user({ firstDate: '2026-12-04', lastDate: '2026-12-05', endTime: '02:00', end: 1440 })
			)
		).toBe('Ven 4 dic, 17:00 – Sab 5 dic, 02:00');
		expect(
			detailTime(
				user({
					allDay: true,
					firstDate: '2026-12-07',
					lastDate: '2026-12-09',
					startTime: null,
					endTime: null
				})
			)
		).toBe('Lun 7 dic – Mer 9 dic');
	});
});
