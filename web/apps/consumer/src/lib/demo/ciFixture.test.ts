import { afterEach, describe, expect, it } from 'vitest';
import {
	ciFaults,
	ciFixture,
	ciSeed,
	ciSeedRecord,
	COPY,
	HUGE_COPIES,
	LONG_TAIL,
	originalBody,
	originalUrl,
	reshape,
	reshapeResponse
} from './ciFixture.ts';

const scope = globalThis as { __ciSetup?: { fixture?: unknown; faults?: unknown } };

afterEach(() => {
	delete scope.__ciSetup;
});

describe('ciFixture', () => {
	it('is normal unless the suite set a known fixture', () => {
		expect(ciFixture()).toBe('normal');
		scope.__ciSetup = { fixture: 'huge' };
		expect(ciFixture()).toBe('huge');
		scope.__ciSetup = { fixture: 'other' };
		expect(ciFixture()).toBe('normal');
	});
});

describe('ciFaults', () => {
	it('are only those the suite set', () => {
		scope.__ciSetup = { fixture: 'huge' };
		expect(ciFaults()).toBeUndefined();
		scope.__ciSetup = { faults: { 'POST *iscritti': 'lost' } };
		expect(ciFaults()).toEqual({ 'POST *iscritti': 'lost' });
	});
});

describe('huge', () => {
	const careers = [{ stuId: 700001, aaId: 2024, cdsDes: 'INFORMATICA', entryId: '1_demo5' }];

	it('repeats every list, with distinct ids and years kept', () => {
		const huge = reshape({ careers, tags: ['a', 'b'] }, 'huge') as {
			careers: typeof careers;
			tags: string[];
		};
		expect(huge.careers).toHaveLength(HUGE_COPIES);
		expect(huge.careers[0]).toEqual(careers[0]);
		expect(huge.careers[2]).toEqual({
			stuId: 700001 + 2 * COPY,
			aaId: 2024,
			cdsDes: 'INFORMATICA',
			entryId: '1_demo5~ci2'
		});
		expect(new Set(huge.careers.map((c) => c.stuId)).size).toBe(HUGE_COPIES);
		expect(huge.tags).toEqual(['a', 'b']);
	});

	it('repeats only the outermost list on a path', () => {
		const nested = [{ id: 1, rows: [{ id: 2 }] }];
		const huge = reshape(nested, 'huge') as { rows: unknown[] }[];
		expect(huge).toHaveLength(HUGE_COPIES);
		expect(huge.every((item) => item.rows.length === 1)).toBe(true);
	});

	it('answers a request for a copy as for its original', () => {
		const url = new URL(
			`https://s3w.si.unimib.it/e3rest/api/libretti/${710001 + 3 * COPY}/righe?entry=1_demo5~ci3&x=a%20b`
		);
		const back = originalUrl(url);
		expect(back.pathname).toBe('/e3rest/api/libretti/710001/righe');
		expect(back.searchParams.get('entry')).toBe('1_demo5');
		expect(back.searchParams.get('x')).toBe('a b');
		const plain = new URL('https://elearning.unimib.it/pluginfile.php/1/a%3Ab.pdf?x=a%20b');
		expect(originalUrl(plain).href).toBe(plain.href);
		expect(String(originalBody(`courseid=${7 + COPY}&wsfunction=f`))).toBe(
			'courseid=7&wsfunction=f'
		);
		expect(String(originalBody('{"id":1}'))).toBe('{"id":1}');
	});

	it('maps back only ids it made, never timestamps or other numbers', () => {
		const moodle = 'timesortfrom=1797712043&timesortto=1797798443&limitnum=26';
		expect(String(originalBody(moodle))).toBe(moodle);
		for (const number of ['1797712043000', '1797712043000000', '123456789', '4~2'])
			expect(originalUrl(new URL(`https://x/a/${number}`)).pathname).toBe(`/a/${number}`);
		const id = (reshape([{ id: 42 }], 'huge') as { id: number }[])[11].id;
		expect(Number.isSafeInteger(id)).toBe(true);
		expect(originalUrl(new URL(`https://x/a/${id}`)).pathname).toBe('/a/42');
	});
});

describe('long-names', () => {
	it('stretches names and titles, not codes, years, addresses or numbers', () => {
		const stretched = reshape(
			{
				firstName: 'MARCO',
				cdsDes: 'INFORMATICA',
				aaDes: '2024/2025',
				shortname: 'INF',
				fileurl: 'https://x/y',
				name: 7
			},
			'long-names'
		);
		expect(stretched).toEqual({
			firstName: 'MARCO' + LONG_TAIL,
			cdsDes: 'INFORMATICA' + LONG_TAIL,
			aaDes: '2024/2025',
			shortname: 'INF',
			fileurl: 'https://x/y',
			name: 7
		});
	});
});

describe('reshapeResponse', () => {
	it('reshapes JSON answers and keeps their status and headers', async () => {
		const answer = new Response(JSON.stringify({ title: 'Analisi' }), {
			status: 201,
			headers: { 'content-type': 'application/json', 'x-demo': '1' }
		});
		const reshaped = await reshapeResponse(answer, 'long-names');
		expect(reshaped.status).toBe(201);
		expect(reshaped.headers.get('x-demo')).toBe('1');
		expect(await reshaped.json()).toEqual({ title: 'Analisi' + LONG_TAIL });
	});

	it('leaves other answers and the normal account alone', async () => {
		const page = new Response('<p>title</p>', { headers: { 'content-type': 'text/html' } });
		expect(await reshapeResponse(page, 'huge')).toBe(page);
		const json = new Response('{}', { headers: { 'content-type': 'application/json' } });
		expect(await reshapeResponse(json, 'normal')).toBe(json);
	});
});

describe('ciSeed', () => {
	const seed = [{ code: 'A1', serviceId: 3, serviceName: 'Segreteria' }];

	it('gives the seeds as the fixture has them', () => {
		expect(ciSeed(seed)).toBe(seed);
		scope.__ciSetup = { fixture: 'empty' };
		expect(ciSeed(seed)).toEqual([]);
		scope.__ciSetup = { fixture: 'huge' };
		const huge = ciSeed(seed);
		expect(huge).toHaveLength(HUGE_COPIES);
		expect(new Set(huge.map((r) => r.code)).size).toBe(HUGE_COPIES);
		scope.__ciSetup = { fixture: 'long-names' };
		expect(ciSeed(seed)[0].serviceName).toBe('Segreteria' + LONG_TAIL);
	});

	it('keeps seeds kept by id under ids of their own', () => {
		const record = { 7: { cmId: 7, title: 'Lezione 1' } };
		scope.__ciSetup = { fixture: 'huge' };
		const huge = ciSeedRecord(record, (entry) => entry.cmId);
		expect(Object.keys(huge)).toHaveLength(HUGE_COPIES);
		expect(Object.entries(huge).every(([key, entry]) => key === String(entry.cmId))).toBe(true);
		scope.__ciSetup = { fixture: 'empty' };
		expect(ciSeedRecord(record, (entry) => entry.cmId)).toEqual({});
	});
});
