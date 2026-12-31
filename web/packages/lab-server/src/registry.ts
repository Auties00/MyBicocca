import { DurableObject } from 'cloudflare:workers';
import { fixedAdmins, type Env } from './env.ts';
import {
	MAX_TAGS,
	NEW_PEOPLE_TAG,
	type Actor,
	type Arrangement,
	type Deed,
	type Device,
	type Link,
	type OpenAnnouncement,
	type Paired,
	type Person,
	type Profile,
	type Tag
} from './protocol.ts';
import {
	ALL_RIGHTS,
	EDITOR_RIGHTS,
	VIEWER_RIGHTS,
	between,
	covers,
	may,
	readRights,
	together,
	type Area,
	type Rights
} from './rights.ts';

const CODE_LIFE_MS = 10 * 60_000;
const MAX_WRONG_CODES = 10;
const SEEN_EVERY_MS = 60 * 60_000;
const MAX_DEEDS = 2000;
/** How long the announcement is taken for granted, and how soon a failed look is repeated. */
const ANNOUNCEMENT_LIFE_MS = 5 * 60_000;
const ANNOUNCEMENT_RETRY_MS = 60_000;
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
	model: string | null;
	paired_by: string;
	paired_at_ms: number;
	seen_at_ms: number;
};

/** One login. Someone's name, picture and place are those of their main one. */
type LoginRow = {
	email: string;
	came_at_ms: number | null;
	seen_at_ms: number;
	name: string | null;
	picture: string | null;
	/** The main login of the person it is linked to; null for a main one. */
	same_as: string | null;
	admin: number | null;
};

/** Columns that came after the tables were first put online. */
const ADDED = {
	people: {
		name: 'TEXT',
		picture: 'TEXT',
		place: 'INTEGER',
		same_as: 'TEXT',
		came_at_ms: 'INTEGER',
		admin: 'INTEGER'
	},
	devices: { model: 'TEXT' }
};

/** What there is at first. Whoever was an editor before there were tags gets the first one. */
const FIRST_TAGS: Tag[] = [
	{ id: 'editor', name: 'Editor', hue: 28, rights: EDITOR_RIGHTS },
	{ id: NEW_PEOPLE_TAG, name: 'Viewer', hue: 232, rights: VIEWER_RIGHTS }
];

/** What editors could do before there were tags. */
const OLD_EDITOR: Rights = { ...EDITOR_RIGHTS, pulls: 'none' };

/**
 * `own`: it would take the asker's place among those who manage people. `beyond`: they lack part of it.
 * `admin`: only an admin may. `fixed`: LAB_EDITORS says otherwise.
 */
export type Refusal =
	'unknown' | 'admin' | 'fixed' | 'own' | 'beyond' | 'taken' | 'needed' | 'full';

/** The announcement as it was last known, and when someone may look at it again. */
interface Kept {
	known: OpenAnnouncement | null;
	turn: number;
	askAtMs: number;
}

