import { describe, expect, it, vi } from 'vitest';
import { calendarCatalog } from './catalog.ts';
import {
	calendarForm,
	folderForm,
	nameProblem,
	NAME_MAX,
	saveCalendar,
	saveFolder,
	sameCalendarForm,
	sameFolderForm,
	type CalendarsWriter
} from './forms.ts';
import type { CalendarFolder, CalendarSettings, UserCalendar } from './model.ts';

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

const personal: CalendarFolder = {
	id: PERSONAL,
	name: 'Personale',
	sortOrder: 0,
	collapsed: false,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
};

const settings = (calendarId: string, fields: Partial<CalendarSettings>): CalendarSettings => ({
	calendarId,
	colorKey: null,
	visible: true,
	folderId: null,
	sortOrder: 0,
	updatedAt: STAMP,
	...fields
});

const catalog = calendarCatalog({
	folders: [personal],
	calendars: [calendar(GYM, 'Palestra'), calendar(STUDY, 'Studio')],
	settings: [
		settings(GYM, { colorKey: 'orange', folderId: PERSONAL }),
		settings(STUDY, { colorKey: 'amber' }),
		settings('system:library', { folderId: PERSONAL })
	],
	events: []
});

function writer() {
	return {
		createCalendar: vi.fn(async (input: { name: string }) => calendar('new-id', input.name)),
		updateCalendar: vi.fn(async () => {}),
		updateSettings: vi.fn(async () => {}),
		createFolder: vi.fn(async (name: string) => ({ ...personal, id: 'new-folder', name })),
		updateFolder: vi.fn(async () => {})
	} satisfies CalendarsWriter;
}

describe('nameProblem', () => {
	it('wants a name, trimmed, of at most NAME_MAX characters', () => {
		expect(nameProblem('   ')).toBe('required');
		expect(nameProblem(' Studio ')).toBeNull();
		expect(nameProblem('x'.repeat(NAME_MAX))).toBeNull();
		expect(nameProblem('x'.repeat(NAME_MAX + 1))).toBe('too-long');
	});
});

describe('calendarForm', () => {
	it('starts a new calendar on a colour no calendar of the user has, in the folder it came from', () => {
		expect(calendarForm(catalog, null, PERSONAL)).toEqual({
			name: '',
			colorKey: 'yellow',
			folderId: PERSONAL
		});
		expect(calendarForm(catalog, null, 'gone').folderId).toBeNull();
	});

	it('reads an existing calendar, university ones with no name of their own', () => {
		expect(calendarForm(catalog, catalog.byId.get(GYM)!, null)).toEqual({
			name: 'Palestra',
			colorKey: 'orange',
			folderId: PERSONAL
		});
		expect(calendarForm(catalog, catalog.byId.get('system:library')!).name).toBe('');
	});

	it('counts spaces around the name as no change', () => {
		const form = calendarForm(catalog, catalog.byId.get(GYM)!);
		expect(sameCalendarForm(form, { ...form, name: ' Palestra ' })).toBe(true);
		expect(sameCalendarForm(form, { ...form, colorKey: null })).toBe(false);
	});
});

describe('saveCalendar', () => {
	it('creates a calendar with what the form holds', async () => {
		const store = writer();
		const initial = calendarForm(catalog, null);
		const id = await saveCalendar(store, null, initial, { ...initial, name: 'Corsa' });
		expect(id).toBe('new-id');
		expect(store.createCalendar).toHaveBeenCalledWith({
			name: 'Corsa',
			colorKey: 'yellow',
			folderId: null
		});
	});

	it('writes only what changed', async () => {
		const store = writer();
		const entry = catalog.byId.get(GYM)!;
		const initial = calendarForm(catalog, entry);
		await saveCalendar(store, entry, initial, { ...initial, colorKey: 'green' });
		expect(store.updateCalendar).not.toHaveBeenCalled();
		expect(store.updateSettings).toHaveBeenCalledExactlyOnceWith([GYM], { colorKey: 'green' });

		const renamed = writer();
		await saveCalendar(renamed, entry, initial, { ...initial, name: 'Palestra 2' });
		expect(renamed.updateCalendar).toHaveBeenCalledWith(GYM, { name: 'Palestra 2' });
		expect(renamed.updateSettings).not.toHaveBeenCalled();
	});

	it('never renames a university calendar nor recolours exams', async () => {
		const store = writer();
		const exams = catalog.byId.get('system:exam')!;
		const initial = calendarForm(catalog, exams);
		await saveCalendar(store, exams, initial, {
			name: 'Esami miei',
			colorKey: 'blue',
			folderId: PERSONAL
		});
		expect(store.updateCalendar).not.toHaveBeenCalled();
		expect(store.updateSettings).toHaveBeenCalledExactlyOnceWith(['system:exam'], {
			folderId: PERSONAL
		});
	});
});

describe('saveFolder', () => {
	it('reads the folder’s calendars in the catalog’s order', () => {
		expect(folderForm(catalog, personal)).toEqual({
			name: 'Personale',
			members: ['system:library', GYM]
		});
		expect(folderForm(catalog, null)).toEqual({ name: '', members: [] });
	});

	it('moves the calendars ticked in and the ones unticked out', async () => {
		const store = writer();
		const initial = folderForm(catalog, personal);
		const form = { name: 'Personale', members: [GYM, STUDY] };
		expect(sameFolderForm(initial, form)).toBe(false);
		await saveFolder(store, personal, initial, form);
		expect(store.updateFolder).not.toHaveBeenCalled();
		expect(store.updateSettings).toHaveBeenCalledWith([STUDY], { folderId: PERSONAL });
		expect(store.updateSettings).toHaveBeenCalledWith(['system:library'], { folderId: null });
	});

	it('creates a folder, then puts its calendars in it', async () => {
		const store = writer();
		const id = await saveFolder(store, null, folderForm(catalog, null), {
			name: 'Sport',
			members: [GYM]
		});
		expect(id).toBe('new-folder');
		expect(store.createFolder).toHaveBeenCalledWith('Sport');
		expect(store.updateSettings).toHaveBeenCalledExactlyOnceWith([GYM], { folderId: 'new-folder' });
	});

	it('takes the same members in another order as no change', () => {
		const initial = folderForm(catalog, personal);
		expect(sameFolderForm(initial, { ...initial, members: [...initial.members].reverse() })).toBe(
			true
		);
	});
});
