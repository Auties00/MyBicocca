import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { Durations } from '../config/schema.ts';
import { NOT_CHOSEN } from '../config/selection.ts';
import type { Appearance } from './appearance.ts';
import { pageMarker, readApprovals, runMarker } from './approvals.ts';
import { COMMENT_LIMIT, type Links, noLinks, renderComment } from './comment.ts';
import { MARKER } from './github.ts';
import { renderHtml } from './html.ts';
import { type JobResult, Jobs, Matrix, collect, readJson } from './load.ts';
import { publish, referenced, runContext } from './run.ts';
import { r2Env, keys as r2keys } from './store.ts';
import { mockedGitHub, mockedS3 } from './fixtures/mocks.ts';

const fixtures = fileURLToPath(new URL('./fixtures/run', import.meta.url));
const targets = readJson(join(fixtures, 'matrix.json'), Matrix, 'matrix');
const load = (root = fixtures) => collect(root, { jobs: readJson(join(root, 'jobs.json'), Jobs, 'jobs'), matrix: targets });
const TODAY = '2026-12-20';
const byId = (jobs: JobResult[], id: string) => jobs.find((j) => j.id === id)!;
const links: Links = {
	file: (path) => `https://r2.example/run/${path}`,
	summary: (job) => (job.job?.id ? `https://github.com/o/r/actions/runs/9#summary-${job.job.id}` : undefined),
	baseline: (key) => `https://r2.example/base/${key}`,
	run: 'https://github.com/o/r/actions/runs/9',
	report: 'https://r2.example/run/index.html'
};
const copy = (prefix: string) => {
	const root = mkdtempSync(join(tmpdir(), prefix));
	cpSync(fixtures, root, { recursive: true });
	return root;
};
const blank = (width = 20, height = 20) => {
	const p = new PNG({ width, height });
	p.data.fill(255);
	return PNG.sync.write(p);
};
const changedPage = (page: string, pictures = 1): Appearance['pages'][number] => ({
	page,
	worst: 0.04,
	targets: pictures,
	pictures: Array.from({ length: pictures }, (_, i) => ({ key: `t${i}/run/${page}-1280x800.png`, hash: 'h', path: `p/${page}-${i}.png`, share: 0.04, otherSize: false }))
});

