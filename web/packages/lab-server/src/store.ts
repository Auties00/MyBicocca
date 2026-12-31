import type {
	Actor,
	AnyItem,
	Batch,
	BatchResult,
	Change,
	Clash,
	Edited,
	Edit,
	Grid,
	Kind,
	Reading,
	Recording,
	RecordingInfo,
	Snapshot
} from './protocol.ts';
import { PLAN_KINDS, isRecord, missingField } from './schema.ts';

type Fields = Record<string, unknown>;

/** A batch that can't be applied; `edit` is the one at fault. */
export class Refused extends Error {
	readonly status: number;
	readonly edit?: number;

	constructor(status: number, message: string, edit?: number) {
		super(message);
		this.status = status;
		this.edit = edit;
	}
}

interface ItemRow {
	[column: string]: SqlStorageValue;
	kind: string;
	id: string;
	rev: number;
	born: number;
	deleted: number;
	fields: string;
	field_revs: string;
}

interface RecordingRow {
	[column: string]: SqlStorageValue;
	id: string;
	name: string;
	venue_rev: number | null;
	size: number;
	sha256: string;
	uploaded_at_ms: number;
	uploaded_by: string;
	manifest: string;
}

const MAX_EDITED = 500;
const TABLES = [
	'items',
	'batches',
	'changes',
	'clashes',
	'plan_revs',
	'grids',
	'readings',
	'recordings'
] as const;

export interface Backup {
	version: 1;
	building: string;
	rev: number;
	takenAtMs: number;
	tables: Record<(typeof TABLES)[number], Record<string, SqlStorageValue>[]>;
}

