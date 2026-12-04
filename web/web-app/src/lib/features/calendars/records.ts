import { idbVolatile } from '#lib/data/idb.ts';
import { accountKey } from '#lib/data/keys.ts';
import { withLock } from '#lib/data/locks.ts';
import { keyString } from '#lib/data/queryCache.ts';
import { idbPersistence, type RecordPersistence } from '#lib/data/queryStore.ts';
import { toIsoDate, type IsoDate } from '#lib/format/days.ts';
import { decodeRecord, type RecordKind, type RecordOf } from './bundle.ts';
import { nextFreeColorKey, type ColorKey } from './colors.ts';
import type { BundlePlan, CalendarsState } from './importer.ts';
import {
	canAddEvents,
	defaultSettings,
	isEditable,
	isNewer,
	isSystemCalendarId,
	newId,
	nextUpdatedAt,
	systemCalendars,
	type CalendarFolder,
	type CalendarId,
	type CalendarSettings,
	type UserCalendar,
	type UserEventSeries
} from './model.ts';
import { occurrenceDates } from './recurrence.ts';

/*
 * The user's calendars, folders, settings and events of one account, kept on this browser one
 * encrypted record per key under the account's prefix (`acct/<id>/-/calendars/<kind>/<id>`), so
 * signing out wipes them with the rest of the account. Every change goes through here: it stamps
 * updatedAt, takes a cross-tab lock, reads the records it changes again before writing them
 * (another tab may have changed them), and tells the other tabs which keys to read again.
 * store.svelte.ts makes it reactive.
 */

/** Deleted records are kept this long, so a backup carries the deletion to another device. */
export const TOMBSTONE_TTL_MS = 180 * 24 * 60 * 60_000;

/** How many records one batch writes at once, so a large import never floods IndexedDB. */
const WRITE_BATCH = 200;

const kinds: readonly RecordKind[] = ['folder', 'calendar', 'settings', 'event'];

/** The fields of a series the user edits; the store sets UID, SEQUENCE and the timestamps. */
export type EventDraft = Omit<
	UserEventSeries,
	'uid' | 'sequence' | 'createdAt' | 'updatedAt' | 'deletedAt'
> & { uid?: string };

export type SettingsPatch = Partial<Pick<CalendarSettings, 'colorKey' | 'visible' | 'folderId'>>;

/** Why a change was refused. */
export type CalendarsFailure = 'missing-calendar' | 'read-only' | 'deleted';

export class CalendarsStoreError extends Error {
	constructor(readonly reason: CalendarsFailure) {
		super(`Calendars change refused: ${reason}`);
	}
}

/** A message between the tabs of this browser: the keys of an account that changed. */
export interface CalendarsMessage {
	account: string;
	keys: string[];
}

export interface CalendarsBus {
	post(message: CalendarsMessage): void;
	/** Calls `listener` for messages from other tabs; returns the function that stops it. */
	listen(listener: (message: CalendarsMessage) => void): () => void;
}

export interface CalendarsStoreDeps {
	persistence: RecordPersistence;
	lock: <T>(name: string, run: () => Promise<T>) => Promise<T>;
	bus: CalendarsBus;
	now: () => number;
	/** Whether storage lasts no longer than the tab. */
	volatile: () => Promise<boolean>;
	/** Asks the browser not to evict the site's storage. */
	persistStorage: () => Promise<unknown>;
}

/** What the records look like after a read or a write. */
export interface RecordsView {
	/** Every record, deleted ones included. */
	state: CalendarsState;
	/** Whether the stored records have been read. */
	loaded: boolean;
	/** Whether what is saved here ends with the tab, IndexedDB being unavailable. */
	volatile: boolean;
}

/** What a change reads again before computing: whole kinds, or single records. */
type Reads = ReadonlyArray<RecordKind | readonly [RecordKind, string]>;

type Change =
	| { [K in RecordKind]: { kind: K; record: RecordOf[K] } }[RecordKind]
	| { kind: RecordKind; drop: string };

interface Tables {
	folder: Map<string, CalendarFolder>;
	calendar: Map<string, UserCalendar>;
	settings: Map<string, CalendarSettings>;
	event: Map<string, UserEventSeries>;
}

