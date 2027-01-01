// What Safari keeps for sites, in its PerSitePreferences.db: the answer for every site (default_preferences), and a row
// per site. Safari keeps the database open while it runs, so it must be stopped for anything written here.
import { DatabaseSync } from 'node:sqlite';

/** As the `sqlite3` program opens it: what the tables ask of each other is not enforced. */
const open = (file: string, readOnly = false) => new DatabaseSync(file, { readOnly, enableForeignKeyConstraints: false });

/**
 * Safari's camera answer for every site, in PerSitePreferences.db: 1 is Deny (Safari's
 * default_preferences, as administrators set it on macOS; not documented for iOS, so the table's
 * shape is checked first and the value read back). The simulator has no camera; the scanner's
 * answer to a refusal is what is checked.
 */
const DENY = 1;
const CAMERA = 'PerSitePreferencesCamera';

function cameraAnswer(db: DatabaseSync): unknown {
	return db.prepare('SELECT default_value FROM default_preferences WHERE preference = ?').get(CAMERA)?.['default_value'];
}

/** Denies the camera to every site. Throws when the database is not of the shape known, or does not keep the answer. */
export function denyCamera(file: string): void {
	using db = open(file);
	const columns = db.prepare('PRAGMA table_info(default_preferences)').all().map((column) => String(column['name']));
	if (!columns.includes('preference') || !columns.includes('default_value'))
		throw Error(`${file} has no default_preferences (preference, default_value) table: ${columns.join(', ') || 'no such table'}`);
	db.prepare('DELETE FROM default_preferences WHERE preference = ?').run(CAMERA);
	db.prepare('INSERT INTO default_preferences (preference, default_value) VALUES (?, ?)').run(CAMERA, DENY);
	const kept = cameraAnswer(db);
	if (Number(kept) !== DENY) throw Error(`${file} kept the camera's default at ${String(kept ?? 'nothing')} after it was set to ${DENY} (Deny)`);
}

/** Whether the camera is denied to every site already (read only: Safari may run). A database that cannot be read does not say so. */
export function deniesCamera(file: string): boolean {
	try {
		using db = open(file, true);
		return Number(cameraAnswer(db)) === DENY;
	} catch {
		return false;
	}
}

/**
 * Empties the tables with a row per site (page zoom, desktop site), known by their `domain`. Returns their names.
 */
export function forgetSitesIn(file: string): string[] {
	using db = open(file);
	const tables = db
		.prepare("SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = 'domain' WHERE m.type = 'table'")
		.all()
		.map((table) => String(table['name']));
	for (const table of tables) db.exec(`DELETE FROM "${table.replaceAll('"', '""')}"`);
	return tables;
}
