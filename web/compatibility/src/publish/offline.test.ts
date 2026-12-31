// The whole path of a pull request's report, without the network: a made-up R2 and a made-up GitHub
// that keeps its comments. A run starts and its page shows it; a person deletes the bot's link; runs
// end in the wrong order; a preview job failed and wrote no links; a fork's pull request publishes
// nothing.
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { mockedS3 } from './fixtures/mocks.ts';
import { BOT, LINK_TEXT, MARKER } from './github.ts';
import { Matrix, readJson } from './load.ts';
import { publish } from './run.ts';
import { startReport } from './start.ts';
import { keys } from './store.ts';

const fixtures = fileURLToPath(new URL('./fixtures/run', import.meta.url));
const targets = readJson(join(fixtures, 'matrix.json'), Matrix, 'matrix');
const TODAY = '2026-12-20';
const HEAD = 'head1234567';
const PAGE = 'https://r2.example/web-compatibility/pr/7/index.html';
const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const folder = () => {
	const dir = mkdtempSync(join(tmpdir(), 'offline-'));
	dirs.push(dir);
	cpSync(fixtures, dir, { recursive: true });
	return dir;
};
/** GitHub for pull request 7: its comments are kept, written and deleted; every call is recorded. */
function github(options: { headRepo?: string } = {}) {
	const comments: { id: number; body: string; user: { login: string; type: string } }[] = [{ id: 1, body: `${MARKER}\n## old report\n- [ ] home`, user: { login: BOT, type: 'Bot' } }];
	let next = 100;
	const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
	const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
		const url = new URL(String(input));
		const path = url.pathname;
		const method = init?.method ?? 'GET';
		const body = init?.body ? JSON.parse(String(init.body)) : undefined;
		if (path === '/repos/o/r/issues/7/comments' && method === 'POST') {
			comments.push({ id: next, body: body.body, user: { login: BOT, type: 'Bot' } });
			return json({ id: next++ }, 201);
		}
		if (path === '/repos/o/r/issues/7/comments') return json(Number(url.searchParams.get('page') ?? 1) > 1 ? [] : comments);
		const comment = /^\/repos\/o\/r\/issues\/comments\/(\d+)$/.exec(path);
		if (comment) {
			const at = comments.findIndex((c) => c.id === Number(comment[1]));
			if (at < 0) return json({}, 404);
			if (method === 'DELETE') {
				comments.splice(at, 1);
				return new Response(null, { status: 204 });
			}
			comments[at].body = body.body;
			return json({ id: comments[at].id });
		}
		if (path === '/repos/o/r/pulls/7') return json({ number: 7, state: 'open', head: { sha: HEAD, repo: { full_name: options.headRepo ?? 'o/r' } }, base: { sha: 'base1234' } });
		if (/^\/repos\/o\/r\/actions\/runs\/\d+$/.test(path)) return json({ status: 'in_progress', conclusion: null });
		return json({ message: 'Not Found' }, 404);
	}) as typeof fetch;
	const bots = () => comments.filter((c) => c.user.login === BOT);
	return { fetcher, comments, bots };
}

const event = (dir: string, headRepo = 'o/r') => {
	const file = join(dir, 'event.json');
	writeFileSync(file, JSON.stringify({ repository: { full_name: 'o/r' }, pull_request: { number: 7, head: { sha: HEAD, repo: { full_name: headRepo } }, base: { sha: 'base1234' } } }));
	return file;
};
const runEnv = (dir: string, run: number, headRepo?: string) => ({ GITHUB_RUN_ID: String(run), GITHUB_RUN_ATTEMPT: '1', GITHUB_REPOSITORY: 'o/r', GITHUB_EVENT_NAME: 'pull_request', GITHUB_SHA: 'merge0000', GITHUB_EVENT_PATH: event(dir, headRepo), GH_TOKEN: 't' });
const json = (s3: ReturnType<typeof mockedS3>, key: string) => JSON.parse(s3.objects.get(key)!.body.toString());

