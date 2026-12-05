import { beforeEach, describe, expect, it } from 'vitest';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { detailKind, detailTime, kindLabel, timeRange } from './format.ts';
import type { ExamEvent } from './model.ts';

function examDate(fields: Partial<ExamEvent> = {}): ExamEvent {
	return {
		id: 'pubexam_10865_50172_8_1',
		source: 'exam',
		date: '2027-01-19',
		start: 9 * 60,
		end: 9 * 60,
		title: 'ALGEBRA LINEARE E GEOMETRIA',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: 'E3101Q132',
		examTypeLabel: 'Scritto',
		bookingPosition: null,
		bookedAt: null,
		cancellableUntil: null,
		allDay: true,
		listing: {
			time: '09:00',
			enrolFrom: '2026-12-20',
			enrolTo: '2027-01-16',
			teachers: ['BORGHESI SIMONE'],
			cdsId: 10865,
			adId: 50172,
			appId: 8
		},
		...fields
	};
}

beforeEach(() => {
	overwriteGetLocale(() => 'it');
});

describe('an exam date of the public page, as the calendar words it', () => {
	it('is a date, not a booking', () => {
		expect(kindLabel(examDate())).toBe('Data d’esame · Scritto');
		expect(detailKind(examDate({ examTypeLabel: null }))).toBe('Data d’esame');
	});

	it('fills its day and says when it starts', () => {
		expect(timeRange(examDate())).toBe('Tutto il giorno');
		expect(detailTime(examDate())).toBe('Inizio alle 09:00');
		const listing = { ...examDate().listing!, time: null };
		expect(detailTime(examDate({ listing }))).toBe('Tutto il giorno');
	});
});
