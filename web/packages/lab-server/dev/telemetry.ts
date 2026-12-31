import { DatabaseSync, type AggregateOptions } from 'node:sqlite';

/** One entry of the usage data, by the names common/telemetry/README.md gives the columns. */
export interface Entry {
	atMs: number;
	id: string;
	type: string;
	name: string;
	platform: string;
	app: string;
	value?: number;
	/** How many entries it stands for. */
	weight?: number;
	outcome?: string;
	source?: string;
	service?: string;
	screen?: string;
	feature?: string;
	error_name?: string;
	stack?: string;
}

const BLOBS = ['type', 'name', 'platform', 'app', 'outcome', 'source', 'service', 'career_pick'];
BLOBS.push('screen', 'feature', 'error_name', 'stack');
const UNITS: Record<string, number> = { HOUR: 3600, DAY: 86_400 };

const written = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
const read = (at: unknown) => Date.parse(`${String(at).replace(' ', 'T')}Z`);
const seconds = (interval: unknown) => {
	const [n, unit] = String(interval).split(' ');
	return Number(n) * UNITS[unit];
};

/**
 * Stands in for Workers Analytics Engine: answers the server's own queries from entries in memory. It
 * knows only the functions that these use, and fails on any other.
 */
export class Telemetry {
	readonly #db = new DatabaseSync(':memory:');

	constructor(entries: readonly Entry[]) {
		const db = this.#db;
		const columns = ['timestamp', '_sample_interval', 'index1'];
		columns.push(...BLOBS.map((_, i) => `blob${i + 1}`), 'double1');
		db.exec(`CREATE TABLE mybicocca_telemetry (${columns.join(', ')})`);
		const add = db.prepare(
			`INSERT INTO mybicocca_telemetry VALUES (${columns.map(() => '?').join(', ')})`
		);
		db.exec('BEGIN');
		for (const e of entries)
			add.run(
				written(e.atMs),
				e.weight ?? 1,
				e.id,
				...BLOBS.map((b) => (e as unknown as Record<string, string | undefined>)[b] ?? ''),
				e.value ?? 0
			);
		db.exec('COMMIT');

		db.function('before', (interval) => written(Date.now() - seconds(interval) * 1000));
		db.function('toUnixTimestamp', (at) => read(at) / 1000);
		db.function('toStartOfInterval', (at, interval) => {
			const step = seconds(interval) * 1000;
			return written(Math.floor(read(at) / step) * step);
		});
		db.function('formatDateTime', (at, format, zone) => {
			if (format !== '%Y-%m-%d') throw new Error(`unknown format ${String(format)}`);
			return new Intl.DateTimeFormat('en-CA', { timeZone: String(zone) }).format(read(at));
		});
		type Weighed = [value: number, weight: number, quantile: number][];
		const quantile = {
			start: (): Weighed => [],
			step: (all: Weighed, q: unknown, value: unknown, weight: unknown) => {
				all.push([Number(value), Number(weight), Number(q)]);
				return all;
			},
			result: (all: Weighed) => {
				all.sort((a, b) => a[0] - b[0]);
				const upTo = all.reduce((sum, [, w]) => sum + w, 0) * (all[0]?.[2] ?? 0);
				let sum = 0;
				return all.find(([, w]) => (sum += w) >= upTo)?.[0] ?? 0;
			}
		};
		// Its types don't know that it may gather in anything, not only in what a table can hold.
		db.aggregate('quantile', quantile as unknown as AggregateOptions);
	}

	/** Like the real one, it writes whole numbers as text. */
	answer(sql: string): { data: Record<string, unknown>[]; rows: number } {
		const own = sql
			.replaceAll(/INTERVAL '(\d+)' (HOUR|DAY)/g, "'$1 $2'")
			.replaceAll(/NOW\(\) - ('\d+ (?:HOUR|DAY)')/g, 'before($1)')
			.replaceAll(/\bif\(/g, 'iif(')
			.replaceAll(/quantileExactWeighted\(([\d.]+)\)\(/g, 'quantile($1, ');
		const data = this.#db.prepare(own).all() as Record<string, unknown>[];
		for (const row of data)
			for (const [key, v] of Object.entries(row)) if (Number.isInteger(v)) row[key] = String(v);
		return { data, rows: data.length };
	}
}
