import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { gitHub, MARKER } from './github.ts';
import { postComment } from './post.ts';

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
