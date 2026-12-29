import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { z } from 'zod';
import { MARKER, gitHub, postComment, runJobs } from './github.ts';

function api(comments: { id: number; body: string; user: { login: string; type: string } }[]) {
	const writes: [string, string][] = [];
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const path = String(input).replace('https://api.github.com', '');
		if (init?.method === 'PATCH' || init?.method === 'POST') {
			writes.push([init.method, path]);
			return new Response('{}', { status: init.method === 'POST' ? 201 : 200 });
		}
		return new Response(JSON.stringify(comments), { status: 200 });
	}) as typeof fetch;
	return { gh: gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, fetcher)!, writes };
}
const bot = { login: 'github-actions[bot]', type: 'Bot' };

describe('posting the comment', () => {
	test('creates it when the bot has none, even if someone else copied the marker', async () => {
		const { gh, writes } = api([{ id: 5, body: MARKER, user: { login: 'someone', type: 'User' } }]);
		assert.deepEqual(await postComment(gh, 7, `${MARKER}\nbody`), { updated: false, id: undefined });
		assert.deepEqual(writes, [['POST', '/repos/o/r/issues/7/comments']]);
	});
	test('updates the bot’s newest marker comment', async () => {
		const { gh, writes } = api([
			{ id: 1, body: MARKER, user: bot },
			{ id: 2, body: 'no marker', user: bot },
			{ id: 3, body: MARKER, user: bot }
		]);
		await postComment(gh, 7, `${MARKER}\nbody`);
		assert.deepEqual(writes, [['PATCH', '/repos/o/r/issues/comments/3']]);
	});
	test('refuses a comment without the marker, or past GitHub’s limit', async () => {
		const { gh } = api([]);
		await assert.rejects(postComment(gh, 7, 'body'), /no marker/);
		await assert.rejects(postComment(gh, 7, MARKER + 'x'.repeat(70_000)), /GitHub takes 65536/);
	});
});

describe('reading from GitHub', () => {
	test('tries a read again on 5xx and 429, then gives up', async () => {
		const answers = [503, 429, 200];
		let asked = 0;
		const flaky = (async () => {
			const status = answers[asked++] ?? 200;
			return new Response(status === 200 ? '[]' : '', { status });
		}) as typeof fetch;
		const gh = gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, flaky, [0, 0, 0])!;
		assert.deepEqual(await gh.get('/x', z.array(z.unknown())), []);
		assert.equal(asked, 3);
		const down = gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, (async () => new Response('', { status: 502 })) as typeof fetch, [0, 0])!;
		await assert.rejects(down.get('/x', z.unknown()), /GitHub answered 502/);
		let notFound = 0;
		const missing = gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, (async () => (notFound++, new Response('', { status: 404 }))) as typeof fetch, [0, 0])!;
		await assert.rejects(missing.get('/x', z.unknown()), /404/);
		assert.equal(notFound, 1, 'a 404 is an answer, not a hiccup');
	});

	test('reads every page of the run’s jobs', async () => {
		const job = (i: number) => ({ id: i, name: `Linux / t${i}`, status: 'completed', conclusion: 'success' });
		const fetcher = (async (input: string | URL | Request) => {
			const page = Number(new URL(String(input)).searchParams.get('page'));
			const jobs = page < 4 ? Array.from({ length: 30 }, (_, i) => job((page - 1) * 30 + i)) : [job(90)];
			return new Response(JSON.stringify({ total_count: 91, jobs }), { status: 200 });
		}) as typeof fetch;
		const jobs = await runJobs(gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, fetcher)!, '9');
		assert.equal(jobs.length, 91);
		assert.equal(jobs.at(-1)!.name, 'Linux / t90');
	});
});
