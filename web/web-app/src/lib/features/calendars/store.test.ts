import { describe, expect, it, vi } from 'vitest';
import { accountPrefix } from '#lib/data/keys.ts';
import { QueryCache, type PersistedEntry } from '#lib/data/queryCache.ts';
import type { RecordPersistence } from '#lib/data/queryStore.ts';
import { addDays, startOfWeek } from '#lib/format/days.ts';
import type { UserCalendar, UserEventSeries } from './model.ts';
import { userOccurrences } from './occurrences.ts';

vi.mock('#lib/data/session.svelte.ts', () => ({ session: { accounts: [] } }));

const { CalendarsStore, CalendarsStoreError, TOMBSTONE_TTL_MS } = await import('./store.svelte.ts');
const { demoRecords } = await import('./demo.ts');

type Deps = NonNullable<ConstructorParameters<typeof CalendarsStore>[1]>;

const NOW = Date.parse('2026-12-04T10:00:00.000Z');
const DAY = 24 * 60 * 60_000;

/** IndexedDB as the query cache sees it: records copied in and out, one per key. */
function memoryPersistence() {
	const records = new Map<string, { entry: PersistedEntry; encrypted: boolean }>();
	const within = (key: string, prefix: string) => key === prefix || key.startsWith(`${prefix}/`);
	const persistence: RecordPersistence = {
		read: async (key, encrypted) => {
			const stored = records.get(key);
			return stored && (stored.encrypted || !encrypted) ? structuredClone(stored.entry) : undefined;
		},
		write: async (key, entry, encrypted) =>
			void records.set(key, { entry: structuredClone(entry), encrypted }),
		remove: async (prefix) => {
			for (const key of [...records.keys()]) if (within(key, prefix)) records.delete(key);
		},
		entries: async (prefix, encrypted) =>
			[...records.entries()]
				.filter(([key, stored]) => key.startsWith(`${prefix}/`) && (stored.encrypted || !encrypted))
				.sort(([a], [b]) => (a < b ? -1 : 1))
				.map(([key, stored]): [string, PersistedEntry] => [key, structuredClone(stored.entry)])
	};
	return { persistence, records };
}

/** BroadcastChannel between tabs: every message reaches the other listeners, never the sender. */
function bus() {
	const listeners: Array<(message: { account: string; keys: string[] }) => void> = [];
	const sent: Array<{ account: string; keys: string[] }> = [];
	return {
		sent,
		tab(): Deps['bus'] {
			let own: ((message: { account: string; keys: string[] }) => void) | undefined;
			return {
				post: (message) => {
					sent.push(message);
					for (const listener of listeners) if (listener !== own) listener(message);
				},
				listen: (listener) => {
					own = listener;
					listeners.push(listener);
					return () => listeners.splice(listeners.indexOf(listener), 1);
				}
			};
		}
	};
}

/** Web Locks across the tabs of one test. */
function locks(): Deps['lock'] {
	const held = new Map<string, Promise<unknown>>();
	return (name, run) => {
		const next = (held.get(name) ?? Promise.resolve()).then(run, run);
		held.set(
			name,
			next.catch(() => undefined)
		);
		return next;
	};
}

