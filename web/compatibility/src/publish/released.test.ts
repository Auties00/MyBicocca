import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { FULL_GATE, FULL_RELEASE_RUN, FULL_RUN, FULL_WORKFLOW, RELEASE_RUN } from '../config/selection.ts';
import { BUILD_JOB, REPORT_JOB, acceptance, accepted, released } from './released.ts';

interface FakeRun {
	id: number;
	head_sha: string;
	title?: string;
	/** Its workflow's file; the full set's unless said. */
	path?: string;
	status?: string;
	/** Its gate's conclusion; none, no gate job. */
	gate?: string | null;
	/** Its other jobs' conclusions, by name: the build and the report succeeded unless said. */
	jobs?: Record<string, string>;
}

/** GitHub's API: commits with their trees (422 for one it does not have), the workflow's runs started by hand, each run and its jobs. */
function github(runs: FakeRun[], trees: Record<string, string>, gone: string[] = []) {
	const asked: string[] = [];
	const fetcher = (async (input: string | URL | Request) => {
		const path = String(input).replace('https://api.github.com', '');
		asked.push(path);
		const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
		const commit = /^\/repos\/o\/r\/commits\/(\w+)$/.exec(path)?.[1];
		if (commit && gone.includes(commit)) return new Response('{"message":"No commit found for SHA"}', { status: 422 });
		if (commit) return trees[commit] ? json({ commit: { tree: { sha: trees[commit] } } }) : new Response('{}', { status: 404 });
		const shown = (r: FakeRun, i: number) => ({ id: r.id, head_sha: r.head_sha, created_at: `2026-12-2${i}T00:00:00Z`, display_title: r.title ?? FULL_RELEASE_RUN, path: r.path ?? `.github/workflows/${FULL_WORKFLOW}`, status: r.status ?? 'completed' });
		if (path.startsWith('/repos/o/r/actions/workflows/web-compatibility-full.yml/runs?event=workflow_dispatch&status=completed')) return json({ workflow_runs: runs.map(shown) });
		const one = /^\/repos\/o\/r\/actions\/runs\/(\d+)$/.exec(path)?.[1];
		if (one) {
			const i = runs.findIndex((r) => String(r.id) === one);
			return i < 0 ? new Response('{}', { status: 404 }) : json(shown(runs[i]!, i));
		}
		const run = /^\/repos\/o\/r\/actions\/runs\/(\d+)\/jobs/.exec(path)?.[1];
		if (run) {
			const own = runs.find((r) => String(r.id) === run);
			const others = { [BUILD_JOB]: 'success', [REPORT_JOB]: 'success', 'Linux / a': 'failure', ...own?.jobs };
			const jobs = Object.entries(others).map(([name, conclusion], i) => ({ id: i + 2, name: `Full set / ${name}`, status: 'completed', conclusion }));
			return json({ jobs: own?.gate === undefined ? (own?.jobs ? jobs : []) : [...jobs, { id: 1, name: `Full set / ${FULL_GATE}`, status: 'completed', conclusion: own.gate }] });
		}
		return new Response('{}', { status: 404 });
	}) as typeof fetch;
	return { fetcher, asked };
}
const env = { GITHUB_SHA: 'main1', GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };

