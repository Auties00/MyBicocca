import { createEsse3Api, type Esse3Career } from '@mybicocca/data-api/esse3';
import { describe, expect, it } from 'vitest';
import { toDataError } from './errors.ts';
import { QueryCache } from './queryCache.ts';

/*
 * A server being updated often answers with a web page, its status 404 among others. A list
 * service reads a 404 as "there is nothing" (Esse3: `emptyStatuses`): the list kept would then be
 * replaced by an empty one, the student's careers or exams gone until the next load.
 */

const careers = [{ stuId: 101, matricola: '123456' }];
const page =
	'<!DOCTYPE html>\n<html lang="it"><head><title>Manutenzione</title></head><body><h1>Servizio in manutenzione</h1></body></html>';

/** Esse3 as the test says: the careers, then each answer in turn. */
function esse3(...then: Response[]) {
	const answers = [Response.json(careers), ...then];
	return createEsse3Api({ fetch: async () => answers.shift() ?? Response.json(careers) });
}

const key = ['acct', 'a', 'esse3', 'careers'] as const;

async function keptAfter(answer: Response) {
	const api = esse3(answer);
	const cache = new QueryCache({ toError: toDataError });
	const load = () => api.careers.getCareers();
	await cache.fetch(key, load, { staleMs: 0 });
	expect(cache.peek<Esse3Career[]>(key).data).toHaveLength(1);
	await cache.refresh(key);
	return cache.peek<Esse3Career[]>(key);
}

describe('a list kept across a 404', () => {
	it('stays when the 404 is a web page, which counts as the service unavailable', async () => {
		for (const answer of [
			new Response(page, { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
			// No type said, the body a page all the same.
			new Response(`  ${page}`, { status: 404 }),
			new Response(`<?xml version="1.0"?>\n${page}`, {
				status: 404,
				headers: { 'Content-Type': 'application/xhtml+xml' }
			}),
			new Response('<html><body>Not Found</body></html>', {
				status: 404,
				headers: { 'Content-Type': 'text/plain' }
			})
		]) {
			const kept = await keptAfter(answer);
			expect(kept.data).toHaveLength(1);
			expect(kept.error).toEqual({ kind: 'unavailable', service: 'esse3', status: 503 });
		}
	});

	it('stays when the body of a 404 breaks off', async () => {
		const broken = new ReadableStream({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('{"retCode": -1, '));
				controller.error(new TypeError('network error'));
			}
		});
		const kept = await keptAfter(new Response(broken, { status: 404 }));
		expect(kept.data).toHaveLength(1);
		expect(kept.error).toBeDefined();
	});

	it("is empty when the 404 is Esse3's own: JSON, or no body", async () => {
		for (const answer of [
			Response.json({ retCode: -1, retErrMsg: 'Nessuna carriera trovata' }, { status: 404 }),
			new Response('', { status: 404 }),
			new Response(null, { status: 404 })
		]) {
			const kept = await keptAfter(answer);
			expect(kept.data).toEqual([]);
			expect(kept.error).toBeUndefined();
		}
	});
});
