import { beforeEach, describe, expect, it } from 'vitest';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import {
	detailKind,
	detailTime,
	kindLabel,
	overflowLabel,
	overflowHeading,
	timeRange
} from './format.ts';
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

describe('the list a "+N" opens, and the "+N" itself', () => {
	const range = { start: 10 * 60, end: 12 * 60 };

	it('heads a pile with its count over its day and hours', () => {
		expect(overflowHeading(5, '2026-11-02', range)).toEqual({
			title: '5 impegni',
			subtitle: 'Lunedì 2 novembre · 10:00–12:00'
		});
		expect(overflowHeading(1, '2026-11-02', { start: 600, end: 600 })).toEqual({
			title: '1 impegno',
			subtitle: 'Lunedì 2 novembre · 10:00'
		});
		overwriteGetLocale(() => 'en');
		expect(overflowHeading(5, '2026-11-02', range)).toEqual({
			title: '5 events',
			subtitle: 'Monday 2 November · 10:00–12:00'
		});
	});

	it('heads a month\u2019s day with its count over the day alone', () => {
		expect(overflowHeading(7, '2026-11-02')).toEqual({
			title: '7 impegni',
			subtitle: 'Lunedì 2 novembre'
		});
		overwriteGetLocale(() => 'en');
		expect(overflowHeading(1, '2026-11-02')).toEqual({
			title: '1 event',
			subtitle: 'Monday 2 November'
		});
	});

	it('reads the "+N" starting with what it shows, then the hours of what it counts', () => {
		expect(overflowLabel(3, range)).toBe('+3 altri, dalle 10:00 alle 12:00');
		expect(overflowLabel(1, { start: 1439, end: 1439 })).toBe('+1 altro, alle 23:59');
		overwriteGetLocale(() => 'en');
		expect(overflowLabel(3, range)).toBe('+3 more, from 10:00 to 12:00');
	});
});