describe('a pull request’s report, start to end, without the network', () => {
	const s3 = mockedS3();
	const gh = github();
	const store = s3.store;

	test('a run’s start shows it on the page and replaces the old report with one link', async () => {
		const dir = folder();
		const started = await startReport({ env: runEnv(dir, 20), fetcher: gh.fetcher, store, targets, now: 1 });
		assert.equal(started.written, true, started.why);
		assert.equal(started.page, PAGE);
		const latest = json(s3, `${keys.pr(7)}/latest.json`);
		assert.deepEqual([latest.run, latest.state], ['20', 'running']);
		const report = json(s3, `${keys.run('20', '1')}/report.json`);
		assert.equal(report.state, 'running');
		assert.ok(report.devices.every((d: { state: string }) => d.state === 'running'));
		assert.deepEqual(gh.bots().map((c) => c.body), [`${MARKER}\n[${LINK_TEXT}](${PAGE})`], 'the old report’s comment is replaced by the link');
	});

	test('a link a person deleted comes back once, at the next run', async () => {
		gh.comments.splice(0, gh.comments.length);
		const dir = folder();
		await startReport({ env: runEnv(dir, 21), fetcher: gh.fetcher, store, targets, now: 2 });
		assert.equal(gh.bots().length, 1);
		assert.equal(json(s3, `${keys.pr(7)}/latest.json`).run, '21');
	});

	test('runs that end in the wrong order: the newer one keeps the page', async () => {
		const newer = await publish({ root: folder(), env: runEnv(folder(), 21), store, fetcher: gh.fetcher, post: true, targets, today: TODAY, durationsFile: join(folder(), 'none.json') });
		assert.deepEqual(newer.errors, []);
		assert.equal(newer.posted, true);
		const older = await publish({ root: folder(), env: runEnv(folder(), 20), store, fetcher: gh.fetcher, post: true, targets, today: TODAY, durationsFile: join(folder(), 'none.json') });
		assert.deepEqual(older.errors, []);
		const latest = json(s3, `${keys.pr(7)}/latest.json`);
		assert.deepEqual([latest.run, latest.state], ['21', 'done']);
		assert.deepEqual(json(s3, `${keys.pr(7)}/runs.json`).runs.map((r: { run: string; state: string }) => [r.run, r.state]), [['21', 'done'], ['20', 'done']]);
		assert.equal(gh.bots().length, 1, 'still one comment');
		assert.equal(json(s3, `${keys.run('20', '1')}/report.json`).state, 'done', 'the older run’s own page is whole');
	});

	test('a preview job that failed leaves the page without its buttons, and nothing else', () => {
		assert.ok(![...s3.objects.keys()].some((k) => k.startsWith(`${keys.pr(7)}/links/`)), 'publish writes no links of its own');
		for (const file of ['index.html', 'page.css', 'page.js']) assert.ok(s3.objects.has(`${keys.pr(7)}/${file}`), file);
		assert.equal(json(s3, `${keys.run('21', '1')}/report.json`).state, 'done');
	});

	test('a device an earlier run passed with the same files is shown at the start as it ended there, with its checks', async () => {
		const folderOf21 = `${keys.run('21', '1')}/report.json`;
		const page = json(s3, folderOf21);
		const before = Object.assign(page.devices.find((d: { counts: { passed: number } }) => d.counts.passed > 0), { state: 'passed' });
		s3.put(folderOf21, JSON.stringify(page));
		const earlier = [{ run: '21', attempt: '1', sha: HEAD, targets: { [before.id]: 'success' } }];
		const started = await startReport({ env: { ...runEnv(folder(), 22), MYBICOCCA_EARLIER: JSON.stringify(earlier) }, fetcher: gh.fetcher, store, targets, now: 3 });
		assert.equal(started.written, true, started.why);
		const report = json(s3, `${keys.run('22', '1')}/report.json`);
		const row = report.devices.find((d: { id: string }) => d.id === before.id);
		assert.deepEqual([row.state, row.counts, row.reused, row.unread], ['passed', before.counts, { run: '21', attempt: '1', sha: HEAD }, undefined]);
		assert.deepEqual([report.totals.devices.passed, report.totals.devices.running], [1, report.devices.length - 1]);
		assert.equal(report.totals.checks.passed, before.counts.passed);
	});

	test('a fork’s pull request writes nothing: no page, no comment', async () => {
		const fork = github();
		const s = mockedS3();
		const dir = folder();
		const started = await startReport({ env: runEnv(dir, 30, 'someone/r'), fetcher: fork.fetcher, store: s.store, targets });
		assert.equal(started.written, false);
		const result = await publish({ root: dir, env: runEnv(dir, 30, 'someone/r'), fetcher: fork.fetcher, post: true, targets, today: TODAY, durationsFile: join(dir, 'none.json') });
		assert.equal(result.posted, false);
		assert.equal(result.page, undefined);
		assert.equal(s.objects.size, 0);
		assert.deepEqual(fork.comments.map((c) => c.id), [1], 'the comments are as they were');
		assert.ok(readFileSync(join(dir, 'report.json'), 'utf8').includes('"version":1'), 'the page is in the reports folder, for the summary');
	});
});
