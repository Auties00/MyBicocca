import { DurableObject } from 'cloudflare:workers';
import { editors, type Env } from './env.ts';
import type { Device, Paired, Person, Role } from './protocol.ts';

const CODE_LIFE_MS = 10 * 60_000;
const MAX_WRONG_CODES = 10;
const SEEN_EVERY_MS = 60 * 60_000;
/** No 0/O, 1/I/L or U: easy to read off one screen and type on another. */
const CODE_LETTERS = '23456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LENGTH = 8;

async function sha256(text: string): Promise<string> {
	const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomCode(): string {
	let code = '';
	while (code.length < CODE_LENGTH) {
		const [byte] = crypto.getRandomValues(new Uint8Array(1));
		// Bytes past the last whole multiple would favour the first letters.
		if (byte < 256 - (256 % CODE_LETTERS.length)) code += CODE_LETTERS[byte % CODE_LETTERS.length];
	}
	return code;
}

function randomToken(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(32));
	return btoa(String.fromCharCode(...bytes))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replaceAll('=', '');
}

type DeviceRow = {
	id: string;
	name: string;
	paired_by: string;
	paired_at_ms: number;
	seen_at_ms: number;
};

type PersonRow = { email: string; role: Role; seen_at_ms: number };

const toDevice = (r: DeviceRow): Device => ({
	id: r.id,
	name: r.name,
	pairedBy: r.paired_by,
	pairedAtMs: r.paired_at_ms,
	seenAtMs: r.seen_at_ms
});

/**
 * The people who have signed in and what they may do, and the phones and computers paired with the
 * server. Tokens and codes are kept only as hashes.
 */
export class LabRegistry extends DurableObject<Env> {
	readonly #sql: SqlStorage;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.#sql = ctx.storage.sql;
		this.#sql.exec(`
			CREATE TABLE IF NOT EXISTS devices (
				id TEXT PRIMARY KEY, token_hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
				paired_by TEXT NOT NULL, paired_at_ms INTEGER NOT NULL, seen_at_ms INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS codes (
				code_hash TEXT PRIMARY KEY, made_by TEXT NOT NULL, ends_at_ms INTEGER NOT NULL
			);
			CREATE TABLE IF NOT EXISTS wrong_codes (at_ms INTEGER NOT NULL);
			CREATE TABLE IF NOT EXISTS people (
				email TEXT PRIMARY KEY, role TEXT NOT NULL, seen_at_ms INTEGER NOT NULL
			);
		`);
	}

	/** Notes that someone signed in, and tells what they may do. New people may only look. */
	visit(email: string): Role {
		const now = Date.now();
		const known = this.#person(email);
		if (!known)
			this.#sql.exec(
				"INSERT INTO people (email, role, seen_at_ms) VALUES (?, 'viewer', ?)",
				email,
				now
			);
		else if (now - known.seen_at_ms > SEEN_EVERY_MS)
			this.#sql.exec('UPDATE people SET seen_at_ms = ? WHERE email = ?', now, email);
		return editors(this.env).includes(email) ? 'editor' : (known?.role ?? 'viewer');
	}

	people(): Person[] {
		const always = editors(this.env);
		return this.#sql
			.exec<PersonRow>('SELECT * FROM people ORDER BY email')
			.toArray()
			.map(({ email, role, seen_at_ms }) => ({
				email,
				role: always.includes(email) ? 'editor' : role,
				always: always.includes(email),
				seenAtMs: seen_at_ms
			}));
	}

	/** False if they never signed in. A code that a viewer made before stops working. */
	setRole(email: string, role: Role): boolean {
		if (!this.#person(email)) return false;
		this.#sql.exec('UPDATE people SET role = ? WHERE email = ?', role, email);
		if (role === 'viewer') this.#sql.exec('DELETE FROM codes WHERE made_by = ?', email);
		return true;
	}

	#person(email: string): PersonRow | undefined {
		return this.#sql.exec<PersonRow>('SELECT * FROM people WHERE email = ?', email).toArray()[0];
	}

	async createCode(by: string): Promise<{ code: string; endsAtMs: number }> {
		const code = randomCode();
		const endsAtMs = Date.now() + CODE_LIFE_MS;
		this.#sql.exec('DELETE FROM codes WHERE ends_at_ms < ?', Date.now());
		this.#sql.exec(
			'INSERT INTO codes (code_hash, made_by, ends_at_ms) VALUES (?, ?, ?)',
			await sha256(code),
			by,
			endsAtMs
		);
		return { code, endsAtMs };
	}

	/** Trades a code for a token, once. `slow` means too many wrong codes were tried lately. */
	async pair(code: string, name: string): Promise<Paired | 'wrong' | 'slow'> {
		const typed = await sha256(code.toUpperCase().replace(/[^0-9A-Z]/g, ''));
		const token = randomToken();
		const tokenHash = await sha256(token);
		const now = Date.now();
		this.#sql.exec('DELETE FROM wrong_codes WHERE at_ms < ?', now - CODE_LIFE_MS);
		const { wrong } = this.#sql
			.exec<{ wrong: number }>('SELECT COUNT(*) AS wrong FROM wrong_codes')
			.one();
		if (wrong >= MAX_WRONG_CODES) return 'slow';
		const found = this.#sql
			.exec<{ made_by: string }>(
				'DELETE FROM codes WHERE code_hash = ? AND ends_at_ms >= ? RETURNING made_by',
				typed,
				now
			)
			.toArray()[0];
		if (!found) {
			this.#sql.exec('INSERT INTO wrong_codes (at_ms) VALUES (?)', now);
			return 'wrong';
		}
		const row: DeviceRow = {
			id: crypto.randomUUID(),
			name,
			paired_by: found.made_by,
			paired_at_ms: now,
			seen_at_ms: now
		};
		this.#sql.exec(
			`INSERT INTO devices (id, token_hash, name, paired_by, paired_at_ms, seen_at_ms)
			 VALUES (?, ?, ?, ?, ?, ?)`,
			row.id,
			tokenHash,
			row.name,
			row.paired_by,
			row.paired_at_ms,
			row.seen_at_ms
		);
		return { token, device: toDevice(row) };
	}

	async deviceFor(token: string): Promise<Device | null> {
		const row = this.#sql
			.exec<DeviceRow>('SELECT * FROM devices WHERE token_hash = ?', await sha256(token))
			.toArray()[0];
		if (!row) return null;
		const now = Date.now();
		if (now - row.seen_at_ms > SEEN_EVERY_MS)
			this.#sql.exec('UPDATE devices SET seen_at_ms = ? WHERE id = ?', now, row.id);
		return toDevice(row);
	}

	devices(): Device[] {
		return this.#sql
			.exec<DeviceRow>('SELECT * FROM devices ORDER BY paired_at_ms DESC')
			.toArray()
			.map(toDevice);
	}

	revoke(id: string): boolean {
		return this.#sql.exec('DELETE FROM devices WHERE id = ? RETURNING id', id).toArray().length > 0;
	}
}
