import { describe, expect, it } from 'vitest';
import { calendarCatalog } from '#lib/features/calendars/catalog.ts';
import type { CalendarSettings, UserCalendar } from '#lib/features/calendars/model.ts';
import { busyLevel } from './busy.ts';
import { timelineWindow, layoutDay } from './layout.ts';
import { calendarIdOf, compareEvents, type CalendarEvent, type UserEvent } from './model.ts';
import { eventSwatch, lessonPool, lessonSwatchIndex, sourceSwatches } from './palette.ts';
import { countByCalendar, filterVisible, isShown } from './visibility.ts';

const STAMP = '2026-12-01T08:00:00.000Z';
const GYM = '0b7c2c3e-5d0a-4a43-9f3e-1d5a6c7b8e9f';

const system = (id: string, source: 'lesson' | 'exam' | 'library', start = 600) =>
	({
		id,
		source,
		date: '2026-12-04',
		start,
		end: start + 60,
		title: 'BASI DI DATI',
		cancelled: false
	}) as CalendarEvent;

function user(fields: Partial<UserEvent> = {}): UserEvent {
	return {
		id: `user_${GYM}_20261204`,
		source: 'user',
		date: '2026-12-04',
		start: 19 * 60,
		end: 20 * 60 + 30,
		title: 'Palestra',
		shortLabel: null,
		location: null,
		cancelled: false,
		activityCode: null,
		calendarId: GYM,
		calendarName: 'Palestra',
		seriesId: GYM,
		occurrenceId: `user_${GYM}_20261204`,
		allDay: false,
		recurring: true,
		continuesBefore: false,
		continuesAfter: false,
		firstDate: '2026-12-04',
		lastDate: '2026-12-04',
		startTime: '19:00',
		endTime: '20:30',
		notes: null,
		url: null,
		courseName: null,
		...fields
	};
}

const calendar = (id: string, name: string): UserCalendar => ({
	id,
	kind: 'LOCAL',
	name,
	description: null,
	ownerId: null,
	origin: null,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
});

const settings = (calendarId: string, fields: Partial<CalendarSettings>): CalendarSettings => ({
	calendarId,
	colorKey: null,
	visible: true,
	folderId: null,
	sortOrder: 0,
	updatedAt: STAMP,
	...fields
});

describe('calendarIdOf', () => {
	it('names a built-in feed by its source and a user event by its calendar', () => {
		expect(calendarIdOf(system('lesson_1', 'lesson'))).toBe('system:lesson');
		expect(calendarIdOf(system('library_9', 'library'))).toBe('system:library');
		expect(calendarIdOf(user())).toBe(GYM);
	});
});

describe('filterVisible', () => {
	const events = [system('lesson_1', 'lesson'), system('exam_1', 'exam'), user()];

	it('keeps everything while nothing is hidden', () => {
		expect(filterVisible(events, new Set())).toEqual(events);
	});

	it('leaves out the events of hidden calendars, system and user ones alike, in order', () => {
		expect(filterVisible(events, new Set(['system:lesson'])).map(({ id }) => id)).toEqual([
			'exam_1',
			`user_${GYM}_20261204`
		]);
		expect(filterVisible(events, new Set([GYM, 'system:exam'])).map(({ id }) => id)).toEqual([
			'lesson_1'
		]);
	});

	it('agrees with isShown', () => {
		const hidden = new Set([GYM]);
		expect(events.map((event) => isShown(event, hidden))).toEqual([true, true, false]);
	});
});

