import { describe, expect, it } from 'vitest';
import { missingAsset } from './pages.ts';

const HTML = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8' };

async function ask(path: string, init: RequestInit = {}) {
	const asked: Request[] = [];
	const answer = await missingAsset(new Request(`https://app.example${path}`, init), {
		fetch: async (request) => {
			asked.push(request);
			if (request.headers.get('if-none-match') === '"page"') {
				return new Response(null, { status: 304 });
			}
			return new Response('the page', {
				headers: { 'content-type': 'text/html', 'cache-control': 'public, max-age=31536000' }
			});
		}
	});
	return { answer, asked };
}

describe('missingAsset', () => {
	it.each([
		'/_app/immutable/chunks/gone.js',
		'/_app/immutable/bundles/gone',
		'/map-assets/abc/tiles/1/2/3.pbf',
		'/.well-known/apple-app-site-association'
	])('answers a missing file with a 404 nothing keeps, even to a navigation: %s', async (path) => {
		for (const headers of [{}, { ...HTML, 'sec-fetch-mode': 'navigate' }]) {
			const { answer, asked } = await ask(path, { headers });
			expect(answer.status).toBe(404);
			expect(answer.headers.get('cache-control')).toBe('no-store');
			expect(asked).toHaveLength(0);
		}
	});

	it('answers a missing file outside those folders with a 404', async () => {
		const { answer } = await ask('/fonts/gone.woff2', { headers: { accept: '*/*' } });
		expect(answer.status).toBe(404);
	});

	it.each([
		['/login/moodle-remote?state=abc', {}],
		['/calendario', { 'sec-fetch-mode': 'cors', accept: '*/*' }],
		['/map/U1/U-BERGAMO-0.AU.10', { 'sec-fetch-mode': 'navigate' }],
		['/map/U1/U-BERGAMO-0.AU.10', HTML]
	])('answers a page address with the page, checked every time: %s %o', async (path, headers) => {
		const { answer, asked } = await ask(path, { headers });
		expect(answer.status).toBe(200);
		expect(answer.headers.get('cache-control')).toBe('no-cache');
		expect(await answer.text()).toBe('the page');
		expect(asked.map((request) => request.url)).toEqual(['https://app.example/']);
	});

	it('lets a browser keep the page it has', async () => {
		const { answer } = await ask('/login', { headers: { 'if-none-match': '"page"' } });
		expect(answer.status).toBe(304);
	});

	it('goes by the dots of the last part alone', async () => {
		const { answer } = await ask('/rooms/U1.2/plan', { headers: { accept: '*/*' } });
		expect(answer.status).toBe(200);
	});

	it('answers HEAD, and asks the assets the same way', async () => {
		const { answer, asked } = await ask('/login', { method: 'HEAD' });
		expect(answer.status).toBe(200);
		expect(asked.map((request) => request.method)).toEqual(['HEAD']);
	});

	it('takes no other method', async () => {
		expect((await ask('/login', { method: 'POST' })).answer.status).toBe(405);
	});
});
