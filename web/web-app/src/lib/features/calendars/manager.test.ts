import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalendarsState } from './importer.ts';
import type { CalendarFolder, CalendarSettings, UserCalendar } from './model.ts';

/*
 * The calendar list's state over a fake store. Vitest runs Svelte's server build, where a derived
 * is worked out again on each read and effects never run.
 */

const STAMP = '2026-12-04T10:00:00.000Z';
const GYM = '5f1d2c3b-4a59-4e6f-8a7b-9c0d1e2f3a4b';
const PERSONAL = 'c3d4e5f6-a7b8-4c9d-8e0f-1a2b3c4d5e6f';

const gym: UserCalendar = {
	id: GYM,
	kind: 'LOCAL',
	name: 'Palestra',
	description: null,
	ownerId: null,
	origin: null,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
};

const personal: CalendarFolder = {
	id: PERSONAL,
	name: 'Personale',
	sortOrder: 0,
	collapsed: false,
	createdAt: STAMP,
	updatedAt: STAMP,
	deletedAt: null
};

const gymSettings: CalendarSettings = {
	calendarId: GYM,
	colorKey: 'green',
	visible: true,
	folderId: PERSONAL,
	sortOrder: 0,
	updatedAt: STAMP
};

const store = {
	state: { folders: [], calendars: [], settings: [], events: [] } as CalendarsState,
	loaded: true,
	volatile: false,
	events: [] as { calendarId: string; seriesId: string | null }[],
	load: vi.fn(async () => {}),
	createCalendar: vi.fn(async (input: { name: string }) => ({ ...gym, id: 'new', ...input })),
	updateCalendar: vi.fn(async () => {}),
	updateSettings: vi.fn<(ids: readonly string[], patch: object) => Promise<void>>(async () => {}),
	createFolder: vi.fn(async () => personal),
	updateFolder: vi.fn(async () => {}),
	deleteCalendar: vi.fn(async () => {}),
	deleteFolder: vi.fn(async () => {})
};

const toast = { success: vi.fn(), error: vi.fn() };

vi.mock('#lib/data/session.svelte.ts', () => ({
	session: { current: { account: { id: 'account' } }, accounts: [] }
}));
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast }));
vi.mock('./store.svelte.ts', () => ({ calendarsStore: () => store }));

const { CalendarsManager } = await import('./manager.svelte.ts');

beforeEach(() => {
	vi.clearAllMocks();
	store.state = {
		folders: [personal],
		calendars: [gym],
		settings: [gymSettings],
		events: []
	};
	store.events = [
		{ calendarId: GYM, seriesId: null },
		{ calendarId: GYM, seriesId: 'master' },
		{ calendarId: 'other', seriesId: null }
	];
});

describe('CalendarsManager', () => {
	it('groups the catalog and says when something is hidden', () => {
		const manager = new CalendarsManager();
		expect(manager.sections.map(({ kind }) => kind)).toEqual(['university', 'folder']);
		expect(manager.anyHidden).toBe(false);
		expect(manager.hasOwn).toBe(true);
		store.state = { ...store.state, settings: [{ ...gymSettings, visible: false }] };
		expect(manager.anyHidden).toBe(true);
	});

	it('shows only one calendar in two writes: shown first, then the rest hidden', async () => {
		store.state = { ...store.state, settings: [{ ...gymSettings, visible: false }] };
		const manager = new CalendarsManager();
		manager.showOnly(GYM);
		await vi.waitFor(() => expect(store.updateSettings).toHaveBeenCalledTimes(2));
		expect(store.updateSettings).toHaveBeenNthCalledWith(1, [GYM], { visible: true });
		expect(store.updateSettings.mock.calls[1][1]).toEqual({ visible: false });
		expect(store.updateSettings.mock.calls[1][0]).not.toContain(GYM);
	});

	it('says so when a change could not be saved', async () => {
		store.updateSettings.mockRejectedValueOnce(new Error('quota'));
		const manager = new CalendarsManager();
		manager.setVisible([GYM], false);
		await vi.waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
	});

	it('opens an editor over the list, and back returns to it', () => {
		const manager = new CalendarsManager();
		manager.editCalendar(GYM);
		expect(manager.open).toBe(true);
		expect(manager.page.kind).toBe('calendar');
		manager.back();
		expect(manager.page.kind).toBe('list');
		expect(manager.open).toBe(true);
	});

	it('closes an editor opened alone where the page holds the list', () => {
		const manager = new CalendarsManager({ listed: false });
		manager.editFolder(PERSONAL);
		manager.back();
		expect(manager.open).toBe(false);
	});

	it('asks before deleting, counting the series only, and leaves the deleted one’s editor', async () => {
		const manager = new CalendarsManager();
		manager.askDeleteCalendar('system:lesson');
		expect(manager.deleting).toBe(false);

		manager.editCalendar(GYM);
		manager.askDeleteCalendar(GYM);
		expect(manager.deleting).toBe(true);
		expect(manager.pendingDelete).toMatchObject({ kind: 'calendar', events: 1 });
		await manager.confirmDelete();
		expect(store.deleteCalendar).toHaveBeenCalledWith(GYM);
		expect(manager.page.kind).toBe('list');
	});
});

