import { describe, expect, it, vi } from 'vitest';
import type { PersistedEntry } from '#lib/data/queryCache.ts';
import type { RecordPersistence } from '#lib/data/queryStore.ts';
import type { LessonEvent } from '#lib/features/calendar/model.ts';
import { fixtureBytes, fixtureJson } from '#lib/testing/fixtures.ts';
import type { CalendarsState, ContentDuplicate, SystemEventKey } from './importer.ts';
import {
	bundleContents,
	defaultIcsTarget,
	planBundleFile,
	planIcsFile,
	readImportFile,
	systemEventKeys,
	writesAnything
} from './imports.ts';

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { accounts: [] } }));

const { CalendarsStore } = await import('./store.svelte.ts');

const TODAY = '2026-10-01';
const NOW = Date.parse('2026-12-04T10:00:00.000Z');
const empty: CalendarsState = { folders: [], calendars: [], settings: [], events: [] };
const encoder = new TextEncoder();

const ids = () => {
	let next = 0;
	return () => `id-${++next}`;
};

function read(path: string, name = path.split('/').pop()!) {
	const source = readImportFile(name, new Uint8Array(fixtureBytes(`calendar/${path}`)), TODAY);
	if (source.kind === 'problem') throw new Error(source.problem);
	return source;
}

function ics(path: string) {
	const source = read(path);
	if (source.kind !== 'ics') throw new Error('not an .ics');
	return source.parsed;
}

function bundle(path: string) {
	const source = read(path);
	if (source.kind !== 'bundle') throw new Error('not a bundle');
	return source.bundle;
}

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

function store() {
	let now = NOW;
	return new CalendarsStore('imports', {
		persistence: memoryPersistence(),
		lock: (_name, run) => run(),
		bus: { post: () => {}, listen: () => () => {} },
		now: () => (now += 1000),
		volatile: async () => false,
		persistStorage: async () => true
	});
}

describe('readImportFile', () => {
	it('tells an .ics from a bundle by name or content', () => {
		expect(read('ics/google.ics').kind).toBe('ics');
		expect(read('bundle/v1-backup.mybicocca.json').kind).toBe('bundle');
		// A bundle renamed .txt is still one, by its first character.
		expect(read('bundle/v1-share.mybicocca.json', 'calendari.txt').kind).toBe('bundle');
		expect(read('ics/bom-lf-mix.ics').kind).toBe('ics');
	});

	it('says why a file cannot be imported', () => {
		const problem = (name: string, bytes: Uint8Array) => readImportFile(name, bytes, TODAY);
		expect(
			problem(
				'v2.mybicocca.json',
				new Uint8Array(fixtureBytes('calendar/bundle/v2-future.mybicocca.json'))
			)
		).toEqual({ kind: 'problem', problem: 'unsupported-version' });
		expect(
			problem('x.json', new Uint8Array(fixtureBytes('calendar/bundle/wrong-format.mybicocca.json')))
		).toEqual({ kind: 'problem', problem: 'not-a-calendar' });
		expect(problem('notes.txt', encoder.encode('just some notes'))).toEqual({
			kind: 'problem',
			problem: 'not-a-calendar'
		});
		const huge = new Uint8Array(2 * 1024 * 1024 + 1).fill(0x41);
		huge.set(encoder.encode('BEGIN:VCALENDAR\r\n'));
		expect(problem('huge.ics', huge)).toEqual({ kind: 'problem', problem: 'too-large' });
	});
});

