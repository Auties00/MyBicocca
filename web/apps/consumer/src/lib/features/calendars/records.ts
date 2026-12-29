import { idbVolatile, storageAnswered, visit } from '#lib/data/idb.ts';
import { silent } from '#lib/data/silent.ts';
import { accountKey } from '#lib/data/keys.ts';
import { withLock } from '#lib/data/locks.ts';
import { keyString } from '#lib/data/queryCache.ts';
import { idbPersistence, type RecordPersistence } from '#lib/data/queryStore.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import { isColorKey, nextFreeColorKey, type ColorKey } from './colors.ts';
import { calendarName, MAX_COURSES, type CalendarCourse, type SharedCalendar } from './link.ts';
import {
	entryId,
	externalCalendarId,
	newId,
	nextUpdatedAt,
	type ExternalCalendar,
	type ExternalCalendarKind,
	type ViewSettings
} from './model.ts';

/*
 * The external calendars the user added and how they see every group and feed, of one account,
 * kept on this browser one encrypted record per key under the account's prefix
 * (`acct/<id>/-/calendarFolders/<kind>/<id>`), so signing out wipes them with the rest of the
 * account. Storage keys, the cross-tab lock and the BroadcastChannel keep their original names
 * so existing browser data stays readable. Every change takes a cross-tab lock, reads the records
 * it changes again (another tab may have changed them), and tells the other tabs which keys to
 * read again. store.svelte.ts makes it reactive.
 *
 * The first version kept the user's own calendars and events under `calendars`: that schema is
 * gone, and its records are dropped the first time the calendars load.
 */

const FEATURE = 'calendarFolders';
const RETIRED_FEATURE = 'calendars';

/** Deleted calendars are kept this long, so another tab never brings one back. */
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60_000;

type RecordKind = 'folder' | 'view';
const kinds: readonly RecordKind[] = ['folder', 'view'];

interface RecordOf {
	folder: ExternalCalendar;
	view: ViewSettings;
}

export type ViewPatch = Partial<Pick<ViewSettings, 'visible' | 'colorKey' | 'collapsed'>>;

/** A message between the tabs of this browser: the keys of an account that changed. */
export interface ExternalCalendarsMessage {
	account: string;
	keys: string[];
}

export interface ExternalCalendarsBus {
	post(message: ExternalCalendarsMessage): void;
	/** Calls `listener` for messages from other tabs; returns the function that stops it. */
	listen(listener: (message: ExternalCalendarsMessage) => void): () => void;
}

export interface ExternalCalendarRecordsDeps {
	persistence: RecordPersistence;
	lock: <T>(name: string, run: () => Promise<T>) => Promise<T>;
	bus: ExternalCalendarsBus;
	now: () => number;
	/** Whether storage lasts no longer than the tab. */
	volatile: () => Promise<boolean>;
	/** Asks the browser not to evict the site's storage. */
	persistStorage: () => Promise<unknown>;
}

/** What the records look like after a read or a write. */
export interface RecordsView {
	calendars: ExternalCalendar[];
	views: ViewSettings[];
	loaded: boolean;
	volatile: boolean;
}

type Change =
	| { kind: 'folder'; record: ExternalCalendar }
	| { kind: 'view'; record: ViewSettings }
	| { kind: RecordKind; drop: string };

interface Tables {
	folder: Map<string, ExternalCalendar>;
	view: Map<string, ViewSettings>;
}

export const alive = (calendar: ExternalCalendar | undefined): calendar is ExternalCalendar =>
	calendar !== undefined && calendar.deletedAt === null;

const text = (value: unknown): value is string => typeof value === 'string';
const optionalText = (value: unknown): string | null => (text(value) ? value : null);

