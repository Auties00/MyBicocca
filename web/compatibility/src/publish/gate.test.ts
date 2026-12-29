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
import { pageMarker, runMarker } from './approvals.ts';
import { gate, holds, judge, verdict } from './gate.ts';
import { type Job, MARKER } from './github.ts';
import { mockedGitHub } from './fixtures/mocks.ts';

const desktop = (id: string, more: Record<string, unknown> = {}) => Target.parse({ kind: 'desktop', id, runner: 'ubuntu-24.04', browser: 'chrome', pictures: false, ...more });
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

describe('the gate’s visual approval', () => {
	const dir = mkdtempSync(join(tmpdir(), 'gate-'));
	after(() => rmSync(dir, { recursive: true, force: true }));
	afterEach(() => {
		process.exitCode = 0;
	});
	const files = (visual?: unknown) => {
		writeFileSync(join(dir, 'jobs.json'), JSON.stringify([job('a', 'success')]));
		writeFileSync(join(dir, 'event.json'), JSON.stringify({ pull_request: { number: 7, head: { sha: 'head1', repo: { full_name: 'o/r' } }, base: { sha: 'b' } } }));
		rmSync(join(dir, 'visual.json'), { force: true });
		if (visual) writeFileSync(join(dir, 'visual.json'), JSON.stringify(visual));
		return { jobs: join(dir, 'jobs.json'), visual: join(dir, 'visual.json') };
	};
	const env = { GITHUB_EVENT_PATH: join(dir, 'event.json'), GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' };
	const page = (name: string) => ({ page: name, worst: 0.1, targets: 1, pictures: [] });
	const visual = { run: '9/1', compared: 2, unmatched: 0, pages: [page('home'), page('grades')] };
	const body = (ticks: Record<string, boolean>, run = '9/1') =>
		[MARKER, ...Object.entries(ticks).map(([p, t]) => `- [${t ? 'x' : ' '}] **${p}** ${pageMarker(p)}`), runMarker(run, 'head1', Object.keys(ticks).length)].join('\n');
	const bot = { login: 'github-actions[bot]', type: 'Bot' };
	const gh = (...comments: { body: string; user: { login: string; type: string } }[]) =>
		mockedGitHub({ '/repos/o/r/issues/7/comments': comments.map((c, i) => ({ id: i + 1, ...c })) }).fetcher;
	const run = (input: { jobs: string; visual: string }, fetcher: typeof fetch) => gate({ ...input, targets: [desktop('a')], env, fetcher, today: '2026-12-20' });

	test('passes only when every changed page is ticked in the bot’s comment of the same run', async () => {
		assert.equal((await run(files(visual), gh({ body: body({ home: true, grades: false }), user: bot }))).ok, false);
		assert.equal((await run(files(visual), gh({ body: body({ home: true, grades: true }), user: bot }))).ok, true);
		assert.equal((await run(files(visual), gh({ body: body({ home: true, grades: true }, '8/1'), user: bot }))).ok, false, 'another run’s comment');
	});

	test('ignores every comment but the bot’s', async () => {
		const forged = { body: body({ home: true, grades: true }), user: { login: 'someone', type: 'User' } };
		const lookalike = { body: body({ home: true, grades: true }), user: { login: 'github-actions[bot]', type: 'User' } };
		const result = await run(files(visual), gh({ body: body({ home: false, grades: false }), user: bot }, forged, lookalike));
		assert.equal(result.ok, false);
		assert.match(result.problems[0], /2 of 2 changed pages are not approved/);
	});

	test('fails without visual.json, or when the comparison failed', async () => {
		assert.equal((await run(files(), gh())).ok, false);
		const failed = await run(files({ compared: 0, unmatched: 0, pages: [], error: 'R2 answered 500' }), gh());
		assert.equal(failed.ok, false);
		assert.match(failed.problems[0], /R2 answered 500/);
	});

	test('passes, saying why, only when there is nothing to compare by design', async () => {
		assert.equal((await run(files({ compared: 0, unmatched: 0, pages: [], skipped: 'no target takes pictures' }), gh())).ok, true);
		const fork = await run(files({ compared: 0, unmatched: 0, pages: [], error: 'pictures were not compared: a fork’s pull request has no access to R2; a maintainer must run the comparison' }), gh());
		assert.equal(fork.ok, false);
		assert.equal((await run(files({ run: '9/1', compared: 4, unmatched: 0, pages: [] }), gh())).ok, true);
	});

	test('judges a small set by its own targets, and names those it left out; a full set by all, and asks it for no pictures', async () => {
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
		assert.match(said, /This run is the small set: \d+ of \d+ targets/);
		for (const t of left) assert.ok(said.includes(whole(t)), t.id);
		assert.equal((await run(own.slice(1), 'small')).ok, false, 'one of its own missing');
		assert.equal((await run(own, 'all')).ok, false);
		// A full set asks for no pictures even at an open pull request's head.
		assert.equal((await run(matrix, 'all', { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: undefined })).ok, true);
		assert.match(readFileSync(summary, 'utf8'), /appearance: compared by the small set/);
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
		const { visual: file } = files({ ...visual, pages: [] });
		const api = mockedGitHub({ '/repos/o/r/actions/runs/9/jobs': { total_count: 1, jobs: [job('a', 'success')] } });
		const result = await gate({ visual: file, targets: [desktop('a')], env: { ...env, GITHUB_RUN_ID: '9' }, fetcher: api.fetcher, today: '2026-12-20' });
		assert.equal(result.ok, true);
		assert.ok(api.asked.some((path) => path.startsWith('/repos/o/r/actions/runs/9/jobs?')));
		await assert.rejects(gate({ visual: file, targets: [desktop('a')], env, fetcher: api.fetcher }), /jobs were not given/);
	});

	test('fails when a pull request’s event cannot be read', async () => {
		const args = files({ ...visual, pages: [] });
		writeFileSync(join(dir, 'event.json'), '{ not json');
		const result = await gate({ ...args, targets: [desktop('a')], env: { ...env, GITHUB_EVENT_NAME: 'pull_request' }, fetcher: gh(), today: '2026-12-20' });
		assert.equal(result.ok, false);
		assert.match(result.problems[0], /event could not be read/);
	});

	test('judges a run dispatched for a pull request as its run, at its head only', async () => {
		const args = files(visual);
		writeFileSync(join(dir, 'event.json'), JSON.stringify({ inputs: { pr: '7' } }));
		const api = (head: string) =>
			mockedGitHub({
				'/repos/o/r/pulls/7': { number: 7, head: { sha: head, repo: { full_name: 'o/r' } }, base: { sha: 'b' } },
				'/repos/o/r/issues/7/comments': [{ id: 1, body: body({ home: true, grades: true }), user: bot }]
			}).fetcher;
		const dispatched = { ...env, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_SHA: 'head1' };
		const ok = await gate({ ...args, targets: [desktop('a')], env: dispatched, fetcher: api('head1'), today: '2026-12-20' });
		assert.equal(ok.ok, true);
		const stale = await gate({ ...args, targets: [desktop('a')], env: dispatched, fetcher: api('newer'), today: '2026-12-20' });
		assert.equal(stale.ok, false);
		assert.match(stale.problems[0], /Pull request #7 could not be used: the run tested head1, not the head of #7/);
		rmSync(join(dir, 'visual.json'));
		const missing = await gate({ ...args, targets: [desktop('a')], env: dispatched, fetcher: api('head1'), today: '2026-12-20' });
		assert.equal(missing.ok, false, 'visual.json is required, as for a pull_request run');
	});

	test('decides by itself whether visual.json is needed: only for a pull request’s run', async () => {
		const pull = { number: 7, state: 'open', head: { sha: 'head1', repo: { full_name: 'o/r' } }, base: { sha: 'b' } };
		const push = { ...env, GITHUB_EVENT_NAME: 'push', GITHUB_SHA: 'head1' };
		const api = (pulls: unknown[]) =>
			mockedGitHub({ '/repos/o/r/commits/head1/pulls': pulls, '/repos/o/r/issues/7/comments': [{ id: 1, body: body({ home: true, grades: true }), user: bot }] }).fetcher;
		const withPush = (args: { jobs: string; visual: string }) => {
			writeFileSync(join(dir, 'event.json'), JSON.stringify({ ref: 'refs/heads/feature' }));
			return args;
		};
		// A push at the head of an open pull request: that pull request's run, which needs visual.json.
		const missing = await gate({ ...withPush(files()), targets: [desktop('a')], env: push, fetcher: api([pull]), today: '2026-12-20' });
		assert.equal(missing.ok, false);
		assert.match(missing.problems[0], /visual.json is missing/);
		assert.equal((await gate({ ...withPush(files(visual)), targets: [desktop('a')], env: push, fetcher: api([pull]), today: '2026-12-20' })).ok, true);
		// A push no open pull request is at: visual.json is ignored, missing or not.
		assert.equal((await gate({ ...withPush(files()), targets: [desktop('a')], env: push, fetcher: api([{ ...pull, state: 'closed' }]), today: '2026-12-20' })).ok, true);
		const ignored = { run: '1/1', compared: 1, unmatched: 0, pages: [page('home')] };
		assert.equal((await gate({ ...withPush(files(ignored)), targets: [desktop('a')], env: push, fetcher: api([]), today: '2026-12-20' })).ok, true);
		// When GitHub cannot tell, the gate fails.
		const unknown = await gate({ ...withPush(files()), targets: [desktop('a')], env: push, fetcher: mockedGitHub({}).fetcher, today: '2026-12-20' });
		assert.equal(unknown.ok, false);
		assert.match(unknown.problems[0], /The pull request could not be told/);
	});

	test('never looks up a push to the default branch, so the API cannot turn main red', async () => {
		writeFileSync(join(dir, 'jobs.json'), JSON.stringify([job('a', 'success')]));
		writeFileSync(join(dir, 'event.json'), JSON.stringify({ ref: 'refs/heads/main', repository: { full_name: 'o/r', default_branch: 'main' } }));
		let asked = 0;
		const down = (async () => (asked++, new Response('', { status: 503 }))) as typeof fetch;
		const result = await gate({
			jobs: join(dir, 'jobs.json'),
			visual: join(dir, 'missing.json'),
			targets: [desktop('a')],
			env: { ...env, GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/heads/main', GITHUB_SHA: 'm1' },
			fetcher: down,
			today: '2026-12-20'
		});
		assert.equal(result.ok, true);
		assert.equal(asked, 0);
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
