import { describe, expect, it, vi } from 'vitest';
import type { CalendarEvent, ExamEvent, LessonEvent } from '#lib/features/calendar/model.ts';

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: undefined, accounts: [] } }));

const { moodleActivityCode, unionFeeds } = await import('./feeds.ts');

const lesson = (id: string, title = 'Basi di Dati'): LessonEvent => ({
	id,
	source: 'lesson',
	date: '2026-12-09',
	start: 600,
	end: 720,
	title,
	shortLabel: null,
	location: null,
	cancelled: false,
	activityCode: null,
	subjectCode: null,
	partition: null,
	teachers: []
});

const exam = (id: string, listing?: ExamEvent['listing']): ExamEvent => ({
	id,
	source: 'exam',
	date: '2027-01-19',
	start: 540,
	end: listing ? 540 : 660,
	title: 'Algebra',
	shortLabel: null,
	location: null,
	cancelled: false,
	activityCode: 'E3101Q132',
	examTypeLabel: 'Scritto',
	bookingPosition: listing ? null : 4,
	bookedAt: null,
	cancellableUntil: null,
	...(listing ? { allDay: true, listing } : {})
});

const feeds = (entries: Record<string, CalendarEvent[]>) => new Map(Object.entries(entries));

describe('unionFeeds', () => {
	it('shows a lesson two calendars share once, in the first shown calendar', () => {
		const union = unionFeeds(
			feeds({
				'career:2/lesson': [lesson('lesson_1')],
				'folder:f/lesson': [lesson('lesson_1'), lesson('lesson_2', 'Reti')]
			}),
			[
				{ id: 'career:2/lesson', visible: true },
				{ id: 'folder:f/lesson', visible: true }
			]
		);
		expect(union.shown.map((event) => event.id)).toEqual(['lesson_1', 'lesson_2']);
		expect(union.owners.get('lesson_1')).toBe('career:2/lesson');
	});

	it('gives a lesson to a shown calendar over a hidden one before it, and hides what only a hidden one has', () => {
		const union = unionFeeds(
			feeds({
				'career:1/lesson': [lesson('lesson_1'), lesson('lesson_3')],
				'folder:f/lesson': [lesson('lesson_1')]
			}),
			[
				{ id: 'career:1/lesson', visible: false },
				{ id: 'folder:f/lesson', visible: true }
			]
		);
		expect(union.owners.get('lesson_1')).toBe('folder:f/lesson');
		expect(union.shown.map((event) => event.id)).toEqual(['lesson_1']);
		expect(union.all.map((event) => event.id)).toEqual(['lesson_1', 'lesson_3']);
	});

	it('lets a booking win over the public date of the same sitting', () => {
		const listing = {
			time: '09:00',
			enrolFrom: '2026-12-20',
			enrolTo: '2027-01-16',
			teachers: [],
			cdsId: 10865,
			adId: 50172,
			appId: 8
		};
		const union = unionFeeds(
			feeds({
				'career:2/exam': [exam('exam_10865_50172_8')],
				'folder:f/exam': [
					exam('pubexam_10865_50172_8_1', listing),
					exam('pubexam_10865_50172_9_1', { ...listing, appId: 9 })
				]
			}),
			[
				{ id: 'career:2/exam', visible: true },
				{ id: 'folder:f/exam', visible: true }
			]
		);
		expect(union.shown.map((event) => event.id).sort()).toEqual([
			'exam_10865_50172_8',
			'pubexam_10865_50172_9_1'
		]);
	});
});

describe('moodleActivityCode', () => {
	it('reads the adCod of a Moodle idnumber, by its segments and never by a substring', () => {
		expect(moodleActivityCode({ idNumber: '2526-2-E3101Q142' })).toBe('E3101Q142');
		expect(moodleActivityCode({ idNumber: '2526-1-ESM02Q005-T1' })).toBe('ESM02Q005');
		expect(moodleActivityCode({ idNumber: '', shortName: '2627-3-E3101Q109-E3101Q109M' })).toBe(
			'E3101Q109'
		);
		expect(moodleActivityCode({ idNumber: null, shortName: 'Corso di recupero' })).toBeNull();
	});
});
