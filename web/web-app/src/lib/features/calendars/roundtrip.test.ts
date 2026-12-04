import { describe, expect, it, vi } from 'vitest';
import type { ExamEvent, LessonEvent } from '#lib/features/calendar/model.ts';
import type { PersistedEntry } from '#lib/data/queryCache.ts';
import type { RecordPersistence } from '#lib/data/queryStore.ts';
import {
	fixtureBytes,
	fixtureFiles,
	fixtureJson,
	fixtureText,
	writeFixture
} from '#lib/testing/fixtures.ts';
import { eventSequences, rfc5545Problems } from '#lib/testing/rfc5545.ts';
import { decodeBundle, encodeBundle, type CalendarBundle } from './bundle.ts';
import { backupBundle, icsFiles, snapshotSeries } from './exporter.ts';
import type { BundlePlan, CalendarsState } from './importer.ts';
import { planBundleFile, planIcsFile, writesAnything } from './imports.ts';
import { timeToMinutes } from './occurrences.ts';
import { parseIcs, type ParsedCalendar } from './parse.ts';

/*
 * Files one app exports must import the same in the other. Each app writes its own files from
 * calendar/roundtrip/source.mybicocca.json (its writer must still give the committed ones), and
 * both apps read both apps' files to the same calendar/roundtrip/expected.json. With
 * UPDATE_ROUNDTRIP=1 this test writes the web files again instead of comparing them.
 */

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { current: undefined, accounts: [] } }));

const { CalendarsStore } = await import('./store.svelte.ts');

const DIR = 'calendar/roundtrip/';
const PLATFORMS = ['android', 'web'] as const;

interface ImportCounts {
	inserted: number;
	updated: number;
	unchanged: number;
	older: number;
	cancelled: number;
	duplicates: number;
}

interface Expected {
	now: string;
	today: string;
	studioId: string;
	backup: { folders: string[]; calendars: string[]; settings: string[]; events: string[] };
	copy: { folders: number; calendars: string[]; settings: number; events: number };
	ics: ParsedCalendar;
	icsImport: { newCalendar: ImportCounts; sameCalendar: ImportCounts };
	snapshot: { uids: string[]; cancelled: string[] };
}

interface University {
	examStart: string;
	lessons: {
		id: string;
		date: string;
		start: string;
		end: string;
		title: string;
		building: string | null;
		room: string | null;
		teachers: string[];
		cancelled: boolean;
	}[];
	exams: {
		id: string;
		date: string;
		start: string;
		end: string;
		title: string;
		building: string | null;
		room: string | null;
		examTypeLabel: string | null;
		cancelled: boolean;
	}[];
}

const expected = fixtureJson<Expected>(`${DIR}expected.json`);
const NOW = Date.parse(expected.now);
const update = process.env.UPDATE_ROUNDTRIP === '1';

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

async function emptyStore() {
	const store = new CalendarsStore('roundtrip', {
		persistence: memoryPersistence(),
		lock: (_name, run) => run(),
		bus: { post: () => {}, listen: () => () => {} },
		now: () => NOW,
		volatile: async () => false,
		persistStorage: async () => true
	});
	await store.load();
	return store;
}

function bundleOf(path: string): CalendarBundle {
	const decoded = decodeBundle(fixtureText(path));
	if (decoded.error !== null) throw new Error(`${path}: ${decoded.error}`);
	expect(decoded.skipped).toEqual({ folders: 0, calendars: 0, settings: 0, events: 0 });
	return decoded.bundle;
}

