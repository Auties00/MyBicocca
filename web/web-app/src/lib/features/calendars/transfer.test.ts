import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersistedEntry } from '#lib/data/queryCache.ts';
import type { RecordPersistence } from '#lib/data/queryStore.ts';
import { fixtureBytes } from '#lib/testing/fixtures.ts';
import { decodeBundle } from './bundle.ts';
import { calendarCatalog } from './catalog.ts';
import type { CalendarsManager } from './manager.svelte.ts';

/*
 * The import and export dialogs' state over a real store kept in memory. Vitest runs Svelte's
 * server build, where a derived is worked out again on each read.
 */

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: undefined, accounts: [] } }));
vi.mock('#lib/features/settings/about.ts', () => ({ appVersion: '9.9.9' }));
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock('#lib/ui/toast.svelte.ts', () => ({ toast }));
const saved: { name: string; text: string }[] = [];
const shareFiles = vi.fn<(files: File[]) => Promise<boolean>>();
vi.mock('#lib/ui/files.ts', () => ({
	download: (blob: Blob, name: string) =>
		void blob.text().then((text) => saved.push({ name, text })),
	canShareFiles: () => false,
	shareFiles
}));

const { CalendarsStore } = await import('./store.svelte.ts');
const { CalendarExport, CalendarImport } = await import('./transfer.svelte.ts');

function memoryPersistence(): RecordPersistence {
	const records = new Map<string, PersistedEntry>();
	return {
		read: async (key) => structuredClone(records.get(key)),
		write: async (key, entry) => void records.set(key, structuredClone(entry)),
		remove: async (prefix) => {
			for (const key of [...records.keys()]) {
				if (key === prefix || key.startsWith(`${prefix}/`)) records.delete(key);
			}
		},
		entries: async (prefix) =>
			[...records.entries()]
				.filter(([key]) => key.startsWith(`${prefix}/`))
				.map(([key, entry]): [string, PersistedEntry] => [key, structuredClone(entry)])
	};
}

async function setup() {
	let now = Date.parse('2026-12-04T10:00:00.000Z');
	const store = new CalendarsStore('transfer', {
		persistence: memoryPersistence(),
		lock: (_name, run) => run(),
		bus: { post: () => {}, listen: () => () => {} },
		now: () => (now += 1000),
		volatile: async () => false,
		persistStorage: async () => true
	});
	await store.load();
	const manager = {
		store,
		get catalog() {
			return calendarCatalog(store.state);
		}
	} as unknown as CalendarsManager;
	return { store, manager };
}

const file = (path: string, name = path.split('/').pop()!) =>
	new File([new Uint8Array(fixtureBytes(`calendar/${path}`))], name);

beforeEach(() => {
	saved.length = 0;
	toast.success.mockClear();
	toast.error.mockClear();
	shareFiles.mockReset();
	shareFiles.mockResolvedValue(false);
});

describe('CalendarImport', () => {
	it('imports an .ics and a shared bundle together, and the same .ics again changes nothing', async () => {
		const { store, manager } = await setup();
		const imports = new CalendarImport(manager);
		await imports.add([file('ics/google.ics'), file('bundle/v1-share.mybicocca.json')]);
		expect(imports.files.map((item) => item.preview.kind)).toEqual(['ics', 'bundle']);
		expect(imports.ready).toBe(true);

		expect(await imports.commit()).toBe(true);
		expect(toast.success).toHaveBeenCalledOnce();
		const names = store.calendars.map((calendar) => calendar.name);
		expect(names).toContain('Associazione Studenti');
		expect(store.calendars.every((calendar) => calendar.kind === 'IMPORTED')).toBe(true);

		const again = new CalendarImport(manager);
		await again.add([file('ics/google.ics')]);
		const [google] = again.files;
		expect(google.target.kind).toBe('existing');
		expect(google.writes).toBe(false);
		expect(again.ready).toBe(false);
	});

	it('shows why a file cannot be imported and imports nothing from it', async () => {
		const { manager } = await setup();
		const imports = new CalendarImport(manager);
		await imports.add([
			file('bundle/v2-future.mybicocca.json'),
			new File(['niente di utile'], 'note.txt')
		]);
		expect(imports.files.map((item) => item.preview)).toEqual([
			{ kind: 'problem', problem: 'unsupported-version' },
			{ kind: 'problem', problem: 'not-a-calendar' }
		]);
		expect(imports.ready).toBe(false);
		imports.remove(imports.files[0].key);
		expect(imports.files).toHaveLength(1);
	});
});