const idOf = <K extends RecordKind>(kind: K, record: RecordOf[K]): string =>
	kind === 'settings'
		? (record as CalendarSettings).calendarId
		: (record as { id: string } & RecordOf[K]).id;

export const alive = <T extends { deletedAt: string | null }>(record: T | undefined): record is T =>
	record !== undefined && record.deletedAt === null;

/** Whether a change to a series moves its occurrences, which calendar apps need a SEQUENCE for. */
/** Whether `series` still has an occurrence due on `day`, skipped or not. */
function hasSlot(series: UserEventSeries, day: IsoDate | null): boolean {
	return day !== null && occurrenceDates({ ...series, exDates: [] }, day, day).includes(day);
}

function timingChanged(before: UserEventSeries, after: Omit<EventDraft, 'uid'>): boolean {
	return (
		before.startDate !== after.startDate ||
		before.endDate !== after.endDate ||
		before.allDay !== after.allDay ||
		before.startTime !== after.startTime ||
		before.endTime !== after.endTime ||
		before.timeZone !== after.timeZone ||
		before.rrule !== after.rrule ||
		before.exDates.join() !== after.exDates.join()
	);
}

const sortedDays = (days: readonly string[]): string[] => [...new Set(days)].sort();

/** What makes an event unique in its calendar: its UID and, for an edited occurrence, its day. */
const uidKey = (row: Pick<UserEventSeries, 'calendarId' | 'uid' | 'recurrenceDate'>) =>
	JSON.stringify([row.calendarId, row.uid, row.recurrenceDate ?? '']);

/** Whether an event of `calendarId` other than `id`, deleted ones included, has `uid`. */
function uidTaken(tables: Tables, calendarId: CalendarId, uid: string, id: string): boolean {
	for (const row of tables.event.values()) {
		if (row.calendarId === calendarId && row.uid === uid && row.id !== id) return true;
	}
	return false;
}