describe('a push to main releases only what a full set passed for', () => {
	test('a full set that passed for this very commit', async () => {
		const { fetcher } = github([{ id: 5, head_sha: 'main1', gate: 'success' }], { main1: 'tree1' });
		assert.deepEqual(await released({ env, fetcher }), { ok: true, why: 'The full set passed in run 5, for this commit' });
	});

	test('or for another commit with the same tree: a pull request’s head, merged unchanged', async () => {
		const { fetcher } = github([{ id: 6, head_sha: 'pr1', gate: 'success' }], { main1: 'tree1', pr1: 'tree1' });
		assert.deepEqual(await released({ env, fetcher }), { ok: true, why: 'The full set passed in run 6, for pr1, the same tree' });
	});

	test('not a full set whose gate failed, nor one for another tree, nor one started without “release” ticked', async () => {
		const { fetcher } = github(
			[
				{ id: 7, head_sha: 'main1', gate: 'failure' },
				{ id: 8, head_sha: 'old1', gate: 'success' },
				{ id: 9, head_sha: 'main1', title: FULL_RUN, gate: 'success' }
			],
			{ main1: 'tree1', old1: 'tree0' }
		);
		const { ok, why } = await released({ env, fetcher });
		assert.equal(ok, false);
		assert.match(why, /^No run of the full set for a release passed its gate for main1 or its tree tree1 \(run 7 \(this commit\): its gate failure\)/);
		assert.match(why, /start “Full compatibility test” by hand on this commit with “release” ticked/);
	});

	test('a full set with no gate job at all is no pass', async () => {
		const { fetcher } = github([{ id: 11, head_sha: 'main1' }], { main1: 'tree1' });
		assert.match((await released({ env, fetcher })).why, /run 11 \(this commit\): its gate is missing/);
	});

	test('a run whose commit GitHub no longer has is passed over, said, and the others are still looked at', async () => {
		// Newest first: run 13's commit was force-pushed away; run 12 passed for the same tree.
		const { fetcher } = github(
			[
				{ id: 12, head_sha: 'pr2', gate: 'success' },
				{ id: 13, head_sha: 'gone1', gate: 'success' }
			],
			{ main1: 'tree1', pr2: 'tree1' },
			['gone1']
		);
		assert.deepEqual(await released({ env, fetcher }), { ok: true, why: 'The full set passed in run 12, for pr2, the same tree' });
		const alone = github([{ id: 13, head_sha: 'gone1', gate: 'success' }], { main1: 'tree1' }, ['gone1']);
		const { ok, why } = await released({ env, fetcher: alone.fetcher });
		assert.equal(ok, false);
		assert.match(why, /run 13: its commit gone1 could not be read \(GitHub answered 422/);
	});

	test('without its commit or token it cannot look, and says so', async () => {
		await assert.rejects(released({ env: { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' } }), /GITHUB_SHA/);
	});
});

describe('a finished full set released by hand with its failures named', () => {
	const dir = mkdtempSync(join(tmpdir(), 'released-'));
	after(() => rmSync(dir, { recursive: true, force: true }));
	/** The gate's verdict as gate.ts writes it. */
	const verdict = (failing: string[], problems = failing.length ? [`${failing.length} targets did not pass`] : [], selection = 'all') => {
		const file = join(dir, `gate-${Math.random().toString(36).slice(2)}.json`);
		writeFileSync(file, JSON.stringify({ ok: false, selection, failing, problems }));
		return file;
	};
	const check = (runs: FakeRun[], file: string, named: string, trees: Record<string, string> = { main1: 'tree1' }) =>
		acceptance({ env, fetcher: github(runs, trees).fetcher, run: String(runs[0]!.id), named, verdict: file });

	test('every failing target named, and nothing else wrong: released, with them said', async () => {
		const result = await check([{ id: 20, head_sha: 'main1', gate: 'failure' }], verdict(['ios-27.2-tablet-1', 'opera']), 'opera, ios-27.2-tablet-1');
		assert.deepEqual(result, { ok: true, why: 'Released with the full set’s failures named: ios-27.2-tablet-1, opera (run 20)' });
		// Of the same tree, a pull request's head merged unchanged.
		assert.equal((await check([{ id: 21, head_sha: 'pr1', gate: 'failure' }], verdict(['opera']), 'opera', { main1: 'tree1', pr1: 'tree1' })).ok, true);
	});

	test('a failing target not named: refused, by name', async () => {
		const result = await check([{ id: 22, head_sha: 'main1', gate: 'failure' }], verdict(['ios-27.2-tablet-1', 'opera']), 'opera');
		assert.deepEqual(result, { ok: false, why: 'The full set’s gate failed for targets the release does not name: ios-27.2-tablet-1' });
	});

	test('a gate that failed for more than its targets, or before it judged them, is never released', async () => {
		const more = await check([{ id: 23, head_sha: 'main1', gate: 'failure' }], verdict([], ['The group Windows has no job in this run', '1 targets did not pass: opera (failure)']), 'opera');
		assert.equal(more.ok, false);
		assert.match(more.why, /^Run 23’s gate failed for more than its targets: The group Windows has no job in this run; 1 targets did not pass/);
		const none = await check([{ id: 24, head_sha: 'main1', gate: 'failure' }], join(dir, 'missing.json'), 'opera');
		assert.deepEqual(none, { ok: false, why: 'Run 24’s gate left no verdict: it failed before it judged its targets' });
		const cancelled = await check([{ id: 25, head_sha: 'main1', gate: 'cancelled' }], verdict(['opera']), 'opera');
		assert.match(cancelled.why, /^Run 25’s gate ended cancelled: it judged no target/);
		const missing = await check([{ id: 26, head_sha: 'main1', jobs: {} }], verdict(['opera']), 'opera');
		assert.match(missing.why, /^Run 26’s gate is missing/);
	});

	test('a full set whose build or report went wrong is refused: more than its targets failed', async () => {
		const report = await check([{ id: 27, head_sha: 'main1', gate: 'failure', jobs: { [REPORT_JOB]: 'failure' } }], verdict(['opera']), 'opera');
		assert.deepEqual(report, { ok: false, why: `Run 27’s “${REPORT_JOB}” ended failure: more than its targets went wrong` });
		const build = await check([{ id: 28, head_sha: 'main1', gate: 'failure', jobs: { [BUILD_JOB]: 'cancelled' } }], verdict(['opera']), 'opera');
		assert.match(build.why, new RegExp(`^Run 28’s “${BUILD_JOB}” ended cancelled`));
	});

	test('only a finished run of the full set, for this commit or its tree', async () => {
		// "release" not ticked: nothing follows by itself, and the owner may still release it here.
		assert.equal((await check([{ id: 29, head_sha: 'main1', title: FULL_RUN, gate: 'failure' }], verdict(['opera']), 'opera')).ok, true);
		const path = '.github/workflows/web-app.yml';
		const small = await check([{ id: 30, head_sha: 'main1', title: RELEASE_RUN, path, gate: 'failure' }], verdict(['opera']), 'opera');
		assert.deepEqual(small, { ok: false, why: `Run 30 is “${RELEASE_RUN}” of ${path}, not a run of the full set (${FULL_RUN})` });
		// Another workflow's run that took the name.
		const named = await check([{ id: 35, head_sha: 'main1', path, gate: 'success' }], verdict(['opera']), 'opera');
		assert.match(named.why, /^Run 35 is .* not a run of the full set/);
		const running = await check([{ id: 31, head_sha: 'main1', status: 'in_progress', gate: 'failure' }], verdict(['opera']), 'opera');
		assert.deepEqual(running, { ok: false, why: 'Run 31 is still in_progress: release it once it has finished' });
		const other = await check([{ id: 32, head_sha: 'old1', gate: 'failure' }], verdict(['opera']), 'opera', { main1: 'tree1', old1: 'tree0' });
		assert.deepEqual(other, { ok: false, why: 'Run 32 tested old1, which is neither this commit (main1) nor of its tree' });
		const notFull = await check([{ id: 33, head_sha: 'main1', gate: 'failure' }], verdict(['opera'], undefined, 'small'), 'opera');
		assert.deepEqual(notFull, { ok: false, why: 'Run 33’s gate judged the small set, not the full set' });
		assert.deepEqual(await acceptance({ env, fetcher: github([], {}).fetcher, run: '1; rm', named: '', verdict: '' }), { ok: false, why: 'The run to release is “1; rm”, not a run id' });
	});

	test('a full set that passed is released with nothing to accept', async () => {
		assert.deepEqual(await check([{ id: 34, head_sha: 'main1', gate: 'success' }], join(dir, 'missing.json'), ''), { ok: true, why: 'The full set passed in run 34: nothing to accept' });
	});
});

describe('the names of the failures accepted', () => {
	test('every failing target named: released, with them said', () => {
		assert.deepEqual(accepted('ios-27.2-tablet-1,opera', 'opera, ios-27.2-tablet-1'), { ok: true, why: 'Released with the full set’s failures named: ios-27.2-tablet-1, opera' });
	});
	test('one not named: refused, by name', () => {
		assert.deepEqual(accepted('ios-27.2-tablet-1,opera', 'opera'), { ok: false, why: 'The full set’s gate failed for targets the release does not name: ios-27.2-tablet-1' });
		// A part of a name is no name.
		assert.equal(accepted('ios-27.2-tablet-1', 'ios-27.2').ok, false);
	});
	test('a gate that names no failing target: nothing can be accepted', () => {
		assert.equal(accepted('', 'opera').ok, false);
		assert.equal(accepted(' , ', 'opera').ok, false);
	});
});
