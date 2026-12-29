import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { FIRST_RUN, FULL_RUN, RELEASE_RUN, SECOND_RUN } from '../config/selection.ts';
import { approve } from './approve.ts';
import { MARKER } from './github.ts';

const dir = mkdtempSync(join(tmpdir(), 'approve-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const bot = { login: 'github-actions[bot]', type: 'Bot' };
const event = (more: Record<string, unknown> = {}) => {
	const file = join(dir, `event-${Math.random()}.json`);
	writeFileSync(file, JSON.stringify({ action: 'edited', issue: { number: 7, pull_request: {} }, comment: { body: `${MARKER}\n- [x] **home**`, user: bot }, sender: { login: 'reviewer' }, ...more }));
	return { GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };
};

/** GitHub's API for one pull request, its runs and jobs; records the re-runs asked for. */
function github(options: { permission?: string; gate?: string; rerun?: [number, string]; runs?: unknown[] } = {}) {
	const reruns: string[] = [];
	const bodies: string[] = [];
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const path = String(input).replace('https://api.github.com', '');
		const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
		if (init?.method === 'PATCH') {
			reruns.push(path);
			bodies.push(JSON.parse(String(init.body)).body);
			return json({});
		}
		if (init?.method === 'POST') {
			reruns.push(path);
			const [status, text] = options.rerun ?? [201, ''];
			return new Response(text, { status });
		}
		if (path === '/repos/o/r/collaborators/reviewer/permission') return json({ permission: options.permission ?? 'write', role_name: options.permission ?? 'write' });
		if (path === '/repos/o/r/pulls/7') return json({ head: { sha: 'head1' } });
		if (path.startsWith('/repos/o/r/actions/workflows/web-app.yml/runs?head_sha=head1'))
			return json({
				workflow_runs: options.runs ?? [
					{ id: 1, created_at: '2026-12-20T09:00:00Z', head_sha: 'head1', event: 'pull_request' },
					{ id: 2, created_at: '2026-12-20T10:00:00Z', head_sha: 'head1', event: 'pull_request' },
					{ id: 3, created_at: '2026-12-20T11:00:00Z', head_sha: 'other1', event: 'push' }
				]
			});
		if (path.startsWith('/repos/o/r/actions/runs/2/jobs?filter=latest') || path.startsWith('/repos/o/r/actions/runs/4/jobs?filter=latest'))
			return json({ jobs: [{ id: 50, name: 'Linux / a', status: 'completed', conclusion: 'success' }, { id: 51, name: 'Web compatibility gate', status: options.gate ?? 'completed', conclusion: 'failure' }] });
		return new Response('{}', { status: 404 });
	}) as typeof fetch;
	return { fetcher, reruns, bodies };
}

