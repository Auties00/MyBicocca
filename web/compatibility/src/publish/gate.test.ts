import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import { groupOf, jobName } from '../config/groups.ts';
import { targets as matrix } from '../config/matrix.ts';
import { KNOWN } from '../config/known.ts';
import { whole } from '../config/parts.ts';
import { untested } from './earlier.ts';
import { Target } from '../config/schema.ts';
import { gate, holds, judge, verdict } from './gate.ts';
import type { Job } from './github.ts';
import { mockedGitHub } from './fixtures/mocks.ts';

const desktop = (id: string, more: Record<string, unknown> = {}) => Target.parse({ kind: 'desktop', id, runner: 'ubuntu-24.04', browser: 'chrome', ...more });
const quarantine = (expires: string) => ({ reason: 'Edge crashes on the hosted image', issue: 'https://github.com/o/r/issues/1', expires });
const job = (id: string, conclusion: string | null, status = 'completed'): Job => ({ name: `Linux / ${id}`, conclusion, status });

describe('the gate’s targets', () => {
	test('passes when every target succeeded', () => {
		assert.equal(judge([desktop('a'), desktop('b')], [job('a', 'success'), job('b', 'success')], '2026-12-20').passed, true);
	});

	test('fails on a failed, cancelled or missing target', () => {
		for (const jobs of [[job('a', 'failure')], [job('a', 'cancelled')], [job('a', 'timed_out')], []])
			assert.equal(judge([desktop('a')], jobs, '2026-12-20').passed, false, JSON.stringify(jobs));
		assert.equal(judge([desktop('a')], [], '2026-12-20').verdicts[0].conclusion, 'missing');
		assert.equal(judge([desktop('a')], [job('a', null, 'in_progress')], '2026-12-20').verdicts[0].conclusion, 'in_progress');
	});

	test('names a group with no job at all', () => {
		const windows = desktop('w', { runner: 'windows-2025' });
		const result = judge([desktop('a'), windows], [job('a', 'success')], '2026-12-20');
		assert.equal(result.passed, false);
		assert.deepEqual(result.missingGroups, ['Windows']);
	});

	test('ignores report-only targets', () => {
		const result = judge([desktop('beta', { reportOnly: true })], [job('beta', 'failure')], '2026-12-20');
		assert.equal(result.passed, true);
		assert.equal(result.verdicts[0].outcome, 'report-only');
	});

	test('ignores a quarantined target through its expiry day, by config’s rule, and fails after', () => {
		const target = desktop('edge', { quarantine: quarantine('2026-12-20') });
		assert.ok(holds(target, '2026-12-20'));
		assert.equal(judge([target], [job('edge', 'failure')], '2026-12-19').passed, true);
		assert.equal(judge([target], [job('edge', 'failure')], '2026-12-20').passed, true);
		const after = judge([target], [job('edge', 'failure')], '2026-12-21');
		assert.equal(after.passed, false);
		assert.equal(after.verdicts[0].outcome, 'expired');
		assert.match(after.verdicts[0].message, /expired on 2026-12-20/);
		assert.equal(verdict(target, 'success', '2027-02-01').outcome, 'passed');
	});

	test('only looks at the matrix’s jobs, and never passes an empty matrix', () => {
		assert.equal(judge([desktop('a')], [job('a', 'success'), job('other', 'failure'), { name: 'Build', conclusion: 'failure' }], '2026-12-20').passed, true);
		assert.equal(judge([], [], '2026-12-20').passed, false);
	});
});

