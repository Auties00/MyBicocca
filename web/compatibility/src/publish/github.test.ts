import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { z } from 'zod';
import { LINK_TEXT, MARKER, gitHub, keepComment, linkComment, runJobs } from './github.ts';

function api(comments: { id: number; body: string; user: { login: string; type: string } }[]) {
	const writes: [string, string, string?][] = [];
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const path = String(input).replace('https://api.github.com', '');
		if (init?.method === 'PATCH' || init?.method === 'POST' || init?.method === 'DELETE') {
			writes.push([init.method, path, init.body ? JSON.parse(String(init.body)).body : undefined]);
			if (init.method === 'DELETE') return new Response(null, { status: 204 });
			return new Response(JSON.stringify({ id: 100 }), { status: init.method === 'POST' ? 201 : 200 });
		}
		return new Response(JSON.stringify(comments), { status: 200 });
	}) as typeof fetch;
	return { gh: gitHub({ GH_TOKEN: 't', GITHUB_REPOSITORY: 'o/r' }, fetcher)!, writes };
}
const bot = { login: 'github-actions[bot]', type: 'Bot' };
const PAGE = 'https://r2.example/web-compatibility/pr/7/index.html';

describe('the bot’s one comment', () => {
	test('is one line with one link, after the marker', () => {
		assert.equal(linkComment(PAGE), `${MARKER}\n[${LINK_TEXT}](${PAGE})`);
		assert.throws(() => linkComment('http://r2.example/x'), /Not an address/);
		assert.throws(() => linkComment('https://r2.example/x)\n- [x] tick'), /Not an address/);
	});
	test('is written when the bot has none, even if someone else copied the marker', async () => {
		const { gh, writes } = api([{ id: 5, body: MARKER, user: { login: 'someone', type: 'User' } }]);
		assert.deepEqual(await keepComment(gh, 7, PAGE), { id: 100, written: true, deleted: [] });
		assert.deepEqual(writes, [['POST', '/repos/o/r/issues/7/comments', linkComment(PAGE)]]);
	});
	test('updates the bot’s newest marker comment, and deletes the bot’s comments it replaces', async () => {
		const { gh, writes } = api([
			{ id: 1, body: `${MARKER}\n| old | table |`, user: bot },
			{ id: 2, body: '<!-- mybicocca-web-preview -->\n### Web App Previews Ready', user: bot },
			{ id: 3, body: `${MARKER}\n- [ ] home`, user: bot },
			{ id: 4, body: '<!-- mybicocca-android-preview -->', user: bot },
			{ id: 5, body: '<!-- mybicocca-landing-preview -->', user: { login: 'someone', type: 'User' } },
			{ id: 6, body: '<!-- missing-screenshots-reminder -->', user: bot }
		]);
		const kept = await keepComment(gh, 7, PAGE);
		assert.deepEqual(kept, { id: 3, written: true, deleted: [1, 2, 4, 6] }, 'the screenshot reminder is a notice on the page now');
		assert.deepEqual(writes, [
			['PATCH', '/repos/o/r/issues/comments/3', linkComment(PAGE)],
			['DELETE', '/repos/o/r/issues/comments/1', undefined],
			['DELETE', '/repos/o/r/issues/comments/2', undefined],
			['DELETE', '/repos/o/r/issues/comments/4', undefined],
			['DELETE', '/repos/o/r/issues/comments/6', undefined]
		]);
	});
	test('a comment with the link’s old words is the one changed, not a second one written', async () => {
		const old = `${MARKER}\n[Checks, previews and APKs](${PAGE})`;
		const { gh, writes } = api([{ id: 3, body: old, user: bot }]);
		assert.equal(LINK_TEXT, 'CI Checks & Builds', 'the & as it is: Markdown, not HTML');
		assert.deepEqual(await keepComment(gh, 7, PAGE), { id: 3, written: true, deleted: [] });
		assert.deepEqual(writes, [['PATCH', '/repos/o/r/issues/comments/3', `${MARKER}\n[CI Checks & Builds](${PAGE})`]]);
	});

	test('writes nothing when the link is there already', async () => {
		const { gh, writes } = api([{ id: 3, body: linkComment(PAGE), user: bot }]);
		assert.deepEqual(await keepComment(gh, 7, PAGE), { id: 3, written: false, deleted: [] });
		assert.deepEqual(writes, []);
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
