import { describe, expect, it } from 'vitest';
import { fixtureFiles, fixtureJson, fixtureText } from '#lib/testing/fixtures.ts';
import {
	decodeCanonical,
	decodeFolderLink,
	encodeCanonical,
	encodeFolderLink,
	FOLDER_LINK_BASE,
	MAX_COURSES,
	type FolderLinkError,
	type SharedFolder
} from './link.ts';

const DIR = 'calendar/folder-link/';

const cases = fixtureFiles(DIR)
	.filter((name) => name.endsWith('.json'))
	.map((name) => name.slice(0, -'.json'.length));

describe.each(cases)('the shared fixture %s', (name) => {
	const fixture = fixtureJson<{ folder: SharedFolder; canonical: string }>(`${DIR}${name}.json`);

	it('writes the canonical JSON byte for byte', () => {
		expect(new TextEncoder().encode(encodeCanonical(fixture.folder))).toEqual(
			new TextEncoder().encode(fixture.canonical)
		);
	});

	it('reads the link back to the folder', async () => {
		const link = fixtureText(`${DIR}${name}.link.txt`).trim();
		expect(await decodeFolderLink(link)).toEqual({ ok: true, folder: fixture.folder });
	});

	it('reads back what it writes', async () => {
		const link = await encodeFolderLink(fixture.folder);
		expect(link.startsWith(`${FOLDER_LINK_BASE}#`)).toBe(true);
		expect(link).not.toContain('=');
		expect(await decodeFolderLink(link)).toEqual({ ok: true, folder: fixture.folder });
	});
});

describe('invalid links', () => {
	const invalid = fixtureJson<Record<string, { link: string; error: FolderLinkError }>>(
		`${DIR}invalid/cases.json`
	);

	it.each(Object.entries(invalid))('%s', async (_, { link, error }) => {
		expect(await decodeFolderLink(link)).toEqual({ ok: false, error });
	});

	it('takes padding and the spaces a chat adds around a link', async () => {
		const link = fixtureText(`${DIR}lessons-only.link.txt`).trim();
		const padded = `  ${link}${'='.repeat((4 - (link.split('#')[1].length % 4)) % 4)}\n`;
		expect((await decodeFolderLink(padded)).ok).toBe(true);
	});

	it('refuses more courses than a folder holds', () => {
		const row = '["E3101Q109","Basi di Dati",2026,2]';
		const text = `{"f":"mybicocca.folder","v":1,"n":"x","aa":2026,"cds":"E3101Q","inc":"l","c":[${Array(
			MAX_COURSES + 1
		)
			.fill(row)
			.join(',')}]}`;
		expect(decodeCanonical(text)).toEqual({ ok: false, error: 'malformed' });
	});
});

describe('encodeCanonical', () => {
	const folder: SharedFolder = {
		name: `  ${'Corso '.repeat(20)}  `,
		academicYear: 2026,
		programCode: 'E3101Q',
		include: { lessons: true, exams: false },
		courses: [
			{
				adCod: 'E3101Q109',
				name: 'Basi di Dati',
				offerYear: 2026,
				courseYear: 2,
				programCode: 'E3101Q',
				stream: null,
				exerciseGroup: null,
				labGroup: null,
				unitIds: []
			}
		]
	};

	it('cuts the name to 80 characters and leaves out a programme equal to the folder', () => {
		const json = JSON.parse(encodeCanonical(folder)) as { n: string; c: unknown[][] };
		expect(json.n.length).toBeLessThanOrEqual(80);
		expect(json.n).toBe(json.n.trim());
		expect(json.c[0]).toEqual(['E3101Q109', 'Basi di Dati', 2026, 2]);
	});
});