function same(a: unknown, b: unknown): boolean {
	return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/** Items never hold nulls: setting a field to null removes it. */
function merged(fields: Fields, change: Fields): Fields {
	const out = { ...fields };
	for (const [key, value] of Object.entries(change)) {
		if (value === null) delete out[key];
		else out[key] = value;
	}
	return out;
}

/** One building's data in a Durable Object's SQLite, with every change ever made to it. */
export class BuildingStore {
	readonly #sql: SqlStorage;
	readonly #storage: DurableObjectStorage;
	readonly #building: string;

	constructor(storage: DurableObjectStorage, building: string) {
		this.#storage = storage;
		this.#sql = storage.sql;
		this.#building = building;
		this.#sql.exec(`
			CREATE TABLE IF NOT EXISTS items (
				kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, born INTEGER NOT NULL,
				deleted INTEGER NOT NULL, fields TEXT NOT NULL, field_revs TEXT NOT NULL,
				PRIMARY KEY (kind, id)
			) WITHOUT ROWID;
			CREATE INDEX IF NOT EXISTS items_rev ON items (rev);
			CREATE TABLE IF NOT EXISTS batches (
				rev INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, at_ms INTEGER NOT NULL,
				by_id TEXT NOT NULL, by_name TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS changes (
				rev INTEGER NOT NULL, n INTEGER NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
				before TEXT, after TEXT, PRIMARY KEY (rev, n)
			) WITHOUT ROWID;
			CREATE INDEX IF NOT EXISTS changes_item ON changes (kind, id, rev);
			CREATE TABLE IF NOT EXISTS clashes (
				n INTEGER PRIMARY KEY AUTOINCREMENT, rev INTEGER NOT NULL, kind TEXT NOT NULL,
				id TEXT NOT NULL, field TEXT, lost_value TEXT NOT NULL, lost_rev INTEGER NOT NULL,
				kept_value TEXT NOT NULL, settled INTEGER NOT NULL DEFAULT 0
			);
			CREATE TABLE IF NOT EXISTS plan_revs (floor TEXT PRIMARY KEY, rev INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS grids (
				floor TEXT PRIMARY KEY, plan_rev INTEGER NOT NULL, grid TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS readings (beacon TEXT PRIMARY KEY, reading TEXT NOT NULL);
			CREATE TABLE IF NOT EXISTS recordings (
				id TEXT PRIMARY KEY, name TEXT NOT NULL, venue_rev INTEGER, size INTEGER NOT NULL,
				sha256 TEXT NOT NULL, uploaded_at_ms INTEGER NOT NULL, uploaded_by TEXT NOT NULL,
				manifest TEXT NOT NULL
			);
		`);
	}

	get rev(): number {
		return this.#sql.exec<{ rev: number }>('SELECT COALESCE(MAX(rev), 0) AS rev FROM batches').one()
			.rev;
	}

	/**
	 * Everything, or with `since` only what changed after that revision, deletions included. With `kinds`
	 * only items of those kinds, and with `layer` only the lines of that layer.
	 */
	snapshot(since = 0, kinds: readonly Kind[] = [], layer: string | null = null): Snapshot {
		const rows = this.#sql.exec<ItemRow>(
			`SELECT * FROM items WHERE rev > ? ${since > 0 ? '' : 'AND deleted = 0'}
			 ${kinds.length > 0 ? `AND kind IN (${kinds.map(() => '?').join()})` : ''}
			 ${layer === null ? '' : `AND (kind != 'line' OR json_extract(fields, '$.layer') = ?)`}
			 ORDER BY rev, kind, id`,
			since,
			...kinds,
			...(layer === null ? [] : [layer])
		);
		return { building: this.#building, rev: this.rev, items: [...rows].map(toItem) };
	}

	/** The data as it was right after revision `at`. */
	snapshotAt(at: number): Snapshot {
		const items = new Map<string, AnyItem>();
		for (const item of this.snapshot().items) items.set(`${item.kind} ${item.id}`, item);
		const undo = this.#sql.exec<{ kind: string; id: string; before: string | null; after: string }>(
			'SELECT kind, id, before, after FROM changes WHERE rev > ? ORDER BY rev DESC, n DESC',
			at
		);
		for (const c of undo) {
			const key = `${c.kind} ${c.id}`;
			if (c.before === null) {
				items.delete(key);
				continue;
			}
			const before = JSON.parse(c.before) as Fields;
			const now = c.after === null ? {} : (items.get(key)?.fields ?? {});
			items.set(key, {
				kind: c.kind,
				id: c.id,
				rev: at,
				fields: merged(now as Fields, before)
			} as AnyItem);
		}
		return { building: this.#building, rev: Math.min(at, this.rev), items: [...items.values()] };
	}

	apply(batch: Batch, by: Actor, atMs: number): BatchResult {
		return this.#storage.transactionSync(() => this.#apply(batch, by, atMs));
	}

	#apply(batch: Batch, by: Actor, atMs: number): BatchResult {
		const known = this.#sql
			.exec<{ rev: number; by_id: string }>('SELECT rev, by_id FROM batches WHERE id = ?', batch.id)
			.toArray()[0];
		if (known) {
			if (known.by_id !== by.id) throw new Refused(409, 'this batch id is already in use');
			return {
				rev: this.rev,
				repeated: true,
				changes: [],
				clashes: [],
				items: this.#items(batch.edits)
			};
		}
		const rev = this.rev + 1;
		if (batch.base >= rev) throw new Refused(409, 'the base revision is newer than the data');
		this.#sql.exec(
			'INSERT INTO batches (rev, id, at_ms, by_id, by_name) VALUES (?, ?, ?, ?, ?)',
			rev,
			batch.id,
			atMs,
			by.id,
			by.name
		);
		const changes: Change[] = [];
		const clashes: Clash[] = [];
		const floors = new Set<string>();
		for (const [i, edit] of batch.edits.entries()) {
			const change = this.#edit(edit, batch.base, rev, by, i, clashes, floors, atMs);
			if (!change) continue;
			this.#sql.exec(
				'INSERT INTO changes (rev, n, kind, id, before, after) VALUES (?, ?, ?, ?, ?, ?)',
				rev,
				i,
				edit.kind,
				edit.id,
				change.before && JSON.stringify(change.before),
				change.after && JSON.stringify(change.after)
			);
			changes.push({ rev, atMs, by: by.name, kind: edit.kind, id: edit.id, ...change });
		}
		for (const floor of floors) {
			this.#sql.exec(
				`INSERT INTO plan_revs (floor, rev) VALUES (?, ?)
				 ON CONFLICT (floor) DO UPDATE SET rev = excluded.rev`,
				floor,
				rev
			);
		}
		return { rev, repeated: false, changes, clashes, items: this.#items(changes) };
	}

	/** Applies one edit, adding to `clashes` and `floors`; null if it changes nothing. */
	#edit(
		edit: Edit,
		base: number,
		rev: number,
		by: Actor,
		index: number,
		clashes: Clash[],
		floors: Set<string>,
		atMs: number
	): Pick<Change, 'before' | 'after'> | null {
		const row = this.#row(edit.kind, edit.id);
		const fields: Fields = row ? JSON.parse(row.fields) : {};
		const alive = row !== undefined && row.deleted === 0;
		const clash = (field: string | null, lostRev: number, lost: unknown, kept: unknown) =>
			this.#clash(clashes, { rev, atMs, by, edit, field, lostRev, lost, kept });

		if (edit.op === 'delete') {
			if (!alive) return null;
			if (this.#foreign(row.rev, base, by)) clash(null, row.rev, fields, null);
			this.#sql.exec(
				'UPDATE items SET deleted = 1, rev = ? WHERE kind = ? AND id = ?',
				rev,
				edit.kind,
				edit.id
			);
			touchPlan(edit, fields, floors);
			return { before: fields, after: null };
		}

		const next = merged(fields, edit.fields);
		const missing = missingField(edit.kind, next);
		if (missing) throw new Refused(400, `${edit.kind} needs ${missing}`, index);

		if (!alive) {
			if (row && this.#foreign(row.rev, base, by)) clash(null, row.rev, null, next);
			this.#sql.exec(
				`INSERT INTO items (kind, id, rev, born, deleted, fields, field_revs)
				 VALUES (?, ?, ?, ?, 0, ?, '{}')
				 ON CONFLICT (kind, id) DO UPDATE SET rev = excluded.rev, born = excluded.born,
				 deleted = 0, fields = excluded.fields, field_revs = '{}'`,
				edit.kind,
				edit.id,
				rev,
				rev,
				JSON.stringify(next)
			);
			touchPlan(edit, next, floors);
			return { before: null, after: next };
		}

		const fieldRevs: Record<string, number> = JSON.parse(row.field_revs);
		const before: Fields = {};
		const after: Fields = {};
		for (const [key, value] of Object.entries(edit.fields)) {
			if (same(fields[key], value)) continue;
			const setAt = fieldRevs[key] ?? row.born;
			if (this.#foreign(setAt, base, by)) clash(key, setAt, fields[key] ?? null, value);
			before[key] = fields[key] ?? null;
			after[key] = value;
			fieldRevs[key] = rev;
		}
		if (Object.keys(after).length === 0) return null;
		this.#sql.exec(
			'UPDATE items SET rev = ?, fields = ?, field_revs = ? WHERE kind = ? AND id = ?',
			rev,
			JSON.stringify(next),
			JSON.stringify(fieldRevs),
			edit.kind,
			edit.id
		);
		touchPlan(edit, fields, floors);
		touchPlan(edit, next, floors);
		return { before, after };
	}

	/** Whether someone else wrote revision `rev` without the editor having seen it. */
	#foreign(rev: number, base: number, by: Actor): boolean {
		if (rev <= base) return false;
		return this.#author(rev)?.by_id !== by.id;
	}

	#author(rev: number): { by_id: string; by_name: string } | undefined {
		return this.#sql
			.exec<{ by_id: string; by_name: string }>(
				'SELECT by_id, by_name FROM batches WHERE rev = ?',
				rev
			)
			.toArray()[0];
	}

	#clash(
		out: Clash[],
		c: {
			rev: number;
			atMs: number;
			by: Actor;
			edit: Edit;
			field: string | null;
			lostRev: number;
			lost: unknown;
			kept: unknown;
		}
	): void {
		const { n } = this.#sql
			.exec<{ n: number }>(
				`INSERT INTO clashes (rev, kind, id, field, lost_value, lost_rev, kept_value)
				 VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING n`,
				c.rev,
				c.edit.kind,
				c.edit.id,
				c.field,
				JSON.stringify(c.lost),
				c.lostRev,
				JSON.stringify(c.kept)
			)
			.one();
		out.push({
			n,
			rev: c.rev,
			atMs: c.atMs,
			kind: c.edit.kind,
			id: c.edit.id,
			field: c.field,
			lostValue: c.lost,
			lostBy: this.#author(c.lostRev)?.by_name ?? '',
			keptValue: c.kept,
			keptBy: c.by.name
		});
	}

	#row(kind: string, id: string): ItemRow | undefined {
		return this.#sql
			.exec<ItemRow>('SELECT * FROM items WHERE kind = ? AND id = ?', kind, id)
			.toArray()[0];
	}

	#items(of: { kind: Kind; id: string }[]): AnyItem[] {
		const out = new Map<string, AnyItem>();
		for (const { kind, id } of of) {
			const row = this.#row(kind, id);
			if (row) out.set(`${kind} ${id}`, toItem(row));
		}
		return [...out.values()];
	}

	/** Newest first: one item's changes, or everyone's. */
	history(options: { kind?: Kind; id?: string; before?: number; limit: number }): Change[] {
		const item = options.kind !== undefined && options.id !== undefined;
		const rows = this.#sql.exec<{
			rev: number;
			at_ms: number;
			by_name: string;
			kind: Kind;
			id: string;
			before: string | null;
			after: string | null;
		}>(
			`SELECT c.rev, b.at_ms, b.by_name, c.kind, c.id, c.before, c.after
			 FROM changes c JOIN batches b ON b.rev = c.rev
			 WHERE c.rev < ? ${item ? 'AND c.kind = ? AND c.id = ?' : ''}
			 ORDER BY c.rev DESC, c.n DESC LIMIT ?`,
			...[
				options.before ?? Number.MAX_SAFE_INTEGER,
				...(item ? [options.kind!, options.id!] : []),
				options.limit
			]
		);
		return [...rows].map((r) => ({
			rev: r.rev,
			atMs: r.at_ms,
			by: r.by_name,
			kind: r.kind,
			id: r.id,
			before: r.before === null ? null : JSON.parse(r.before),
			after: r.after === null ? null : JSON.parse(r.after)
		}));
	}

	/** Who changed how much of each kind, by day in UTC; the newest first. */
	edited(): Edited[] {
		return this.#sql
			.exec<{ at_ms: number; by_name: string; kind: Kind; things: number }>(
				`SELECT MAX(b.at_ms) AS at_ms, b.by_name, c.kind, COUNT(DISTINCT c.id) AS things
				 FROM changes c JOIN batches b ON b.rev = c.rev
				 GROUP BY b.at_ms / 86400000, b.by_name, c.kind ORDER BY 1 DESC LIMIT ?`,
				MAX_EDITED
			)
			.toArray()
			.map((r) => ({ atMs: r.at_ms, by: r.by_name, kind: r.kind, count: r.things }));
	}

	clashes(): Clash[] {
		const rows = this.#sql.exec<{
			n: number;
			rev: number;
			at_ms: number;
			kind: Kind;
			id: string;
			field: string | null;
			lost_value: string;
			kept_value: string;
			lost_by: string | null;
			kept_by: string;
		}>(
			`SELECT c.*, k.at_ms, k.by_name AS kept_by, l.by_name AS lost_by
			 FROM clashes c JOIN batches k ON k.rev = c.rev LEFT JOIN batches l ON l.rev = c.lost_rev
			 WHERE c.settled = 0 ORDER BY c.n DESC LIMIT 500`
		);
		return [...rows].map((r) => ({
			n: r.n,
			rev: r.rev,
			atMs: r.at_ms,
			kind: r.kind,
			id: r.id,
			field: r.field,
			lostValue: JSON.parse(r.lost_value),
			lostBy: r.lost_by ?? '',
			keptValue: JSON.parse(r.kept_value),
			keptBy: r.kept_by
		}));
	}

	settleClash(n: number): void {
		this.#sql.exec('UPDATE clashes SET settled = 1 WHERE n = ?', n);
	}

	/** Keeps the newest reading of each beacon; returns the ones that were news. */
	addReadings(readings: Reading[]): Reading[] {
		return this.#storage.transactionSync(() =>
			readings.filter((r) => {
				const old = this.#sql
					.exec<{ reading: string }>('SELECT reading FROM readings WHERE beacon = ?', r.beacon)
					.toArray()[0];
				if (old && (JSON.parse(old.reading) as Reading).seenAtMs >= r.seenAtMs) return false;
				this.#sql.exec(
					'INSERT OR REPLACE INTO readings (beacon, reading) VALUES (?, ?)',
					r.beacon,
					JSON.stringify(r)
				);
				return true;
			})
		);
	}

	readings(): Reading[] {
		return [...this.#sql.exec<{ reading: string }>('SELECT reading FROM readings')].map((r) =>
			JSON.parse(r.reading)
		);
	}

	putGrid(floor: string, planRev: number, grid: Grid['grid']): void {
		const old = this.#sql
			.exec<{ plan_rev: number }>('SELECT plan_rev FROM grids WHERE floor = ?', floor)
			.toArray()[0];
		if (old && old.plan_rev > planRev) throw new Refused(409, 'newer walkable areas are saved');
		if (planRev > this.rev) throw new Refused(409, 'the plan revision does not exist yet');
		this.#sql.exec(
			'INSERT OR REPLACE INTO grids (floor, plan_rev, grid) VALUES (?, ?, ?)',
			floor,
			planRev,
			JSON.stringify(grid)
		);
	}

	grids(): Grid[] {
		const rows = this.#sql.exec<{ floor: string; plan_rev: number; grid: string; now: number }>(
			`SELECT g.*, COALESCE(p.rev, 0) AS now FROM grids g LEFT JOIN plan_revs p USING (floor)
			 ORDER BY g.floor`
		);
		return [...rows].map((r) => ({
			floor: r.floor,
			planRev: r.plan_rev,
			stale: r.now > r.plan_rev,
			grid: JSON.parse(r.grid)
		}));
	}

	putRecording(id: string, info: RecordingInfo, size: number, by: Actor, atMs: number): void {
		this.#sql.exec(
			`INSERT INTO recordings (id, name, venue_rev, size, sha256, uploaded_at_ms, uploaded_by, manifest)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT (id) DO UPDATE SET name = excluded.name, venue_rev = excluded.venue_rev,
			 size = excluded.size, sha256 = excluded.sha256, manifest = excluded.manifest`,
			id,
			info.name,
			info.venueRev,
			size,
			info.sha256,
			atMs,
			by.name,
			info.manifest
		);
	}

	recordings(): Recording[] {
		return this.#sql
			.exec<RecordingRow>('SELECT * FROM recordings ORDER BY uploaded_at_ms DESC, id')
			.toArray()
			.map(toRecording);
	}

	/** One recording's manifest.json, as it was uploaded. */
	manifest(id: string): string | undefined {
		return this.#sql
			.exec<{ manifest: string }>('SELECT manifest FROM recordings WHERE id = ?', id)
			.toArray()[0]?.manifest;
	}

	/** Its name, unless there was none. */
	removeRecording(id: string): string | undefined {
		return this.#sql
			.exec<{ name: string }>('DELETE FROM recordings WHERE id = ? RETURNING name', id)
			.toArray()[0]?.name;
	}

	backup(takenAtMs: number): Backup {
		const tables = Object.fromEntries(
			TABLES.map((t) => [t, this.#sql.exec(`SELECT * FROM ${t}`).toArray()])
		) as Backup['tables'];
		return { version: 1, building: this.#building, rev: this.rev, takenAtMs, tables };
	}

	/** Fills an empty store from a backup; refuses if there is anything in it. */
	restore(backup: Backup): void {
		if (backup.version !== 1) throw new Refused(400, 'unknown backup version');
		if (backup.building !== this.#building)
			throw new Refused(400, 'this backup is of another building');
		this.#storage.transactionSync(() => {
			for (const t of TABLES) {
				if (this.#sql.exec(`SELECT 1 FROM ${t} LIMIT 1`).toArray().length > 0)
					throw new Refused(409, 'only an empty store can be restored');
			}
			for (const t of TABLES) {
				const columns = this.#sql
					.exec<{ name: string }>(`SELECT name FROM pragma_table_info('${t}')`)
					.toArray()
					.map((c) => c.name);
				const insert = `INSERT INTO ${t} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`;
				for (const row of backup.tables[t] ?? [])
					this.#sql.exec(insert, ...columns.map((c) => row[c] ?? null));
			}
		});
	}
}

/** Notes the floor whose walkable areas this edit puts out of date. */
function touchPlan(edit: Edit, fields: Fields, floors: Set<string>): void {
	if (!PLAN_KINDS.includes(edit.kind)) return;
	const floor = edit.kind === 'floor' ? edit.id : fields.floor;
	if (typeof floor === 'string') floors.add(floor);
}

function toItem(row: ItemRow): AnyItem {
	return {
		kind: row.kind,
		id: row.id,
		rev: row.rev,
		...(row.deleted ? { deleted: true as const } : {}),
		fields: JSON.parse(row.fields)
	} as AnyItem;
}

/** How long the streams of a recording's manifest.json run, all together. */
function durationOf(streams: Record<string, unknown>): number | null {
	let first = Infinity;
	let last = -Infinity;
	for (const stream of Object.values(streams)) {
		if (!isRecord(stream) || !stream.rows) continue;
		const { first_t_ns: from, last_t_ns: to } = stream;
		if (typeof from !== 'number' || typeof to !== 'number' || from <= 0) continue;
		first = Math.min(first, from);
		last = Math.max(last, to);
	}
	return last > first ? Math.round((last - first) / 1e6) : null;
}

const rowsOf = (streams: Record<string, unknown>) =>
	Object.fromEntries(
		Object.entries(streams).flatMap(([name, s]) =>
			isRecord(s) && typeof s.rows === 'number' ? [[name, s.rows]] : []
		)
	);

function toRecording(r: RecordingRow): Recording {
	const manifest = JSON.parse(r.manifest) as Record<string, unknown>;
	const part = (key: string) => (isRecord(manifest[key]) ? manifest[key] : {});
	return {
		id: r.id,
		name: r.name,
		venueRev: r.venue_rev,
		size: r.size,
		sha256: r.sha256,
		uploadedAtMs: r.uploaded_at_ms,
		uploadedBy: r.uploaded_by,
		durationMs: durationOf(part('streams')),
		rows: rowsOf(part('streams')),
		setup: part('setup'),
		phone: part('phone'),
		clock: part('clock')
	};
}
