import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, describe, test } from 'node:test';
import { groupOf, jobName } from '../config/groups.ts';
import { targets as matrix } from '../config/matrix.ts';
import { whole } from '../config/parts.ts';
import { Target } from '../config/schema.ts';
import { JOINED, select } from '../config/selection.ts';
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

	test('judges a small set by its own targets, and names those it left out; a full set by all', async () => {
		const day = '2027-01-01';
		const { targets: own, left } = select(matrix, 'small', day);
		const jobs = join(dir, 'one-set.json');
		const summary = join(dir, 'one-set.md');
		const run = async (ran: readonly Target[], selection: string, env: NodeJS.ProcessEnv = {}) => {
			writeFileSync(jobs, JSON.stringify(ran.map((t) => ({ name: jobName(groupOf(t), t.id), status: 'completed', conclusion: 'success' }))));
			writeFileSync(summary, '');
			process.env.GITHUB_STEP_SUMMARY = summary;
			try {
				return await gate({ jobs, targets: matrix, env: { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_STEP_SUMMARY: summary, MYBICOCCA_SELECTION: selection, MYBICOCCA_SMALL_DAY: day, ...env }, today: '2026-12-20' });
			} finally {
				delete process.env.GITHUB_STEP_SUMMARY;
			}
		};
		assert.equal((await run(own, 'small')).ok, true);
		const said = readFileSync(summary, 'utf8');
		// One sentence, and the link to the checks page that lists them: no paragraph of ids.
		assert.match(said, /This run is the small set: \d+ of \d+ targets[^\n]*\.\n/);
		assert.ok(!left.slice(0, 3).every((t) => said.includes(whole(t))), 'the left-out targets are not listed');
		await run(own, 'small', { PULL_REQUEST_URL: 'https://github.com/o/r/pull/7' });
		assert.match(readFileSync(summary, 'utf8'), /: the checks page lists them, linked from \[the pull request\]\(https:\/\/github\.com\/o\/r\/pull\/7\)\./);
		await run(own, 'small', { PULL_REQUEST_URL: 'javascript:alert(1)' });
		assert.doesNotMatch(readFileSync(summary, 'utf8'), /\]\(javascript/, 'only a pull request on GitHub');
		assert.equal((await run(own.slice(1), 'small')).ok, false, 'one of its own missing');
		assert.equal((await run(own, 'all')).ok, false);
		assert.equal((await run(matrix, 'all')).ok, true);
	});

	test('a target run in parts passes only with each of its jobs, and is one target in the words', async () => {
		const parts = [1, 2].map((index) => desktop(`a-part${index}`, { part: { index, of: 2 } }));
		const both = [job('a-part1', 'success'), job('a-part2', 'success')];
		assert.equal(judge(parts, both, '2026-12-20').passed, true);
		// The file the test above wrote to: core.summary keeps the first of the process.
		const summary = join(dir, 'one-set.md');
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
		const api = mockedGitHub({ '/repos/o/r/actions/runs/9/jobs': { total_count: 1, jobs: [job('a', 'success')] } });
		const env = { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };
		const result = await gate({ targets: [desktop('a')], env: { ...env, GITHUB_RUN_ID: '9' }, fetcher: api.fetcher, today: '2026-12-20' });
		assert.equal(result.ok, true);
		assert.ok(api.asked.some((path) => path.startsWith('/repos/o/r/actions/runs/9/jobs?')));
		await assert.rejects(gate({ targets: [desktop('a')], env, fetcher: api.fetcher }), /jobs were not given/);
	});

	// Each way a target's job can end without passing turns the gate red, in the small set and the full one.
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
	for (const selection of ['small', 'all'])
		for (const [how, ending] of endings)
			test(`a target whose job ${how === 'missing' ? 'is missing' : `was ${how}`} turns the ${selection === 'all' ? 'full set’s' : 'small set’s'} gate red`, async () => {
				const day = '2027-01-01';
				const own = select(matrix, selection === 'all' ? 'all' : 'small', day).targets;
				const target = own.find((t) => t.kind === 'desktop')!;
				const jobs = own.flatMap((t) => (t === target ? [ending(jobName(groupOf(t), t.id).slice(groupOf(t).length + 3))].filter((j): j is Job => !!j).map((j) => ({ ...j, name: jobName(groupOf(t), t.id) })) : [{ name: jobName(groupOf(t), t.id), status: 'completed', conclusion: 'success', runner_name: 'GitHub Actions 1' }]));
				const file = join(dir, `endings-${selection}-${how.replace(/\W+/g, '-')}.json`);
				writeFileSync(file, JSON.stringify(jobs));
				const result = await gate({ jobs: file, targets: matrix, env: { MYBICOCCA_SELECTION: selection, MYBICOCCA_SMALL_DAY: day }, today: '2026-12-20' });
				assert.equal(result.ok, false, how);
				assert.equal(process.exitCode, 1, 'the job fails too');
				assert.match(result.problems.join('\n'), new RegExp(`targets did not pass: .*${target.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`), how);
			});
});

describe('the gate’s verdict and the small set’s day', () => {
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
		return { ...result, written: JSON.parse(readFileSync(verdict, 'utf8')) as { ok: boolean; selection: string; failing: string[]; problems: string[] } };
	};

	test('names every failing target when they are the gate’s only problem', async () => {
		const result = await judged([desktop('a'), desktop('b-part1', { part: { index: 1, of: 2 } }), desktop('b-part2', { part: { index: 2, of: 2 } }), desktop('c')], [job('a', 'failure'), job('b-part1', 'success'), job('b-part2', 'cancelled'), job('c', 'success')]);
		assert.equal(result.ok, false);
		assert.deepEqual(result.failing, ['a', 'b']);
		assert.deepEqual(result.written, { ok: false, selection: 'all', failing: ['a', 'b'], problems: result.problems });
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

	test('judges the small set of the matrix’s day: a joined device that failed is judged after its last day', async () => {
		const joined = JOINED.reduce((a, b) => (a.until <= b.until ? a : b));
		const nextDay = new Date(Date.parse(joined.until) + 86_400_000).toISOString().slice(0, 10);
		const ran = select(matrix, 'small', joined.until).targets;
		const jobs = ran.map((t) => ({ name: jobName(groupOf(t), t.id), status: 'completed', conclusion: t.id.startsWith(joined.id) ? 'failure' : 'success' }));
		const result = await judged([...matrix], jobs, { MYBICOCCA_SELECTION: 'small', MYBICOCCA_SMALL_DAY: joined.until });
		assert.equal(result.ok, false);
		assert.deepEqual(result.failing, [joined.id]);
		// The day after, the same run is judged without it: the day decides, not the gate's.
		const later = await judged([...matrix], jobs, { MYBICOCCA_SELECTION: 'small', MYBICOCCA_SMALL_DAY: nextDay });
		assert.ok(later.ok, later.problems.join('; '));
	});
});
