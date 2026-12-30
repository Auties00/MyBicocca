import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { WEB_FILES } from '../config/webFiles.ts';
import { MERGED_JOB } from './earlier.ts';
import { BUILD_JOB, GATE_JOB, REPORT_JOB, acceptance } from './released.ts';

const sha = (n: number) => String(n).padStart(40, '0');
const MAIN = sha(1);
const env = { GITHUB_SHA: MAIN, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };

interface FakeRun {
	/** The commit whose files it tested; none, a run that calls no targets. */
	tested?: string;
	path?: string;
	status?: string;
	/** Its jobs' conclusions besides the build's and the report's, which succeeded unless said. */
	jobs?: Record<string, string>;
	event?: string;
}

/** GitHub with one run, and the files of commits: `files` has a letter for each commit's lot. */
const github = (run: FakeRun, files: Record<string, string>) =>
	(async (input: string | URL | Request, init?: RequestInit) => {
		const path = String(input).replace('https://api.github.com', '');
		if (path === '/graphql') {
			const { query } = JSON.parse(String(init!.body)) as { query: string };
			const objects = [...query.matchAll(/(\w+): object\(expression: "([0-9a-f]{40})(?::([^"]+))?"\)/g)].map(([, key, commit, file]) => [key, files[commit!] ? { oid: 'any', entries: [{ name: 'other', oid: file === WEB_FILES[0] ? files[commit!] : 'same' }] } : null]);
			return Response.json({ data: { repository: Object.fromEntries(objects) } });
		}
		if (path === '/repos/o/r/actions/runs/20') {
			const called = run.tested ? [{ path: `o/r/.github/workflows/web-compatibility-group.yml@${run.tested}`, sha: run.tested }] : [];
			return Response.json({ id: 20, event: run.event ?? 'push', head_sha: 'head20', created_at: '2026-12-30T00:00:00Z', path: run.path ?? '.github/workflows/web-app.yml', status: run.status ?? 'completed', referenced_workflows: called });
		}
		if (path.startsWith('/repos/o/r/actions/runs/20/jobs')) {
			const jobs = { [BUILD_JOB]: 'success', [REPORT_JOB]: 'success', 'Linux / a': 'failure', ...run.jobs };
			return Response.json({ jobs: Object.entries(jobs).map(([name, conclusion], i) => ({ id: i, name, status: 'completed', conclusion })) });
		}
		if (path === `/repos/o/r/git/commits/${sha(7)}`) return Response.json({ parents: [{ sha: sha(8) }, { sha: sha(6) }] });
		return new Response('{}', { status: 404 });
	}) as typeof fetch;