function setup() {
	const storage = memoryPersistence();
	const channel = bus();
	const lock = locks();
	let now = NOW;
	const persistStorage = vi.fn(async () => true);
	const open = (account = 'a', extra: Partial<Deps> = {}) =>
		new CalendarsStore(account, {
			persistence: storage.persistence,
			bus: channel.tab(),
			lock,
			now: () => now,
			volatile: async () => false,
			persistStorage,
			...extra
		});
	return {
		...storage,
		channel,
		persistStorage,
		open,
		setNow: (value: number) => (now = value)
	};
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const key = (account: string, kind: string, id: string) =>
	`acct/${account}/-/calendars/${kind}/${encodeURIComponent(id)}`;

function calendarRecord(id: string, name: string, updatedAt = '2026-11-01T10:00:00.000Z') {
	const calendar: UserCalendar = {
		id,
		kind: 'LOCAL',
		name,
		description: null,
		ownerId: null,
		origin: null,
		createdAt: '2026-11-01T10:00:00.000Z',
		updatedAt,
		deletedAt: null
	};
	return calendar;
}

function draft(calendarId: string, fields: Partial<UserEventSeries> = {}) {
	return {
		id: 'e1',
		calendarId,
		title: 'Studio',
		notes: null,
		location: null,
		url: null,
		course: null,
		startDate: '2026-12-07',
		endDate: '2026-12-07',
		allDay: false,
		startTime: '16:00',
		endTime: '18:00',
		timeZone: 'Europe/Rome',
		rrule: null,
		exDates: [],
		seriesId: null,
		recurrenceDate: null,
		status: 'CONFIRMED',
		...fields
	};
}

describe('CalendarsStore', () => {
	it('hydrates the account’s valid records and nothing else', async () => {
		const { open, persistence } = setup();
		const entry = (data: unknown) => ({ data, updatedAt: NOW });
		await persistence.write(
			key('a', 'calendar', 'c1'),
			entry(calendarRecord('c1', 'Studio')),
			true
		);
		await persistence.write(key('b', 'calendar', 'c2'), entry(calendarRecord('c2', 'Altro')), true);
		// A record under another id's key, one that breaks the bundle's rules, and one in the clear.
		await persistence.write(key('a', 'calendar', 'c3'), entry(calendarRecord('c4', 'X')), true);
		await persistence.write(key('a', 'calendar', 'c5'), entry({ id: 'c5' }), true);
		await persistence.write(key('a', 'calendar', 'c6'), entry(calendarRecord('c6', 'Y')), false);
		await persistence.write(
			key('a', 'settings', 'system:exam'),
			entry({ calendarId: 'system:exam', visible: false, updatedAt: '2026-11-01T10:00:00.000Z' }),
			true
		);

		const store = open('a');
		await store.load();
		expect(store.loaded).toBe(true);
		expect(store.calendars.map((calendar) => calendar.id)).toEqual(['c1']);
		expect(store.settingsOf('system:exam')).toMatchObject({ visible: false, colorKey: null });
		expect(store.settingsOf('system:lesson')).toMatchObject({ visible: true, sortOrder: 0 });
		expect(store.settingsOf('system:library')).toMatchObject({ visible: true, sortOrder: 4 });
	});

	it('writes one encrypted record per key, with a free colour and the next place', async () => {
		const { open, records, persistStorage } = setup();
		const store = open();
		const first = await store.createCalendar({ name: '  Studio ' });
		const second = await store.createCalendar({ name: 'Palestra' });
		expect(first.name).toBe('Studio');
		expect(store.settingsOf(first.id)).toMatchObject({ colorKey: 'orange', sortOrder: 0 });
		expect(store.settingsOf(second.id)).toMatchObject({ colorKey: 'amber', sortOrder: 1 });
		expect([...records.keys()].sort()).toEqual(
			[
				key('a', 'calendar', first.id),
				key('a', 'calendar', second.id),
				key('a', 'settings', first.id),
				key('a', 'settings', second.id)
			].sort()
		);
		expect([...records.values()].every((stored) => stored.encrypted)).toBe(true);
		expect(persistStorage).toHaveBeenCalledOnce();
	});

	it('keeps updatedAt growing when the clock goes back', async () => {
		const { open, setNow } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		setNow(NOW - DAY);
		await store.updateCalendar(calendar.id, { name: 'Studio 2' });
		const updated = store.calendars[0];
		expect(updated.name).toBe('Studio 2');
		expect(Date.parse(updated.updatedAt)).toBe(NOW + 1);
	});

	it('reads a record again before changing it, keeping what another tab wrote', async () => {
		const { open, persistence } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		// Another tab recolours it, and its message has not arrived yet.
		const settingsKey = key('a', 'settings', calendar.id);
		const stored = (await persistence.read(settingsKey, true))!;
		await persistence.write(
			settingsKey,
			{
				...stored,
				data: {
					...(stored.data as object),
					colorKey: 'pink',
					updatedAt: '2026-12-04T10:05:00.000Z'
				}
			},
			true
		);
		await store.updateSettings([calendar.id], { visible: false });
		expect(store.settingsOf(calendar.id)).toMatchObject({ colorKey: 'pink', visible: false });
		const written = (await persistence.read(settingsKey, true))!.data;
		expect(written).toMatchObject({ colorKey: 'pink', visible: false });
		expect(Date.parse((written as { updatedAt: string }).updatedAt)).toBeGreaterThan(
			Date.parse('2026-12-04T10:05:00.000Z')
		);
	});

	it('keeps the exams’ colour fixed and the other system calendars recolourable', async () => {
		const { open } = setup();
		const store = open();
		await store.updateSettings(['system:exam', 'system:lesson'], { colorKey: 'blue' });
		expect(store.settingsOf('system:exam').colorKey).toBeNull();
		expect(store.settingsOf('system:lesson').colorKey).toBe('blue');
		await store.updateSettings(['system:lesson'], { colorKey: null });
		expect(store.settingsOf('system:lesson').colorKey).toBeNull();
	});

	it('deletes a calendar softly, with its events, and drops its settings row', async () => {
		const { open, records } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		await store.saveEvents([draft(calendar.id)]);
		await store.deleteCalendar(calendar.id);
		expect(store.calendars).toEqual([]);
		expect(store.events).toEqual([]);
		expect(store.state.calendars[0].deletedAt).not.toBeNull();
		expect(store.state.events[0].deletedAt).not.toBeNull();
		expect(records.has(key('a', 'settings', calendar.id))).toBe(false);
		expect(records.has(key('a', 'event', 'e1'))).toBe(true);
		await expect(store.saveEvents([draft(calendar.id, { id: 'e2' })])).rejects.toThrow(
			CalendarsStoreError
		);
	});

	it('forgets deletions older than 180 days when it loads', async () => {
		const { open, records, setNow } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		const kept = await store.createCalendar({ name: 'Palestra' });
		await store.deleteCalendar(calendar.id);
		setNow(NOW + TOMBSTONE_TTL_MS + DAY);
		const later = open();
		await later.load();
		expect(records.has(key('a', 'calendar', calendar.id))).toBe(false);
		expect(later.state.calendars.map((item) => item.id)).toEqual([kept.id]);
	});

	it('tells the other tabs what changed, and they read it again', async () => {
		const { open, channel } = setup();
		const first = open();
		const second = open();
		await second.load();
		const calendar = await first.createCalendar({ name: 'Studio' });
		await settle();
		expect(second.calendars.map((item) => item.name)).toEqual(['Studio']);
		expect(channel.sent.at(-1)).toEqual({
			account: 'a',
			keys: expect.arrayContaining([
				key('a', 'calendar', calendar.id),
				key('a', 'settings', calendar.id)
			])
		});
		await first.deleteCalendar(calendar.id);
		await settle();
		expect(second.calendars).toEqual([]);
		expect(second.settingsOf(calendar.id).colorKey).toBeNull();
	});

	it('keeps two accounts apart, even with the same ids', async () => {
		const { open, records, persistence } = setup();
		const plan = { calendars: [calendarRecord('c1', 'Studio')] };
		const first = open('a');
		const second = open('b');
		expect(await first.apply(plan)).toBe(1);
		expect(await second.apply({ calendars: [calendarRecord('c1', 'Altro')] })).toBe(1);
		await first.deleteCalendar('c1');
		await second.load();
		expect(second.calendars.map((calendar) => calendar.name)).toEqual(['Altro']);
		expect([...records.keys()].sort()).toEqual([
			key('a', 'calendar', 'c1'),
			key('b', 'calendar', 'c1')
		]);
		const reopened = open('b');
		await reopened.load();
		expect(reopened.calendars.map((calendar) => calendar.name)).toEqual(['Altro']);
		expect((await persistence.read(key('b', 'calendar', 'c1'), true))?.data).toMatchObject({
			deletedAt: null
		});
	});

	it('goes with the account when signing out removes its prefix', async () => {
		const { open, records, persistence } = setup();
		const cache = new QueryCache({
			toError: () => ({ kind: 'unknown', detail: '' }),
			persistence
		});
		const signedOut = open('a');
		const calendar = await signedOut.createCalendar({ name: 'Studio' });
		await signedOut.saveEvents([draft(calendar.id)]);
		await open('b').createCalendar({ name: 'Altro' });
		await cache.remove(accountPrefix('a'));
		expect([...records.keys()].every((stored) => stored.startsWith('acct/b/'))).toBe(true);
		expect(records.size).toBe(2);
		const again = open('a');
		await again.load();
		expect(again.state).toEqual({ folders: [], calendars: [], settings: [], events: [] });
	});

	it('bumps SEQUENCE only when the timing changes', async () => {
		const { open } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		const [created] = await store.saveEvents([draft(calendar.id)]);
		expect(created).toMatchObject({ uid: 'e1@mybicocca', sequence: 0 });
		const [renamed] = await store.saveEvents([draft(calendar.id, { title: 'Ripasso' })]);
		expect(renamed.sequence).toBe(0);
		expect(renamed.createdAt).toBe(created.createdAt);
		const [moved] = await store.saveEvents([
			draft(calendar.id, {
				title: 'Ripasso',
				rrule: 'FREQ=WEEKLY',
				exDates: ['2026-12-21', '2026-12-14', '2026-12-21']
			})
		]);
		expect(moved).toMatchObject({ sequence: 1, exDates: ['2026-12-14', '2026-12-21'] });
	});

	it('gives an event moved next to another with its UID a UID of its own', async () => {
		const { open } = setup();
		const store = open();
		const first = await store.createCalendar({ name: 'Associazione' });
		const second = await store.createCalendar({ name: 'Associazione (2)' });
		const shared = { uid: 'x@example.com', rrule: 'FREQ=WEEKLY' };
		await store.saveEvents([
			draft(first.id, shared),
			draft(second.id, { ...shared, id: 'e2' }),
			draft(first.id, {
				id: 'o1',
				seriesId: 'e1',
				recurrenceDate: '2026-12-14',
				startDate: '2026-12-15',
				endDate: '2026-12-15'
			})
		]);
		const [moved] = await store.saveEvents([draft(second.id, shared)]);
		expect(moved).toMatchObject({ calendarId: second.id, uid: 'e1@mybicocca' });
		expect(store.events.find((row) => row.id === 'o1')).toMatchObject({
			calendarId: second.id,
			uid: 'e1@mybicocca'
		});
		expect(store.events.find((row) => row.id === 'e2')?.uid).toBe('x@example.com');
	});

	it('keeps one event per UID and day in a calendar when applying a plan', async () => {
		const { open } = setup();
		const store = open();
		const calendar = calendarRecord('c1', 'Studio');
		const event = (id: string): UserEventSeries => ({
			...draft('c1', { id }),
			uid: 'x@example.com',
			sequence: 0,
			createdAt: calendar.createdAt,
			updatedAt: calendar.updatedAt,
			deletedAt: null
		});
		await store.apply({ calendars: [calendar], events: [event('e1')] });
		expect(await store.apply({ events: [event('e2'), event('e3')] })).toBe(0);
		const newer = { ...event('e1'), title: 'Nuovo', updatedAt: '2026-11-02T10:00:00.000Z' };
		expect(await store.apply({ events: [newer] })).toBe(1);
		expect(store.events.map((row) => [row.id, row.title])).toEqual([['e1', 'Nuovo']]);
	});

	it('refuses events for a system calendar or a calendar it can’t edit', async () => {
		const { open } = setup();
		const store = open();
		await store.apply({ calendars: [{ ...calendarRecord('s1', 'Condiviso'), kind: 'SHARED' }] });
		await expect(store.saveEvents([draft('system:lesson')])).rejects.toMatchObject({
			reason: 'missing-calendar'
		});
		await expect(store.saveEvents([draft('s1')])).rejects.toMatchObject({ reason: 'read-only' });
		expect(store.events).toEqual([]);
	});

	it('deletes a series with its edited occurrences', async () => {
		const { open } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		await store.saveEvents([
			draft(calendar.id, { rrule: 'FREQ=WEEKLY', exDates: ['2026-12-14'] }),
			draft(calendar.id, {
				id: 'e2',
				seriesId: 'e1',
				recurrenceDate: '2026-12-14',
				startDate: '2026-12-15',
				endDate: '2026-12-15'
			}),
			draft(calendar.id, { id: 'e3' })
		]);
		await store.deleteEvents(['e1']);
		expect(store.events.map((event) => event.id)).toEqual(['e3']);
	});

	it('keeps an edited occurrence with its master, and its other days with it', async () => {
		const { open } = setup();
		const store = open();
		const first = await store.createCalendar({ name: 'Studio' });
		const second = await store.createCalendar({ name: 'Ripasso' });
		await store.saveEvents([draft(first.id, { rrule: 'FREQ=WEEKLY' })]);
		await store.saveEvents([draft(first.id, { rrule: 'FREQ=WEEKLY', startTime: '15:00' })]);
		const [, only] = await store.saveEvents([
			draft(first.id, { rrule: 'FREQ=WEEKLY', startTime: '15:00', exDates: ['2026-12-14'] }),
			draft(second.id, {
				id: 'e2',
				uid: 'other',
				rrule: 'FREQ=DAILY',
				exDates: ['2026-12-15'],
				seriesId: 'e1',
				recurrenceDate: '2026-12-14',
				startDate: '2026-12-15',
				endDate: '2026-12-15'
			})
		]);
		expect(only).toMatchObject({
			calendarId: first.id,
			uid: 'e1@mybicocca',
			rrule: null,
			exDates: [],
			sequence: 2
		});

		await store.saveEvents([
			draft(second.id, { rrule: 'FREQ=WEEKLY', startTime: '15:00', exDates: ['2026-12-14'] })
		]);
		expect(store.events.find((event) => event.id === 'e2')).toMatchObject({
			calendarId: second.id,
			uid: 'e1@mybicocca'
		});

		await store.saveEvents([draft(second.id, { startTime: '15:00', exDates: ['2026-12-14'] })]);
		expect(store.events.map((event) => event.id)).toEqual(['e1']);
		await store.deleteEvents(['e1']);
		await expect(
			store.saveEvents([
				draft(second.id, { id: 'e3', seriesId: 'e1', recurrenceDate: '2026-12-21' })
			])
		).rejects.toMatchObject({ reason: 'deleted' });
	});

	it('drops an edited occurrence once its series no longer falls on its day', async () => {
		const { open } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		const weekly = (fields: Partial<UserEventSeries> = {}) =>
			draft(calendar.id, { rrule: 'FREQ=WEEKLY', exDates: ['2026-12-14'], ...fields });
		await store.saveEvents([
			weekly(),
			draft(calendar.id, {
				id: 'e2',
				seriesId: 'e1',
				recurrenceDate: '2026-12-14',
				startDate: '2026-12-15',
				endDate: '2026-12-15'
			})
		]);
		await store.saveEvents([weekly({ title: 'Ripasso', rrule: 'FREQ=WEEKLY;COUNT=3' })]);
		expect(store.events.map((event) => event.id)).toEqual(['e1', 'e2']);

		await store.saveEvents([weekly({ rrule: 'FREQ=WEEKLY;COUNT=1' })]);
		expect(store.events.map((event) => event.id)).toEqual(['e1']);
	});

	it('takes the day of an edited occurrence deleted on its own out of the series', async () => {
		const { open } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio' });
		const override = (id: string, day: string) =>
			draft(calendar.id, { id, seriesId: 'e1', recurrenceDate: day, startDate: day, endDate: day });
		await store.saveEvents([
			draft(calendar.id, { rrule: 'FREQ=WEEKLY', exDates: ['2026-12-14'] }),
			override('e2', '2026-12-14'),
			override('e3', '2026-12-21'),
			override('e4', '2026-12-28')
		]);
		await store.deleteEvents(['e2', 'e3', 'e4']);
		expect(store.events).toEqual([
			expect.objectContaining({
				id: 'e1',
				exDates: ['2026-12-14', '2026-12-21', '2026-12-28'],
				sequence: 1
			})
		]);
	});

	it('leaves the order of skipped days and unchanged settings alone', async () => {
		const { open, channel } = setup();
		const store = open();
		const calendar = await store.createCalendar({ name: 'Studio', colorKey: null });
		expect(store.settingsOf(calendar.id).colorKey).toBeNull();
		await store.saveEvents([
			draft(calendar.id, { rrule: 'FREQ=WEEKLY', exDates: ['2026-12-14', '2026-12-21'] })
		]);
		const [same] = await store.saveEvents([
			draft(calendar.id, { rrule: 'FREQ=WEEKLY', exDates: ['2026-12-21', '2026-12-14'] })
		]);
		expect(same.sequence).toBe(0);
		const sent = channel.sent.length;
		await store.updateSettings([calendar.id], { visible: true, colorKey: null });
		expect(channel.sent).toHaveLength(sent);
	});

	it('ungroups the calendars of a deleted folder', async () => {
		const { open } = setup();
		const store = open();
		const folder = await store.createFolder('Personale');
		const calendar = await store.createCalendar({ name: 'Palestra', folderId: folder.id });
		await store.updateSettings(['system:library'], { folderId: folder.id });
		expect(store.settingsOf(calendar.id).folderId).toBe(folder.id);
		await store.deleteFolder(folder.id);
		expect(store.folders).toEqual([]);
		expect(store.settingsOf(calendar.id).folderId).toBeNull();
		expect(store.settingsOf('system:library').folderId).toBeNull();
		await store.updateSettings([calendar.id], { folderId: folder.id });
		expect(store.settingsOf(calendar.id).folderId).toBeNull();
	});

	it('applies a plan by last writer wins, and a second time changes nothing', async () => {
		const { open } = setup();
		const store = open();
		const calendar = calendarRecord('c1', 'Studio');
		const event: UserEventSeries = {
			...draft('c1'),
			uid: 'e1@mybicocca',
			sequence: 0,
			createdAt: calendar.createdAt,
			updatedAt: calendar.updatedAt,
			deletedAt: null
		};
		const plan = { calendars: [calendar], events: [event] };
		expect(await store.apply(plan)).toBe(2);
		expect(await store.apply(plan)).toBe(0);
		expect(
			await store.apply({
				calendars: [{ ...calendar, name: 'Vecchio', updatedAt: '2026-10-01T10:00:00.000Z' }]
			})
		).toBe(0);
		// A newer deletion of the calendar takes its events along.
		const deleted = {
			...calendar,
			updatedAt: '2026-11-02T10:00:00.000Z',
			deletedAt: '2026-11-02T10:00:00.000Z'
		};
		expect(
			await store.apply({
				calendars: [deleted],
				events: [{ ...event, title: 'Nuovo', updatedAt: '2026-11-03T10:00:00.000Z' }]
			})
		).toBe(2);
		expect(store.calendars).toEqual([]);
		expect(store.events).toEqual([]);
		// Events and settings of a calendar that doesn't exist are left out.
		expect(
			await store.apply({
				events: [{ ...event, id: 'e9', calendarId: 'nowhere' }],
				settings: [
					{
						calendarId: 'nowhere',
						colorKey: null,
						visible: false,
						folderId: null,
						sortOrder: 0,
						updatedAt: calendar.updatedAt
					}
				]
			})
		).toBe(0);
	});

	it('seeds the demo once, and not again after the user deletes it', async () => {
		const { open } = setup();
		const store = open();
		const today = '2026-12-04';
		let ids = 0;
		const build = () => demoRecords(today, NOW, () => `demo-${++ids}`);
		expect(await store.seedOnce(build)).toBe(true);
		expect(await store.seedOnce(build)).toBe(false);
		expect(store.calendars.map((calendar) => calendar.name)).toEqual(['Studio', 'Palestra']);
		expect(store.folders.map((folder) => folder.name)).toEqual(['Personale']);
		const gym = store.calendars.find((calendar) => calendar.name === 'Palestra')!;
		expect(store.settingsOf(gym.id).folderId).toBe(store.folders[0].id);

		const monday = startOfWeek(today);
		const week = userOccurrences(store.events, monday, addDays(monday, 6));
		expect(week.map((item) => [item.title, item.date])).toEqual([
			['Palestra', monday],
			['Studio Algoritmi', addDays(monday, 1)],
			['Palestra', addDays(monday, 2)],
			['Studio Algoritmi', addDays(monday, 3)],
			['Palestra', addDays(monday, 4)]
		]);
		const study = store.events.find((event) => event.title === 'Studio Algoritmi')!;
		expect(study.course).toEqual({ activityCode: 'E3101Q106', name: 'ALGORITMI E STRUTTURE DATI' });
		expect(
			userOccurrences(store.events, '2026-12-17', '2026-12-31').map((item) => item.title)
		).not.toContain('Studio Algoritmi');
		const deadline = userOccurrences(store.events, '2026-12-08', '2026-12-08');
		expect(deadline.map((item) => [item.title, item.allDay])).toEqual([
			['Consegna tesina', true],
			['Studio Algoritmi', false]
		]);

		for (const calendar of store.calendars) await store.deleteCalendar(calendar.id);
		expect(await store.seedOnce(build)).toBe(false);
		expect(store.calendars).toEqual([]);
	});

	it('says when what it saves ends with the tab', async () => {
		const { open } = setup();
		const store = open('a', { volatile: async () => true });
		await store.load();
		expect(store.volatile).toBe(true);
	});
});