function decodeCourse(value: unknown): CalendarCourse | null {
	if (typeof value !== 'object' || value === null) return null;
	const course = value as Record<string, unknown>;
	if (!text(course.adCod) || !text(course.name)) return null;
	if (!Number.isInteger(course.offerYear) || !Number.isInteger(course.courseYear)) return null;
	return {
		adCod: course.adCod,
		name: course.name,
		offerYear: course.offerYear as number,
		courseYear: course.courseYear as number,
		programCode: optionalText(course.programCode),
		stream: optionalText(course.stream),
		exerciseGroup: optionalText(course.exerciseGroup),
		labGroup: optionalText(course.labGroup),
		unitIds: Array.isArray(course.unitIds) ? course.unitIds.filter(Number.isInteger) : []
	};
}

/** A stored record as this version reads it; null when it doesn't read as one. */
function decodeRecord<K extends RecordKind>(kind: K, data: unknown): RecordOf[K] | null {
	if (typeof data !== 'object' || data === null) return null;
	const value = data as Record<string, unknown>;
	if (!text(value.id) || !text(value.updatedAt)) return null;
	if (kind === 'view') {
		const view: ViewSettings = { id: value.id, updatedAt: value.updatedAt };
		if (typeof value.visible === 'boolean') view.visible = value.visible;
		if (typeof value.collapsed === 'boolean') view.collapsed = value.collapsed;
		if (value.colorKey === null || isColorKey(value.colorKey)) view.colorKey = value.colorKey;
		return view as RecordOf[K];
	}
	const include = value.include as { lessons?: unknown; exams?: unknown } | undefined;
	if (value.kind !== 'programme' && value.kind !== 'imported') return null;
	if (!text(value.name) || !text(value.programCode) || !Number.isInteger(value.academicYear)) {
		return null;
	}
	if (!Array.isArray(value.courses) || !text(value.createdAt)) return null;
	const courses = value.courses.map(decodeCourse);
	if (courses.some((course) => course === null)) return null;
	const calendar: ExternalCalendar = {
		id: value.id,
		kind: value.kind,
		name: value.name,
		academicYear: value.academicYear as number,
		programCode: value.programCode,
		programName: optionalText(value.programName),
		include: { lessons: include?.lessons !== false, exams: include?.exams === true },
		courses: courses as CalendarCourse[],
		sortOrder: Number.isInteger(value.sortOrder) ? (value.sortOrder as number) : 0,
		createdAt: value.createdAt,
		updatedAt: value.updatedAt,
		deletedAt: optionalText(value.deletedAt)
	};
	return calendar as RecordOf[K];
}

export abstract class ExternalCalendarRecords {
	readonly accountId: string;
	readonly #deps: ExternalCalendarRecordsDeps;
	readonly #prefix: string;
	readonly #tables: Tables = { folder: new Map(), view: new Map() };
	/** Runs this tab's reads and writes one at a time, so a late read never undoes a write. */
	#queue: Promise<unknown> = Promise.resolve();
	#hydrating: Promise<void> | undefined;
	#loading: Promise<void> | undefined;
	#persistAsked = false;
	#loaded = false;
	#volatile = false;
	readonly #unlisten: () => void;

