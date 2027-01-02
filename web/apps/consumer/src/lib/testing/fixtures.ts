import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

/*
 * The golden fixtures in the repository's common/fixtures, which the Android tests read too, so both
 * apps are held to the same files. Paths are relative to that folder, e.g. 'calendar/colors.json'.
 */

const root = new URL('../../../../../../common/fixtures/', import.meta.url);

/** The file's bytes untouched, for files whose line endings or encoding are under test. */
export function fixtureBytes(path: string): Uint8Array {
	return readFileSync(new URL(path, root));
}

export function fixtureText(path: string): string {
	return readFileSync(new URL(path, root), 'utf8');
}

export function fixtureJson<T>(path: string): T {
	return JSON.parse(fixtureText(path)) as T;
}

/** The names of the files in the fixture folder `path`, e.g. 'calendar/ics/'. */
export function fixtureFiles(path: string): string[] {
	return readdirSync(new URL(path, root)).sort();
}

/** Overwrites the fixture at `path`, for a test asked to write the files it checks. */
export function writeFixture(path: string, data: string | Uint8Array): void {
	writeFileSync(new URL(path, root), data);
}