export abstract class CalendarRecords {
	readonly accountId: string;
	readonly #deps: CalendarsStoreDeps;
	readonly #prefix: string;
	readonly #tables: Tables = {
		folder: new Map(),
		calendar: new Map(),
		settings: new Map(),
		event: new Map()
	};
	/** Runs this tab's reads and writes one at a time, so a late read never undoes a write. */
	#queue: Promise<unknown> = Promise.resolve();
	#hydrating: Promise<void> | undefined;
	#loading: Promise<void> | undefined;
	#persistAsked = false;
	#loaded = false;
	#volatile = false;
	readonly #unlisten: () => void;

	constructor(accountId: string, deps: Partial<CalendarsStoreDeps> = {}) {
		this.accountId = accountId;
		this.#deps = { ...defaultDeps(), ...deps };
		this.#prefix = keyString(accountKey({ id: accountId }, 'calendars'));
		this.#unlisten = this.#deps.bus.listen((message) => {
			if (message.account === accountId) void this.#reloadKeys(message.keys);
		});
	}

	/**
	 * Reads the stored records, once, then forgets expired deletions (and seeds the demo's
	 * calendars). Changes made meanwhile wait for the records.
	 */
	load(): Promise<void> {
		this.#loading ??= this.#hydrate().then(async () => {
			if (this.#hasExpired()) await this.purge().catch(() => undefined);
			if (__DEMO__) {
				const { demoRecords } = await import('./demo.ts');
				const now = this.#deps.now();
				await this.seedOnce(() => demoRecords(toIsoDate(new Date(now)), now));
			}
		});
		return this.#loading;
	}

	/**
	 * Creates a calendar of the user's. Without a `colorKey` it takes a colour no other calendar has
	 * yet; a null one leaves it uncoloured, so its events linked to a course take the course's.
	 */
	async createCalendar(input: {
		name: string;
		description?: string | null;
		colorKey?: ColorKey | null;
		folderId?: string | null;
	}): Promise<UserCalendar> {
		this.#askPersistence();
		return this.#transact(['settings', 'calendar', 'folder'], (tables) => {
			const stamp = this.#stamp(null);
			const calendar: UserCalendar = {
				id: newId(),
				kind: 'LOCAL',
				name: input.name.trim(),
				description: input.description?.trim() || null,
				ownerId: null,
				origin: null,
				createdAt: stamp,
				updatedAt: stamp,
				deletedAt: null
			};
			const userRows = [...tables.settings.values()].filter((row) =>
				alive(tables.calendar.get(row.calendarId))
			);
			const settings: CalendarSettings = {
				calendarId: calendar.id,
				colorKey:
					input.colorKey === undefined
						? nextFreeColorKey(userRows.map((row) => row.colorKey))
						: input.colorKey,
				visible: true,
				folderId: this.#liveFolder(tables, input.folderId ?? null),
				sortOrder: Math.max(-1, ...userRows.map((row) => row.sortOrder)) + 1,
				updatedAt: stamp
			};
			return {
				changes: [
					{ kind: 'calendar', record: calendar },
					{ kind: 'settings', record: settings }
				],
				result: calendar
			};
		});
	}

	/** Renames a calendar of the user's or changes its description. */
	async updateCalendar(
		id: CalendarId,
		patch: { name?: string; description?: string | null }
	): Promise<void> {
		await this.#transact([['calendar', id]], (tables) => {
			const calendar = this.#editable(tables, id);
			const next: UserCalendar = {
				...calendar,
				name: patch.name?.trim() || calendar.name,
				description:
					patch.description === undefined
						? calendar.description
						: patch.description?.trim() || null,
				updatedAt: this.#stamp(calendar.updatedAt)
			};
			return { changes: [{ kind: 'calendar', record: next }], result: undefined };
		});
	}

	/** Deletes a calendar of the user's with its events; its settings row goes too. */
	async deleteCalendar(id: CalendarId): Promise<void> {
		await this.#transact([['calendar', id], ['settings', id], 'event'], (tables) => {
			const calendar = this.#editable(tables, id);
			const stamp = this.#stamp(calendar.updatedAt);
			return {
				changes: [
					{
						kind: 'calendar',
						record: { ...calendar, updatedAt: stamp, deletedAt: stamp }
					},
					...this.#cascade(tables, id)
				],
				result: undefined
			};
		});
	}

	/**
	 * Changes how calendars look: colour, visibility, folder. System calendars take settings too;
	 * one whose colour is fixed keeps it. Calendars that are gone are skipped.
	 */
	async updateSettings(ids: readonly CalendarId[], patch: SettingsPatch): Promise<void> {
		await this.#transact(
			[...ids.flatMap((id) => [['settings', id] as const, ['calendar', id] as const]), 'folder'],
			(tables) => ({
				changes: ids.flatMap((id): Change[] => {
					if (!this.#hasCalendar(tables, id)) return [];
					const stored = tables.settings.get(id);
					const current = stored ?? defaultsOf(id);
					const recolorable =
						systemCalendars.find((calendar) => calendar.id === id)?.recolorable ?? true;
					const colorKey = patch.colorKey === undefined ? current.colorKey : patch.colorKey;
					const next = {
						colorKey: recolorable ? colorKey : null,
						visible: patch.visible ?? current.visible,
						folderId:
							patch.folderId === undefined
								? current.folderId
								: this.#liveFolder(tables, patch.folderId)
					};
					const same =
						stored !== undefined &&
						next.colorKey === stored.colorKey &&
						next.visible === stored.visible &&
						next.folderId === stored.folderId;
					if (same) return [];
					const record: CalendarSettings = {
						...current,
						...next,
						updatedAt: this.#stamp(stored?.updatedAt ?? null)
					};
					return [{ kind: 'settings', record }];
				}),
				result: undefined
			})
		);
	}

	/** Puts calendars in the order of `ids`. */
	async reorderCalendars(ids: readonly CalendarId[]): Promise<void> {
		await this.#transact(
			ids.flatMap((id) => [['settings', id] as const, ['calendar', id] as const]),
			(tables) => ({
				changes: ids.flatMap((id, index): Change[] => {
					if (!this.#hasCalendar(tables, id)) return [];
					const stored = tables.settings.get(id);
					if (stored?.sortOrder === index) return [];
					const current = stored ?? defaultsOf(id);
					return [
						{
							kind: 'settings',
							record: {
								...current,
								sortOrder: index,
								updatedAt: this.#stamp(stored?.updatedAt ?? null)
							}
						}
					];
				}),
				result: undefined
			})
		);
	}

	async createFolder(name: string): Promise<CalendarFolder> {
		return this.#transact(['folder'], (tables) => {
			const stamp = this.#stamp(null);
			const live = [...tables.folder.values()].filter(alive);
			const folder: CalendarFolder = {
				id: newId(),
				name: name.trim(),
				sortOrder: Math.max(-1, ...live.map((item) => item.sortOrder)) + 1,
				collapsed: false,
				createdAt: stamp,
				updatedAt: stamp,
				deletedAt: null
			};
			return { changes: [{ kind: 'folder', record: folder }], result: folder };
		});
	}

	async updateFolder(id: string, patch: { name?: string; collapsed?: boolean }): Promise<void> {
		await this.#transact([['folder', id]], (tables) => {
			const folder = tables.folder.get(id);
			if (!alive(folder)) return { changes: [], result: undefined };
			const next: CalendarFolder = {
				...folder,
				name: patch.name?.trim() || folder.name,
				collapsed: patch.collapsed ?? folder.collapsed,
				updatedAt: this.#stamp(folder.updatedAt)
			};
			return { changes: [{ kind: 'folder', record: next }], result: undefined };
		});
	}

	/** Deletes a folder; its calendars stay, out of any folder. */
	async deleteFolder(id: string): Promise<void> {
		await this.#transact([['folder', id], 'settings'], (tables) => {
			const folder = tables.folder.get(id);
			if (!alive(folder)) return { changes: [], result: undefined };
			const stamp = this.#stamp(folder.updatedAt);
			const ungrouped = [...tables.settings.values()]
				.filter((row) => row.folderId === id)
				.map((row): Change => ({
					kind: 'settings',
					record: { ...row, folderId: null, updatedAt: this.#stamp(row.updatedAt) }
				}));
			return {
				changes: [
					{ kind: 'folder', record: { ...folder, updatedAt: stamp, deletedAt: stamp } },
					...ungrouped
				],
				result: undefined
			};
		});
	}

	async reorderFolders(ids: readonly string[]): Promise<void> {
		await this.#transact(
			ids.map((id) => ['folder', id] as const),
			(tables) => ({
				changes: ids.flatMap((id, index): Change[] => {
					const folder = tables.folder.get(id);
					if (!alive(folder) || folder.sortOrder === index) return [];
					return [
						{
							kind: 'folder',
							record: { ...folder, sortOrder: index, updatedAt: this.#stamp(folder.updatedAt) }
						}
					];
				}),
				result: undefined
			})
		);
	}

	/**
	 * Creates or updates series together, such as a master and the occurrence edited on its own.
	 * SEQUENCE grows whenever a series' timing or rule changes. Every series must belong to a
	 * calendar that takes events, and one deleted meanwhile is not brought back. An edited
	 * occurrence stays in its master's calendar with its UID; a master's other edited occurrences
	 * follow it to another calendar, and go when it stops repeating or no longer falls on their day.
	 */
	async saveEvents(drafts: readonly EventDraft[]): Promise<UserEventSeries[]> {
		this.#askPersistence();
		const ids = new Set(drafts.flatMap((draft) => [draft.id, draft.seriesId ?? draft.id]));
		for (const row of this.#tables.event.values()) {
			if (row.seriesId !== null && ids.has(row.seriesId)) ids.add(row.id);
		}
		return this.#transact(
			[
				...[...ids].map((id) => ['event', id] as const),
				...drafts.map((draft) => ['calendar', draft.calendarId] as const)
			],
			(tables) => {
				const saved = new Map<string, UserEventSeries>();
				// Masters first, so an occurrence saved with its master follows the new master.
				const ordered = [...drafts].sort(
					(a, b) => Number(a.seriesId !== null) - Number(b.seriesId !== null)
				);
				for (const draft of ordered) {
					const before = tables.event.get(draft.id);
					if (before && before.deletedAt !== null) throw new CalendarsStoreError('deleted');
					const { uid, ...rest } = draft;
					let fields = { ...rest, exDates: sortedDays(rest.exDates) };
					let master: UserEventSeries | undefined;
					if (draft.seriesId !== null) {
						master = saved.get(draft.seriesId) ?? tables.event.get(draft.seriesId);
						if (!alive(master)) throw new CalendarsStoreError('deleted');
						fields = { ...fields, calendarId: master.calendarId, rrule: null, exDates: [] };
					}
					const calendar = tables.calendar.get(fields.calendarId);
					if (!alive(calendar)) throw new CalendarsStoreError('missing-calendar');
					if (!canAddEvents(calendar)) throw new CalendarsStoreError('read-only');
					const stamp = this.#stamp(before?.updatedAt ?? null);
					let eventUid = master?.uid ?? before?.uid ?? uid ?? `${draft.id}@mybicocca`;
					// An imported event can share its UID with one already in the calendar it moves to.
					const moved = !master && before && before.calendarId !== fields.calendarId;
					if (moved && uidTaken(tables, fields.calendarId, eventUid, draft.id)) {
						eventUid = `${draft.id}@mybicocca`;
					}
					const record: UserEventSeries = {
						...fields,
						uid: eventUid,
						sequence: before
							? before.sequence + (timingChanged(before, fields) ? 1 : 0)
							: (master?.sequence ?? 0),
						createdAt: before?.createdAt ?? stamp,
						updatedAt: stamp,
						deletedAt: null
					};
					saved.set(record.id, record);
					tables.event.set(record.id, record);
				}
				const changes: Change[] = [...saved.values()].map((record) => ({ kind: 'event', record }));
				for (const master of saved.values()) {
					if (master.seriesId !== null) continue;
					for (const row of tables.event.values()) {
						if (row.seriesId !== master.id || saved.has(row.id) || !alive(row)) continue;
						const slotKept = master.rrule !== null && hasSlot(master, row.recurrenceDate);
						if (slotKept && row.calendarId === master.calendarId && row.uid === master.uid) {
							continue;
						}
						const stamp = this.#stamp(row.updatedAt);
						const record: UserEventSeries = {
							...row,
							calendarId: master.calendarId,
							uid: master.uid,
							updatedAt: stamp,
							deletedAt: slotKept ? null : stamp
						};
						changes.push({ kind: 'event', record });
					}
				}
				return { changes, result: drafts.map((draft) => saved.get(draft.id)!) };
			}
		);
	}

	/**
	 * Deletes series; a master takes its edited occurrences with it, and an edited occurrence
	 * deleted on its own leaves its day empty in the series.
	 */
	async deleteEvents(ids: readonly string[]): Promise<void> {
		await this.#transact(['event', 'calendar'], (tables) => {
			const doomed = new Set(ids);
			for (const row of tables.event.values()) {
				if (row.seriesId !== null && doomed.has(row.seriesId)) doomed.add(row.id);
			}
			const changes: Change[] = [];
			const skipped = new Map<string, UserEventSeries>();
			for (const id of doomed) {
				const row = tables.event.get(id);
				if (!alive(row)) continue;
				const calendar = tables.calendar.get(row.calendarId);
				if (alive(calendar) && !isEditable(calendar)) throw new CalendarsStoreError('read-only');
				const stamp = this.#stamp(row.updatedAt);
				changes.push({ kind: 'event', record: { ...row, updatedAt: stamp, deletedAt: stamp } });
				if (row.seriesId === null || row.recurrenceDate === null || doomed.has(row.seriesId)) {
					continue;
				}
				const stored = tables.event.get(row.seriesId);
				const master = skipped.get(row.seriesId) ?? stored;
				if (!alive(stored) || !alive(master) || master.exDates.includes(row.recurrenceDate)) {
					continue;
				}
				skipped.set(master.id, {
					...master,
					exDates: sortedDays([...master.exDates, row.recurrenceDate]),
					sequence: stored.sequence + 1,
					updatedAt: this.#stamp(stored.updatedAt)
				});
			}
			for (const record of skipped.values()) changes.push({ kind: 'event', record });
			return { changes, result: undefined };
		});
	}

	/**
	 * Writes records an import or a restore planned: each one replaces the stored record only when
	 * newer, so applying a plan twice changes nothing. A deleted calendar takes its events and its
	 * settings row with it. Returns how many records were written.
	 */
	async apply(plan: Partial<BundlePlan>): Promise<number> {
		this.#askPersistence();
		return this.#transact(kinds, (tables) => this.#merge(tables, plan));
	}

	/**
	 * Writes `build()` when the account has never had a calendar, folder or event, deleted ones
	 * included: the demo's seeding, which must not come back once the user deletes it.
	 */
	async seedOnce(build: () => Partial<BundlePlan>): Promise<boolean> {
		return this.#transact(kinds, (tables) => {
			if (tables.calendar.size + tables.folder.size + tables.event.size > 0) {
				return { changes: [], result: false };
			}
			return { ...this.#merge(tables, build()), result: true };
		});
	}

	/** Forgets records deleted longer than {@link TOMBSTONE_TTL_MS} ago. */
	async purge(): Promise<void> {
		await this.#transact(kinds, (tables) => {
			const cutoff = this.#deps.now() - TOMBSTONE_TTL_MS;
			const expired = (record: { deletedAt: string | null }) =>
				record.deletedAt !== null && Date.parse(record.deletedAt) < cutoff;
			const changes: Change[] = [];
			for (const kind of ['folder', 'calendar', 'event'] as const) {
				for (const [id, record] of tables[kind])
					if (expired(record)) changes.push({ kind, drop: id });
			}
			return { changes, result: undefined };
		});
	}

	/** Stops following the other tabs, once the account is signed out. */
	close(): void {
		this.#unlisten();
	}

	#merge(tables: Tables, plan: Partial<BundlePlan>): { changes: Change[]; result: number } {
		const changes: Change[] = [];
		const take = <K extends RecordKind>(kind: K, record: RecordOf[K]) => {
			const current = tables[kind].get(idOf(kind, record)) as RecordOf[K] | undefined;
			if (current && !isNewer(record, current)) return false;
			changes.push({ kind, record } as Change);
			(tables[kind] as Map<string, RecordOf[K]>).set(idOf(kind, record), record);
			return true;
		};
		for (const folder of plan.folders ?? []) take('folder', folder);
		for (const calendar of plan.calendars ?? []) {
			if (!isSystemCalendarId(calendar.id)) take('calendar', calendar);
		}
		for (const row of plan.settings ?? []) {
			if (this.#hasCalendar(tables, row.calendarId)) take('settings', row);
		}
		// One event per UID and day in a calendar, as Android keeps them: the first one stays.
		const owners = new Map([...tables.event.values()].map((row) => [uidKey(row), row.id]));
		for (const event of plan.events ?? []) {
			const calendar = tables.calendar.get(event.calendarId);
			const owner = owners.get(uidKey(event));
			if (owner !== undefined && owner !== event.id) continue;
			// A deleted calendar's events stay deleted.
			if (calendar && (calendar.deletedAt === null || event.deletedAt !== null)) {
				if (take('event', event)) owners.set(uidKey(event), event.id);
			}
		}
		for (const calendar of plan.calendars ?? []) {
			const current = tables.calendar.get(calendar.id);
			if (current && current.deletedAt !== null)
				changes.push(...this.#cascade(tables, calendar.id));
		}
		return { changes, result: changes.length };
	}

	/** What deleting `calendarId` does to the rest: its events deleted, its settings row gone. */
	#cascade(tables: Tables, calendarId: CalendarId): Change[] {
		const changes: Change[] = [];
		for (const row of tables.event.values()) {
			if (row.calendarId !== calendarId || row.deletedAt !== null) continue;
			const stamp = this.#stamp(row.updatedAt);
			const record = { ...row, updatedAt: stamp, deletedAt: stamp };
			tables.event.set(row.id, record);
			changes.push({ kind: 'event', record });
		}
		if (tables.settings.delete(calendarId)) changes.push({ kind: 'settings', drop: calendarId });
		return changes;
	}

	/** Whether `id` is a system calendar or a live one of the user's. */
	#hasCalendar(tables: Tables, id: CalendarId): boolean {
		return isSystemCalendarId(id) || alive(tables.calendar.get(id));
	}

	#editable(tables: Tables, id: CalendarId): UserCalendar {
		const calendar = tables.calendar.get(id);
		if (!alive(calendar)) throw new CalendarsStoreError('missing-calendar');
		if (!isEditable(calendar)) throw new CalendarsStoreError('read-only');
		return calendar;
	}

	#liveFolder(tables: Tables, id: string | null): string | null {
		return id !== null && alive(tables.folder.get(id)) ? id : null;
	}

	#hasExpired(): boolean {
		const cutoff = this.#deps.now() - TOMBSTONE_TTL_MS;
		return (['folder', 'calendar', 'event'] as const).some((kind) =>
			[...this.#tables[kind].values()].some(
				(record) => record.deletedAt !== null && Date.parse(record.deletedAt) < cutoff
			)
		);
	}

	#stamp(previous: string | null): string {
		return nextUpdatedAt(previous, this.#deps.now());
	}

	#askPersistence(): void {
		if (this.#persistAsked) return;
		this.#persistAsked = true;
		void this.#deps.persistStorage().catch(() => undefined);
	}

	#hydrate(): Promise<void> {
		this.#hydrating ??= this.#serial(async () => {
			try {
				await this.#readAll();
			} catch {
				// Storage that can't be read leaves the calendars empty for this visit.
			}
			this.#volatile = await this.#deps.volatile().catch(() => false);
			this.#loaded = true;
			this.#publish();
		});
		return this.#hydrating;
	}

	#serial<T>(run: () => Promise<T>): Promise<T> {
		const next = this.#queue.then(run, run);
		this.#queue = next.catch(() => undefined);
		return next;
	}

	/**
	 * Runs one change: under the account's lock, with `reads` read again from storage, `change`
	 * works out the records to write, which are written and then announced to the other tabs.
	 * Nothing is written when `change` throws.
	 */
	async #transact<T>(
		reads: Reads,
		change: (tables: Tables) => { changes: Change[]; result: T }
	): Promise<T> {
		await this.#hydrate();
		return this.#serial(() =>
			this.#deps.lock(`calendars:${this.accountId}`, async () => {
				await this.#reread(reads);
				const working = this.#copyTables();
				const { changes: planned, result } = change(working);
				// One write per key, the last planned, so concurrent writes of a key never race.
				const changes = [
					...new Map(planned.map((item) => [this.#keyOf(item), item] as const)).values()
				];
				if (changes.length === 0) return result;
				const written: string[] = [];
				try {
					for (let start = 0; start < changes.length; start += WRITE_BATCH) {
						await Promise.all(
							changes.slice(start, start + WRITE_BATCH).map(async (item) => {
								await this.#write(item);
								written.push(this.#keyOf(item));
							})
						);
					}
				} finally {
					if (written.length > 0) {
						this.#deps.bus.post({ account: this.accountId, keys: written });
						this.#publish();
					}
				}
				return result;
			})
		);
	}

	async #write(item: Change): Promise<void> {
		if ('drop' in item) {
			await this.#deps.persistence.remove(this.#key(item.kind, item.drop));
			this.#tables[item.kind].delete(item.drop);
			return;
		}
		const id = idOf(item.kind, item.record);
		await this.#deps.persistence.write(
			this.#key(item.kind, id),
			{ data: item.record, updatedAt: Date.parse(item.record.updatedAt) },
			true
		);
		(this.#tables[item.kind] as Map<string, typeof item.record>).set(id, item.record);
	}

	#copyTables(): Tables {
		return {
			folder: new Map(this.#tables.folder),
			calendar: new Map(this.#tables.calendar),
			settings: new Map(this.#tables.settings),
			event: new Map(this.#tables.event)
		};
	}

	#key(kind: RecordKind, id: string): string {
		return `${this.#prefix}/${kind}/${encodeURIComponent(id)}`;
	}

	#keyOf(item: Change): string {
		return this.#key(item.kind, 'drop' in item ? item.drop : idOf(item.kind, item.record));
	}

	/** The kind and id a key of this account stands for; null for any other key. */
	#parseKey(key: string): { kind: RecordKind; id: string } | null {
		if (!key.startsWith(`${this.#prefix}/`)) return null;
		const [kind, id, ...rest] = key.slice(this.#prefix.length + 1).split('/');
		if (rest.length > 0 || id === undefined || !kinds.includes(kind as RecordKind)) return null;
		return { kind: kind as RecordKind, id: decodeURIComponent(id) };
	}

	/** Keeps `data` as the record of `kind` and `id` when it reads as one; drops it otherwise. */
	#take(kind: RecordKind, id: string, data: unknown): void {
		const record = data === undefined ? null : decodeRecord(kind, data);
		const table = this.#tables[kind] as Map<string, RecordOf[RecordKind]>;
		if (record !== null && idOf(kind, record) === id) table.set(id, record);
		else table.delete(id);
	}

	async #readAll(): Promise<void> {
		const entries = await this.#deps.persistence.entries(this.#prefix, true);
		for (const kind of kinds) this.#tables[kind].clear();
		for (const [key, entry] of entries) {
			const parsed = this.#parseKey(key);
			if (parsed) this.#take(parsed.kind, parsed.id, entry.data);
		}
		this.#publish();
	}

	async #readKind(kind: RecordKind): Promise<void> {
		const entries = await this.#deps.persistence.entries(`${this.#prefix}/${kind}`, true);
		this.#tables[kind].clear();
		for (const [key, entry] of entries) {
			const parsed = this.#parseKey(key);
			if (parsed?.kind === kind) this.#take(kind, parsed.id, entry.data);
		}
	}

	async #readOne(kind: RecordKind, id: string): Promise<void> {
		const entry = await this.#deps.persistence.read(this.#key(kind, id), true);
		this.#take(kind, id, entry?.data);
	}

	async #reread(reads: Reads): Promise<void> {
		const whole = new Set(reads.filter((read): read is RecordKind => typeof read === 'string'));
		const single = reads.filter(
			(read): read is readonly [RecordKind, string] =>
				typeof read !== 'string' && !whole.has(read[0])
		);
		await Promise.all([
			...[...whole].map((kind) => this.#readKind(kind)),
			...single.map(([kind, id]) => this.#readOne(kind, id))
		]);
		this.#publish();
	}

	/** Another tab changed `keys`: read them again. */
	async #reloadKeys(keys: readonly string[]): Promise<void> {
		await this.#hydrate();
		await this.#serial(async () => {
			const refs = keys.flatMap((key) => {
				const parsed = this.#parseKey(key);
				return parsed ? [[parsed.kind, parsed.id] as const] : [];
			});
			await this.#reread(refs).catch(() => undefined);
		});
	}

	/** Called after every read and write, with the records as they now are. */
	protected abstract changed(view: RecordsView): void;

	#publish(): void {
		this.changed({
			state: {
				folders: [...this.#tables.folder.values()],
				calendars: [...this.#tables.calendar.values()],
				settings: [...this.#tables.settings.values()],
				events: [...this.#tables.event.values()]
			},
			loaded: this.#loaded,
			volatile: this.#volatile
		});
	}
}

/** The settings of a calendar that has none stored. */
export function defaultsOf(calendarId: CalendarId): CalendarSettings {
	const system = systemCalendars.find((calendar) => calendar.id === calendarId);
	return { ...defaultSettings(calendarId, ''), sortOrder: system?.sortOrder ?? 0 };
}

/** Settings rows by calendar. */
export function settingsIndex(
	rows: readonly CalendarSettings[]
): ReadonlyMap<CalendarId, CalendarSettings> {
	return new Map(rows.map((row) => [row.calendarId, row]));
}

let channel: BroadcastChannel | undefined;
const listeners = new Set<(message: CalendarsMessage) => void>();

/** One channel per tab, shared by every account's store. */
const broadcastBus: CalendarsBus = {
	post(message) {
		channel?.postMessage(message);
	},
	listen(listener) {
		if (channel === undefined && typeof BroadcastChannel !== 'undefined') {
			channel = new BroadcastChannel('mybicocca-calendars');
			channel.onmessage = (event: MessageEvent<CalendarsMessage>) => {
				for (const item of listeners) item(event.data);
			};
		}
		listeners.add(listener);
		return () => listeners.delete(listener);
	}
};

function defaultDeps(): CalendarsStoreDeps {
	return {
		persistence: idbPersistence,
		lock: withLock,
		bus: broadcastBus,
		now: Date.now,
		volatile: idbVolatile,
		persistStorage: async () =>
			typeof navigator !== 'undefined' && navigator.storage?.persist
				? navigator.storage.persist()
				: false
	};
}