	constructor(accountId: string, deps: Partial<ExternalCalendarRecordsDeps> = {}) {
		this.accountId = accountId;
		this.#deps = { ...defaultDeps(), ...deps };
		this.#prefix = keyString(accountKey({ id: accountId }, FEATURE));
		this.#unlisten = this.#deps.bus.listen((message) => {
			if (message.account === accountId) void this.#reloadKeys(message.keys);
		});
	}

	/**
	 * Reads the stored records, once: drops the retired schema's, forgets expired deletions and
	 * seeds the demo's external calendars. Changes made meanwhile wait for the records.
	 */
	load(): Promise<void> {
		this.#loading ??= this.#hydrate().then(async () => {
			const retired = keyString(accountKey({ id: this.accountId }, RETIRED_FEATURE));
			await this.#deps.persistence.remove(retired).catch(() => undefined);
			if (this.#hasExpired()) await this.purge().catch(() => undefined);
			if (__DEMO__) {
				const { demoExternalCalendars } = await import('./demo.ts');
				await this.seedOnce(() => demoExternalCalendars(this.#deps.now()));
			}
		});
		return this.#loading;
	}

	/** Creates an external calendar from a definition: another programme's, or one a link brought. */
	async createCalendar(
		kind: ExternalCalendarKind,
		definition: SharedCalendar,
		options: { programName?: string | null; colorKey?: ColorKey | null } = {}
	): Promise<ExternalCalendar> {
		this.#askPersistence();
		return this.#transact(['folder', 'view'], (tables) => {
			const stamp = this.#stamp(null);
			const live = [...tables.folder.values()].filter(alive);
			const calendar: ExternalCalendar = {
				id: newId(),
				kind,
				name: calendarName(definition.name),
				academicYear: definition.academicYear,
				programCode: definition.programCode,
				programName: options.programName ?? null,
				include: { ...definition.include },
				courses: definition.courses.slice(0, MAX_COURSES).map((course) => ({
					...course,
					unitIds: [...course.unitIds]
				})),
				sortOrder: Math.max(-1, ...live.map((item) => item.sortOrder)) + 1,
				createdAt: stamp,
				updatedAt: stamp,
				deletedAt: null
			};
			const used = [...tables.view.values()].map((view) => view.colorKey ?? null);
			const colorKey =
				options.colorKey === undefined ? nextFreeColorKey(used) : (options.colorKey ?? null);
			const changes: Change[] = [{ kind: 'folder', record: calendar }];
			if (colorKey !== null) {
				const id = entryId(externalCalendarId(calendar.id), 'lesson');
				changes.push({ kind: 'view', record: { id, colorKey, updatedAt: stamp } });
			}
			return { changes, result: calendar };
		});
	}

	/** Renames an external calendar; its definition stays as it was added. */
	async renameCalendar(id: string, name: string): Promise<void> {
		await this.#transact([['folder', id]], (tables) => {
			const calendar = tables.folder.get(id);
			const trimmed = calendarName(name);
			if (!alive(calendar) || trimmed === '' || trimmed === calendar.name) {
				return { changes: [], result: undefined };
			}
			const record = { ...calendar, name: trimmed, updatedAt: this.#stamp(calendar.updatedAt) };
			return { changes: [{ kind: 'folder', record }], result: undefined };
		});
	}

	/** Deletes an external calendar, and how it was shown: that is returned, for `restoreCalendar`. */
	async deleteCalendar(id: string): Promise<ViewSettings[]> {
		return this.#transact([['folder', id], 'view'], (tables) => {
			const calendar = tables.folder.get(id);
			if (!alive(calendar)) return { changes: [], result: [] };
			const stamp = this.#stamp(calendar.updatedAt);
			const prefix = externalCalendarId(id);
			const views = [...tables.view.values()].filter(
				({ id: key }) => key === prefix || key.startsWith(`${prefix}/`)
			);
			return {
				changes: [
					{ kind: 'folder', record: { ...calendar, updatedAt: stamp, deletedAt: stamp } },
					...views.map((view): Change => ({ kind: 'view', drop: view.id }))
				],
				result: views
			};
		});
	}

	/** Takes back `deleteCalendar`: the calendar in its place in the list, shown as it was. */
	async restoreCalendar(id: string, views: readonly ViewSettings[]): Promise<void> {
		await this.#transact([['folder', id], 'view'], (tables) => {
			const calendar = tables.folder.get(id);
			if (!calendar || calendar.deletedAt === null) return { changes: [], result: undefined };
			const stamp = this.#stamp(calendar.updatedAt);
			return {
				changes: [
					{ kind: 'folder', record: { ...calendar, updatedAt: stamp, deletedAt: null } },
					...views.map((view): Change => ({ kind: 'view', record: { ...view, updatedAt: stamp } }))
				],
				result: undefined
			};
		});
	}

	/** Puts the user's external calendars in the order of `ids`. */
	async reorderCalendars(ids: readonly string[]): Promise<void> {
		await this.#transact(['folder'], (tables) => ({
			changes: ids.flatMap((id, index): Change[] => {
				const calendar = tables.folder.get(id);
				if (!alive(calendar) || calendar.sortOrder === index) return [];
				const record = {
					...calendar,
					sortOrder: index,
					updatedAt: this.#stamp(calendar.updatedAt)
				};
				return [{ kind: 'folder', record }];
			}),
			result: undefined
		}));
	}

	/** Changes how groups and feeds show: visible, colour, folded. */
	async updateViews(ids: readonly string[], patch: ViewPatch): Promise<void> {
		await this.#transact(
			ids.map((id) => ['view', id] as const),
			(tables) => ({
				changes: ids.flatMap((id): Change[] => {
					const stored = tables.view.get(id);
					const next: ViewSettings = { ...(stored ?? { id, updatedAt: '' }) };
					if (patch.visible !== undefined) next.visible = patch.visible;
					if (patch.collapsed !== undefined) next.collapsed = patch.collapsed;
					if (patch.colorKey !== undefined) next.colorKey = patch.colorKey;
					const same =
						stored !== undefined &&
						next.visible === stored.visible &&
						next.collapsed === stored.collapsed &&
						next.colorKey === stored.colorKey;
					if (same) return [];
					next.updatedAt = this.#stamp(stored?.updatedAt ?? null);
					return [{ kind: 'view', record: next }];
				}),
				result: undefined
			})
		);
	}

	/**
	 * Writes `build()` when the account has never had an external calendar, deleted ones included:
	 * the demo's seeding, which must not come back once the user deletes it.
	 */
	async seedOnce(
		build: () => { calendars: ExternalCalendar[]; views: ViewSettings[] }
	): Promise<boolean> {
		return this.#transact(kinds, (tables) => {
			if (tables.folder.size > 0) return { changes: [], result: false };
			const { calendars, views } = build();
			return {
				changes: [
					...calendars.map((record): Change => ({ kind: 'folder', record })),
					...views.map((record): Change => ({ kind: 'view', record }))
				],
				result: true
			};
		});
	}

	/** Forgets calendars deleted longer than {@link TOMBSTONE_TTL_MS} ago. */
	async purge(): Promise<void> {
		await this.#transact(['folder'], (tables) => {
			const cutoff = this.#deps.now() - TOMBSTONE_TTL_MS;
			const changes: Change[] = [];
			for (const [id, calendar] of tables.folder) {
				if (calendar.deletedAt !== null && Date.parse(calendar.deletedAt) < cutoff) {
					changes.push({ kind: 'folder', drop: id });
				}
			}
			return { changes, result: undefined };
		});
	}

	/** Stops following the other tabs, once the account is signed out. */
	close(): void {
		this.#unlisten();
	}

	#hasExpired(): boolean {
		const cutoff = this.#deps.now() - TOMBSTONE_TTL_MS;
		return [...this.#tables.folder.values()].some(
			(calendar) => calendar.deletedAt !== null && Date.parse(calendar.deletedAt) < cutoff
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
			} catch (error) {
				// Storage that can't be read leaves the external calendars empty for this visit; storage
				// that gives no answer, only until it answers: then they are read again.
				if (silent(error))
					void storageAnswered().then(() => {
						this.#hydrating = undefined;
						void this.#hydrate();
					});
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
	 */
	async #transact<T>(
		reads: ReadonlyArray<RecordKind | readonly [RecordKind, string]>,
		change: (tables: Tables) => { changes: Change[]; result: T }
	): Promise<T> {
		await this.#hydrate();
		return this.#serial(() =>
			this.#deps.lock(`calendarFolders:${this.accountId}`, async () => {
				const since = visit();
				await this.#reread(reads);
				const working: Tables = {
					folder: new Map(this.#tables.folder),
					view: new Map(this.#tables.view)
				};
				const { changes: planned, result } = change(working);
				const changes = [
					...new Map(planned.map((item) => [this.#keyOf(item), item] as const)).values()
				];
				if (changes.length === 0) return result;
				const written: string[] = [];
				try {
					await Promise.all(
						changes.map(async (item) => {
							await this.#write(item, since);
							written.push(this.#keyOf(item));
						})
					);
				} catch (error) {
					// Perhaps made later: shown then as they are stored.
					const keys = changes.map((item) => this.#keyOf(item));
					if (silent(error)) void storageAnswered().then(() => this.#reloadKeys(keys));
					throw error;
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

	async #write(item: Change, since: number): Promise<void> {
		if ('drop' in item) {
			await this.#deps.persistence.remove(this.#key(item.kind, item.drop));
			this.#tables[item.kind].delete(item.drop);
			return;
		}
		const id = item.record.id;
		await this.#deps.persistence.write(
			this.#key(item.kind, id),
			{ data: item.record, updatedAt: Date.parse(item.record.updatedAt) },
			true,
			since
		);
		if (item.kind === 'folder') this.#tables.folder.set(id, item.record);
		else this.#tables.view.set(id, item.record);
	}

	#key(kind: RecordKind, id: string): string {
		return `${this.#prefix}/${kind}/${encodeURIComponent(id)}`;
	}

	#keyOf(item: Change): string {
		return this.#key(item.kind, 'drop' in item ? item.drop : item.record.id);
	}

	#parseKey(key: string): { kind: RecordKind; id: string } | null {
		if (!key.startsWith(`${this.#prefix}/`)) return null;
		const [kind, id, ...rest] = key.slice(this.#prefix.length + 1).split('/');
		if (rest.length > 0 || id === undefined || !kinds.includes(kind as RecordKind)) return null;
		return { kind: kind as RecordKind, id: decodeURIComponent(id) };
	}

	#take(kind: RecordKind, id: string, data: unknown): void {
		const record = data === undefined ? null : decodeRecord(kind, data);
		const table = this.#tables[kind] as Map<string, RecordOf[RecordKind]>;
		if (record !== null && record.id === id) table.set(id, record);
		else table.delete(id);
	}

	async #readAll(): Promise<void> {
		const entries = await this.#deps.persistence.entries(this.#prefix, true);
		for (const kind of kinds) this.#tables[kind].clear();
		for (const [key, entry] of entries) {
			const parsed = this.#parseKey(key);
			if (parsed) this.#take(parsed.kind, parsed.id, entry.data);
		}
	}

	async #reread(reads: ReadonlyArray<RecordKind | readonly [RecordKind, string]>): Promise<void> {
		await Promise.all(
			reads.map(async (read) => {
				if (typeof read === 'string') {
					const entries = await this.#deps.persistence.entries(`${this.#prefix}/${read}`, true);
					this.#tables[read].clear();
					for (const [key, entry] of entries) {
						const parsed = this.#parseKey(key);
						if (parsed?.kind === read) this.#take(read, parsed.id, entry.data);
					}
					return;
				}
				const [kind, id] = read;
				if (reads.includes(kind)) return;
				const entry = await this.#deps.persistence.read(this.#key(kind, id), true);
				this.#take(kind, id, entry?.data);
			})
		);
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
			calendars: [...this.#tables.folder.values()],
			views: [...this.#tables.view.values()],
			loaded: this.#loaded,
			volatile: this.#volatile
		});
	}
}

let channel: BroadcastChannel | undefined;
const listeners = new Set<(message: ExternalCalendarsMessage) => void>();

/** One channel per tab, shared by every account's store. */
const broadcastBus: ExternalCalendarsBus = {
	post(message) {
		channel?.postMessage(message);
	},
	listen(listener) {
		if (channel === undefined && typeof BroadcastChannel !== 'undefined') {
			channel = new BroadcastChannel('mybicocca-calendar-folders');
			channel.onmessage = (event: MessageEvent<ExternalCalendarsMessage>) => {
				for (const item of listeners) item(event.data);
			};
		}
		listeners.add(listener);
		return () => listeners.delete(listener);
	}
};

function defaultDeps(): ExternalCalendarRecordsDeps {
	return {
		persistence: idbPersistence,
		lock: (name, run) => withLock(name, run),
		bus: broadcastBus,
		now: Date.now,
		volatile: idbVolatile,
		persistStorage: async () =>
			typeof navigator !== 'undefined' && navigator.storage?.persist
				? toast.holdFor(navigator.storage.persist())
				: false
	};
}