describe('CalendarExport', () => {
	it('saves a backup that restores what the account holds', async () => {
		const { store, manager } = await setup();
		const calendar = await store.createCalendar({ name: 'Studio' });
		const exports = new CalendarExport(manager, { format: 'backup' });
		expect(exports.canExport).toBe(true);
		expect(await exports.run('download')).toBe(true);
		await vi.waitFor(() => expect(saved).toHaveLength(1));
		expect(saved[0].name).toMatch(/^MyBicocca-backup-\d{4}-\d{2}-\d{2}\.mybicocca\.json$/);
		const decoded = decodeBundle(saved[0].text);
		expect(decoded.error).toBeNull();
		expect(decoded.bundle?.purpose).toBe('backup');
		expect(decoded.bundle?.generator).toEqual({ platform: 'web', appVersion: '9.9.9' });
		expect(decoded.bundle?.calendars.map((item) => item.id)).toEqual([calendar.id]);
	});

	it('writes one .ics per calendar picked, the university ones left out of a share', async () => {
		const { store, manager } = await setup();
		const studio = await store.createCalendar({ name: 'Studio' });
		const gym = await store.createCalendar({ name: 'Palestra' });
		await store.saveEvents([
			{
				id: 'a1b2c3d4-0000-4000-8000-000000000001',
				calendarId: studio.id,
				title: 'Ripasso',
				notes: null,
				location: null,
				url: null,
				course: null,
				startDate: '2026-12-09',
				endDate: '2026-12-09',
				allDay: false,
				startTime: '16:00',
				endTime: '18:00',
				timeZone: 'Europe/Rome',
				rrule: null,
				exDates: [],
				seriesId: null,
				recurrenceDate: null,
				status: 'CONFIRMED'
			}
		]);

		const exports = new CalendarExport(manager, { ids: [studio.id, gym.id] });
		expect(exports.choices.map((choice) => choice.name)).toEqual([
			'Lezioni',
			'Esami',
			'Studio',
			'Palestra'
		]);
		expect(exports.chosen.map((choice) => choice.events)).toEqual([1, 0]);
		expect(exports.snapshot).toBe(false);
		expect(exports.personal).toBe(true);
		// Browsers hold back downloads that follow one another: each file waits for a tap.
		expect(await exports.run('download')).toBe(false);
		expect(exports.ready.map((item) => item.name)).toEqual(['Studio.ics', 'Palestra.ics']);
		expect(saved).toHaveLength(0);
		expect(toast.success).not.toHaveBeenCalled();
		expect(exports.save(exports.ready[0])).toBe(false);
		expect(exports.save(exports.ready[0])).toBe(false);
		expect(exports.save(exports.ready[1])).toBe(true);
		await vi.waitFor(() => expect(saved).toHaveLength(3));
		expect(saved.map((item) => item.name)).toEqual(['Studio.ics', 'Studio.ics', 'Palestra.ics']);
		expect(saved[0].text).toContain('SUMMARY:Ripasso');
		expect(toast.success).toHaveBeenCalledOnce();

		exports.format = 'share';
		expect(exports.choices.every((choice) => choice.entry.source === null)).toBe(true);
		exports.toggle(gym.id, false);
		saved.length = 0;
		expect(await exports.run('download')).toBe(true);
		await vi.waitFor(() => expect(saved).toHaveLength(1));
		expect(saved[0].name).toBe('Studio.mybicocca.json');
		const shared = decodeBundle(saved[0].text);
		expect(shared.bundle?.purpose).toBe('share');
		expect(shared.bundle?.events.map((event) => event.title)).toEqual(['Ripasso']);
	});

	it('saves the files when the share sheet is closed to it, and not when the user closes it', async () => {
		const { store, manager } = await setup();
		const studio = await store.createCalendar({ name: 'Studio' });
		const exports = new CalendarExport(manager, { ids: [studio.id] });

		expect(await exports.run('share')).toBe(false);
		expect(saved).toHaveLength(0);

		shareFiles.mockRejectedValue(new DOMException('No user activation', 'NotAllowedError'));
		expect(await exports.run('share')).toBe(true);
		await vi.waitFor(() => expect(saved.map((item) => item.name)).toEqual(['Studio.ics']));
		expect(toast.success).toHaveBeenCalledOnce();
		expect(toast.error).not.toHaveBeenCalled();
	});
});