describe('calendarCatalog', () => {
	it('hides the calendars set so, built-in ones included, and keeps their colours', () => {
		const catalog = calendarCatalog({
			folders: [],
			calendars: [calendar(GYM, 'Palestra')],
			settings: [
				settings('system:lesson', { visible: false, colorKey: 'blue' }),
				settings('system:exam', { colorKey: 'green', sortOrder: 1 }),
				settings(GYM, { colorKey: 'green', folderId: 'gone' })
			],
			events: []
		});
		expect([...catalog.hidden]).toEqual(['system:lesson']);
		expect(catalog.calendars.map(({ id }) => id)).toEqual([
			'system:lesson',
			'system:exam',
			'system:deadline',
			'system:appointment',
			'system:library',
			GYM
		]);
		// Exams stay red; a folder that no longer exists is no folder.
		expect(catalog.colors.has('system:exam')).toBe(false);
		expect(catalog.colors.get(GYM)).toEqual(lessonPool[4]);
		expect(catalog.byId.get(GYM)?.folderId).toBeNull();
		expect(catalog.byId.get(GYM)?.editable).toBe(true);
		expect(catalog.byId.get('system:lesson')?.editable).toBe(false);
	});

	it('leaves deleted calendars out', () => {
		const catalog = calendarCatalog({
			folders: [],
			calendars: [{ ...calendar(GYM, 'Palestra'), deletedAt: STAMP }],
			settings: [],
			events: []
		});
		expect(catalog.byId.has(GYM)).toBe(false);
	});
});

describe('eventSwatch', () => {
	it('takes the colour the user gave the calendar, in progress first', () => {
		const colors = new Map([
			['system:lesson', lessonPool[8]],
			[GYM, lessonPool[4]]
		]);
		expect(eventSwatch(system('lesson_1', 'lesson'), false, colors)).toEqual(lessonPool[8]);
		expect(eventSwatch(user(), false, colors)).toEqual(lessonPool[4]);
		expect(eventSwatch(user(), true, colors).hue).toBe(160);
	});

	it('gives an uncoloured calendar the course colour, else hashes the title', () => {
		const lesson = lessonPool[lessonSwatchIndex('BASI DI DATI', 'x')];
		expect(eventSwatch(system('lesson_1', 'lesson'))).toEqual(lesson);
		expect(eventSwatch(user({ title: 'Ripasso', courseName: 'BASI DI DATI' }))).toEqual(lesson);
		expect(eventSwatch(user({ title: 'Palestra' }))).toEqual(
			lessonPool[lessonSwatchIndex('Palestra', 'x')]
		);
		expect(eventSwatch(system('exam_1', 'exam'))).toEqual(sourceSwatches.exam);
	});

	it('keeps an untitled event spanning days one colour', () => {
		const days = ['20261204', '20261205', '20261206'].map((day) =>
			eventSwatch(user({ id: `user_${GYM}_${day}`, title: '' }))
		);
		expect(new Set(days).size).toBe(1);
	});
});

describe('all-day events', () => {
	const allDay = user({
		id: 'all-day',
		title: 'Consegna tesina',
		allDay: true,
		start: 0,
		end: 24 * 60
	});

	it('stay off the timeline, its window included', () => {
		expect(timelineWindow([allDay])).toEqual({ start: 8 * 60, end: 22 * 60 });
		const placed = layoutDay([allDay, system('lesson_1', 'lesson')]);
		expect(placed.map(({ item }) => item.id)).toEqual(['lesson_1']);
		expect(placed[0].width).toBe(1);
	});

	it('come first in a day and take no hours in the heat map', () => {
		const early = system('lesson_1', 'lesson', 0);
		expect([early, allDay].sort(compareEvents).map(({ id }) => id)).toEqual([
			'all-day',
			'lesson_1'
		]);
		expect(busyLevel([allDay])).toBe(0);
		expect(busyLevel([allDay, system('lesson_1', 'lesson')])).toBe(1);
	});
});

describe('countByCalendar', () => {
	it('counts the events of each calendar', () => {
		const counts = countByCalendar([
			system('lesson_1', 'lesson'),
			system('lesson_2', 'lesson'),
			user()
		]);
		expect([...counts]).toEqual([
			['system:lesson', 2],
			[GYM, 1]
		]);
	});
});
