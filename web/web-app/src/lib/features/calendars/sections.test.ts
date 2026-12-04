import { describe, expect, it } from 'vitest';
import { lessonPool, sourceSwatches } from '#lib/features/calendar/palette.ts';
import { calendarCatalog } from './catalog.ts';
import type { CalendarFolder, CalendarSettings, UserCalendar } from './model.ts';
import { calendarSections, calendarSwatch, groupVisibility, showOnly } from './sections.ts';

const STAMP = '2026-12-04T10:00:00.000Z';
const GYM = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';
const STUDY = '0b6a1e44-2d3c-4f5e-9a8b-7c6d5e4f3a2b';
const PERSONAL = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';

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

const folder = (id: string, name: string, sortOrder = 0): CalendarFolder => ({
	id,
	name,
	sortOrder,
	collapsed: false,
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

describe('calendarSections', () => {
	it('puts the university first, then the folders, then the calendars outside any', () => {
		const catalog = calendarCatalog({
			folders: [folder(PERSONAL, 'Personale')],
			calendars: [calendar(GYM, 'Palestra'), calendar(STUDY, 'Studio')],
			settings: [
				settings(GYM, { folderId: PERSONAL, sortOrder: 1 }),
				settings('system:library', { folderId: PERSONAL })
			],
			events: []
		});
		const sections = calendarSections(catalog);
		expect(sections.map(({ kind }) => kind)).toEqual(['university', 'folder', 'other']);
		expect(sections[0].calendars.map(({ id }) => id)).toEqual([
			'system:lesson',
			'system:exam',
			'system:deadline',
			'system:appointment'
		]);
		// A folder holds university calendars too, before the user's.
		expect(sections[1].calendars.map(({ id }) => id)).toEqual(['system:library', GYM]);
		expect(sections[2].calendars.map(({ id }) => id)).toEqual([STUDY]);
	});

	it('keeps an empty folder and drops empty fixed sections', () => {
		const catalog = calendarCatalog({
			folders: [folder(PERSONAL, 'Personale')],
			calendars: [],
			settings: ['lesson', 'exam', 'deadline', 'appointment', 'library'].map((source) =>
				settings(`system:${source}`, { folderId: 'deleted-folder' })
			),
			events: []
		});
		const sections = calendarSections(catalog);
		// A folder that is gone reads as no folder: its calendars are back under the university.
		expect(sections.map(({ id }) => id)).toEqual(['university', PERSONAL]);
		expect(sections[1].calendars).toEqual([]);
	});
});

describe('groupVisibility', () => {
	const catalog = calendarCatalog({
		folders: [],
		calendars: [],
		settings: [settings('system:exam', { visible: false })],
		events: []
	});

	it('reads all, some or none of a group shown', () => {
		const lessons = catalog.byId.get('system:lesson')!;
		const exams = catalog.byId.get('system:exam')!;
		expect(groupVisibility([lessons])).toBe('all');
		expect(groupVisibility([lessons, exams])).toBe('some');
		expect(groupVisibility([exams])).toBe('none');
		expect(groupVisibility([])).toBe('none');
	});
});

describe('showOnly', () => {
	it('hides every other shown calendar and shows the one asked for', () => {
		const catalog = calendarCatalog({
			folders: [],
			calendars: [calendar(GYM, 'Palestra')],
			settings: [settings(GYM, { visible: false }), settings('system:exam', { visible: false })],
			events: []
		});
		expect(showOnly(catalog, GYM)).toEqual({
			hide: ['system:lesson', 'system:deadline', 'system:appointment', 'system:library'],
			show: [GYM]
		});
		expect(showOnly(catalog, 'system:lesson').show).toEqual([]);
	});
});

describe('calendarSwatch', () => {
	it('takes the colour picked, else the feed’s own, else the courses’ colours', () => {
		const catalog = calendarCatalog({
			folders: [],
			calendars: [calendar(GYM, 'Palestra'), calendar(STUDY, 'Studio')],
			settings: [settings(GYM, { colorKey: 'green' }), settings('system:library', {})],
			events: []
		});
		expect(calendarSwatch(catalog.byId.get(GYM)!)).toEqual(lessonPool[4]);
		expect(calendarSwatch(catalog.byId.get('system:library')!)).toEqual(sourceSwatches.library);
		expect(calendarSwatch(catalog.byId.get('system:lesson')!)).toBeNull();
		expect(calendarSwatch(catalog.byId.get(STUDY)!)).toBeNull();
	});
});