describe('a finished run released by hand with its failures named', () => {
	const dir = mkdtempSync(join(tmpdir(), 'released-'));
	after(() => rmSync(dir, { recursive: true, force: true }));
	/** The gate's verdict as gate.ts writes it. */
	const verdict = (failing: string[], more: { ok?: boolean; known?: string[]; problems?: string[] } = {}) => {
		const file = join(dir, `gate-${Math.random().toString(36).slice(2)}.json`);
		writeFileSync(file, JSON.stringify({ ok: false, known: [], problems: failing.length ? [`${failing.length} targets did not pass`] : [], ...more, failing }));
		return file;
	};
	const failed = { tested: MAIN, jobs: { [GATE_JOB]: 'failure' } };
	const passed = { tested: MAIN, jobs: { [GATE_JOB]: 'success' } };
	const check = (run: FakeRun, file: string, named: string, files: Record<string, string> = { [MAIN]: 'x' }) => acceptance({ env, fetcher: github(run, files), run: '20', named, verdict: file });

	test('a run that tested the branch merged with its base is released for the files of the merge, never for the branch’s', async () => {
		const run = { event: 'workflow_dispatch', tested: sha(6), jobs: { [GATE_JOB]: 'success', [MERGED_JOB + sha(7)]: 'success' } };
		assert.equal((await check(run, verdict([], { ok: true }), '', { [MAIN]: 'x', [sha(7)]: 'x', [sha(6)]: 'y' })).ok, true);
		assert.match((await check(run, verdict([], { ok: true }), '', { [MAIN]: 'x', [sha(7)]: 'y', [sha(6)]: 'x' })).why, /whose files of the web app are not those of this commit/);
	});

	test('every failing target named, and nothing else wrong: released, with them said', async () => {
		const why = 'Released with these failures accepted: ios-27.2-tablet-1, opera (run 20)';
		assert.deepEqual(await check(failed, verdict(['ios-27.2-tablet-1', 'opera']), 'opera, ios-27.2-tablet-1'), { ok: true, why });
		assert.equal((await check(failed, verdict(['opera']), ' opera other ')).ok, true);
	});

	test('a failing target not named: refused, by name; a part of a name is none', async () => {
		assert.deepEqual(await check(failed, verdict(['ios-27.2-tablet-1', 'opera']), 'opera ios-27.2'), {
			ok: false,
			why: 'Run 20 failed, or passed only as known, for targets the release does not name: ios-27.2-tablet-1'
		});
	});

	test('a pull request’s run that passed in spite of known reds: they are named too, or nothing is released', async () => {
		const own = verdict([], { ok: true, known: ['ios-27.2-phone-2'] });
		assert.match((await check(passed, own, '')).why, /does not name: ios-27\.2-phone-2$/);
		assert.equal((await check(passed, own, 'ios-27.2-phone-2')).ok, true);
		assert.deepEqual(await check(passed, verdict([], { ok: true }), ''), { ok: true, why: 'Every target passed in run 20: nothing to accept' });
	});

	test('a run that tested a pull request’s merge counts when its files of the web app are main’s, and not when one differs', async () => {
		const pr = { ...failed, tested: sha(2) };
		assert.equal((await check(pr, verdict(['opera']), 'opera', { [MAIN]: 'x', [sha(2)]: 'x' })).ok, true);
		const other = await check(pr, verdict(['opera']), 'opera', { [MAIN]: 'x', [sha(2)]: 'y' });
		assert.deepEqual(other, { ok: false, why: `Run 20 tested ${sha(2).slice(0, 7)}, whose files of the web app are not those of this commit (${MAIN.slice(0, 7)})` });
		assert.equal((await check(pr, verdict(['opera']), 'opera', { [MAIN]: 'x' })).ok, false, 'a commit GitHub no longer has');
	});

	test('a gate that failed for more than its targets, or before it judged them, is never released', async () => {
		const more = await check(failed, verdict([], { problems: ['The group Windows has no job in this run', '1 targets did not pass: opera (failure)'] }), 'opera');
		assert.deepEqual(more, { ok: false, why: 'Run 20’s gate failed for more than its targets: The group Windows has no job in this run; 1 targets did not pass: opera (failure)' });
		assert.deepEqual(await check(failed, join(dir, 'missing.json'), 'opera'), { ok: false, why: 'Run 20’s gate left no verdict: it failed before it judged its targets' });
		assert.match((await check({ ...failed, jobs: { [GATE_JOB]: 'cancelled' } }, verdict(['opera']), 'opera')).why, /gate ended cancelled: it judged no target/);
		assert.match((await check({ tested: MAIN }, verdict(['opera']), 'opera')).why, /gate is missing/);
		assert.match((await check(failed, verdict([], { ok: true }), '')).why, /which its verdict does not say/);
	});

	test('a run whose build or report went wrong is refused: more than its targets failed', async () => {
		for (const name of [BUILD_JOB, REPORT_JOB])
			assert.deepEqual(await check({ ...failed, jobs: { ...failed.jobs, [name]: 'failure' } }, verdict(['opera']), 'opera'), { ok: false, why: `Run 20’s “${name}” ended failure: more than its targets went wrong` });
	});

	test('only a finished run of the compatibility matrix', async () => {
		for (const run of [{ ...failed, path: '.github/workflows/other.yml' }, { ...failed, tested: undefined }]) assert.match((await check(run, verdict(['opera']), 'opera')).why, /not a run of the compatibility matrix$/);
		assert.match((await check({ ...failed, status: 'in_progress' }, verdict(['opera']), 'opera')).why, /still in_progress/);
		const odd = await acceptance({ env, fetcher: github(failed, {}), run: '1; rm', named: '', verdict: '' });
		assert.deepEqual(odd, { ok: false, why: 'The run to release is “1; rm”, not a run id' });
		await assert.rejects(acceptance({ env: { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' }, run: '20', named: '', verdict: '' }), /GITHUB_SHA/);
	});
});