const ids = () => {
	let next = 0;
	return () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`;
};

/** A store holding what `bundle` restores into an account that had nothing. */
async function restored(bundle: CalendarBundle) {
	const store = await emptyStore();
	await store.apply(
		planBundleFile({
			bundle,
			mode: 'restore',
			state: store.state,
			applySystemSettings: true,
			fileName: 'backup.mybicocca.json',
			now: NOW
		})
	);
	return store;
}

const byKey = <T>(records: readonly T[], key: (record: T) => string) =>
	[...records].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

/** The records as comparable lists, sorted by id. */
function records(state: CalendarsState | BundlePlan) {
	return {
		folders: byKey(state.folders, (folder) => folder.id),
		calendars: byKey(state.calendars, (calendar) => calendar.id),
		settings: byKey(state.settings, (row) => row.calendarId),
		events: byKey(state.events, (event) => event.id)
	};
}

function universityEvents(): (LessonEvent | ExamEvent)[] {
	const university = fixtureJson<University>(`${DIR}university.json`);
	const common = (event: University['lessons'][number] | University['exams'][number]) => ({
		id: event.id,
		date: event.date,
		start: timeToMinutes(event.start),
		end: timeToMinutes(event.end),
		title: event.title,
		shortLabel: null,
		location:
			event.building || event.room
				? { building: event.building, room: event.room, mapsUrl: null }
				: null,
		cancelled: event.cancelled,
		activityCode: null
	});
	return [
		...university.lessons.map((lesson): LessonEvent => ({
			...common(lesson),
			source: 'lesson',
			subjectCode: null,
			partition: null,
			teachers: lesson.teachers
		})),
		...university.exams.map((exam): ExamEvent => ({
			...common(exam),
			source: 'exam',
			examTypeLabel: exam.examTypeLabel,
			bookingPosition: null,
			bookedAt: null,
			cancellableUntil: null
		}))
	];
}

/** The lessons and exams as one snapshot file, made at `now`. */
function snapshotFile(now: number): string {
	const { examStart } = fixtureJson<University>(`${DIR}university.json`);
	const events = snapshotSeries(universityEvents(), { now, examStart });
	return icsFiles([{ id: 'system:lesson', name: 'Università', colorKey: null, events }], {
		dtstamp: now
	})[0].text;
}

/** What the web app exports from the source account, as the export dialog makes it. */
async function webFiles(): Promise<Record<string, string>> {
	const store = await restored(bundleOf(`${DIR}source.mybicocca.json`));
	const settings = store.settingsOf(expected.studioId);
	const studio = store.calendars.find((calendar) => calendar.id === expected.studioId)!;
	const [ics] = icsFiles(
		[
			{
				id: studio.id,
				name: studio.name,
				colorKey: settings.colorKey,
				events: store.state.events.filter(
					(event) => event.calendarId === studio.id && event.deletedAt === null
				)
			}
		],
		{ dtstamp: NOW }
	);
	return {
		'web.mybicocca.json': encodeBundle(backupBundle(store.state, { now: NOW, appVersion: '0' })),
		'web.ics': ics.text,
		'web-snapshot.ics': snapshotFile(NOW)
	};
}

function importCounts(plan: ReturnType<typeof planIcsFile>['plan']): ImportCounts {
	return {
		inserted: plan.inserted,
		updated: plan.updated,
		unchanged: plan.unchanged,
		older: plan.older,
		cancelled: plan.cancelled,
		duplicates: plan.duplicates.length
	};
}

describe('the web writer', () => {
	it('writes the committed web files', async () => {
		const files = await webFiles();
		for (const [name, text] of Object.entries(files)) {
			if (update) {
				writeFixture(`${DIR}${name}`, text);
			} else if (name.endsWith('.json')) {
				expect(JSON.parse(text), name).toEqual(JSON.parse(fixtureText(`${DIR}${name}`)));
			} else {
				expect(new TextEncoder().encode(text), name).toEqual(
					new Uint8Array(fixtureBytes(`${DIR}${name}`))
				);
			}
		}
	});
});

describe('files of both apps', () => {
	it('are the same .ics byte for byte', () => {
		for (const name of ['.ics', '-snapshot.ics']) {
			expect(new Uint8Array(fixtureBytes(`${DIR}android${name}`))).toEqual(
				new Uint8Array(fixtureBytes(`${DIR}web${name}`))
			);
		}
	});

	it('are backups holding the same records, the source less what is past keeping', () => {
		const source = records(bundleOf(`${DIR}source.mybicocca.json`));
		const kept = {
			folders: source.folders.filter((folder) => expected.backup.folders.includes(folder.id)),
			calendars: source.calendars.filter((calendar) =>
				expected.backup.calendars.includes(calendar.id)
			),
			settings: source.settings.filter((row) => expected.backup.settings.includes(row.calendarId)),
			events: source.events.filter((event) => expected.backup.events.includes(event.id))
		};
		for (const platform of PLATFORMS) {
			const bundle = bundleOf(`${DIR}${platform}.mybicocca.json`);
			expect(bundle.purpose).toBe('backup');
			expect(bundle.generator.platform).toBe(platform);
			expect(bundle.exportedAt).toBe(expected.now);
			expect(records(bundle), platform).toEqual(kept);
		}
	});

	it('pass every RFC 5545 rule calendar apps check', () => {
		const files = [
			...fixtureFiles(DIR).map((name) => `${DIR}${name}`),
			...fixtureFiles('calendar/ics-export/').map((name) => `calendar/ics-export/${name}`)
		].filter((path) => path.endsWith('.ics'));
		expect(files.length).toBeGreaterThanOrEqual(7);
		for (const path of files) {
			expect(rfc5545Problems(new Uint8Array(fixtureBytes(path))), path).toEqual([]);
		}
	});
});

describe.each(PLATFORMS)('a backup written by %s, read on the web', (platform) => {
	const path = `${DIR}${platform}.mybicocca.json`;

	it('restores into an empty account as the records it holds', async () => {
		const bundle = bundleOf(path);
		const store = await restored(bundle);
		expect(records(store.state)).toEqual(records(bundle));
	});

	it('changes nothing restored into the account it came from', async () => {
		const bundle = bundleOf(path);
		const store = await restored(bundleOf(`${DIR}source.mybicocca.json`));
		const plan = planBundleFile({
			bundle,
			mode: 'restore',
			state: store.state,
			applySystemSettings: true,
			fileName: 'backup.mybicocca.json',
			now: NOW
		});
		expect(writesAnything(plan)).toBe(false);
	});

	it('copies beside the calendars it came from', async () => {
		const store = await restored(bundleOf(`${DIR}source.mybicocca.json`));
		const plan = planBundleFile({
			bundle: bundleOf(path),
			mode: 'copy',
			state: store.state,
			applySystemSettings: true,
			fileName: 'backup.mybicocca.json',
			now: NOW,
			newId: ids()
		});
		expect({
			folders: plan.folders.length,
			calendars: plan.calendars.map((calendar) => calendar.name),
			settings: plan.settings.length,
			events: plan.events.length
		}).toEqual(expected.copy);
	});
});

describe.each(PLATFORMS)('an .ics written by %s, read on the web', (platform) => {
	const bytes = () => new Uint8Array(fixtureBytes(`${DIR}${platform}.ics`));

	it('reads as the expected events', () => {
		expect(parseIcs(bytes(), expected.today)).toEqual(expected.ics);
	});

	it('imports into a new calendar, and changes nothing in the calendar it came from', async () => {
		const parsed = parseIcs(bytes(), expected.today);
		const store = await restored(bundleOf(`${DIR}source.mybicocca.json`));
		const common = {
			parsed,
			fileName: 'Studio.ics',
			state: store.state,
			systemEvents: [],
			keepDuplicates: false,
			fallbackName: 'Calendario importato',
			now: NOW,
			newId: ids()
		};
		const fresh = planIcsFile({ ...common, target: { kind: 'new', name: '', folderId: null } });
		expect(importCounts(fresh.plan)).toEqual(expected.icsImport.newCalendar);
		const same = planIcsFile({
			...common,
			target: { kind: 'existing', calendarId: expected.studioId }
		});
		expect(importCounts(same.plan)).toEqual(expected.icsImport.sameCalendar);
		expect(writesAnything(same.write)).toBe(false);
	});
});

describe.each(PLATFORMS)('a snapshot written by %s', (platform) => {
	const bytes = () => new Uint8Array(fixtureBytes(`${DIR}${platform}-snapshot.ics`));

	it('holds the lessons and exams under their own UIDs, cancelled ones cancelled', () => {
		const parsed = parseIcs(bytes(), expected.today);
		expect(parsed.skipped.systemEvents).toBe(expected.snapshot.uids.length);
		expect([...eventSequences(bytes()).keys()]).toEqual(expected.snapshot.uids);
		const text = fixtureText(`${DIR}${platform}-snapshot.ics`);
		const cancelled = text
			.split('BEGIN:VEVENT')
			.filter((block) => block.includes('STATUS:CANCELLED'))
			.map((block) => /UID:(.*)\r\n/.exec(block)![1]);
		expect(cancelled).toEqual(expected.snapshot.cancelled);
	});

	it('is superseded by a later snapshot, event by event', () => {
		const earlier = eventSequences(bytes());
		const later = eventSequences(new TextEncoder().encode(snapshotFile(NOW + 86_400_000)));
		expect([...later.keys()]).toEqual([...earlier.keys()]);
		for (const [uid, sequence] of later) expect(sequence, uid).toBeGreaterThan(earlier.get(uid)!);
	});
});

describe('rfc5545Problems', () => {
	const valid = [
		'BEGIN:VCALENDAR',
		'VERSION:2.0',
		'PRODID:-//Test//Test//IT',
		'BEGIN:VEVENT',
		'UID:a@test',
		'DTSTAMP:20261204T100000Z',
		'DTSTART;VALUE=DATE:20261204',
		'DTEND;VALUE=DATE:20261205',
		'SUMMARY:Prova\\, con virgola',
		'END:VEVENT',
		'END:VCALENDAR',
		''
	].join('\r\n');
	const encode = (text: string) => new TextEncoder().encode(text);

	it('passes a valid file', () => {
		expect(rfc5545Problems(encode(valid))).toEqual([]);
	});

	it.each([
		['bare LF', valid.replaceAll('\r\n', '\n'), 'LF without CR'],
		['a long line', valid.replace('Prova', 'x'.repeat(80)), 'over 75'],
		['no UID', valid.replace('UID:a@test\r\n', ''), 'needs exactly one UID'],
		[
			'a zone with no VTIMEZONE',
			valid
				.replace('DTSTART;VALUE=DATE:20261204', 'DTSTART;TZID=Europe/Rome:20261204T100000')
				.replace('DTEND;VALUE=DATE:20261205\r\n', ''),
			'has no VTIMEZONE'
		],
		['an unescaped comma', valid.replace('\\,', ','), 'unescaped ,'],
		['an end before the start', valid.replace('20261205', '20261203'), 'is not after DTSTART'],
		[
			'an UNTIL of another value type than the start',
			valid.replace('DTEND;VALUE=DATE:20261205', 'RRULE:FREQ=DAILY;UNTIL=20261210T100000'),
			'must be a date'
		],
		[
			'a wall-clock UNTIL on a start with a zone',
			valid
				.replace('DTSTART;VALUE=DATE:20261204', 'DTSTART;TZID=Europe/Rome:20261204T100000')
				.replace('DTEND;VALUE=DATE:20261205', 'RRULE:FREQ=DAILY;UNTIL=20261210T100000'),
			'must be UTC'
		],
		[
			'an unknown colour',
			valid.replace('VERSION:2.0', 'VERSION:2.0\r\nCOLOR:amber'),
			'not a CSS colour'
		]
	])('flags %s', (_name, text, problem) => {
		expect(rfc5545Problems(encode(text)).join('\n')).toContain(problem);
	});

	it('flags a fold inside a character', () => {
		const line = `SUMMARY:${'a'.repeat(66)}🎉`;
		const bytes = encode(valid.replace('SUMMARY:Prova\\, con virgola', line));
		const at = bytes.indexOf(0xf0) + 2;
		const folded = new Uint8Array([...bytes.slice(0, at), 0x0d, 0x0a, 0x20, ...bytes.slice(at)]);
		expect(rfc5545Problems(folded).join('\n')).toContain('folded inside a character');
	});
});