const toDevice = (r: DeviceRow): Device => ({
	id: r.id,
	name: r.name,
	model: r.model,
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
			CREATE TABLE IF NOT EXISTS deeds (
				n INTEGER PRIMARY KEY AUTOINCREMENT, at_ms INTEGER NOT NULL, by_login TEXT NOT NULL,
				area TEXT NOT NULL, what TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL
			);
		`);
		for (const [table, columns] of Object.entries(ADDED)) {
			const known = this.#sql
				.exec<{ name: string }>(`SELECT name FROM pragma_table_info('${table}')`)
				.toArray()
				.map((c) => c.name);
			for (const [column, type] of Object.entries(columns))
				if (!known.includes(column))
					this.#sql.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
		}
		this.#startTags();
	}

	/** Only once: a tag that is gone later was deleted, and someone without tags lost them. */
	#startTags(): void {
		if (this.#sql.exec("SELECT 1 FROM sqlite_master WHERE name = 'tags'").toArray().length > 0)
			return;
		this.ctx.storage.transactionSync(() => {
			this.#sql.exec(`
				CREATE TABLE tags (
					id TEXT PRIMARY KEY, name TEXT NOT NULL, hue INTEGER NOT NULL, rights TEXT NOT NULL,
					place INTEGER NOT NULL
				);
				CREATE TABLE login_tags (
					email TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY (email, tag)
				) WITHOUT ROWID;
				INSERT INTO login_tags (email, tag)
					SELECT email, CASE role WHEN 'editor' THEN 'editor' ELSE '${NEW_PEOPLE_TAG}' END
					FROM people;
			`);
			for (const tag of FIRST_TAGS) this.#putTag(tag);
		});
	}

	/** Notes what someone did, for the others to see. The oldest are forgotten. */
	note({
		by,
		area,
		what,
		to,
		detail = ''
	}: Omit<Deed, 'atMs' | 'detail'> & { detail?: string }): void {
		this.#sql.exec(
			'INSERT INTO deeds (at_ms, by_login, area, what, target, detail) VALUES (?, ?, ?, ?, ?, ?)',
			Date.now(),
			by,
			area,
			what,
			to,
			detail
		);
		this.#sql.exec('DELETE FROM deeds WHERE n <= (SELECT MAX(n) FROM deeds) - ?', MAX_DEEDS);
	}

	/** The newest first, of these areas only. */
	deeds(areas: readonly Area[]): Deed[] {
		return this.#sql
			.exec<{
				at_ms: number;
				by_login: string;
				area: Area;
				what: Deed['what'];
				target: string;
				detail: string;
			}>('SELECT * FROM deeds ORDER BY n DESC')
			.toArray()
			.filter((d) => areas.includes(d.area))
			.map((d) => ({
				atMs: d.at_ms,
				by: d.by_login,
				area: d.area,
				what: d.what,
				to: d.target,
				detail: d.detail
			}));
	}

	/**
	 * What everyone may read. Only one caller at a time gets a `turn`, and has to look it up: however
	 * many people read it, Google is asked once in a while, also when it doesn't answer.
	 */
	openAnnouncement(): { known: OpenAnnouncement | null; turn: number | null } {
		const kept = this.#announcement();
		if (kept.askAtMs > Date.now()) return { known: kept.known, turn: null };
		const turn = kept.turn + 1;
		this.#keep({ known: kept.known, turn, askAtMs: Date.now() + ANNOUNCEMENT_RETRY_MS });
		return { known: kept.known, turn };
	}

	/** Without a turn it was changed here, so what someone is still looking up is older. */
	keepAnnouncement(known: OpenAnnouncement, turn?: number, now = Date.now()): void {
		const kept = this.#announcement();
		if (turn !== undefined && turn !== kept.turn) return;
		this.#keep({ known, turn: kept.turn + 1, askAtMs: now + ANNOUNCEMENT_LIFE_MS });
	}

	#announcement = (): Kept =>
		this.ctx.storage.kv.get<Kept>('announcement') ?? { known: null, turn: 0, askAtMs: 0 };

	#keep = (kept: Kept) => this.ctx.storage.kv.put('announcement', kept);

	#putTag({ id, name, hue, rights }: Tag): void {
		this.#sql.exec(
			`INSERT INTO tags (id, name, hue, rights, place)
			 VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(place), 0) + 1 FROM tags))
			 ON CONFLICT (id) DO UPDATE
			 SET name = excluded.name, hue = excluded.hue, rights = excluded.rights`,
			id,
			name,
			hue,
			JSON.stringify(rights)
		);
	}

	/** In the order they were made. */
	tags(): Tag[] {
		return this.#sql
			.exec<{ id: string; name: string; hue: number; rights: string }>(
				'SELECT id, name, hue, rights FROM tags ORDER BY place'
			)
			.toArray()
			.map((t) => ({ ...t, rights: readRights(t.rights) }));
	}

	/** Notes that someone signed in, and tells who they are. */
	visit(email: string): Pick<Actor, 'id' | 'rights'> {
		const now = Date.now();
		const known = this.#sql
			.exec<LoginRow>('SELECT * FROM people WHERE email = ?', email)
			.toArray()[0];
		if (!known)
			this.ctx.storage.transactionSync(() => {
				this.#sql.exec(
					"INSERT INTO people (email, role, came_at_ms, seen_at_ms) VALUES (?1, 'viewer', ?2, ?2)",
					email,
					now
				);
				this.#sql.exec('INSERT INTO login_tags (email, tag) VALUES (?, ?)', email, NEW_PEOPLE_TAG);
			});
		else if (now - known.seen_at_ms > SEEN_EVERY_MS)
			this.#sql.exec('UPDATE people SET seen_at_ms = ? WHERE email = ?', now, email);
		const id = known?.same_as ?? email;
		return { id, rights: this.#can(this.#logins(id)).rights };
	}

	people(): Person[] {
		const people = new Map<string, LoginRow[]>();
		for (const row of this.#sql.exec<LoginRow>(
			'SELECT * FROM people ORDER BY same_as IS NOT NULL, place IS NULL, place, email'
		)) {
			const logins = people.get(row.same_as ?? row.email);
			if (logins) logins.push(row);
			else people.set(row.email, [row]);
		}
		const tags = this.tags();
		return [...people.values()].map((logins) => this.#toPerson(logins, tags));
	}

	/** The person with this login, and their tags. */
	person(login: string): { person: Person; tags: Tag[] } {
		const tags = this.tags();
		const person = this.#toPerson(this.#loginsOf(login), tags);
		return { person, tags: tags.filter((t) => person.tags.includes(t.id)) };
	}

	#toPerson(logins: readonly LoginRow[], tags: readonly Tag[]): Person {
		const [{ email, name, picture }] = logins;
		const came = logins.map((l) => l.came_at_ms);
		return {
			email,
			name,
			picture,
			logins: logins.map((l) => l.email),
			...this.#can(logins, tags),
			cameAtMs: came.includes(null) ? null : Math.min(...(came as number[])),
			seenAtMs: Math.max(...logins.map((l) => l.seen_at_ms))
		};
	}

	/** Someone's logins, the main one first; none if `email` isn't a main login. */
	#logins(email: string): LoginRow[] {
		const logins = this.#sql
			.exec<LoginRow>(
				'SELECT * FROM people WHERE email = ?1 OR same_as = ?1 ORDER BY same_as IS NOT NULL, email',
				email
			)
			.toArray();
		return logins[0]?.same_as === null ? logins : [];
	}

	/** The same, by any of the logins. */
	#loginsOf(login: string): LoginRow[] {
		const [row] = this.#sql.exec<LoginRow>('SELECT * FROM people WHERE email = ?', login);
		return this.#logins(row?.same_as ?? login);
	}

	/** Whatever one of their logins has, all of them have. */
	#can(
		logins: readonly Pick<LoginRow, 'email' | 'admin'>[],
		tags: readonly Tag[] = this.tags()
	): Pick<Person, 'tags' | 'rights' | 'admin' | 'fixed'> {
		const held = new Set(
			logins.flatMap((l) =>
				this.#sql
					.exec<{ tag: string }>('SELECT tag FROM login_tags WHERE email = ?', l.email)
					.toArray()
					.map((r) => r.tag)
			)
		);
		const theirs = tags.filter((t) => held.has(t.id));
		const fixed = logins.some((l) => fixedAdmins(this.env).includes(l.email));
		const admin = fixed || logins.some((l) => !!l.admin);
		return {
			tags: theirs.map((t) => t.id),
			rights: admin ? ALL_RIGHTS : together(theirs.map((t) => t.rights)),
			admin,
			fixed
		};
	}

	/** Keeps what a version from before the tags reads, in case that one has to come back. */
	#noteRoles(): void {
		const tags = this.tags();
		for (const login of this.#sql.exec<LoginRow>('SELECT * FROM people').toArray()) {
			const { rights } = this.#can([login], tags);
			this.#sql.exec(
				'UPDATE people SET role = ? WHERE email = ?',
				covers(rights, OLD_EDITOR) ? 'editor' : 'viewer',
				login.email
			);
		}
	}

	/**
	 * Changes nothing if it names someone or something that isn't there, or if `asker`, the login of
	 * whoever wants it, may not. Nobody changes their own tags, or gives or takes away what they lack.
	 * As no admin removes themselves, there is always one left.
	 */
	arrange({ order, tags }: Arrangement, asker: string): 'done' | Refusal {
		const known = this.tags();
		const me = this.#loginsOf(asker);
		const mine = this.#can(me, known);
		if (!order.every((email) => this.#logins(email).length > 0)) return 'unknown';
		for (const { email, tags: wanted, admin } of tags) {
			const logins = this.#logins(email);
			if (logins.length === 0 || !wanted.every((id) => known.some((t) => t.id === id)))
				return 'unknown';
			if (email === me[0]?.email) return 'own';
			const now = this.#can(logins, known);
			if (now.fixed) return 'fixed';
			if (!mine.admin && (now.admin || admin)) return 'admin';
			const changed = known.filter((t) => now.tags.includes(t.id) !== wanted.includes(t.id));
			if (!changed.every((t) => covers(mine.rights, t.rights))) return 'beyond';
		}
		const deed = (what: Deed['what'], to: string, some: readonly Tag[]) => {
			const detail = some.map((t) => t.name).join(', ');
			if (detail) this.note({ by: asker, area: 'people', what, to, detail });
		};
		this.ctx.storage.transactionSync(() => {
			if (order.length > 0) this.#sql.exec('UPDATE people SET place = NULL');
			order.forEach((email, place) =>
				this.#sql.exec('UPDATE people SET place = ? WHERE email = ?', place, email)
			);
			for (const { email: person, tags: wanted, admin } of tags) {
				const logins = this.#logins(person);
				const { tags: had, admin: was } = this.#can(logins, known);
				const only = (some: readonly string[], not: readonly string[]) =>
					known.filter((t) => some.includes(t.id) && !not.includes(t.id));
				deed('gave-tags', person, only(wanted, had));
				deed('took-tags', person, only(had, wanted));
				if (admin !== undefined && admin !== was) {
					const what = admin ? 'gave-admin' : 'took-admin';
					this.note({ by: asker, area: 'people', what, to: person });
					for (const { email } of logins)
						this.#sql.exec('UPDATE people SET admin = ? WHERE email = ?', Number(admin), email);
				}
				for (const { email } of logins) {
					this.#sql.exec('DELETE FROM login_tags WHERE email = ?', email);
					for (const tag of new Set(wanted))
						this.#sql.exec('INSERT INTO login_tags (email, tag) VALUES (?, ?)', email, tag);
				}
			}
			this.#noteRoles();
		});
		return 'done';
	}

	/** Makes a tag, or changes the one with its id for everyone who has it. */
	saveTag(tag: Tag, asker: string): 'done' | Refusal {
		const known = this.tags();
		const before = known.find((t) => t.id === tag.id);
		if (!before && known.length >= MAX_TAGS) return 'full';
		const called = (t: Tag) => t.name.toLowerCase();
		// A tag of that name would look like being an admin.
		if (called(tag) === 'admin' || known.some((t) => t !== before && called(t) === called(tag)))
			return 'taken';
		const mine = this.#can(this.#loginsOf(asker), known).rights;
		if (!covers(mine, together([tag.rights, ...(before ? [before.rights] : [])]))) return 'beyond';
		if (
			before &&
			this.#leaves(
				asker,
				known.map((t) => (t === before ? tag : t))
			)
		)
			return 'own';
		this.ctx.storage.transactionSync(() => {
			this.#putTag(tag);
			this.#noteRoles();
			this.note({
				by: asker,
				area: 'people',
				what: before ? 'changed-tag' : 'made-tag',
				to: tag.name
			});
		});
		return 'done';
	}

	deleteTag(id: string, asker: string): 'done' | Refusal {
		const known = this.tags();
		const tag = known.find((t) => t.id === id);
		if (!tag) return 'unknown';
		if (id === NEW_PEOPLE_TAG) return 'needed';
		if (!covers(this.#can(this.#loginsOf(asker), known).rights, tag.rights)) return 'beyond';
		if (
			this.#leaves(
				asker,
				known.filter((t) => t !== tag)
			)
		)
			return 'own';
		this.ctx.storage.transactionSync(() => {
			this.#sql.exec('DELETE FROM login_tags WHERE tag = ?', id);
			this.#sql.exec('DELETE FROM tags WHERE id = ?', id);
			this.#noteRoles();
			this.note({ by: asker, area: 'people', what: 'deleted-tag', to: tag.name });
		});
		return 'done';
	}

	/** Whether someone could no longer manage people if these were the tags. */
	#leaves(asker: string, tags: readonly Tag[]): boolean {
		return !may(this.#can(this.#loginsOf(asker), tags).rights, 'people', 'edit');
	}

	/**
	 * Changes nothing if it names someone who isn't there, or if `asker`, the login of whoever wants
	 * it, may not: what either side gets or loses has to be theirs to give.
	 */
	link({ email, person }: Link, asker: string): 'done' | Refusal {
		const me = this.#can(this.#loginsOf(asker));
		const mayTell = (one: readonly LoginRow[], other: readonly LoginRow[]) => {
			const [a, b] = [this.#can(one), this.#can(other)];
			return me.admin || (!a.admin && !b.admin && covers(me.rights, between(a.rights, b.rights)));
		};
		if (person !== null) {
			const joining = this.#logins(email);
			const staying = this.#logins(person);
			if (joining.length === 0 || staying.length === 0 || email === person) return 'unknown';
			if (!mayTell(joining, staying)) return 'beyond';
			this.ctx.storage.transactionSync(() => {
				this.#sql.exec(
					'UPDATE people SET same_as = ?1 WHERE email = ?2 OR same_as = ?2',
					person,
					email
				);
				// Whoever stays keeps their name and picture, and gets those they don't have.
				this.#sql.exec(
					'UPDATE people SET name = COALESCE(name, ?), picture = COALESCE(picture, ?) WHERE email = ?',
					joining[0].name,
					joining[0].picture,
					person
				);
				this.note({ by: asker, area: 'people', what: 'linked', to: person, detail: email });
			});
			return 'done';
		}
		const [login] = this.#sql.exec<LoginRow>('SELECT * FROM people WHERE email = ?', email);
		if (!login?.same_as) return 'unknown';
		const alone = [login];
		const staying = this.#logins(login.same_as).filter((l) => l.email !== email);
		const mine = [alone, staying].find((logins) => logins.some((l) => l.email === asker));
		if (mine && !may(this.#can(mine).rights, 'people', 'edit')) return 'own';
		if (!mayTell(alone, staying)) return 'beyond';
		this.#sql.exec('UPDATE people SET same_as = NULL, place = NULL WHERE email = ?', email);
		this.note({ by: asker, area: 'people', what: 'unlinked', to: login.same_as, detail: email });
		return 'done';
	}

	/** Null if there is no such person; otherwise the picture that nobody uses any more, if any. */
	setProfile({ email, name, picture }: Profile): { unused: string | null } | null {
		const [before] = this.#logins(email);
		if (!before) return null;
		this.#sql.exec('UPDATE people SET name = ?, picture = ? WHERE email = ?', name, picture, email);
		const old = before.picture;
		const used = this.#sql.exec('SELECT 1 FROM people WHERE picture = ?', old).toArray().length > 0;
		return { unused: used ? null : old };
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
	async pair(code: string, name: string, model: string | null): Promise<Paired | 'wrong' | 'slow'> {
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
		// Whoever made it may have lost the right to since.
		if (!found || !may(this.#can(this.#loginsOf(found.made_by)).rights, 'phones', 'edit')) {
			this.#sql.exec('INSERT INTO wrong_codes (at_ms) VALUES (?)', now);
			return 'wrong';
		}
		const row: DeviceRow = {
			id: crypto.randomUUID(),
			name,
			model,
			paired_by: found.made_by,
			paired_at_ms: now,
			seen_at_ms: now
		};
		this.#sql.exec(
			`INSERT INTO devices (id, token_hash, name, model, paired_by, paired_at_ms, seen_at_ms)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`,
			row.id,
			tokenHash,
			row.name,
			row.model,
			row.paired_by,
			row.paired_at_ms,
			row.seen_at_ms
		);
		this.note({ by: row.paired_by, area: 'phones', what: 'paired', to: row.name });
		return { token, device: toDevice(row) };
	}

	/** `model` is what the device says it is this time, if it does. */
	async deviceFor(token: string, model: string | null): Promise<Device | null> {
		const row = this.#sql
			.exec<DeviceRow>('SELECT * FROM devices WHERE token_hash = ?', await sha256(token))
			.toArray()[0];
		if (!row) return null;
		const now = Date.now();
		if (now - row.seen_at_ms > SEEN_EVERY_MS)
			this.#sql.exec('UPDATE devices SET seen_at_ms = ? WHERE id = ?', now, row.id);
		if (model !== null && model !== row.model)
			this.#sql.exec('UPDATE devices SET model = ? WHERE id = ?', model, row.id);
		return toDevice(row);
	}

	devices(): Device[] {
		return this.#sql
			.exec<DeviceRow>('SELECT * FROM devices ORDER BY paired_at_ms DESC')
			.toArray()
			.map(toDevice);
	}

	/** False if there is no such device. */
	revoke(id: string, asker: string): boolean {
		const [gone] = this.#sql
			.exec<{ name: string }>('DELETE FROM devices WHERE id = ? RETURNING name', id)
			.toArray();
		if (gone) this.note({ by: asker, area: 'phones', what: 'removed-device', to: gone.name });
		return !!gone;
	}
}