describe('re-running the gate when a page is ticked', () => {
	test('re-runs the gate job of the latest run for the head commit', async () => {
		const gh = github();
		const result = await approve({ env: event(), fetcher: gh.fetcher });
		assert.equal(result.rerun, true);
		assert.deepEqual(gh.reruns, ['/repos/o/r/actions/jobs/51/rerun']);
	});

	test('passes over a run of the second wave: the ticks are the small set’s', async () => {
		const gh = github({
			runs: [
				{ id: 2, created_at: '2026-12-20T10:00:00Z', head_sha: 'head1', event: 'pull_request', display_title: 'A pull request' },
				{ id: 9, created_at: '2026-12-20T12:00:00Z', head_sha: 'head1', event: 'workflow_dispatch', display_title: SECOND_RUN }
			]
		});
		const result = await approve({ env: event(), fetcher: gh.fetcher });
		assert.equal(result.why, 're-ran the gate of run 2');
	});

	for (const [title, what] of [
		[FULL_RUN, 'the full set'],
		[FIRST_RUN, 'the first wave'],
		[RELEASE_RUN, 'a release of a full set']
	])
		test(`passes over a run of ${what}, started by hand: it writes no comment, and the ticks are the small set’s`, async () => {
			const gh = github({
				runs: [
					{ id: 2, created_at: '2026-12-20T10:00:00Z', head_sha: 'head1', event: 'pull_request', display_title: 'A pull request' },
					{ id: 9, created_at: '2026-12-20T12:00:00Z', head_sha: 'head1', event: 'workflow_dispatch', display_title: title }
				]
			});
			const result = await approve({ env: event(), fetcher: gh.fetcher });
			assert.equal(result.why, 're-ran the gate of run 2');
			assert.deepEqual(gh.reruns, ['/repos/o/r/actions/jobs/51/rerun']);
		});

	test('finds the gate of any run at the pull request’s head: dispatched, or a push', async () => {
		const gh = github({
			runs: [
				{ id: 2, created_at: '2026-12-20T10:00:00Z', head_sha: 'head1', event: 'pull_request' },
				{ id: 4, created_at: '2026-12-20T12:00:00Z', head_sha: 'head1', event: 'workflow_dispatch' }
			]
		});
		const result = await approve({ env: event(), fetcher: gh.fetcher });
		assert.match(result.why, /re-ran the gate of run 4/);
		const pushed = github({ runs: [{ id: 2, created_at: '2026-12-20T10:00:00Z', head_sha: 'head1', event: 'pull_request' }, { id: 4, created_at: '2026-12-20T13:00:00Z', head_sha: 'head1', event: 'push' }] });
		assert.match((await approve({ env: event(), fetcher: pushed.fetcher })).why, /re-ran the gate of run 4/, 'any run at the head commit is the pull request’s');
	});

	test('never re-runs the gate of a push to main, after which main is released', async () => {
		const runs = [
			{ id: 2, created_at: '2026-12-20T10:00:00Z', head_sha: 'head1', event: 'pull_request', head_branch: 'feat' },
			{ id: 4, created_at: '2026-12-20T13:00:00Z', head_sha: 'head1', event: 'push', head_branch: 'main' }
		];
		assert.match((await approve({ env: event(), fetcher: github({ runs }).fetcher })).why, /re-ran the gate of run 2/);
	});

	test('does nothing for another comment, another action, or someone without write access', async () => {
		for (const [env, gh] of [
			[event({ comment: { body: `${MARKER}`, user: { login: 'someone', type: 'User' } } }), github()],
			[event({ comment: { body: 'no marker', user: bot } }), github()],
			[event({ action: 'created' }), github()],
			[event({ issue: { number: 7 } }), github()],
			[event(), github({ permission: 'read' })]
		] as const) {
			const result = await approve({ env, fetcher: gh.fetcher });
			assert.equal(result.rerun, false, result.why);
			assert.deepEqual(gh.reruns, []);
		}
	});

	test('waits for a gate still running, and tolerates a run in progress', async () => {
		const running = github({ gate: 'in_progress' });
		assert.match((await approve({ env: event(), fetcher: running.fetcher })).why, /still in progress: it reads the ticks/);
		assert.deepEqual(running.reruns, []);
		const refused = github({ rerun: [403, '{"message":"This workflow is already running"}'] });
		const result = await approve({ env: event({ comment: { id: 99, body: `${MARKER}\n- [x] **home**`, user: bot } }), fetcher: refused.fetcher });
		assert.match(result.why, /still in progress/);
		assert.equal(result.pending, 2);
		assert.equal(refused.reruns.at(-1), '/repos/o/r/issues/comments/99', 'a hidden note records the ticks changed meanwhile');
		assert.match(refused.bodies.at(-1)!, /<!-- visual-recheck run 2 at /);
	});

	test('says so when the pull request has no run yet, and fails on other refusals', async () => {
		assert.match((await approve({ env: event(), fetcher: github({ runs: [] }).fetcher })).why, /no web-app.yml run/);
		await assert.rejects(approve({ env: event(), fetcher: github({ rerun: [500, 'boom'] }).fetcher }), /refused to re-run the gate \(500\)/);
	});
});