describe('CalendarEditing', () => {
	it('is idle until something changes, and dirty after', () => {
		const manager = new CalendarsManager();
		manager.editCalendar(GYM);
		const page = manager.page;
		if (page.kind !== 'calendar') throw new Error('not an editor');
		expect(page.editing.idle).toBe(true);
		page.editing.form.colorKey = 'blue';
		expect(page.editing.dirty).toBe(true);
		expect(page.editing.idle).toBe(false);
	});

	it('shows no problem for a university calendar, which keeps its feed’s name', () => {
		const manager = new CalendarsManager();
		manager.editCalendar('system:library');
		const page = manager.page;
		if (page.kind !== 'calendar') throw new Error('not an editor');
		expect(page.editing.problem).toBeNull();
	});

	it('refuses to save a calendar without a name, then saves and goes back', async () => {
		const manager = new CalendarsManager();
		manager.editCalendar(null);
		const page = manager.page;
		if (page.kind !== 'calendar') throw new Error('not an editor');
		expect(page.editing.idle).toBe(false);
		await manager.save();
		expect(page.editing.tried).toBe(true);
		expect(store.createCalendar).not.toHaveBeenCalled();
		expect(manager.page).toBe(page);

		page.editing.form.name = ' Corsa ';
		await manager.save();
		expect(store.createCalendar).toHaveBeenCalledOnce();
		expect(toast.success).toHaveBeenCalledOnce();
		expect(manager.page.kind).toBe('list');
	});

	it('stays open when the write fails', async () => {
		store.updateCalendar.mockRejectedValueOnce(new Error('quota'));
		const manager = new CalendarsManager();
		manager.editCalendar(GYM);
		const page = manager.page;
		if (page.kind !== 'calendar') throw new Error('not an editor');
		page.editing.form.name = 'Palestra comunale';
		await manager.save();
		expect(toast.error).toHaveBeenCalledOnce();
		expect(manager.page).toBe(page);
		expect(page.editing.saving).toBe(false);
	});
});

describe('FolderEditing', () => {
	it('ticks calendars in and out', () => {
		const manager = new CalendarsManager();
		manager.editFolder(PERSONAL);
		const page = manager.page;
		if (page.kind !== 'folder') throw new Error('not an editor');
		expect(page.editing.form.members).toEqual([GYM]);
		page.editing.toggle('system:exam', true);
		page.editing.toggle(GYM, false);
		expect(page.editing.form.members).toEqual(['system:exam']);
		expect(page.editing.dirty).toBe(true);
	});

	it('updates the folder a failed save created instead of creating another', async () => {
		const sport = { ...personal, id: 'sport', name: 'Sport' };
		store.createFolder.mockResolvedValueOnce(sport);
		store.updateSettings.mockRejectedValueOnce(new Error('quota'));
		const manager = new CalendarsManager();
		manager.editFolder(null);
		const page = manager.page;
		if (page.kind !== 'folder') throw new Error('not an editor');
		page.editing.form.name = 'Sport';
		page.editing.toggle(GYM, true);
		await manager.save();
		expect(toast.error).toHaveBeenCalledOnce();
		expect(manager.page).toBe(page);

		await manager.save();
		expect(store.createFolder).toHaveBeenCalledOnce();
		expect(store.updateFolder).not.toHaveBeenCalled();
		expect(store.updateSettings).toHaveBeenLastCalledWith([GYM], { folderId: 'sport' });
		expect(toast.success).toHaveBeenCalledOnce();
	});
});
