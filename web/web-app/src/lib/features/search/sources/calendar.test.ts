import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserEvent } from '#lib/features/calendar/model.ts';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';

vi.mock('$app/paths', () => ({ resolve: (path: string) => `/${path}` }));

const { userEventDocs } = await import('./calendar.ts');

const SERIES = '0b7c2c3e-5d0a-4a43-9f3e-1d5a6c7b8e9f';

function piece(date: string, fields: Partial<UserEvent> = {}): UserEvent {
	return {
		id: `user_${SERIES}_${date.replaceAll('-', '')}`,
		source: 'user',
		date,
		start: 0,
		end: 24 * 60,
		title: 'Gita a Torino',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: null,
		calendarId: SERIES,
		calendarName: 'Personale',
		seriesId: SERIES,
		occurrenceId: `user_${SERIES}_20261203`,
		allDay: true,
		recurring: false,
		continuesBefore: date > '2026-12-03',
		continuesAfter: date < '2026-12-05',
		firstDate: '2026-12-03',
		lastDate: '2026-12-05',
		startTime: null,
		endTime: null,
		notes: null,
		url: null,
		courseName: null,
		...fields
	};
}

beforeEach(() => overwriteGetLocale(() => 'it'));

describe('userEventDocs', () => {
	it('finds an event under way, once, on its day today', () => {
		const days = ['2026-12-03', '2026-12-04', '2026-12-05'].map((date) => piece(date));
		const docs = userEventDocs(days, { date: '2026-12-04', minutes: 600 });
		expect(docs.map(({ item }) => item.href)).toEqual([
			`/calendar?date=2026-12-04&event=user_${SERIES}_20261204`
		]);
		expect(docs[0].item.subtitle).toContain('Personale');
	});

	it('leaves out what is over or cancelled', () => {
		const past = piece('2026-12-04', { allDay: false, start: 540, end: 600 });
		const cancelled = piece('2026-12-05', { cancelled: true });
		expect(userEventDocs([past, cancelled], { date: '2026-12-04', minutes: 660 })).toEqual([]);
	});
});