describe('the gate’s run', () => {
	const dir = mkdtempSync(join(tmpdir(), 'gate-'));
	after(() => rmSync(dir, { recursive: true, force: true }));
	afterEach(() => {
		process.exitCode = 0;
	});

	test('judges every target of the matrix: those an earlier run passed by their jobs there, and says how many', async () => {
		const jobs = join(dir, 'earlier.json');
		const summary = join(dir, 'summary.md');
		const isWindows = (t: Target) => groupOf(t) === 'Windows';
		const earlier = [{ run: '7', attempt: '1', sha: 'before1', targets: Object.fromEntries(matrix.filter(isWindows).map((t) => [t.id, 'success'])) }];
		const run = async (ran: readonly Target[], env: NodeJS.ProcessEnv = {}) => {
			writeFileSync(jobs, JSON.stringify(ran.map((t) => ({ name: jobName(groupOf(t), t.id), status: 'completed', conclusion: 'success' }))));
			writeFileSync(summary, '');
			process.env.GITHUB_STEP_SUMMARY = summary;
			try {
				return await gate({ jobs, targets: matrix, env: { GITHUB_STEP_SUMMARY: summary, ...env }, today: '2026-12-20' });
			} finally {
				delete process.env.GITHUB_STEP_SUMMARY;
			}
		};
		assert.equal((await run(matrix)).ok, true);
		assert.doesNotMatch(readFileSync(summary, 'utf8'), /did not run again/);
		const others = untested(matrix, earlier);
		assert.equal(others.length, matrix.filter((t) => !isWindows(t)).length);
		const given = { MYBICOCCA_EARLIER: JSON.stringify(earlier) };
		assert.equal((await run(others, given)).ok, true);
		const windows = new Set(matrix.filter(isWindows).map(whole)).size;
		assert.match(readFileSync(summary, 'utf8'), new RegExp(`\\n${windows} of them passed before, with the same files of the web app, and did not run again \\(run 7\\)\\.\\n`));
		const alone = await run(others);
		assert.ok(!alone.ok && alone.problems.includes('The group Windows has no job in this run'), 'not without the earlier run');
		assert.equal((await run(others.slice(1), given)).ok, false, 'one of its own missing');
	});

	test('its own job of a target counts, not the earlier run’s', async () => {
		const jobs = join(dir, 'own.json');
		writeFileSync(jobs, JSON.stringify([job('a', 'failure')]));
		const earlier = JSON.stringify([{ run: '7', attempt: '1', sha: 'x', targets: { a: 'success' } }]);
		assert.equal((await gate({ jobs, targets: [desktop('a')], env: { MYBICOCCA_EARLIER: earlier }, today: '2026-12-20' })).ok, false);
	});

	test('a target run in parts passes only with each of its jobs, and is one target in the words', async () => {
		const parts = [1, 2].map((index) => desktop(`a-part${index}`, { part: { index, of: 2 } }));
		const both = [job('a-part1', 'success'), job('a-part2', 'success')];
		assert.equal(judge(parts, both, '2026-12-20').passed, true);
		// The file the test above wrote to: core.summary keeps the first of the process.
		const summary = join(dir, 'summary.md');
		const file = join(dir, 'parts.json');
		const said = async (jobs: Job[]) => {
			writeFileSync(file, JSON.stringify([...jobs, job('b', 'success')]));
			writeFileSync(summary, '');
			process.env.GITHUB_STEP_SUMMARY = summary;
			try {
				const { ok } = await gate({ jobs: file, targets: [...parts, desktop('b')], env: { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_STEP_SUMMARY: summary }, today: '2026-12-20' });
				return { ok, text: readFileSync(summary, 'utf8') };
			} finally {
				delete process.env.GITHUB_STEP_SUMMARY;
			}
		};
		const good = await said(both);
		assert.ok(good.ok && good.text.includes('2 of 2 targets passed'), good.text);
		const missing = await said([both[0]!]);
		assert.ok(!missing.ok && missing.text.includes('1 of 2 targets passed') && missing.text.includes('1 targets did not pass: a-part2 (missing)'), missing.text);
		const failed = await said(['a-part1', 'a-part2'].map((id) => job(id, 'failure')));
		assert.ok(!failed.ok && failed.text.includes('1 of 2 targets passed') && failed.text.includes('1 targets did not pass: a-part1 (failure), a-part2 (failure)'), failed.text);
	});

	test('asks GitHub for the run’s jobs when no file is given', async () => {
		const api = mockedGitHub({ '/repos/o/r/actions/runs/9/artifacts': { artifacts: [{ id: 1, name: 'report-a' }] }, '/repos/o/r/actions/runs/9/jobs': { total_count: 1, jobs: [job('a', 'success')] } });
		const env = { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };
		const result = await gate({ targets: [desktop('a')], env: { ...env, GITHUB_RUN_ID: '9' }, fetcher: api.fetcher, today: '2026-12-20' });
		assert.equal(result.ok, true);
		assert.ok(api.asked.some((path) => path.startsWith('/repos/o/r/actions/runs/9/jobs?')));
		await assert.rejects(gate({ targets: [desktop('a')], env, fetcher: api.fetcher }), /jobs were not given/);
	});

	// Each way a target's job can end without passing turns the gate red.
	const endings: [string, (id: string) => Job | undefined][] = [
		['failed', (id) => job(id, 'failure')],
		['cancelled', (id) => ({ ...job(id, 'cancelled'), runner_name: 'GitHub Actions 1' })],
		['timed out', (id) => job(id, 'timed_out')],
		['skipped', (id) => job(id, 'skipped')],
		['neutral', (id) => job(id, 'neutral')],
		['still running', (id) => job(id, null, 'in_progress')],
		['missing', () => undefined],
		['never taken by a runner', (id) => ({ ...job(id, 'cancelled'), runner_name: '' })]
	];
	for (const [how, ending] of endings)
		test(`a target whose job ${how === 'missing' ? 'is missing' : `was ${how}`} turns the gate red`, async () => {
			const target = matrix.find((t) => t.kind === 'desktop')!;
			const named = (t: Target, own: Job) => ({ ...own, name: jobName(groupOf(t), t.id) });
			const jobs = matrix.flatMap((t) => {
				const own = t === target ? ending(t.id) : job(t.id, 'success');
				return own ? [named(t, own)] : [];
			});
			const file = join(dir, `endings-${how.replace(/\W+/g, '-')}.json`);
			writeFileSync(file, JSON.stringify(jobs));
			const result = await gate({ jobs: file, targets: matrix, env: {}, today: '2026-12-20' });
			assert.equal(result.ok, false, how);
			assert.equal(process.exitCode, 1, 'the job fails too');
			assert.match(result.problems.join('\n'), new RegExp(`targets did not pass: .*${target.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), how);
		});
	test('a job that passed without leaving its results is no pass, nor is one whose results are an earlier attempt’s', async () => {
		const own = (id: string, started = '2026-12-20T10:00:00Z') => ({ ...job(id, 'success'), runner_name: 'GitHub Actions 1', started_at: started });
		const judged = async (artifacts: { id: number; name: string; created_at: string }[], targets = [desktop('a'), desktop('b')]) => {
			const { fetcher } = mockedGitHub({ '/repos/o/r/actions/runs/9/jobs': { total_count: 2, jobs: [own('a'), own('b')] }, '/repos/o/r/actions/runs/9/artifacts': { artifacts } });
			return gate({ targets, env: { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '9', GH_TOKEN: 't' }, fetcher, today: '2026-12-20' });
		};
		const left = (id: number, name: string, at = '2026-12-20T10:30:00Z') => ({ id, name: `report-${name}`, created_at: at });
		assert.equal((await judged([left(1, 'a'), left(2, 'b')])).ok, true);
		const missing = await judged([left(1, 'a')]);
		assert.deepEqual([missing.ok, missing.problems], [false, ['1 targets did not pass: b (success, but left no report)']]);
		assert.equal((await judged([left(1, 'a'), left(2, 'b', '2026-12-20T09:59:59Z')])).ok, false);
		assert.equal((await judged([left(1, 'a')], [desktop('a'), desktop('b', { reportOnly: true })])).ok, true, 'one that is only reported fails nothing');
	});
});

describe('the gate’s verdict', () => {
	const dir = mkdtempSync(join(tmpdir(), 'gate-verdict-'));
	after(() => rmSync(dir, { recursive: true, force: true }));
	afterEach(() => {
		process.exitCode = 0;
	});
	const push = { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main' };
	const judged = async (targets: Target[], jobs: Job[], env: NodeJS.ProcessEnv = {}) => {
		writeFileSync(join(dir, 'jobs.json'), JSON.stringify(jobs));
		const verdict = join(dir, 'gate.json');
		rmSync(verdict, { force: true });
		const result = await gate({ jobs: join(dir, 'jobs.json'), targets, env: { ...push, ...env }, today: '2026-12-20', verdict });
		return { ...result, written: JSON.parse(readFileSync(verdict, 'utf8')) as { ok: boolean; failing: string[]; known: string[]; problems: string[] } };
	};

	test('names every failing target when they are the gate’s only problem', async () => {
		const result = await judged([desktop('a'), desktop('b-part1', { part: { index: 1, of: 2 } }), desktop('b-part2', { part: { index: 2, of: 2 } }), desktop('c')], [job('a', 'failure'), job('b-part1', 'success'), job('b-part2', 'cancelled'), job('c', 'success')]);
		assert.equal(result.ok, false);
		assert.deepEqual(result.failing, ['a', 'b']);
		assert.deepEqual(result.written, { ok: false, failing: ['a', 'b'], known: [], problems: result.problems });
	});

	test('names none when anything else is wrong too, or nothing is', async () => {
		// A group with no job at all, beside a failing target.
		const other = await judged([desktop('a'), desktop('w', { runner: 'windows-2025' })], [job('a', 'failure')]);
		assert.equal(other.ok, false);
		assert.equal(other.problems.length, 2);
		assert.deepEqual(other.failing, []);
		assert.deepEqual(other.written.failing, []);
		const passed = await judged([desktop('a')], [job('a', 'success')]);
		assert.ok(passed.ok && !passed.failing.length && passed.written.ok);
	});

	test('a pull request’s run names the targets it passes in spite of a known red, for a release to ask about them', async () => {
		const jobs = matrix.map((t) => ({ name: jobName(groupOf(t), t.id), status: 'completed', conclusion: 'success' }));
		const known = [...new Set(KNOWN.map((k) => k.target))].sort();
		const pr = await judged([...matrix], jobs, { MYBICOCCA_KNOWN: '1' });
		assert.ok(pr.ok);
		assert.deepEqual([...pr.written.known].sort(), known);
		assert.deepEqual((await judged([...matrix], jobs)).written.known, [], 'main’s run passes nothing as known');
	});
});