describe('reading a run', () => {
	test('gives every job a status, with or without a report', () => {
		const jobs = load();
		assert.deepEqual(
			jobs.map((j) => [j.id, j.status, j.configurations.length]),
			[
				['ubuntu-24.04-chrome', 'failed', 1],
				['ubuntu-24.04-chrome-beta', 'broken', 0],
				['windows-2025-msedge', 'broken', 0],
				['macos-15-safari', 'cancelled', 0],
				['ios-18.5-iphone-16', 'broken', 1],
				['android-35-chrome-phone', 'failed', 2],
				['android-30-opera-tablet', 'not run', 0]
			]
		);
		assert.equal(byId(jobs, 'ios-18.5-iphone-16').why, 'stopped early');
		assert.equal(byId(jobs, 'windows-2025-msedge').why, 'stopped before any check (failure)');
	});

	test('counts a test cancelled in an older report as failed, never passed', () => {
		const root = copy('other-');
		try {
			const file = join(root, 'report-ios-18.5-iphone-16/run/ctrf.json');
			const report = JSON.parse(readFileSync(file, 'utf8'));
			report.results.tests[0].status = 'other';
			report.results.environment.extra.ended = report.results.environment.extra.started + 1000;
			writeFileSync(file, JSON.stringify(report));
			assert.equal(byId(load(root), 'ios-18.5-iphone-16').status, 'failed');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('keeps a configuration whose report cannot be read, as broken', () => {
		const root = copy('reports-');
		try {
			writeFileSync(join(root, 'report-ios-18.5-iphone-16/run/ctrf.json'), '{ "half": ');
			const ios = byId(load(root), 'ios-18.5-iphone-16');
			assert.equal(ios.status, 'broken');
			assert.match(ios.why!, /cannot be read/);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('the comment', () => {
	const jobs = load();
	const comment = renderComment({ jobs, sha: '0123456789abcdef', links, today: TODAY });

	test('stays small and starts with the verdict', () => {
		assert.ok(Buffer.byteLength(comment) <= COMMENT_LIMIT, `${Buffer.byteLength(comment)} bytes`);
		assert.ok(comment.startsWith(MARKER + '\n## ❌ 2 problems on 5 of 5 finished targets\n'));
		assert.match(comment, /Commit `0123456` · 10 checks on 4 configurations · \[job summaries\]\(https:\/\/github.com\/o\/r\/actions\/runs\/9\) · \[full report\]\(https:\/\/r2.example\/run\/index.html\) · 2 targets did not finish/);
	});

	test('groups the same failure across devices, with films at the moment it failed', () => {
		assert.match(comment, /\*\*the exam dialog fits\*\* · 2 configurations · product/);
		assert.match(comment, /\[film at 2:05\]\(https:\/\/r2.example\/run\/report-ubuntu-24.04-chrome\/run\/film.mp4#t=123\)/);
		assert.match(comment, /\[film\]\(https:\/\/r2.example\/run\/report-android-35-chrome-phone\/0\/films\/002-dialog.mp4\)/);
		assert.match(comment, /\[screen\]\(https:\/\/r2.example\/run\/report-ubuntu-24.04-chrome\/run\/evidence\/003-dialog.png\)/);
		assert.match(comment, /\[job\]\(https:\/\/github.com\/o\/r\/actions\/runs\/9#summary-101\)/);
		assert.ok(comment.indexOf('the exam dialog fits') < comment.indexOf('the map draws'), 'the product’s problems first');
	});

	test('shows failures without the measurements phones attach', () => {
		const phone = load().filter((j) => j.id === 'android-35-chrome-phone');
		phone[0].configurations[0].scenarios[1].test.message = 'Covered: {"url":"/x","rect":{"x":3},"violation":"button under the bar"}';
		assert.match(renderComment({ jobs: phone, sha: 'abc', links, today: TODAY }), /> Covered: button under the bar\n/);
	});

	test('has a table per platform, including jobs that left no report', () => {
		for (const platform of ['Linux', 'Windows', 'macOS', 'iPhone', 'Android phones', 'Android tablets']) assert.match(comment, new RegExp(`<b>${platform}</b>`), platform);
		assert.match(comment, /\| \[Windows Server 2025\]\(.*#summary-105\) \| Edge \| 💥 stopped before any check \(failure\) · quarantined until 2027-01-31 \| \| \|/);
		assert.match(comment, /⏹️ cancelled before any check/);
		assert.match(comment, /⏳ did not run/);
		assert.match(comment, /Pixel 5 · Android 15 \(API 35\) · 1080x2400, 420 dpi, gestures, text 100%, light\]\(.*\) \| Chrome 143 \| ❌ 2 failed, 1 passed · restarted ×1/);
		assert.match(comment, /Popups answered although setup should have prevented them: Translate this page\? \(1\)/);
	});

	test('falls back to a row per job with its films, then to one table, as the limit shrinks', () => {
		const compact = renderComment({ jobs, sha: 'abc', links, today: TODAY, limit: 3400 });
		assert.ok(Buffer.byteLength(compact) <= 3400);
		assert.match(compact, /\| Job \| Browser \| Configurations \| Result \| Films \|/);
		assert.match(compact, /\| \[ubuntu-24.04-chrome\]\(.*\) \| Chrome 143 \| 1 of 1 \| ❌ 1 failed, 2 passed \| \[1\]\(https:\/\/r2.example\/run\/report-ubuntu-24.04-chrome\/run\/film.mp4\) \|/);
		const tiny = renderComment({ jobs, sha: 'abc', links, today: TODAY, limit: 1500 });
		assert.ok(Buffer.byteLength(tiny) <= 1500);
		assert.match(tiny, /\| Platform \| Passed \| Not passing \| Did not finish \|/);
	});

	test('when cut, closes every <details> and keeps every page to approve', () => {
		const pages = Array.from({ length: 12 }, (_, i) => changedPage(`page-${i}`));
		const cut = renderComment({ jobs, sha: 'abc', links, today: TODAY, limit: 400, appearance: { run: '9/1', base: 'm', compared: 12, unmatched: 0, pages } });
		assert.match(cut, /cut to fit/);
		assert.equal((cut.match(/<details[\s>]/g) ?? []).length, (cut.match(/<\/details>/g) ?? []).length);
		for (const p of pages) assert.ok(cut.includes(pageMarker(p.page)), p.page);
	});

	test('lists each changed page once, with its counts, worst difference and a link to its pictures', () => {
		const text = renderComment({
			jobs,
			sha: 'head123',
			links,
			today: TODAY,
			appearance: { run: '9/2', head: 'head1234567', base: 'fedcba987', compared: 6, unmatched: 0, pages: [changedPage('home', 3), changedPage('grades')] },
			approved: new Set(['home'])
		});
		assert.match(text, /### Appearance\n\n2 pages look different from main \(`fedcba9`\) or are new, in 4 pictures\. Tick a page to approve its new look, then re-run the gate job: it passes once every page is ticked \(1 of 2 so far\)/);
		assert.ok(text.includes(`- [x] **home** · 3 pictures on 3 targets · up to 4% · [see them](https://r2.example/run/index.html#v-home) ${pageMarker('home')}`));
		assert.ok(text.includes(`- [ ] **grades** · 1 picture on 1 target`));
		assert.ok(text.includes(runMarker('9/2', 'head1234567', 2)));
	});

	test('stays under GitHub’s limit even when every page changed', () => {
		// Every route of the app changed, each in hundreds of pictures: one line per page, details dropped.
		const pages = Array.from({ length: 400 }, (_, i) => changedPage(`services/a-long-route-name-for-page-${i}`, 300));
		const text = renderComment({ jobs, sha: 'abc', links, today: TODAY, appearance: { run: '9/1', compared: 120000, unmatched: 0, pages } });
		assert.ok(text.length < 65_536, `${text.length} characters`);
		for (const p of pages) assert.ok(text.includes(pageMarker(p.page)));
		assert.doesNotMatch(text, /see them/, 'the per-page details are dropped');
		const few = renderComment({ jobs, sha: 'abc', links, today: TODAY, appearance: { run: '9/1', compared: 24000, unmatched: 0, pages: pages.slice(0, 80) } });
		assert.match(few, /300 pictures on 300 targets · up to 4% · \[see them\]/, 'with fewer pages, each keeps its line');
	});

	test('fits GitHub’s limit with 900 changed pages: the first listed, one checkbox for the rest', () => {
		const pages = Array.from({ length: 900 }, (_, i) => changedPage(`services/a-rather-long-route-name-for-the-page-number-${i}`, 40));
		const text = renderComment({ jobs, sha: 'abc', links, today: TODAY, appearance: { run: '9/1', compared: 36000, unmatched: 0, pages } });
		assert.ok(text.length < 65_536, `${text.length} characters`);
		assert.ok(text.startsWith(MARKER));
		assert.ok(text.includes(runMarker('9/1', 'abc', 900)));
		const read = readApprovals(text);
		assert.ok(read.rest, 'one checkbox stands for the pages not listed');
		assert.equal(read.listed.length + read.rest.count, 900);
		assert.match(text, new RegExp(`Approve the ${read.rest.count} further pages listed`));
	});

	test('never lets notes push the marker or the pages to approve out', () => {
		const pages = Array.from({ length: 30 }, (_, i) => changedPage(`page-${i}`));
		const notes = Array.from({ length: 200 }, (_, i) => `note ${i}: ${'x'.repeat(400)}`);
		const text = renderComment({ jobs, sha: 'abc', links, today: TODAY, notes, appearance: { run: '9/1', compared: 30, unmatched: 0, pages } });
		assert.ok(text.length < 65_536);
		assert.ok(text.startsWith(MARKER));
		for (const p of pages) assert.ok(text.includes(pageMarker(p.page)));
		assert.ok(text.includes(runMarker('9/1', 'abc', 30)));
		assert.match(text, /193 more notes in the job summary/);
	});

	test('says the comparison failed, and that the gate fails', () => {
		const text = renderComment({ jobs, sha: 'abc', links, today: TODAY, appearance: { compared: 0, unmatched: 0, pages: [], error: 'R2 answered 500' } });
		assert.match(text, /\*\*Appearance:\*\* the gate fails: R2 answered 500/);
	});

	test('says all is well when it is, and leaves out links it does not have', () => {
		const passing = load().filter((j) => j.id === 'android-35-chrome-phone');
		for (const c of passing[0].configurations) for (const s of c.scenarios) s.test.status = 'passed';
		passing[0].status = 'passed';
		const text = renderComment({ jobs: passing, sha: 'abc', links: noLinks, today: TODAY });
		assert.match(text, /^.*\n## ✅ All 1 target pass\n/);
		assert.doesNotMatch(text, /\]\(/);
	});

	test('names the known reds by target: those that failed and did not count, and those that passed', () => {
		const marked = load();
		const passes = (j: JobResult) => j.configurations.flatMap((c) => c.scenarios).filter((s) => s.test.status === 'passed');
		const job = marked.find((j) => passes(j).length >= 2);
		assert.ok(job, 'the fixture has passed scenarios to mark');
		const [failed, passed] = passes(job);
		const words = () => renderComment({ jobs: marked, sha: 'abc', links: noLinks, today: TODAY });
		assert.doesNotMatch(words(), /known red/);
		Object.assign(failed.test, { status: 'pending', message: 'Known red until 2027-01-12: a reason (failed: the marks)' });
		passed.extra.notes.push('Known red passed: it passed: remove the entry');
		const lines = words().split('\n');
		assert.ok(lines.includes(`- ${job.id}: 1 known red failed and did not count (config/known.ts): ${failed.test.name}`), lines.join('\n'));
		assert.ok(lines.includes(`- ${job.id}: 1 known red passed, remove from config/known.ts: ${passed.test.name}`), lines.join('\n'));
	});
});

describe('the HTML report', () => {
	test('lists every job and links only the files it has, relative to the reports folder', () => {
		const html = renderHtml({ jobs: load(), sha: '0123456789', today: TODAY, generated: new Date(0), has: (p) => !p.includes('003-map') });
		assert.match(html, /^<!DOCTYPE html>/);
		for (const id of ['ubuntu-24-04-chrome', 'macos-15-safari', 'android-30-opera-tablet']) assert.match(html, new RegExp(`id="j-${id}"`));
		assert.match(html, /<h2 id="p-Android-phones">Android phones<\/h2>/);
		assert.match(html, /href="report-ubuntu-24.04-chrome\/run\/film.mp4#t=123">film at 2:05</);
		assert.match(html, /src="report-ubuntu-24.04-chrome\/run\/evidence\/003-dialog.png"/);
		assert.doesNotMatch(html, /003-map\.mp4/);
		assert.doesNotMatch(html, /<script/);
	});

	test('counts and names the small set’s scenarios not chosen, and gives none of them a row of its own', () => {
		const jobs = load();
		const c = jobs.flatMap((j) => j.configurations).find((c) => c.scenarios.filter((s) => s.test.status === 'passed').length >= 2)!;
		const unchosen = c.scenarios.filter((s) => s.test.status === 'passed').slice(0, 2);
		assert.equal(unchosen.length, 2, 'the fixture has passed scenarios to mark');
		for (const s of unchosen) Object.assign(s.test, { status: 'pending', message: NOT_CHOSEN, duration: 0 });
		const html = renderHtml({ jobs, sha: '0123456789', today: TODAY, generated: new Date(0), has: () => true });
		assert.match(html, /, 2 not chosen · /);
		assert.ok(html.includes(`<details><summary>2 not chosen</summary><p class="muted">${NOT_CHOSEN.slice(0, 40)}`));
		const rows = [...html.matchAll(/<tr><td class="([^"]+)">[\s\S]*?<\/tr>/g)];
		for (const s of unchosen) assert.ok(!rows.some((r) => r[0].includes(s.test.name)), `${s.test.name}: a row of the problems`);
		assert.ok(!rows.some((r) => r[1] === 'pending'));
	});
});

describe('publishing a pull request (mocked S3 and GitHub)', () => {
	let root: string;
	const event = (dir: string, more: Record<string, unknown> = {}) => {
		const file = join(dir, 'event.json');
		writeFileSync(file, JSON.stringify({ repository: { full_name: 'o/r' }, pull_request: { number: 7, head: { sha: 'head1234567', repo: { full_name: 'o/r' } }, base: { sha: 'base1234' } }, ...more }));
		return file;
	};
	const env = (dir: string) => ({ GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '2', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'merge0000', GITHUB_EVENT_PATH: event(dir), GH_TOKEN: 't' });
	const github = (head = 'head1234567', run: { status: string; conclusion: string | null } = { status: 'in_progress', conclusion: null }, comment?: string) =>
		mockedGitHub({
			'/repos/o/r/pulls/7': { head: { sha: head } },
			'/repos/o/r/actions/runs/9': run,
			'/repos/o/r/actions/runs/8': run,
			'/repos/o/r/issues/7/comments': comment ? [{ id: 1, body: comment, user: { login: 'github-actions[bot]', type: 'Bot' } }] : []
		});
	/** Main's baselines: the home page drawn differently, the grades page the same. */
	const withBaselines = () => {
		const s3 = mockedS3();
		s3.put('web-compatibility/baselines/latest.json', JSON.stringify({ sha: 'main1' }));
		s3.put('web-compatibility/baselines/main1/manifest.json', JSON.stringify({ sha: 'main1', pictures: { 'ubuntu-24.04-chrome/run/home-1280x800.png': 'main1', 'ubuntu-24.04-chrome/run/grades-1280x800.png': 'main1' } }));
		s3.put('web-compatibility/baselines/main1/ubuntu-24.04-chrome/run/home-1280x800.png', blank());
		s3.put('web-compatibility/baselines/main1/ubuntu-24.04-chrome/run/grades-1280x800.png', blank());
		return s3;
	};
	beforeEach(() => {
		root = copy('publish-');
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	test('uploads what the reports refer to, once each, under the run’s keys, then the report', async () => {
		const s3 = withBaselines();
		const gh = github();
		const result = await publish({ root, env: env(root), store: s3.store, fetcher: gh.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const puts = s3.sent.filter((s) => s.command === 'PutObjectCommand');
		const run = 'web-compatibility/runs/9/2/';
		const keys = puts.map((p) => p.input.Key as string);
		assert.equal(keys.at(-1), `${run}index.html`, 'the report goes last, once its files are there');
		assert.deepEqual(
			keys.slice(0, -1).sort(),
			[
				'report-android-35-chrome-phone/0/ctrf.json',
				'report-android-35-chrome-phone/0/films/002-dialog.mp4',
				'report-android-35-chrome-phone/1/ctrf.json',
				'report-ios-18.5-iphone-16/run/ctrf.json',
				'report-ubuntu-24.04-chrome/run/ctrf.json',
				'report-ubuntu-24.04-chrome/run/evidence/003-dialog.json',
				'report-ubuntu-24.04-chrome/run/evidence/003-dialog.png',
				'report-ubuntu-24.04-chrome/run/film.mp4',
				'report-ubuntu-24.04-chrome/run/pictures/home-1280x800.png',
				'visual.json',
				'visual/ubuntu-24.04-chrome/run/home-1280x800.diff.png'
			].map((p) => run + p)
		);
		assert.ok(puts.every((p) => p.input.IfNoneMatch === '*'), 'run files are written once');
		const film = puts.find((p) => String(p.input.Key).endsWith('/film.mp4'))!.input;
		assert.equal(film.ContentType, 'video/mp4');
		assert.equal(film.CacheControl, 'public, max-age=31536000, immutable');
		assert.equal(result.posted, true);
		const comment = readFileSync(join(root, 'comment.md'), 'utf8');
		assert.match(comment, /Commit `head123`/, 'the PR’s head, not the merge commit');
		assert.match(comment, /\[full report\]\(https:\/\/r2.example\/web-compatibility\/runs\/9\/2\/index.html\)/);
		assert.match(comment, /\(https:\/\/r2.example\/web-compatibility\/runs\/9\/2\/report-ubuntu-24.04-chrome\/run\/film.mp4#t=123\)/);
		assert.doesNotMatch(comment, /003-map/, 'an empty film is not linked');
		assert.doesNotMatch(readFileSync(join(root, 'index.html'), 'utf8'), /003-map/);
		const visual = JSON.parse(readFileSync(join(root, 'visual.json'), 'utf8'));
		assert.deepEqual(visual.pages.map((p: { page: string }) => p.page), ['home']);
		assert.equal(visual.head, 'head1234567');
		assert.equal(visual.run, '9/2');
		assert.ok(comment.includes(`- [ ] **home** · 1 picture on 1 target`));
		assert.ok(comment.includes(runMarker('9/2', 'head1234567', 1)));
		assert.ok(Durations.safeParse(JSON.parse(readFileSync(join(root, 'durations.json'), 'utf8'))).success);
	});

	test('reading the artifacts itself, uploads and links the same files as with all of them unpacked', async () => {
		const whole = withBaselines();
		await publish({ root, env: env(root), store: whole.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const comment = readFileSync(join(root, 'comment.md'), 'utf8');
		const own = mkdtempSync(join(tmpdir(), 'publish-own-'));
		try {
			cpSync(join(fixtures, 'jobs.json'), join(own, 'jobs.json'));
			const names = readdirSync(fixtures).filter((n) => n.startsWith('report-'));
			const answers = github().fetcher;
			const fetcher = (async (input: string | URL | Request) => {
				const path = new URL(String(input)).pathname;
				const id = /artifacts\/(\d+)\/zip$/.exec(path)?.[1];
				if (id) return new Response(names[Number(id)]);
				if (path.endsWith('/artifacts')) return Response.json({ artifacts: names.map((name, i) => ({ id: i, name })) });
				return answers(input);
			}) as typeof fetch;
			const s3 = withBaselines();
			await publish({
				root: own, env: env(own), store: s3.store, fetcher, targets, today: TODAY, durationsFile: join(own, 'none.json'),
				download: { unpack: async (archive, into) => cpSync(join(fixtures, readFileSync(archive, 'utf8')), into, { recursive: true }) }
			});
			const keys = (s: typeof s3) => s.sent.filter((c) => c.command === 'PutObjectCommand').map((c) => c.input.Key as string);
			assert.deepEqual(keys(s3).sort(), keys(whole).sort());
			assert.equal(keys(s3).at(-1), 'web-compatibility/runs/9/2/index.html');
			assert.equal(readFileSync(join(own, 'comment.md'), 'utf8'), comment);
			assert.ok(!existsSync(join(own, 'report-ubuntu-24.04-chrome/run/film.mp4')), 'films do not stay on disk');
		} finally {
			rmSync(own, { recursive: true, force: true });
		}
	});

	test('says that a run is only one wave, and names what it did not run', async () => {
		const matrix = [...targets, ...targets.filter((t) => t.id === 'ubuntu-24.04-chrome').map((t) => ({ ...t, id: 'chrome-150' }))].filter((t) => ['ubuntu-24.04-chrome', 'chrome-150'].includes(t.id));
		const result = await publish({ root, env: { ...env(root), MYBICOCCA_SELECTION: 'first' }, store: withBaselines().store, fetcher: github().fetcher, targets: matrix, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.match(result.comment, /This run is the first of two waves: 1 of 2 targets/);
		assert.match(readFileSync(join(root, 'index.html'), 'utf8'), /Not in this run: chrome-150\./);
	});

	for (const selection of ['second', 'first', 'all'])
		test(`a run of ${selection === 'all' ? 'the full set' : `the ${selection} wave`}, though dispatched for a pull request, leaves the small set’s comment and its ticks alone`, async () => {
			rmSync(join(root, 'comment.md'), { force: true });
			const gh = github();
			const dispatched = event(root, { pull_request: undefined, inputs: { pr: '7' } });
			const result = await publish({ root, post: true, env: { ...env(root), GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: dispatched, GITHUB_SHA: 'head1234567', MYBICOCCA_SELECTION: selection }, store: withBaselines().store, fetcher: gh.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
			assert.equal(result.posted, false);
			assert.ok(!existsSync(join(root, 'comment.md')));
			assert.ok(!gh.asked.some((p) => p.includes('/comments') || p.includes('/pulls')), gh.asked.join(', '));
			assert.equal(JSON.parse(readFileSync(join(root, 'visual.json'), 'utf8')).skipped, 'not a pull request');
		});

	test('carries over a tick from the bot’s comment while the page looks as approved', async () => {
		const s3 = withBaselines();
		// Run 8 showed the same home picture, and its comment was ticked.
		await publish({ root, env: { ...env(root), GITHUB_RUN_ID: '8', GITHUB_RUN_ATTEMPT: '1' }, store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const ticked = readFileSync(join(root, 'comment.md'), 'utf8').replace('- [ ] **home**', '- [x] **home**');
		await publish({ root, env: env(root), store: s3.store, fetcher: github(undefined, undefined, ticked).fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const comment = readFileSync(join(root, 'comment.md'), 'utf8');
		assert.match(comment, /- \[x\] \*\*home\*\*/);
		assert.match(comment, /\(1 of 1 so far\)/);
		assert.ok(s3.objects.has(r2keys.approvals(7)));
		// A tick in anyone else's comment is not carried over.
		const other = mockedGitHub({
			'/repos/o/r/pulls/7': { head: { sha: 'head1234567' } },
			'/repos/o/r/actions/runs/9': { status: 'in_progress', conclusion: null },
			'/repos/o/r/issues/7/comments': [{ id: 2, body: ticked, user: { login: 'someone', type: 'User' } }]
		});
		await publish({ root, env: env(root), store: withBaselines().store, fetcher: other.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.match(readFileSync(join(root, 'comment.md'), 'utf8'), /- \[ \] \*\*home\*\*/);
	});

	test('fails closed when the pictures cannot be compared', async () => {
		const s3 = withBaselines();
		s3.objects.delete('web-compatibility/baselines/main1/ubuntu-24.04-chrome/run/home-1280x800.png');
		const result = await publish({ root, env: env(root), store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const visual = JSON.parse(readFileSync(join(root, 'visual.json'), 'utf8'));
		assert.match(visual.error, /^the comparison failed: .*listed but missing/);
		assert.equal(visual.skipped, undefined);
		assert.match(result.comment, /the gate fails: the comparison failed/);
	});

	test('does not write the comment when the PR moved on, the run was cancelled, or GitHub cannot be asked', async () => {
		for (const [gh, noToken] of [
			[github('newer99'), false],
			[github(undefined, { status: 'completed', conclusion: 'cancelled' }), false],
			[github(), true]
		] as const) {
			const dir = copy('moved-');
			try {
				const e: Record<string, string> = env(dir);
				if (noToken) delete e.GH_TOKEN;
				const result = await publish({ root: dir, env: e, store: mockedS3().store, fetcher: gh.fetcher, targets, today: TODAY, durationsFile: join(dir, 'none.json') });
				assert.equal(result.posted, false);
				assert.ok(!existsSync(join(dir, 'comment.md')));
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		}
	});

	test('gives a fork’s pull request a summary only: no uploads, no comment', async () => {
		const file = event(root, { pull_request: { number: 7, head: { sha: 'f00', repo: { full_name: 'someone/r' } }, base: { sha: 'b' } } });
		assert.equal(runContext({ GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'o/r' }).fork, true);
		const result = await publish({
			root,
			targets,
			env: { GITHUB_EVENT_PATH: file, GITHUB_REPOSITORY: 'o/r', R2_ACCOUNT_ID: 'a', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd', R2_PUBLIC_URL: 'https://r2.example' }
		});
		assert.equal(result.uploaded.size, 0);
		assert.ok(!existsSync(join(root, 'comment.md')));
		const visual = JSON.parse(readFileSync(join(root, 'visual.json'), 'utf8'));
		assert.equal(visual.error, 'pictures were not compared: a fork’s pull request has no access to R2; a maintainer must run the comparison');
		assert.equal(visual.skipped, undefined);
	});

	test('fails the visual check when a target that takes pictures left none', async () => {
		rmSync(join(root, 'report-ubuntu-24.04-chrome/run/pictures'), { recursive: true });
		const result = await publish({ root, env: env(root), store: withBaselines().store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(result.appearance?.error, 'ubuntu-24.04-chrome takes pictures but left none');
	});

	test('lists a page with no baseline as new, to be ticked like a changed one', async () => {
		const s3 = withBaselines();
		s3.objects.set('web-compatibility/baselines/main1/manifest.json', { body: Buffer.from(JSON.stringify({ sha: 'main1', pictures: { 'ubuntu-24.04-chrome/run/grades-1280x800.png': 'main1' } })), etag: '"m"' });
		const result = await publish({ root, env: env(root), store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.match(result.comment, /- \[ \] \*\*home\*\* · 1 picture on 1 target · new: no baseline/);
		assert.equal(result.appearance?.unmatched, 1);
	});

	test('takes in ticks made just before writing the comment', async () => {
		const s3 = withBaselines();
		await publish({ root, env: { ...env(root), GITHUB_RUN_ID: '8', GITHUB_RUN_ATTEMPT: '1' }, store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const unticked = readFileSync(join(root, 'comment.md'), 'utf8');
		const ticked = unticked.replace('- [ ] **home**', '- [x] **home**');
		let reads = 0;
		const bot = { login: 'github-actions[bot]', type: 'Bot' };
		const fetcher = (async (input: string | URL | Request) => {
			const path = String(input).replace('https://api.github.com', '');
			const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
			if (path === '/repos/o/r/pulls/7') return json({ head: { sha: 'head1234567' } });
			if (path === '/repos/o/r/actions/runs/9') return json({ status: 'in_progress', conclusion: null });
			if (path.startsWith('/repos/o/r/issues/7/comments')) return json([{ id: 1, body: reads++ === 0 ? unticked : ticked, user: bot }]);
			return new Response('{}', { status: 404 });
		}) as typeof fetch;
		await publish({ root, env: env(root), store: s3.store, fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.ok(reads >= 2, 'the ticks are read again before writing');
		assert.match(readFileSync(join(root, 'comment.md'), 'utf8'), /- \[x\] \*\*home\*\*/);
	});

	test('posts by updating only the bot’s own newest comment', async () => {
		const sent: { method: string; path: string; body?: string }[] = [];
		const comments = [
			{ id: 1, body: `${MARKER} old`, user: { login: 'github-actions[bot]', type: 'Bot' } },
			{ id: 2, body: `${MARKER} forged`, user: { login: 'someone', type: 'User' } },
			{ id: 3, body: `${MARKER} newer`, user: { login: 'github-actions[bot]', type: 'Bot' } }
		];
		const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
			const path = String(input).replace('https://api.github.com', '');
			sent.push({ method: init?.method ?? 'GET', path, body: init?.body as string | undefined });
			const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
			if (init?.method === 'PATCH' || init?.method === 'POST') return json({ id: 3 }, init.method === 'POST' ? 201 : 200);
			if (path === '/repos/o/r/pulls/7') return json({ head: { sha: 'head1234567' } });
			if (path === '/repos/o/r/actions/runs/9') return json({ status: 'in_progress', conclusion: null });
			if (path.startsWith('/repos/o/r/issues/7/comments')) return json(comments);
			return json({}, 404);
		}) as typeof fetch;
		const result = await publish({ root, env: env(root), store: withBaselines().store, fetcher, post: true, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.deepEqual(result.errors, []);
		const writes = sent.filter((s) => s.method !== 'GET');
		assert.deepEqual(writes.map((w) => [w.method, w.path]), [['PATCH', '/repos/o/r/issues/comments/3']]);
		assert.equal(JSON.parse(writes[0].body!).body, readFileSync(join(root, 'comment.md'), 'utf8'));
	});

	test('treats a run dispatched for a pull request as that pull request’s run', async () => {
		const dispatch = (sha: string, headRepo = 'o/r') => {
			const file = join(root, 'dispatch.json');
			writeFileSync(file, JSON.stringify({ repository: { full_name: 'o/r' }, inputs: { pr: '7' } }));
			const api = mockedGitHub({
				'/repos/o/r/pulls/7': { number: 7, head: { sha: 'head1234567', repo: { full_name: headRepo } }, base: { sha: 'base1234' } },
				'/repos/o/r/actions/runs/9': { status: 'in_progress', conclusion: null },
				'/repos/o/r/issues/7/comments': []
			});
			return { env: { GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: sha, GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: file, GH_TOKEN: 't' }, api };
		};
		const at = dispatch('head1234567');
		const result = await publish({ root, env: at.env, store: withBaselines().store, fetcher: at.api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(result.posted, true, 'its comment goes to the pull request');
		assert.equal(result.appearance?.head, 'head1234567');
		assert.deepEqual(result.appearance?.pages.map((p) => p.page), ['home'], 'compared with the PR’s base, as a pull_request run');
		rmSync(join(root, 'comment.md'));
		const moved = dispatch('older000');
		const stale = await publish({ root, env: moved.env, store: withBaselines().store, fetcher: moved.api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(stale.posted, false);
		assert.match(stale.appearance!.error!, /pull request #7 could not be used \(the run tested older00, not the head of #7/);
		assert.ok(!existsSync(join(root, 'comment.md')));
		const fork = dispatch('head1234567', 'someone/r');
		const forked = await publish({ root, env: fork.env, store: withBaselines().store, fetcher: fork.api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.match(forked.appearance!.error!, /fork’s pull request/, 'the fork rules hold for a dispatched run too');
		assert.equal(forked.posted, false);
	});

	test('treats a run whose commit heads an open pull request as that pull request’s run', async () => {
		const file = join(root, 'manual.json');
		writeFileSync(file, JSON.stringify({ repository: { full_name: 'o/r' }, inputs: {} }));
		const pr = (number: number, state = 'open', sha = 'head1234567') => ({ number, state, head: { sha, repo: { full_name: 'o/r' } }, base: { sha: 'base1234' } });
		const manual = { GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: 'head1234567', GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_EVENT_PATH: file, GH_TOKEN: 't' };
		const api = (pulls: unknown) =>
			mockedGitHub({
				'/repos/o/r/commits/head1234567/pulls': pulls,
				'/repos/o/r/pulls/9': { head: { sha: 'head1234567' } },
				'/repos/o/r/actions/runs/9': { status: 'in_progress', conclusion: null },
				'/repos/o/r/issues/9/comments': []
			});
		const found = api([pr(7), pr(9), pr(11, 'closed'), pr(12, 'open', 'other000')]);
		const result = await publish({ root, env: manual, store: withBaselines().store, fetcher: found.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(result.posted, true);
		assert.ok(found.asked.includes('/repos/o/r/pulls/9'), 'the newest open pull request at the commit');
		assert.deepEqual(result.appearance?.pages.map((p) => p.page), ['home']);
		rmSync(join(root, 'comment.md'));
		const none = await publish({ root, env: manual, store: withBaselines().store, fetcher: api([pr(11, 'closed')]).fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(none.appearance?.skipped, 'not a pull request', 'a commit that heads no open pull request');
		assert.equal(none.posted, false);
		const unknown = await publish({ root, env: manual, store: withBaselines().store, fetcher: mockedGitHub({}).fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.match(unknown.appearance!.error!, /^pictures were not compared: the pull request could not be told/);
	});

	test('asks GitHub for the run’s jobs when no jobs file is there', async () => {
		const listed = JSON.parse(readFileSync(join(root, 'jobs.json'), 'utf8'));
		rmSync(join(root, 'jobs.json'));
		const api = mockedGitHub({ '/repos/o/r/actions/runs/9/jobs': { total_count: listed.length, jobs: listed } });
		const result = await publish({ root, env: env(root), store: withBaselines().store, fetcher: api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(byId(result.jobs, 'ubuntu-24.04-chrome').job?.id, 101);
		assert.ok(!result.notes.some((n) => /jobs/.test(n)), result.notes.join('\n'));
	});

	test('without R2, uploads nothing, says so, and fails the visual check of a pull request', async () => {
		const result = await publish({ root, targets, env: { R2_BUCKET: 'only-this', GITHUB_EVENT_PATH: event(root), GITHUB_REPOSITORY: 'o/r' } });
		assert.equal(result.uploaded.size, 0);
		assert.match(result.comment, /R2 is not configured \(R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL\)/);
		assert.match(JSON.parse(readFileSync(join(root, 'visual.json'), 'utf8')).error, /^pictures were not compared: R2 is not configured.*a maintainer must run the comparison$/);
		const local = await publish({ root, targets, env: {} });
		assert.equal(local.appearance?.skipped, 'not a pull request');
		const a = runContext({}).runId;
		const b = runContext({}).runId;
		assert.match(a, /^local-\d+-\w+$/);
		assert.notEqual(a, b);
	});
});

describe('publishing main (mocked S3 and GitHub)', () => {
	/** A copy where every job passed: the chrome failure fixed, the others' jobs succeeded. */
	const chrome = { id: 101, name: 'Linux / ubuntu-24.04-chrome', status: 'completed', conclusion: 'success', started_at: '2026-12-20T10:00:00Z', completed_at: '2026-12-20T10:31:00Z' };
	const passing = (jobs: unknown[] = [chrome]) => {
		const root = copy('main-');
		const file = join(root, 'report-ubuntu-24.04-chrome/run/ctrf.json');
		const report = JSON.parse(readFileSync(file, 'utf8'));
		for (const t of report.results.tests) if (t.status === 'failed') t.status = 'passed';
		writeFileSync(file, JSON.stringify(report));
		writeFileSync(join(root, 'jobs.json'), JSON.stringify(jobs));
		return root;
	};
	const chromeOnly = targets.filter((t) => t.id === 'ubuntu-24.04-chrome');
	const chromeAndSafari = targets.filter((t) => t.id === 'ubuntu-24.04-chrome' || t.id === 'macos-15-safari');
	const mainEnv = (root: string, sha: string) => {
		const file = join(root, 'push.json');
		writeFileSync(file, JSON.stringify({ repository: { full_name: 'o/r' }, head_commit: { timestamp: '2026-12-20T09:00:00Z' } }));
		return { GITHUB_RUN_ID: '10', GITHUB_REPOSITORY: 'o/r', GITHUB_SHA: sha, GITHUB_EVENT_PATH: file, GH_TOKEN: 't' };
	};

	test('stores the baselines of a run that passed the gate, and records the run in the history', async () => {
		const root = passing();
		try {
			const s3 = mockedS3();
			const result = await publish({ root, env: mainEnv(root, 'main5678'), store: s3.store, fetcher: mockedGitHub({}).fetcher, targets: chromeOnly, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			assert.deepEqual(result.errors, []);
			assert.doesNotMatch(result.comment, /Safari on macOS 26/, 'no Safari in this run');
			assert.ok(s3.objects.has('web-compatibility/baselines/main5678/ubuntu-24.04-chrome/run/home-1280x800.png'));
			const manifest = JSON.parse(s3.objects.get('web-compatibility/baselines/main5678/manifest.json')!.body.toString());
			assert.deepEqual(manifest.pictures, { 'ubuntu-24.04-chrome/run/grades-1280x800.png': 'main5678', 'ubuntu-24.04-chrome/run/home-1280x800.png': 'main5678' });
			assert.equal(JSON.parse(s3.objects.get('web-compatibility/baselines/latest.json')!.body.toString()).sha, 'main5678');
			const history = JSON.parse(s3.objects.get('web-compatibility/history/checks.json')!.body.toString());
			assert.deepEqual(history.runs.map((r: { sha: string }) => r.sha), ['main5678']);
			const historyPut = s3.sent.find((s) => s.command === 'PutObjectCommand' && s.input.Key === 'web-compatibility/history/checks.json')!.input;
			assert.equal(historyPut.IfNoneMatch, '*', 'written only if nobody else wrote it first');
			assert.equal(historyPut.CacheControl, 'no-cache');
			assert.ok(!existsSync(join(root, 'comment.md')));
			assert.deepEqual(JSON.parse(readFileSync(join(root, 'durations.json'), 'utf8')).minutes, { 'ubuntu-24.04-chrome': 31 });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('stores the passing jobs’ pictures when only other targets failed, keeping the rest of the baselines', async () => {
		const root = passing([chrome, { id: 104, name: 'iOS and macOS / macos-15-safari', status: 'completed', conclusion: 'failure' }]);
		try {
			const s3 = mockedS3();
			s3.put(r2keys.latestBaselines, JSON.stringify({ sha: 'main1', at: 0 }));
			s3.put(`${r2keys.baselines('main1')}/manifest.json`, JSON.stringify({ sha: 'main1', pictures: { 'macos-15-safari/run/home-1280x800.png': 'main1' } }));
			await publish({ root, env: mainEnv(root, 'main5678'), store: s3.store, targets: chromeAndSafari, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			const manifest = JSON.parse(s3.objects.get(`${r2keys.baselines('main5678')}/manifest.json`)!.body.toString());
			assert.equal(manifest.pictures['ubuntu-24.04-chrome/run/home-1280x800.png'], 'main5678');
			assert.equal(manifest.pictures['macos-15-safari/run/home-1280x800.png'], 'main1', 'the failed target keeps its last baseline');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('stores no baselines from a run that did not finish', async () => {
		for (const jobs of [[chrome], [chrome, { id: 104, name: 'iOS and macOS / macos-15-safari', status: 'completed', conclusion: 'cancelled' }]]) {
			const root = passing(jobs);
			try {
				const s3 = mockedS3();
				const result = await publish({ root, env: mainEnv(root, 'bad0001'), store: s3.store, targets: chromeAndSafari, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
				assert.ok(![...s3.objects.keys()].some((k) => k.includes('/baselines/')));
				assert.ok(result.notes.some((n) => /No baselines stored: 1 targets did not finish \(macos-15-safari\)/.test(n)));
				assert.match(result.comment, /\n- Safari on macOS 26 is not in this run[^\n]*no fault of the app was found\.\n/);
				assert.match(readFileSync(join(root, 'index.html'), 'utf8'), /Safari on macOS 26 is not in this run/);
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		}
	});

	test('says last what was tested outside the run, after the problems of the run itself', async () => {
		const root = passing();
		try {
			const result = await publish({ root, env: mainEnv(root, 'main5678'), fetcher: mockedGitHub({}).fetcher, targets: chromeAndSafari, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			const said = result.comment.split('\n').filter((line) => /^- (R2 is not configured|Safari on macOS 26)/.test(line)).map((line) => line.slice(2, 8));
			assert.deepEqual(said, ['R2 is ', 'Safari']);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('keeps going when the commits’ order cannot be asked (no contents: read)', async () => {
		const root = passing();
		try {
			const s3 = mockedS3();
			s3.put(r2keys.latestBaselines, JSON.stringify({ sha: 'newer000' }));
			const result = await publish({ root, env: mainEnv(root, 'main5678'), store: s3.store, fetcher: mockedGitHub({}).fetcher, targets: chromeOnly, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			assert.deepEqual(result.errors, []);
			assert.ok(result.notes.some((n) => /latest.json was not moved: the commits’ order could not be told/.test(n)));
			assert.equal(JSON.parse(s3.objects.get(r2keys.latestBaselines)!.body.toString()).sha, 'newer000');
			assert.ok(existsSync(join(root, 'durations.json')));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('moves latest.json only forward', async () => {
		for (const [status, expected] of [
			['behind', 'newer000'],
			['ahead', 'main5678']
		] as const) {
			const root = passing();
			try {
				const s3 = mockedS3();
				s3.put('web-compatibility/baselines/latest.json', JSON.stringify({ sha: 'newer000' }));
				const gh = mockedGitHub({ '/repos/o/r/compare/newer000...main5678': { status } });
				await publish({ root, env: mainEnv(root, 'main5678'), store: s3.store, fetcher: gh.fetcher, targets: chromeOnly, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
				assert.equal(JSON.parse(s3.objects.get('web-compatibility/baselines/latest.json')!.body.toString()).sha, expected, status);
				assert.ok(s3.objects.has('web-compatibility/baselines/main5678/manifest.json'), 'the commit’s own baselines are stored either way');
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		}
	});

	test('fails loudly on a history that does not follow its schema, and leaves it as it is', async () => {
		const root = passing();
		try {
			const s3 = mockedS3();
			s3.put('web-compatibility/history/checks.json', '{"version":2}');
			const result = await publish({ root, env: mainEnv(root, 'main5678'), store: s3.store, targets: chromeOnly, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			assert.ok(result.errors.some((e) => /does not follow its schema/.test(e)));
			assert.equal(s3.objects.get('web-compatibility/history/checks.json')!.body.toString(), '{"version":2}');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe('the environment and the files referred to', () => {
	test('R2 settings are all or nothing', () => {
		assert.deepEqual(r2Env({}), { ok: false, missing: ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'R2_PUBLIC_URL'] });
		const ok = r2Env({ R2_ACCOUNT_ID: 'a1', R2_ACCESS_KEY_ID: 'b', R2_SECRET_ACCESS_KEY: 'c', R2_BUCKET: 'd', R2_PUBLIC_URL: 'https://r2.example/' });
		assert.ok(ok.ok && ok.env.R2_PUBLIC_URL === 'https://r2.example');
	});
	test('never refers to a file outside the reports folder, a missing one, or an empty film', () => {
		const jobs = load();
		const chrome = byId(jobs, 'ubuntu-24.04-chrome');
		chrome.configurations[0].scenarios[0].extra.screenshot = '../../../../secret.png';
		chrome.configurations[0].scenarios[1].extra.screenshot = 'evidence/missing.png';
		const paths = referenced(fixtures, jobs);
		assert.ok(paths.every((p) => !p.includes('..') && !p.includes('missing')));
		assert.ok(!paths.some((p) => p.includes('003-map')));
		assert.ok(paths.includes('report-android-35-chrome-phone/0/films/002-dialog.mp4'));
	});
});