describe('planIcsFile', () => {
	it('makes a calendar named and coloured as the file says, in the folder picked', () => {
		const parsed = ics('ics/google.ics');
		const state: CalendarsState = {
			...empty,
			folders: [
				{
					id: 'f',
					name: 'Università',
					sortOrder: 0,
					collapsed: false,
					createdAt: '2026-11-01T10:00:00.000Z',
					updatedAt: '2026-11-01T10:00:00.000Z',
					deletedAt: null
				}
			]
		};
		const target = defaultIcsTarget(parsed, 'google.ics', state, 'Calendario importato');
		expect(target).toEqual({ kind: 'new', name: 'Associazione Studenti', folderId: null });
		const { plan, write } = planIcsFile({
			parsed,
			fileName: 'google.ics',
			target: { kind: 'new', name: '  Associazione  ', folderId: 'f' },
			state,
			systemEvents: [],
			keepDuplicates: false,
			fallbackName: 'Calendario importato',
			now: NOW,
			newId: ids()
		});
		expect(plan.inserted).toBe(3);
		expect(write.calendars).toHaveLength(1);
		const [calendar] = write.calendars!;
		expect(calendar).toMatchObject({
			kind: 'IMPORTED',
			name: 'Associazione',
			origin: { fileName: 'google.ics', icsName: 'Associazione Studenti' }
		});
		expect(write.settings![0]).toMatchObject({ calendarId: calendar.id, folderId: 'f' });
		expect(write.events!.every((event) => event.calendarId === calendar.id)).toBe(true);
	});

	it('leaves out the doubles of loaded lessons unless asked, and makes no empty calendar', () => {
		const parsed = ics('ics/university-duplicate.ics');
		const { systemEvents, duplicates } = fixtureJson<{
			systemEvents: SystemEventKey[];
			duplicates: ContentDuplicate[];
		}>('calendar/ics/university-duplicate.dedupe.json');
		const input = {
			parsed,
			fileName: 'orario.ics',
			target: { kind: 'new' as const, name: 'Orario', folderId: null },
			state: empty,
			systemEvents,
			fallbackName: 'Calendario importato',
			now: NOW
		};
		const skipped = planIcsFile({ ...input, keepDuplicates: false });
		expect(skipped.plan.duplicates).toEqual(duplicates);
		expect(skipped.plan.inserted).toBe(parsed.events.length - duplicates.length);
		const kept = planIcsFile({ ...input, keepDuplicates: true });
		expect(kept.plan.inserted).toBe(parsed.events.length);

		const onlyDoubles = { ...parsed, events: parsed.events.slice(0, 1) };
		const none = planIcsFile({ ...input, parsed: onlyDoubles, keepDuplicates: false });
		expect(none.plan.duplicates).toHaveLength(1);
		expect(writesAnything(none.write)).toBe(false);
	});

	it('imports into the same calendar again and changes nothing the second time', async () => {
		const calendars = store();
		await calendars.load();
		const parsed = ics('ics/google.ics');
		const plan = () =>
			planIcsFile({
				parsed,
				fileName: 'google.ics',
				target: defaultIcsTarget(parsed, 'google.ics', calendars.state, 'x'),
				state: calendars.state,
				systemEvents: [],
				keepDuplicates: false,
				fallbackName: 'x',
				now: NOW
			});
		const first = plan();
		expect(await calendars.apply(first.write)).toBeGreaterThan(0);
		const [calendar] = calendars.calendars;

		// The second time the file goes into the calendar the first import made.
		expect(defaultIcsTarget(parsed, 'google.ics', calendars.state, 'x')).toEqual({
			kind: 'existing',
			calendarId: calendar.id
		});
		const second = plan();
		expect(second.plan).toMatchObject({ inserted: 0, updated: 0, unchanged: 3 });
		expect(writesAnything(second.write)).toBe(false);
		expect(calendars.calendars).toHaveLength(1);
		expect(calendars.events.filter((event) => event.seriesId === null)).toHaveLength(3);

		// Another calendar under the same file name gets one of its own.
		const other = { ...parsed, calendar: { ...parsed.calendar, name: 'Sport' } };
		expect(defaultIcsTarget(other, 'google.ics', calendars.state, 'x')).toEqual({
			kind: 'new',
			name: 'Sport',
			folderId: null
		});
	});
});

describe('planBundleFile', () => {
	it('restores a backup by id, and imports it as a copy when asked', async () => {
		const calendars = store();
		await calendars.load();
		const backup = bundle('bundle/v1-backup.mybicocca.json');
		const restore = () =>
			planBundleFile({
				bundle: backup,
				mode: 'restore',
				state: calendars.state,
				applySystemSettings: true,
				fileName: 'backup.mybicocca.json',
				now: NOW
			});
		const restored = restore();
		expect(restored.calendars.map((calendar) => calendar.id)).toEqual(
			backup.calendars.map((calendar) => calendar.id)
		);
		expect(restored.settings.some((row) => row.calendarId.startsWith('system:'))).toBe(true);
		await calendars.apply(restored);
		expect(writesAnything(restore())).toBe(false);

		const copy = planBundleFile({
			bundle: backup,
			mode: 'copy',
			state: calendars.state,
			applySystemSettings: true,
			fileName: 'backup.mybicocca.json',
			now: NOW,
			newId: ids()
		});
		expect(copy.calendars.every((calendar) => calendar.id.startsWith('id-'))).toBe(true);
		expect(copy.calendars.every((calendar) => calendar.origin?.copiedFrom)).toBe(true);
		expect(copy.settings.some((row) => row.calendarId.startsWith('system:'))).toBe(false);
	});

	it('always copies a shared bundle', () => {
		const shared = bundle('bundle/v1-share.mybicocca.json');
		const plan = planBundleFile({
			bundle: shared,
			mode: 'restore',
			state: empty,
			applySystemSettings: true,
			fileName: 'studio.mybicocca.json',
			now: NOW,
			newId: ids()
		});
		expect(plan.calendars.length).toBeGreaterThan(0);
		expect(plan.calendars.every((calendar) => calendar.id.startsWith('id-'))).toBe(true);
		expect(bundleContents(shared).calendars).toEqual(plan.calendars.map((c) => c.origin?.icsName));
	});
});

describe('systemEventKeys', () => {
	it('keys lessons and exams by day, times and title, cancelled lessons too', () => {
		const lesson = (id: string, cancelled: boolean): LessonEvent => ({
			id,
			source: 'lesson',
			date: '2026-10-12',
			start: 10 * 60 + 30,
			end: 12 * 60 + 30,
			title: 'BASI DI DATI',
			shortLabel: null,
			location: null,
			cancelled,
			activityCode: null,
			subjectCode: null,
			partition: null,
			teachers: []
		});
		const key = { title: 'BASI DI DATI', date: '2026-10-12', startTime: '10:30', endTime: '12:30' };
		expect(systemEventKeys([lesson('lesson_1', false), lesson('lesson_2', true)])).toEqual([
			{ id: 'lesson_1', ...key },
			{ id: 'lesson_2', ...key }
		]);
	});
});
