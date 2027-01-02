import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import { encode } from 'uqr';
import { GROUPS, SETUP_STOPPED_STEP, groupOf, jobName, targetOfJob } from '../config/groups.ts';
import { addresses, qrFile, qrSvg } from './page/qr.ts';
import { FONTS, PAGE_FILES, pageFile, writePage } from './page/write.ts';
import { targets as fullMatrix } from '../config/matrix.ts';
import { Durations } from '../config/schema.ts';
import { summaryText } from './comment.ts';
import { LINK_TEXT, MARKER } from './github.ts';
import { checkKey, empty } from './history.ts';
import { buildModel, deviceWords, problemId } from './page/model.ts';
import { newer, pointPullRequest } from './page/upload.ts';
import { pageWords, plainTitle } from './page/words.ts';
import type { Kind } from '../report/kind.ts';
import { type JobResult, Jobs, Matrix, collect, readJson } from './load.ts';
import { publish, referenced, runContext } from './run.ts';
import { r2Env } from './store.ts';
import { mockedGitHub, mockedS3 } from './fixtures/mocks.ts';

/** jsQR, another library than the one that makes the codes: a webpack bundle, its function under `default`. */
const jsQR = (createRequire(import.meta.url)('jsqr') as { default: typeof import('jsqr').default }).default;

const fixtures = fileURLToPath(new URL('./fixtures/run', import.meta.url));
const targets = readJson(join(fixtures, 'matrix.json'), Matrix, 'matrix');
const load = (root = fixtures) => collect(root, { jobs: readJson(join(root, 'jobs.json'), Jobs, 'jobs'), matrix: targets });
const TODAY = '2026-12-20';
const byId = (jobs: JobResult[], id: string) => jobs.find((j) => j.id === id)!;
const copy = (prefix: string) => {
	const root = mkdtempSync(join(tmpdir(), prefix));
	cpSync(fixtures, root, { recursive: true });
	return root;
};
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

	test('a device whose machine never got ready is said to be that, and did not pass', () => {
		const jobs = readJson(join(fixtures, 'jobs.json'), Jobs, 'jobs').map((job) => ({ ...job, steps: [{ name: SETUP_STOPPED_STEP, conclusion: 'failure' }] }));
		const { status, why } = byId(collect(fixtures, { jobs, matrix: targets }), 'windows-2025-msedge');
		assert.deepEqual([status, why], ['broken', 'its machine never got ready']);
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

	test('a scenario the job’s stop cut short is no failure of its own, and its device never passed', () => {
		const root = copy('interrupted-');
		try {
			const file = join(root, 'report-ios-18.5-iphone-16/run/ctrf.json');
			const report = JSON.parse(readFileSync(file, 'utf8'));
			report.results.tests = [
				{ name: 'fits', status: 'passed', duration: 5, extra: {} },
				{ name: 'cut short', status: 'other', rawStatus: 'interrupted', duration: 5, message: 'Interrupted: the job was stopped (SIGINT) before this scenario ended', extra: {} }
			];
			// Even a report that says it ended, of a job that says it succeeded.
			report.results.environment.extra.ended = report.results.environment.extra.started + 1000;
			writeFileSync(file, JSON.stringify(report));
			const [ios] = collect(root, { matrix: targets }).filter((j) => j.id === 'ios-18.5-iphone-16');
			assert.deepEqual([ios.status, ios.why], ['cancelled', 'stopped while a check ran']);
			const { report: model, details } = buildModel({ jobs: [ios], sha: '0123456789abcdef', state: 'cancelled', has: () => true, today: TODAY });
			assert.deepEqual(model.problems.map((p) => [p.check, p.title, p.state]), [['the device', 'Cancelled: stopped while a check ran', 'not run']]);
			assert.deepEqual([model.totals.checks.passed, model.totals.checks.failed, model.totals.checks.notRun], [1, 0, 1]);
			// A check state of its own, counted as not run: in its area too, so that the area is never a tick.
			assert.deepEqual([...details.values()][0].configurations[0].checks.map((k) => k.state), ['passed', 'interrupted']);
			const cells = Object.values(model.devices[0].areas);
			assert.ok(cells.some((c) => c[2] === 1) && cells.every((c) => c[1] === 0), JSON.stringify(model.devices[0].areas));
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

describe('a device passes only', () => {
	/** The run with every failed check passed, so that only the jobs and the files left can tell. */
	let root: string;
	beforeEach(() => {
		root = copy('green-');
		for (const report of ['report-ubuntu-24.04-chrome/run', 'report-android-35-chrome-phone/0']) {
			const file = join(root, report, 'ctrf.json');
			const read = JSON.parse(readFileSync(file, 'utf8'));
			for (const t of read.results.tests) if (t.status === 'failed') t.status = 'passed';
			writeFileSync(file, JSON.stringify(read));
		}
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));
	/** How a device counts when its job ended so. */
	const ended = (id: string, how: { conclusion: string; runner_name?: string }) => {
		const jobs = readJson(join(root, 'jobs.json'), Jobs, 'jobs').map((j) => (targetOfJob(j.name) === id ? { ...j, ...how } : j));
		const { status, why } = byId(collect(root, { jobs, matrix: targets }), id);
		return why === undefined ? [status] : [status, why];
	};

	test('when its job passed too: a whole report without a failure is not enough', () => {
		const id = 'ubuntu-24.04-chrome';
		assert.deepEqual(ended(id, { conclusion: 'success' }), ['passed']);
		assert.deepEqual(ended(id, { conclusion: 'failure' }), ['broken', 'the job ended in failure']);
		assert.deepEqual(ended(id, { conclusion: 'timed_out' }), ['broken', 'the job ended in timed_out']);
		assert.deepEqual(ended(id, { conclusion: 'cancelled' }), ['cancelled', 'cancelled']);
	});

	test('when each of its screen configurations left a report', () => {
		const id = 'android-35-chrome-phone';
		assert.deepEqual(ended(id, { conclusion: 'success' }), ['passed']);
		rmSync(join(root, 'report-android-35-chrome-phone/1'), { recursive: true });
		assert.deepEqual(ended(id, { conclusion: 'success' }), ['broken', 'stopped early'], 'the second of its two screens is missing');
	});

	test('when a machine took it: one that none took is said so, apart from one that was cancelled', () => {
		const id = 'macos-15-safari';
		assert.deepEqual(ended(id, { conclusion: 'cancelled', runner_name: '' }), ['not run', 'no runner took it, in any wave']);
		assert.deepEqual(ended(id, { conclusion: 'cancelled', runner_name: 'GitHub Actions 7' }), ['cancelled', 'cancelled before any check']);
	});
});

describe('the report page’s data', () => {
	const model = (jobs = load(), more: Partial<Parameters<typeof buildModel>[0]> = {}) =>
		buildModel({ jobs, sha: '0123456789abcdef', run: { id: '9', attempt: '2' }, pr: 7, state: 'done', has: (p) => !p.includes('003-map'), today: TODAY, ...more });

	test('has every job as a device, those that did not run never as passed', () => {
		const { report, details } = model();
		assert.deepEqual(
			report.devices.map((d) => [d.id, d.state]),
			[
				['ubuntu-24.04-chrome', 'failed'],
				['ubuntu-24.04-chrome-beta', 'broken'],
				['windows-2025-msedge', 'broken'],
				['macos-15-safari', 'cancelled'],
				['ios-18.5-iphone-16', 'broken'],
				['android-35-chrome-phone', 'failed'],
				['android-30-opera-tablet', 'not run']
			]
		);
		assert.deepEqual(report.totals.devices, { passed: 0, failed: 2, running: 0, 'not run': 1, cancelled: 1, broken: 1 });
		assert.equal(report.totals.exempt, 2, 'one report only and one quarantined: neither failed');
		for (const d of report.devices) assert.equal(d.file, `devices/${d.id}.json`);
		assert.equal(details.get('android-35-chrome-phone')!.configurations.length, 2);
		assert.equal(model(load(), { state: 'running' }).report.devices.find((d) => d.id === 'android-30-opera-tablet')!.state, 'running', 'while the run goes');
	});

	test('groups failures by cause, the product’s first, with a picture and a film at the moment', () => {
		const { report } = model();
		const titles = report.problems.map((p) => p.check);
		const at = (check: string) => titles.findIndex((t) => t.startsWith(check));
		assert.ok(at('the exam dialog fits') >= 0 && at('the exam dialog fits') < at('the map draws'), titles.join(', '));
		const dialog = report.problems[at('the exam dialog fits')];
		assert.equal(dialog.kind, 'product');
		assert.equal(dialog.state, 'new');
		assert.equal(dialog.devices, 2);
		const film = dialog.places.find((p) => p.device === 'ubuntu-24.04-chrome')!;
		assert.equal(film.film, 'report-ubuntu-24.04-chrome/run/film.mp4');
		assert.equal(film.at, 123);
		assert.equal(film.picture, 'report-ubuntu-24.04-chrome/run/evidence/003-dialog.png');
		const again = model(load(), { previous: { run: '8/1', sha: 'old', problems: [dialog.id] } }).report.problems.find((p) => p.id === dialog.id)!;
		assert.equal(again.state, 'again', 'seen in the previous run');
		for (const p of report.problems) for (const at of p.places) assert.ok(!at.film?.includes('003-map'), 'a file not there is not linked');
	});

	test('shows failures without the measurements phones attach', () => {
		const phone = load().filter((j) => j.id === 'android-35-chrome-phone');
		phone[0].configurations[0].scenarios[1].test.message = 'Covered: {"url":"/x","rect":{"x":3},"violation":"button under the bar"}';
		const row = model(phone).report.problems.find((p) => p.detail === 'Covered: button under the bar')!;
		assert.match(row.title, /: button under the bar is covered$/);
	});

	test('keeps the known reds apart, with their reason and end date', () => {
		const jobs = load();
		const c = jobs.flatMap((j) => j.configurations).find((c) => c.scenarios.some((s) => s.test.status === 'passed'))!;
		const known = c.scenarios.find((s) => s.test.status === 'passed')!;
		const passedBefore = model(jobs).report.totals.checks.passed;
		Object.assign(known.test, { status: 'pending', message: 'Known red until 2027-01-12: the driver loses the keyboard (run 5; config/known.ts) (failed: Timed out after 20 s)' });
		const { report } = model(jobs);
		const row = report.problems.find((p) => p.state === 'known')!;
		assert.deepEqual(row.known, { reason: 'the driver loses the keyboard', until: '2027-01-12' });
		assert.match(row.title, /: Timed out after 20 s$/);
		assert.equal(report.totals.checks.passed, passedBefore - 1);
		assert.equal(report.totals.checks.known, 1);
	});

	test('counts every device that did not run, or not to the end, as a problem of its own kind', () => {
		const rows = model().report.problems.filter((p) => p.state === 'not run');
		assert.deepEqual(rows.map((p) => [p.title, p.places.map((at) => at.device)]).sort(), [
			['Cancelled before any check', ['macos-15-safari']],
			['Did not run', ['android-30-opera-tablet']],
			['Stopped before any check (failure)', ['ubuntu-24.04-chrome-beta', 'windows-2025-msedge']],
			['Stopped early', ['ios-18.5-iphone-16']]
		]);
	});

	test('a failure that comes and goes on main is flaky: from four runs there, and a flip in five', () => {
		const chrome = byId(load(), 'ubuntu-24.04-chrome');
		const configuration = chrome.configurations[0];
		const failing = configuration.scenarios.find((s) => s.test.status === 'failed')!;
		/** The state of that failure when main's runs of it ended so (p passed, f failed), oldest first. */
		const after = (runs: string) => {
			const history = empty();
			history.checks[checkKey(chrome.id, configuration, failing)] = [...runs].map((r, i) => [String(i), r === 'p' ? 'passed' : 'failed', 1000]);
			const row = model(load(), { history }).report.problems.find((p) => p.check === failing.test.name)!;
			return [row.state, row.flakeRate];
		};
		assert.deepEqual(after('pfp'), ['new', 1], 'three runs say too little');
		assert.deepEqual(after('ppfp'), ['flaky', 0.67]);
		assert.deepEqual(after('pppppf'), ['flaky', 0.2], 'one flip in five');
		assert.deepEqual(after('ppppppf'), ['new', 0.17], 'one in six');
		assert.deepEqual(after('ffff'), ['new', 0], 'always red is not flaky');
	});

	test('a check that never ran is no new failure of the app', () => {
		const jobs = load();
		const failing = byId(jobs, 'ubuntu-24.04-chrome').configurations[0].scenarios.find((s) => s.test.status === 'failed')!;
		failing.test.message = 'Not run: the browser did not start';
		const { report } = model(jobs.filter((j) => j.id === 'ubuntu-24.04-chrome'));
		assert.deepEqual(report.problems.map((p) => [p.check, p.state]), [[failing.test.name, 'not run']]);
		assert.deepEqual([report.totals.checks.failed, report.totals.checks.notRun], [0, 1]);
	});

	test('says whose failure it is: the product’s if any place says so, unknown when none says', () => {
		const kinds = (chrome: Kind | undefined, android: Kind | undefined) => {
			const jobs = load();
			const of = (id: string, kind: Kind | undefined) => {
				const s = byId(jobs, id).configurations[0].scenarios.find((s) => s.test.name.startsWith('the exam dialog fits'))!;
				s.test.message = 'The dialog overflows the viewport by 12 px';
				s.extra.kind = kind;
			};
			of('ubuntu-24.04-chrome', chrome);
			of('android-35-chrome-phone', android);
			const row = model(jobs).report.problems.find((p) => p.check.startsWith('the exam dialog fits'))!;
			assert.equal(row.devices, 2, 'one problem on two devices');
			return row.kind;
		};
		assert.equal(kinds('infrastructure', 'product'), 'product');
		assert.equal(kinds('infrastructure', 'unknown'), 'unknown');
		assert.equal(kinds('infrastructure', 'infrastructure'), 'infrastructure');
		assert.equal(kinds('infrastructure', undefined), 'unknown', 'a report without the word');
	});

	test('a device the gate does not count says why: report only, or quarantined until its last day', () => {
		const tagged = (today: string) => Object.fromEntries(model(load(), { today }).report.devices.filter((d) => d.tags.length).map((d) => [d.id, d.tags]));
		assert.deepEqual(tagged('2027-01-31'), { 'ubuntu-24.04-chrome-beta': ['report only'], 'windows-2025-msedge': ['quarantined until 2027-01-31'] });
		assert.deepEqual(tagged('2027-02-01'), { 'ubuntu-24.04-chrome-beta': ['report only'] }, 'no longer the day after');
	});

	test('names a device the matrix no longer has by its id', () => {
		const words = (id: string) => deviceWords({ id, configurations: [], status: 'not run' });
		assert.equal(words('android-30-tablet-opera-part2'), 'Android 11 tablet, part 2');
		assert.equal(words('ios-18.5-phone-2'), 'iPhone, iOS 18.5');
		assert.equal(words('ios-26.1-tablet'), 'iPad, iOS 26.1');
		assert.equal(words('toaster'), 'toaster');
	});

	test('the summary is a few plain lines and the link', () => {
		const jobs = load();
		jobs[0].configurations[0].scenarios.find((s) => s.test.status === 'failed')!.test.message = 'a [link](https://x) and <b>bold</b> | pipe';
		const text = summaryText(model(jobs).report, 'https://r2.example/web-compatibility/pr/7/index.html');
		assert.match(text, /^### Compatibility: 3 of 7 devices failed\n/);
		assert.doesNotMatch(text, /<b>|\]\(https:\/\/x|\|/);
		assert.ok(text.endsWith('[The report page](https://r2.example/web-compatibility/pr/7/index.html)'));
	});
});

describe('plain words', () => {
	test('a failure in one short sentence, without hosts, ports, sizes and selectors', () => {
		const cases: [string, string, string][] = [
			['page zoom 200%', 'services at zoom 200%: Covered: a.tab "Calendario" by nothing (at -29 of 108, scrolled 3786 of 3691); Covered: a.tab "E-learning" by nothing', 'Services at zoom 200%: the tab “Calendario” is covered'],
			['a page left while it creates its storage', 'Exceptions: #9 asked another host, stopped: http://127.0.0.1:32961/favicon-32.png (http://127.0.0.1:37745/__ci/blank, img-src)', 'A page left while it creates its storage: an error: asked another host, stopped: /favicon-32.png'],
			['text spacing (WCAG 1.4.12)', 'services with text spacing at its screen: Cannot be scrolled into view: a.inner.interactive "Tasse Pagamenti e fatture" (at 16,242 370x130; shown 0,0 402x216)', 'Services with text spacing at its screen: the link “Tasse Pagamenti e fatture” cannot be scrolled into view'],
			['reduced motion: flows 1 of 3', 'sign-in-given-up: Step "press main button "Continua"": main button "Continua": no marker on the 1440×3200 screen: something hides the control (the keyboard, a bar, another window)', 'Sign in given up: the button “Continua”: something hides the control'],
			['flow coffeecapp-password', 'coffeecapp-password: main input[type=password]: no click reached the page in 5 s', 'CoffeecApp password: the password field: no click reached the page in 5 s'],
			['layer player-menu', 'player-menu: button[aria-label="Impostazioni"]: the browser cancelled the press', 'Player menu: the button “Impostazioni”: the browser cancelled the press']
		];
		for (const [check, message, title] of cases) assert.equal(plainTitle(check, message), title);
		assert.equal(plainTitle(undefined, 'Not run: The browser did not start: Provisioning failed'), 'Not run: The browser did not start: Provisioning failed', 'one cause of several checks');
		// Ports and pixels do not split a cause.
		assert.equal(problemId('paint home', 'home: covered at 3 of 9 (http://127.0.0.1:1/x)'), problemId('paint home', 'home: covered at 4 of 7 (http://127.0.0.1:2/x)'));
		assert.equal(problemId('paint profile', 'profile: no line can be seen'), problemId('paint profile/exams', 'profile/exams: no line can be seen'), 'one cause on many pages');
	});

	test('a page’s name as the app says it', () => {
		assert.equal(pageWords('elearning_5101_content_folder_510113'), 'Course: folder');
		assert.equal(pageWords('elearning'), 'Courses');
		assert.equal(pageWords('calendar_view_day'), 'Calendar: day');
		assert.equal(pageWords('elearning_5101_assignments'), 'Course: assignments');
	});
});

describe('the report page', () => {
	// As git checks the file out: with CRLF on a Windows checkout, as a runner has it (LF) here.
	const page = (file: string) => readFileSync(fileURLToPath(new URL(`./page/${file}`, import.meta.url)), 'utf8').replaceAll('\r\n', '\n');

	test('loads nothing from elsewhere, and puts what the files say on screen as text only', () => {
		const html = page('index.html');
		// Its own files, and GitHub's public API for the checks as they go: nothing else.
		assert.match(html, /Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; font-src 'self'; connect-src 'self' https:\/\/api\.github\.com; base-uri 'none'; form-action 'none'">/);
		assert.doesNotMatch(html.replace(' https://api.github.com;', ';'), /<script>|<style>|https?:\/\//);
		for (const file of ['page.js', 'guard.js', 'progress.js']) {
			const js = page(file);
			for (const unsafe of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function']) assert.ok(!js.includes(unsafe), `${file}: ${unsafe}`);
		}
		assert.ok(html.indexOf('src="guard.js"') < html.indexOf('src="progress.js"') && html.indexOf('src="progress.js"') < html.indexOf('src="page.js"'), 'the guards first, then the progress');
		assert.deepEqual([...html.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]), PAGE_FILES.filter((f) => f.endsWith('.js')));
	});

	test('takes no address from its files that leads elsewhere', () => {
		const context: { URL: typeof URL; ReportGuard?: Record<string, (...args: unknown[]) => URL | boolean | undefined> } = { URL };
		runInNewContext(page('guard.js'), context);
		const g = context.ReportGuard!;
		const base = 'https://r2.example/web-compatibility/runs/9/2/';
		// The run folder of latest.json and runs.json: a run of this bucket only.
		assert.equal(g.runFolder('../../runs/9/2/'), true);
		for (const folder of ['//evil.example/x/', '\\\\evil.example\\x/', 'https://evil.example/', '../6/runs/2/1/', '../../runs/9/2/../../../pr/6/', '../../runs/x/1/', undefined, 7])
			assert.equal(g.runFolder(folder), false, String(folder));
		// A file of the run: inside its folder, or nothing.
		assert.equal(String(g.runFile('report-a/run/film.mp4', base)), `${base}report-a/run/film.mp4`);
		for (const path of ['../other/x.png', 'a/../../x.png', '/web-compatibility/x', '//evil.example/x', '\\evil.example\\x', 'https://evil.example/x', 'javascript:alert(1)', ''])
			assert.equal(g.runFile(path, base), undefined, path);
		// Links to elsewhere: https only, and GitHub's only on github.com.
		assert.equal(String(g.outside('https://pr-7.example.workers.dev/')), 'https://pr-7.example.workers.dev/');
		for (const url of ['http://pr-7.example/', 'javascript:alert(1)', 'data:text/html,x', 'not an address']) assert.equal(g.outside(url), undefined, url);
		assert.equal(String(g.outside('https://github.com/o/r/actions/runs/9', true)), 'https://github.com/o/r/actions/runs/9');
		for (const url of ['https://github.com.evil.example/o', 'https://evil.example/github.com', 'http://github.com/o']) assert.equal(g.outside(url, true), undefined, url);
		assert.doesNotMatch(page('page.css'), /@import|url\(\s*['"]?https?:/);
	});

	const registry = JSON.parse(page('checks.json'));
	/** progress.js, run as the page runs it. */
	const progressOf = () => {
		const context: { ReportProgress?: any; URL: typeof URL } = { URL };
		runInNewContext(page('progress.js'), context);
		return context.ReportProgress;
	};
	const runOf = (id: number, name: string, status: string, conclusion: string | null = null, minutes = 10) => ({
		id,
		name,
		status,
		conclusion,
		html_url: `https://github.com/o/r/actions/runs/1/job/${id}`,
		started_at: '2026-12-20T10:00:00Z',
		completed_at: status === 'completed' ? new Date(Date.parse('2026-12-20T10:00:00Z') + minutes * 60000).toISOString() : null
	});

	test('names the jobs of the matrix by their groups, as the matrix does', () => {
		const p = progressOf();
		assert.deepEqual([...p.GROUPS], [...GROUPS]);
		for (const t of fullMatrix.slice(0, 20)) assert.equal(p.targetOf(jobName(groupOf(t), t.id)), t.id);
		assert.equal(p.targetOf('Prototypes / opera'), undefined, 'not a target of the matrix');
	});

	test('tells the parts and the devices from the commit’s check runs, the newest of each name', () => {
		const p = progressOf();
		const now = Date.parse('2026-12-20T10:30:00Z');
		const runs = [
			runOf(1, 'Check, test & build', 'completed', 'success'),
			runOf(2, 'Linux / ubuntu-24.04-chrome', 'completed', 'failure'),
			runOf(3, 'Linux / ubuntu-24.04-chrome', 'completed', 'success'),
			runOf(4, 'Windows / windows-2025-msedge', 'in_progress'),
			runOf(5, 'Unit tests', 'queued'),
			runOf(6, 'Some other workflow’s job', 'completed', 'failure')
		];
		const summary = p.summarize(runs, registry, [{ id: 'ubuntu-24.04-chrome', label: 'Chrome · Ubuntu' }, { id: 'windows-2025-msedge', label: 'Edge · Windows' }, { id: 'macos-15-safari', label: 'Safari · macOS' }], now);
		// Read back as plain data: the page's arrays are of another realm.
		const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
		assert.deepEqual(plain(summary.sections.map((s: { id: string; parts: { id: string; state: string }[] }) => [s.id, s.parts.map((x) => [x.id, x.state])])), [
			['web', [['web-checks', 'passed'], ['web-preview', 'waiting'], ['devices-setup', 'waiting'], ['devices', 'running'], ['prototypes', 'waiting'], ['report', 'waiting'], ['gate', 'waiting']]],
			['android', [['android-tests', 'waiting'], ['android-emulator', 'waiting'], ['apks', 'waiting']]]
		], 'by section, every part of a workflow that goes, those GitHub has not started yet waiting; another workflow’s job is no part');
		assert.deepEqual(plain(summary.jobs), { total: 5, done: 2 }, 'every job of the parts counted once, its newest, and a device still waiting for its job; another workflow’s job not');
		assert.deepEqual(plain(summary.devices.list.map((d: { id: string; state: string; minutes?: number }) => [d.id, d.state, d.minutes ?? null])), [['ubuntu-24.04-chrome', 'passed', 10], ['windows-2025-msedge', 'running', 30], ['macos-15-safari', 'waiting', null]]);
		assert.deepEqual([summary.devices.done, summary.devices.total], [1, 3], 'a job run again counts once, its newest');
		assert.equal(summary.done, false);
		const ended = p.summarize(runs.map((r) => ({ ...r, status: 'completed', conclusion: 'success' })), registry);
		assert.equal(ended.done, true);
		assert.deepEqual(plain(ended.sections.map((s: { parts: { id: string }[] }) => s.parts.map((x) => x.id))), [['web-checks', 'devices'], ['android-tests']], 'once a workflow has ended, a part none of whose jobs ran is left out');
	});

	test('a cancelled job is cancelled, not failed; once every job has ended, a device with none is not run, no longer waiting', () => {
		const p = progressOf();
		const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
		const going = [runOf(1, 'Check, test & build', 'completed', 'cancelled'), runOf(2, 'Unit tests', 'in_progress')];
		const devices = [{ id: 'ubuntu-24.04-chrome', label: 'Chrome' }];
		const now = p.summarize(going, registry, devices);
		assert.equal(now.sections.find((s: { id: string }) => s.id === 'web').parts.find((x: { id: string }) => x.id === 'web-checks').state, 'cancelled');
		assert.equal(now.devices.list[0].state, 'waiting', 'while something goes, it may still get its job');
		const over = p.summarize([going[0], runOf(2, 'Unit tests', 'completed', 'success')], registry, devices);
		assert.deepEqual(plain([over.done, over.devices.list[0].state, over.devices.done, over.jobs.total - over.jobs.done]), [true, 'not run', 1, 0]);
		const part = over.sections.find((s: { id: string }) => s.id === 'android').parts[0];
		assert.deepEqual([part.started, part.ended], [Date.parse('2026-12-20T10:00:00Z'), true], 'when its newest job started: results older than that are not its');
	});

	test('a moment with every listed job done is no end while a workflow run goes: the runs say when it ends', () => {
		const p = progressOf();
		const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
		// GitHub lists the previews and the gate only once the checks they need have ended.
		const gap = [runOf(1, 'Web app touched', 'completed', 'success'), runOf(2, 'Check, test & build', 'completed', 'success')];
		const devices = [{ id: 'ubuntu-24.04-chrome', label: 'Chrome' }];
		const going = p.summarize(gap, registry, devices, Date.now(), { ended: false, going: new Set(['web-app.yml']) });
		const web = going.sections.find((x: { id: string }) => x.id === 'web');
		assert.deepEqual(plain(web.parts.map((x: { id: string; state: string }) => [x.id, x.state])).slice(0, 3), [['web-checks', 'passed'], ['web-preview', 'waiting'], ['devices-setup', 'waiting']], 'the jobs not listed yet wait');
		assert.equal(going.devices.list[0].state, 'waiting', 'a device not started is not "not run" while its run goes');
		assert.equal(going.done, false);
		const over = p.summarize(gap, registry, devices, Date.now(), { ended: true, going: new Set() });
		assert.deepEqual([over.done, over.devices.list[0].state], [true, 'not run']);
		assert.deepEqual(plain(over.sections.find((x: { id: string }) => x.id === 'web').parts.map((x: { id: string }) => x.id)), ['web-checks', 'devices'], 'once the run has ended, a part none of whose jobs ran is left out');
	});

	test('the page follows the pull request’s head and its workflow runs, and the end is theirs, the same twice', () => {
		const js = page('page.js');
		assert.match(js, /repos\/\$\{repo\}\/pulls\/\$\{pr\}/, 'the head, which the screenshot bot’s push moves too');
		assert.match(js, /repos\/\$\{repo\}\/actions\/runs\?head_sha=\$\{sha\}&per_page=100/, 'one request for the runs a round');
		assert.match(js, /progress\.planRound\(\{ runs: body\.workflow_runs, sha, before: before\?\.flows, told, open, first: !before, perRound: JOBS_A_ROUND \}\)/, 'the round planned as progress.js does (tested below)');
		assert.match(js, /limit\.counted = \(limit\.counted \?\? 0\) \+ 1;/, 'every answer counted');
		assert.doesNotMatch(js, /if-none-match/i, 'no ETag: a 304 counts all the same without a sign-in');
		assert.match(js, /const ended = flows\.length > 0 \? flows\.every\(\(f\) => f\.status === 'completed' && f\.final\) : handedIn;/, 'no run listed: what was handed in is the truth');
		assert.match(js, /if \(ended && before\?\.ended && before\.mark === mark\) \{\n\s+live\.done = true;/, 'and once more a round later');
		assert.doesNotMatch(js, /check-runs\?/, 'never the jobs of the commit as the end');
	});

	test('plans a round: a run just ended once, of those going all at first and then two, open sections first', () => {
		const p = progressOf();
		const sha = 'a'.repeat(40);
		const run = (id: number, path: string, status: string, o = {}) => ({ id, path: `.github/workflows/${path}`, event: 'pull_request', head_sha: sha, status, conclusion: status === 'completed' ? 'success' : null, updated_at: '2026-12-30T10:00:00Z', run_attempt: 1, ...o });
		// Read back as plain data: the page's arrays are of another realm.
		const ids = (plan: { ask: { id: number }[] }) => JSON.parse(JSON.stringify(plan.ask.map((f) => f.id)));
		const runs = [run(1, 'web-app.yml', 'in_progress'), run(2, 'android-ci.yml', 'in_progress'), run(3, 'codegen.yml', 'in_progress'), run(4, 'landing-page.yml', 'completed'), run(5, 'other.yml', 'completed', { event: 'push' })];
		const first = p.planRound({ runs, sha, first: true });
		assert.deepEqual(ids(first), [4, 1, 2, 3], 'every run at the first look; a push’s run is none of the pull request’s');
		const before = first.flows.map((f: { id: number }, i: number) => ({ ...f, jobs: [{ id: 100 + i, name: 'x', status: 'in_progress' }], asked: 10 + i, final: f.id === 4 ? '1|2026-12-30T10:00:00Z' : undefined }));
		const next = p.planRound({ runs, sha, before, open: new Set(['codegen.yml']), perRound: 2 });
		assert.deepEqual(ids(next), [3, 1], 'the open section’s run first, then the one asked for longest ago; the finished one not again');
		// A run that has ended between two looks, its parts' results all handed in: nothing asked, and its
		// jobs as last seen (still going) dropped, so that none of them stays "Running".
		const over = p.planRound({ runs: [run(1, 'web-app.yml', 'completed', { updated_at: '2026-12-30T11:00:00Z' })], sha, before, told: (f: { path: string }) => f.path === 'web-app.yml' });
		assert.deepEqual([ids(over), JSON.parse(JSON.stringify(over.flows[0].jobs)), over.flows[0].final], [[], [], '1|2026-12-30T11:00:00Z']);
		const notTold = p.planRound({ runs: [run(1, 'web-app.yml', 'completed', { updated_at: '2026-12-30T11:00:00Z' })], sha, before });
		assert.deepEqual(ids(notTold), [1], 'without its results, its jobs once, as they ended');
	});

	test('draws every part at once, waiting, before GitHub’s first answer; the bar counts the rows the chips count', () => {
		const p = progressOf();
		const before = p.summarize([], registry, [], Date.now(), { ended: false, going: new Set(registry.sections.map((x: { workflow: string }) => x.workflow)) });
		const parts = before.sections.flatMap((x: { parts: { id: string; state: string }[] }) => x.parts).filter((x: { id: string }) => x.id !== 'devices');
		assert.ok(parts.length >= 10 && parts.every((x: { state: string }) => x.state === 'waiting'), JSON.stringify(parts));
		const js = page('page.js');
		assert.match(js, /: live\.sha && !live\.why\n\s+\? \{ \.\.\.progress\.summarize\(\[\], state\.registry, deviceIds\(state\.report\), Date\.now\(\), \{ ended: false, going: new Set\(state\.registry\.sections\.map\(\(x\) => x\.workflow\)\) \}\), guess: true \}/, 'before the first answer');
		assert.match(js, /const rows = rowStates\(sections\);\n\s+const j = \{ total: rows\.length, done: rows\.filter\(\(k\) => k !== 'running' && k !== 'waiting'\)\.length \};/, 'the bar’s count');
		assert.equal((js.match(/= rowStates\(sections\);/g) ?? []).length, 2, 'the chips and the bar from the same rows');
	});

	test('reads what is written beside the page again each round: the report once the devices start, the previews’ links', () => {
		// Seen on #222: the report (latest.json) and the previews' links came after the page was opened, and
		// an open tab never read them; a built preview's tile went away until then.
		const js = page('page.js');
		assert.match(js, /if \(!live\.done\) live\.timer = setTimeout\(poll, wait\);\n\t\trender\(\);\n(?:\t\t\/\/.*\n)+\t\tload\(\)\.then\(render, \(\) => undefined\);\n\t\}/, 'each round ends by reading R2 again');
		assert.match(js, /part\.state === 'passed' \? 'Being published' : 'Being built'/, 'a built preview keeps its tile until its link is read');
		assert.match(js, /\(part\.state === 'passed' && live\.sha && !live\.data\?\.ended\)/, 'while the checks go only: a link that never came shows no tile');
		assert.match(js, /await Promise\.all\(\n\t+wanted\.map\(async \(f\) => \{/, 'the runs’ jobs asked for side by side');
	});

	test('the page’s icons are the app’s own, made from its one file: the mark, and the tab’s with a dot for each state', async () => {
		// @ts-expect-error: plain JavaScript, run by the pull request page's action too.
		const { FAVICON, icons } = await import('./page/icons.mjs');
		const favicon = readFileSync(FAVICON, 'utf8');
		const made = icons(favicon) as Record<string, string>;
		assert.deepEqual(Object.keys(made), ['icon.svg', 'icon-passed.svg', 'icon-failed.svg', 'icon-running.svg']);
		assert.equal(made['icon.svg'], favicon.trim(), 'the mark is the app’s icon as it is');
		for (const state of ['passed', 'failed', 'running']) assert.ok(made[`icon-${state}.svg`].startsWith(favicon.trim().slice(0, -6)) && /<circle [^>]+r="9\.108"/.test(made[`icon-${state}.svg`]), state);
		// No copy of it beside the page: the page's icons come only from icons.mjs.
		assert.ok(!readdirSync(fileURLToPath(new URL('./page/', import.meta.url))).some((f) => f.endsWith('.svg')));
		assert.match(page('index.html'), /<img class="mark" src="icon\.svg" alt="" width="26" height="26">/);
		assert.match(page('index.html'), /<link rel="icon" id="icon" href="icon-running\.svg" type="image\/svg\+xml">/);
	});

	test('every file the page names is there where it is written: by publish’s writePage, upload’s list and the action', () => {
		const html = page('index.html');
		const named = [...html.matchAll(/\s(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]).filter((f) => !f.startsWith('./') && f !== '');
		assert.ok(named.includes('icon.svg') && named.includes('icon-running.svg') && named.includes('page.css'), named.join(', '));
		// The page's list is what upload.ts puts and the action puts (workflow.test.ts holds the action to it).
		for (const f of named) assert.ok((PAGE_FILES as readonly string[]).includes(f), `${f} is one of the page's files`);
		// writePage writes each of them, the icons made from the app's.
		const dir = mkdtempSync(join(tmpdir(), 'page-files-'));
		try {
			writePage(dir, { devices: [] } as unknown as Parameters<typeof writePage>[1], new Map());
			for (const f of named) assert.ok(existsSync(join(dir, f)) && readFileSync(join(dir, f)).length > 0, f);
			assert.match(readFileSync(join(dir, 'icon.svg'), 'utf8'), /^<svg[\s\S]*<\/svg>$/);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
		// Should the mark not load all the same, the bar shows no broken picture.
		assert.match(page('page.js'), /if \(mark\?\.complete && !mark\.naturalWidth\) noMark\(\);\n\s+else mark\?\.addEventListener\('error', noMark\);/);
		assert.match(page('page.css'), /\.mark\[hidden\] \{ display: none; \}/);
	});

	test('the page has the name of the bot’s link to it', () => {
		const html = page('index.html');
		assert.match(html, /<title>CI Checks &amp; Builds<\/title>/);
		assert.match(html, /<span>CI Checks &amp; Builds<\/span>/);
		assert.equal(LINK_TEXT, 'CI Checks & Builds');
		assert.match(page('page.js'), /`\$\{v\.title\} · \$\{pr !== undefined \? `#\$\{pr\} · ` : ''\}CI Checks & Builds`/);
	});

	test('paces by the next round, not by the first look’s many: one tab, an hour, a round every few minutes', () => {
		const p = progressOf();
		const hour = 3600_000;
		let remaining = 60;
		const gaps: number[] = [];
		let round = 7; // the first look: the head, the runs, five runs' jobs
		for (let t = 0; t < hour; round = 4) {
			assert.ok(remaining >= round, `${remaining} left for a round of ${round}`);
			remaining -= round;
			const wait = p.nextPoll({ remaining, reset: hour, perPoll: 4, now: t });
			gaps.push(wait);
			t += wait;
		}
		assert.ok(Math.max(...gaps) <= 8 * 60_000, `gaps ${gaps.map((g) => Math.round(g / 60000)).join(', ')} min`);
	});

	test('a full set on a pull request stays quick: 480 jobs and 280 devices summed up in a few milliseconds', () => {
		const p = progressOf();
		const devices = Array.from({ length: 280 }, (_, i) => ({ id: `t${i}`, label: `Device ${i}` }));
		const runs = [...devices.map((d, i) => runOf(i + 1, `Linux / ${d.id}`, i % 3 ? 'completed' : 'in_progress', i % 3 ? 'success' : null)), ...Array.from({ length: 200 }, (_, i) => runOf(1000 + i, `Prototypes / p${i}`, 'completed', 'success'))];
		const started = performance.now();
		for (let i = 0; i < 10; i++) p.summarize(runs, registry, devices, Date.now(), { ended: false, going: new Set(['web-app.yml']) });
		const each = (performance.now() - started) / 10;
		// About 3.5 ms on a PC; the bound leaves room for a busy runner.
		assert.ok(each < 40, `${each.toFixed(1)} ms a summary`);
	});

	test('before GitHub’s first answer, a part with results handed in shows them, not a guess; without them, it waits', () => {
		const p = progressOf();
		const handed = { state: 'passed', at: 5, failures: [] };
		const guessed = { id: 'android-tests', state: 'waiting', ended: false };
		assert.deepEqual(JSON.parse(JSON.stringify(p.partNow({ live: guessed, handed, guess: true }))), { result: handed }, 'the results stand');
		assert.deepEqual(JSON.parse(JSON.stringify(p.partNow({ live: guessed, guess: true }))), { now: guessed }, 'nothing handed in: the guess, waiting');
		// GitHub's word: results only once the jobs have ended, as they ended, and handed in after the newest job started.
		assert.equal(p.partNow({ live: { state: 'running', ended: false }, handed }).result, undefined);
		assert.equal(p.partNow({ live: { state: 'passed', ended: true, started: 1 }, handed }).result, handed);
		assert.equal(p.partNow({ live: { state: 'passed', ended: true, started: 9 }, handed }).result, undefined, 'an earlier run’s');
		assert.equal(p.partNow({ live: { state: 'failed', ended: true }, handed }).result, undefined, 'not as it ended');
		// And the page guesses nothing once GitHub has refused or could not be reached.
		assert.match(page('page.js'), /: live\.sha && !live\.why\n\s+\? \{ \.\.\.progress\.summarize\(\[\]/);
	});

	test('reads everything beside the page before using any of it: a failure half way keeps what the page has', async () => {
		const p = progressOf();
		const here = new URL('https://r2.example/web-compatibility/pr/9/');
		const sha = 'a'.repeat(40);
		const files: Record<string, unknown> = {
			'latest.json': { folder: '../../runs/7/1/' },
			'runs.json': { runs: [{ run: '7', attempt: '1', folder: '../../runs/7/1/' }] },
			'../../runs/7/1/report.json': { version: 1, sha, state: 'done', devices: [] },
			'links/head.json': { sha, pr: 9, at: 1 },
			'links/web.json': { live: 'https://pr-9.example/', sha },
			'checks.json': JSON.parse(page('checks.json'))
		};
		const get = (fail: string[] = [], cut: string[] = []) => async (url: URL, required?: boolean) => {
			const key = Object.keys(files).find((k) => new URL(k, here).href === url.href);
			if (fail.some((f) => url.href.endsWith(f))) throw Error('unreachable');
			if (cut.some((f) => url.href.endsWith(f))) return undefined; // no JSON: as maybe() reads it
			if (!key) {
				if (required) throw Error('404');
				return undefined;
			}
			return JSON.parse(JSON.stringify(files[key]));
		};
		const runFolder = (f: string) => /^\.\.\/\.\.\/runs\/\d+\/\d+\/$/.test(f);
		const read = await p.readBeside({ here, get: get(), runFolder });
		assert.deepEqual([read.report.sha, read.head.sha, Object.keys(read.links).join(), read.registryMissing, read.pr], [sha, sha, 'web', false, true]);
		// Any failure but a 404 throws, so that the page keeps what it shows (a lost network, R2 not answering).
		for (const failing of ['latest.json', 'links/web.json', 'checks.json', 'report.json']) await assert.rejects(p.readBeside({ here, get: get([failing]), runFolder }), /unreachable/, failing);
		// A list of checks cut off reads as missing: the page says so, never "All passed".
		assert.equal((await p.readBeside({ here, get: get([], ['checks.json']), runFolder })).registryMissing, true);
		// And page.js puts the read in place only once all of it is read.
		assert.match(page('page.js'), /const read = await progress\.readBeside\([\s\S]{0,1200}Object\.assign\(state, read\);/);
		assert.match(page('page.js'), /if \(answer\.status === 404\) return undefined;\n\s+if \(!answer\.ok\) throw Error/);
	});

	test('asks again only the pages of a run’s jobs that held one not ended, and its last, where new ones come', () => {
		const p = progressOf();
		const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
		assert.deepEqual(plain(p.pagesToAsk([2, 4], 5)), [2, 4, 5]);
		assert.deepEqual(plain(p.pagesToAsk([], 3)), [3], 'all ended: the last page only');
		assert.deepEqual(plain(p.pagesToAsk([5], 5)), [5]);
		// The page keeps the jobs of the pages not asked, and takes the jobs by id (GitHub lists them so).
		const js = page('page.js');
		assert.match(js, /const pages = progress\.jobPages\(f\);/);
		assert.match(js, /\[\.\.\.kept\.values\(\)\]\.map\(\(j\) => got\.get\(j\.id\) \?\? j\)/);
		assert.match(js, /page <= 10/, 'up to a thousand jobs a run');
	});

	test('over two rounds a run going asks again only its pages with a job not ended; a new attempt asks them all', () => {
		const p = progressOf();
		const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
		const sha = 'b'.repeat(40);
		const run = (attempt: number, status = 'in_progress') => ({ id: 7, path: '.github/workflows/web-app.yml', event: 'pull_request', head_sha: sha, status, conclusion: null, updated_at: `2026-12-30T1${attempt}:00:00Z`, run_attempt: attempt });
		// The first look: all pages; then, as page.js keeps them, its jobs, which pages held one not ended, how many.
		const first = p.planRound({ runs: [run(1)], sha, first: true });
		assert.equal(p.jobPages(first.ask[0]), undefined, 'all of them');
		const seen = first.flows.map((f: object) => ({ ...f, jobs: [{ id: 1, status: 'completed', page: 1 }, { id: 300, status: 'in_progress', page: 3 }], open: [3], pages: 5 }));
		const second = p.planRound({ runs: [run(1)], sha, before: seen });
		assert.deepEqual(plain(p.jobPages(second.ask[0])), [3, 5], 'its open page and its last: 4 requests, not 7');
		assert.equal(second.flows[0].jobs.length, 2, 'the jobs of the pages not asked kept');
		// "Run failed jobs again": attempt 2 has new jobs; what attempt 1 showed is not carried.
		const again = p.planRound({ runs: [run(2)], sha, before: seen });
		assert.deepEqual([p.jobPages(again.ask[0]), plain(again.flows[0].jobs)], [undefined, []]);
	});

	test('the first look tries again by itself when what is beside the page cannot be read', () => {
		assert.match(page('page.js'), /const first = \(wait\) =>\n\t\tload\(\)\.then\(render, \(\) => \{[\s\S]{0,240}setTimeout\(\(\) => first\(60_000\), wait\);\n\t\t\}\);\n\tfirst\(5_000\);/);
	});

	test('one full set on every pull request: no word of a small set; a device not run again is not waited for', () => {
		const js = page('page.js');
		for (const gone of [/not-in-run/, /Not in this run/, /small set/i, /in the full set/, /\bunchosen\b/, /selection === 'all'/]) assert.doesNotMatch(js, gone, String(gone));
		assert.doesNotMatch(page('page.css'), /\.left-|unchosen/);
		// A device whose results are an earlier run's (reused) has no job in this run: GitHub is not asked of it.
		assert.match(js, /const deviceIds = \(r\) => \(r && r\.sha === live\.sha \? r\.devices\.filter\(\(d\) => !d\.reused\)/);
		assert.match(js, /'Not run again: its files were the same as in an earlier run, whose results stand\. '/);
		const p = progressOf();
		// The progress counts only the devices GitHub has a job of: a reused one is not "waiting".
		const devices = [{ id: 'ubuntu-24.04-chrome', label: 'Chrome' }];
		const summary = p.summarize([runOf(1, 'Linux / ubuntu-24.04-chrome', 'in_progress')], registry, devices, Date.now(), { ended: false, going: new Set(['web-app.yml']) });
		assert.deepEqual([summary.devices.total, summary.devices.waiting], [1, 0]);
		// The hand-checked device stays a row of its platform, in no chip.
		assert.match(js, /const byHand = view\.state \? \[\] : byHandOf\(r\)\.filter\(finds\);/);
	});

	test('each build stands in the step that makes it, an older one marked with its commit; headings count the rows', async () => {
		const p = progressOf();
		const here = new URL('https://r2.example/web-compatibility/pr/9/');
		const newer = 'c'.repeat(40);
		const older = 'd'.repeat(40);
		const files: Record<string, unknown> = {
			'links/head.json': { sha: newer, pr: 9, at: 2 },
			'links/landing.json': { url: 'https://pr-9-landing.example/', sha: newer },
			'links/android.json': { demo: { url: 'https://r2.example/a.apk' }, sha: older },
			'checks.json': JSON.parse(page('checks.json'))
		};
		const get = async (url: URL) => {
			const key = Object.keys(files).find((k) => new URL(k, here).href === url.href);
			return key ? JSON.parse(JSON.stringify(files[key])) : undefined;
		};
		// The report in hand is the commit before's (a push since): the landing page built for the newest is not "older".
		files['latest.json'] = { folder: '../../runs/7/1/' };
		files['../../runs/7/1/report.json'] = { version: 1, sha: older, state: 'done', devices: [] };
		const read = await p.readBeside({ here, get, runFolder: (f: string) => /^\.\.\/\.\.\/runs\/\d+\/\d+\/$/.test(f) });
		assert.deepEqual([read.links.landing.older, read.links.android.older], [false, true]);
		const js = page('page.js');
		// No row of tiles: each build in its step, the web app's two at the previews, the APKs at theirs, the landing page at its own.
		assert.doesNotMatch(js, /class: 'tiles?\b|function previews\(/);
		assert.deepEqual([...js.matchAll(/^\t\t'?([\w-]+)'?: \[(?:\n\t\t\t)?\{ name: '([^']+)'/gm)].map((m) => [m[1], m[2]]), [
			['web-preview', 'Web app'],
			['apks', 'Android demo'],
			['landing', 'Landing page']
		]);
		// Older than the commit shown, at once (a push seen while the page is open too, before R2 is read again): still to be opened, marked with its commit.
		assert.match(js, /const shownSha = state\.head\?\.sha \?\? state\.report\?\.sha;/);
		assert.match(js, /const older = typeof link\.sha === 'string' && !!shownSha && link\.sha !== shownSha;/);
		assert.match(js, /`From \$\{link\.sha\.slice\(0, 7\)\}`/);
		assert.match(js, /if \(live\.sha && live\.sha !== sha\) state\.pushed = sha;/, 'a push seen while open, said in the head');
		// A folded section still shows the steps that make something, with what they made.
		assert.match(js, /const visible = unfolded \? ordered : ordered\.filter\(\(x\) => x\.builds\);/);
		// Each thing counted once: a heading counts its steps as the chips do (not the part that sums them up
		// unless it alone failed, nor the devices' row, whose devices their own block counts), and shows no other.
		assert.match(js, /const all = section\.parts\.filter\(counted\)\.map\(\(p\) => p\.state\);/);
		assert.match(js, /\.filter\(\(p\) => counted\(p\) && shown\(view, `\$\{section\.label\} \$\{p\.label\}`, FILTER\[p\.state\]\)\)/);
		// The two sentences of the progress card, each where it applies, not as a card of their own.
		assert.doesNotMatch(js, /Devices start once the web checks pass\./);
		assert.match(js, /'Start once the web checks pass'/);
		assert.match(js, /going \? 'Problems, pictures and films come with the report, at the end\.' : ''/);
	});

	test('a redraw leaves the reader where they were: in the table, in the chips, in the search beside an open sheet', () => {
		const js = page('page.js');
		// The place in the devices' table and in the line of chips, kept; a chip just chosen in sight.
		assert.match(js, /const kept = \['\.matrix-box', '\.chips'\]\.map\(/);
		assert.match(js, /if \(el\) Object\.assign\(el, \{ scrollTop: top, scrollLeft: left \}\);/);
		assert.match(js, /main\.replaceChildren\(\.\.\.blocks\.filter\(Boolean\)\);\n\t\tif \(window\.scrollY !== y\) window\.scrollTo\(0, y\);/, 'the page’s own place');
		assert.match(js, /el\.focus\(\{ preventScroll: true \}\);/, 'the focus given back without scrolling');
		// Beside the page (from 1920) Close takes the focus only when the sheet has just opened; where it lies
		// is chosen again when the window crosses 1920; its opener is the control outside it pressed last.
		assert.match(js, /if \(!sheet\.contains\(doc\.activeElement\) && \(fresh \|\| !docks\.matches\)\) doc\.getElementById\('sheet-close'\)\.focus\(\);/);
		assert.match(js, /docks\.addEventListener\('change', placeSheet\);/);
		assert.match(js, /if \(\(sheet\.hidden \|\| openId !== id\) && !sheet\.contains\(doc\.activeElement\)\) opener = pressed \?\? doc\.activeElement\?\.dataset\?\.key \?\? /);
		// Over the page, everything beside the sheet out of reach (Safari's Tab passes a guard); in reach again before the focus goes back.
		assert.match(js, /const reach = \(open\) => behind\(\)\.forEach\(\(el\) => \(el\.inert = !open\)\);/);
		assert.match(js, /reach\(true\);\n\t\t\/\/ Back to the control that opened it, drawn anew since by its key, and in sight\.\n\t\tif \(opener\) focusKey\(opener, true\);/);
		assert.match(js, /if \(scroll\) el\.scrollIntoView\(\{ block: 'nearest' \}\);/);
		assert.match(page('page.css'), /main \[data-key\] \{ scroll-margin: 76px 0 16px; \}/, 'below the top bar');
		// A device waiting and one running whose areas are not known look alike, empty and quiet: no field of
		// theirs has the colour of work; "Running" is said once, by its State.
		assert.match(js, /\? \{ cls: 'pending', text: '', label: `\$\{STATE_WORD\[stateOf\(d\)\]\.toLowerCase\(\)\}, no result yet` \}/);
		assert.doesNotMatch(js, /cls: 'running', text: '…'/);
		assert.doesNotMatch(page('page.css'), /\.cell\.running|\.bar \.running/);
		// In the strips too, nothing to check there (a thin line) is not drawn as no result yet (an empty field).
		assert.match(page('page.css'), /\.bar \.none \{ height: 2px; background: var\(--hairline-strong\); \}/);
		// The row opened brought into sight: the one of its controls the page shows (table or strips).
		assert.match(js, /\.find\(\(x\) => x\.getClientRects\(\)\.length\)\?\.scrollIntoView\(\{ block: 'center' \}\)/);
		assert.match(js, /if \(!docked && !sheet\.contains\(doc\.activeElement\)\) doc\.getElementById\('sheet-close'\)\.focus\(\);/);
		// The devices' heading keeps the focus its row gives it; the tabs' panels are panels.
		assert.match(js, /h\('h2', \{ id: 'devices-title', tabindex: '-1', 'data-key': 'devices-title' \}/);
		assert.match(js, /role: tabs \? 'tabpanel' : undefined/);
		// The State column in sight however long the names, and the table as strips below its own room.
		const css = page('page.css');
		assert.match(css, /\.matrix td\.total, \.matrix thead th:last-child \{ position: sticky; right: 0;/);
		assert.match(css, /@container \(width < 54em\) \{ \.matrix-box, \.legend \{ display: none; \} \.device-list \{ display: grid; \} \}/);
		// The commit before's devices quieter without losing contrast: no opacity.
		assert.match(css, /\.devices-card\.older \.devices-body \{ filter: saturate\(0\.15\); \}/);
	});

	test('in the web app’s own style: its tokens as tokens.css has them, its two faces from its own fonts', () => {
		const css = page('page.css');
		const tokens = readFileSync(fileURLToPath(new URL('../../../packages/styles/src/tokens.css', import.meta.url)), 'utf8').replaceAll('\r\n', '\n');
		// Every colour, type, space, radius and motion value of the app's first two :root blocks, the same here.
		const declared = (text: string) => new Map([...text.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1], m[2].replace(/\s+/g, ' ').trim()]));
		const app = declared(tokens.split('@media (color-gamut: p3)')[0].split(/\[data-palette='oceano'\]/)[0] + tokens.split('/* Type.')[1].split('--gutter: 16px;')[0]);
		const ours = declared(css);
		assert.ok(app.size > 120, String(app.size));
		for (const [name, value] of app) assert.equal(ours.get(name), value, name);
		// The faces beside the page, the app's own files; nothing from elsewhere.
		const urls = [...css.matchAll(/url\('([^']+)'\)/g)].map((m) => m[1]);
		assert.deepEqual(urls, ['instrument-sans.woff2', 'newsreader.woff2']);
		for (const f of urls) assert.ok((PAGE_FILES as readonly string[]).includes(f), f);
		for (const [file, app] of Object.entries(FONTS)) assert.ok(pageFile(file as (typeof PAGE_FILES)[number]).equals(readFileSync(fileURLToPath(new URL(`../../../apps/consumer/static/fonts/${app}`, import.meta.url)))), file);
		// No title block: the pull request and commit in the top bar, the state in the tab, the chips, and a heading for screen readers.
		assert.match(page('page.js'), /return h\('h1', \{ class: 'sr', id: 'verdict-title', text:/);
		assert.match(page('index.html'), /<p class="where" id="where"><\/p>/);
		// Motion stilled where asked.
		assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\n\t\*, ::before, ::after \{ animation-duration: 0s !important;/);
	});

	test('never says all passed without the list of checks', () => {
		const js = page('page.js');
		assert.match(page('progress.js'), /registryMissing: !whole/);
		assert.match(js, /if \(state\.registryMissing\) return \{ cls: 'running', title: 'Checks not loaded'/);
		assert.match(js, /if \(!parts\.some\(counted\) && !countedDevices\(sections\)\?\.devices\.length\) return \{ cls: 'running', title: 'Nothing has run yet'/);
	});

	test('a job of a called workflow is its caller’s; one skipped does not take the place of one that ran', () => {
		const p = progressOf();
		const plain = (x: unknown) => JSON.parse(JSON.stringify(x));
		const prototypes = (state: string) => p.summarize([runOf(1, 'Prototypes / opera', 'completed', state), runOf(2, 'Prototypes / chrome', 'completed', 'success')], registry).sections[0].parts.find((x: { id: string }) => x.id === 'prototypes')?.state;
		assert.equal(prototypes('failure'), 'failed');
		assert.equal(prototypes('success'), 'passed');
		// After a merge, the cleanup run of the same commit lists the other jobs skipped.
		const merged = p.summarize([runOf(1, 'Check, test & build', 'completed', 'success'), runOf(9, 'Check, test & build', 'completed', 'skipped')], registry);
		assert.deepEqual(plain(merged.sections[0].parts.map((x: { id: string; state: string }) => [x.id, x.state])), [['web-checks', 'passed']]);
	});

	test('after the limit is used up, asks again at its reset, not later, and says so; unreachable, five minutes on', () => {
		const p = progressOf();
		const now = 0;
		const reset = 50 * 60_000;
		const limited = p.afterAsk({ outcome: 'limited', remaining: 0, reset, perPoll: 1, now });
		assert.deepEqual(JSON.parse(JSON.stringify(limited)), { wait: reset + 5000, why: 'limited' }, 'the reset’s wait, never doubled');
		assert.match(p.WHY.limited, /^GitHub's hourly limit for this address is used up: the checks are asked for again at$/);
		const offline = p.afterAsk({ outcome: 'unreachable', perPoll: 1, now });
		assert.deepEqual(JSON.parse(JSON.stringify(offline)), { wait: 2 * p.EVERY, why: 'unreachable' });
		assert.match(p.WHY.unreachable, /^GitHub could not be reached: asked again at$/);
		assert.equal(p.afterAsk({ outcome: 'refused', perPoll: 1, now }).why, 'refused');
		assert.deepEqual(JSON.parse(JSON.stringify(p.afterAsk({ outcome: 'answered', remaining: 60, reset, perPoll: 1, now }))), { wait: p.EVERY });
	});

	test('the page says why it has no newer answer, and asks again when the network is back and the wait is over', () => {
		const js = page('page.js');
		assert.match(js, /window\.addEventListener\('online', \(\) => again\(live\.why === 'unreachable'\)\)/, 'at once after GitHub could not be reached');
		assert.match(js, /\(now \|\| Date\.now\(\) >= live\.due\)\) poll\(\)/, 'else once the wait is over');
		assert.match(js, /progress\.WHY\[live\.why\]\} \$\{clock\(live\.due\)\}/, 'the reason and the time of the next ask');
		assert.match(js, /\(answer\.status === 403 \|\| answer\.status === 429\) && limit\.remaining === 0 \? 'limited'/);
		assert.doesNotMatch(js, /\* \(live\.failed \? 2 : 1\)/, 'no wait doubled on top of the reset');
	});

	test('counts only the report’s devices while the run goes, when the report names them', () => {
		const p = progressOf();
		const runs = [runOf(1, 'Linux / ubuntu-24.04-chrome', 'completed', 'success'), runOf(2, 'Linux / not-in-the-report', 'in_progress')];
		const summary = p.summarize(runs, registry, [{ id: 'ubuntu-24.04-chrome', label: 'Chrome' }]);
		assert.deepEqual([summary.devices.total, summary.devices.done], [1, 1]);
		assert.equal(p.summarize(runs, registry).devices.total, 2, 'without a report, every job of the matrix');
	});

	test('one open tab never uses up a visitor’s 60 requests an hour, every answer counted, a 304 too', () => {
		const p = progressOf();
		const hour = 3600_000;
		// A round of 7 (the head, the runs, five runs' jobs) or of 8 (Web App's jobs in two pages): GitHub
		// lowers what is left by each answer, 304s included, over a full hour.
		for (const perPoll of [7, 8]) {
			let remaining = 60;
			let used = 0;
			const gaps: number[] = [];
			for (let t = 0; t < hour; ) {
				assert.ok(remaining >= perPoll, `a round of ${perPoll} at ${t / 60000} min with ${remaining} left`);
				remaining -= perPoll;
				used += perPoll;
				const wait = p.nextPoll({ remaining, reset: hour, perPoll, now: t });
				gaps.push(wait);
				t += wait;
			}
			assert.ok(used <= p.HOURLY - p.SPARE, `a round of ${perPoll}: ${used} requests in the hour, ${p.SPARE} spared for the others`);
			// Spread over the hour, not spent early and then silent: no gap longer than a quarter of an hour.
			assert.ok(Math.max(...gaps) <= hour / 4 && Math.max(...gaps) - Math.min(...gaps) <= 60_000, `a round of ${perPoll}: gaps ${gaps.map((g) => Math.round(g / 60000)).join(', ')} min`);
		}
		// Another tab behind the same address has used most: the wait reaches the reset.
		assert.equal(p.nextPoll({ remaining: 18, reset: hour, perPoll: 4, now: 0 }), hour + 5000);
	});

	test('asks GitHub at most every 150 s, less often as the hour’s requests run out, and never past them', () => {
		const p = progressOf();
		const now = 0;
		const hour = 3600_000;
		assert.equal(p.nextPoll({ remaining: 60, reset: hour, perPoll: 1, now }), 150_000, 'plenty left');
		assert.equal(p.nextPoll({ remaining: NaN, reset: NaN, perPoll: 1, now }), 150_000, 'no answer about the limit');
		// 20 left, 15 spared for the others behind the same address: 5 polls in the hour.
		assert.equal(p.nextPoll({ remaining: 20, reset: hour, perPoll: 1, now }), hour / 5);
		assert.equal(p.nextPoll({ remaining: 20, reset: hour, perPoll: 2, now }), hour / 2);
		assert.equal(p.nextPoll({ remaining: 15, reset: hour, perPoll: 1, now }), hour + 5000, 'nothing to spare: after the reset');
	});

	test('a QR code of a preview reads back as its address', () => {
		const url = 'https://pr-214-live.example.workers.dev/';
		const { size, data } = encode(url, { ecc: 'M', border: 2 });
		// The code's modules as a picture, 4 pixels each, read by another library.
		const scale = 4;
		const width = size * scale;
		const pixels = new Uint8ClampedArray(width * width * 4);
		for (let y = 0; y < width; y++)
			for (let x = 0; x < width; x++) {
				const dark = data[Math.floor(y / scale)][Math.floor(x / scale)];
				pixels.set(dark ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * width + x) * 4);
			}
		assert.equal(jsQR(pixels, width, width)?.data, url);
		const svg = qrSvg(url);
		assert.match(svg, /^<svg[^>]*xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
		assert.doesNotMatch(svg, /<script|on\w+=|href=/, 'a picture only');
		assert.equal(qrFile(url), qrFile(url));
		assert.match(qrFile(url), /^qr\/[0-9a-f]{16}\.svg$/);
		assert.deepEqual(addresses({ live: url, demo: 'http://plain.example/', sha: 'x' }), [url], 'https only');
		assert.deepEqual(addresses({ demo: { url }, dev: { url: `${url}dev.apk` } }), [url, `${url}dev.apk`]);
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
			'/repos/o/r/actions/runs/10': run,
			'/repos/o/r/actions/runs/11': run,
			'/repos/o/r/issues/7/comments': comment ? [{ id: 1, body: comment, user: { login: 'github-actions[bot]', type: 'Bot' } }] : []
		});
	beforeEach(() => {
		root = copy('publish-');
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	test('uploads what the reports refer to, once each, under the run’s keys, then the page; the pull request’s page shows it', async () => {
		const s3 = mockedS3();
		const gh = github();
		const result = await publish({ root, env: env(root), store: s3.store, fetcher: gh.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const puts = s3.sent.filter((s) => s.command === 'PutObjectCommand');
		const run = 'web-compatibility/runs/9/2/';
		const once = puts.filter((p) => p.input.IfNoneMatch === '*' && String(p.input.Key).startsWith(run)).map((p) => p.input.Key as string);
		assert.deepEqual(
			once.sort(),
			[
				'report-android-35-chrome-phone/0/ctrf.json',
				'report-android-35-chrome-phone/0/films/002-dialog.mp4',
				'report-android-35-chrome-phone/1/ctrf.json',
				'report-ios-18.5-iphone-16/run/ctrf.json',
				'report-ubuntu-24.04-chrome/run/ctrf.json',
				'report-ubuntu-24.04-chrome/run/evidence/003-dialog.json',
				'report-ubuntu-24.04-chrome/run/evidence/003-dialog.png',
				'report-ubuntu-24.04-chrome/run/film.mp4'
			].map((p) => run + p),
			'run files are written once'
		);
		const film = puts.find((p) => String(p.input.Key).endsWith('/film.mp4'))!.input;
		assert.equal(film.ContentType, 'video/mp4');
		assert.equal(film.CacheControl, 'public, max-age=31536000, immutable');
		const page = puts.filter((p) => !once.includes(p.input.Key as string)).map((p) => [p.input.Key as string, p.input.ContentType as string]);
		const runPage = page.filter(([k]) => k.startsWith(run));
		assert.deepEqual(runPage.slice(0, PAGE_FILES.length).map(([k]) => k), PAGE_FILES.map((f) => run + f));
		assert.deepEqual(runPage.slice(0, 2), [[`${run}index.html`, 'text/html; charset=utf-8'], [`${run}page.css`, 'text/css; charset=utf-8']]);
		assert.ok(runPage.slice(2, 5).every(([, type]) => type === 'text/javascript; charset=utf-8'));
		assert.equal(runPage.at(-1)![0], `${run}report.json`, 'report.json last, once the devices’ files are there');
		assert.equal(runPage.filter(([k]) => k.startsWith(`${run}devices/`)).length, 7);
		assert.deepEqual(
			page.filter(([k]) => k.startsWith('web-compatibility/pr/7/')).map(([k]) => k),
			[...PAGE_FILES, 'runs.json', 'latest.json', 'qr.json'].map((f) => `web-compatibility/pr/7/${f}`)
		);
		assert.equal(result.posted, true);
		assert.equal(result.page, 'https://r2.example/web-compatibility/pr/7/index.html');
		const latest = JSON.parse(s3.objects.get('web-compatibility/pr/7/latest.json')!.body.toString());
		assert.deepEqual([latest.run, latest.attempt, latest.sha, latest.folder, latest.state], ['9', '2', 'head1234567', '../../runs/9/2/', 'done']);
		const report = JSON.parse(readFileSync(join(root, 'report.json'), 'utf8'));
		assert.equal(report.sha, 'head1234567', 'the PR’s head, not the merge commit');
		assert.deepEqual(JSON.parse(s3.objects.get(`${run}report.json`)!.body.toString()), report);
		const places = report.problems.flatMap((p: { places: { film?: string; at?: number }[] }) => p.places);
		assert.ok(places.some((at: { film?: string; at?: number }) => at.film === 'report-ubuntu-24.04-chrome/run/film.mp4' && at.at === 123));
		assert.doesNotMatch(JSON.stringify(report), /003-map/, 'an empty film is not linked');
		assert.ok(!existsSync(join(root, 'comment.md')));
		assert.ok(Durations.safeParse(JSON.parse(readFileSync(join(root, 'durations.json'), 'utf8'))).success);
	});

	test('reading the artifacts itself, uploads and links the same files as with all of them unpacked', async () => {
		const whole = mockedS3();
		await publish({ root, env: env(root), store: whole.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const data = (dir: string) => ({ ...JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')), published: 0 });
		const report = data(root);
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
			const s3 = mockedS3();
			await publish({
				root: own, env: env(own), store: s3.store, fetcher, targets, today: TODAY, durationsFile: join(own, 'none.json'),
				download: { unpack: async (archive, into) => cpSync(join(fixtures, readFileSync(archive, 'utf8')), into, { recursive: true }) }
			});
			const keys = (s: typeof s3) => s.sent.filter((c) => c.command === 'PutObjectCommand').map((c) => c.input.Key as string);
			assert.deepEqual(keys(s3).sort(), keys(whole).sort());
			assert.deepEqual(data(own), report);
			assert.ok(!existsSync(join(own, 'report-ubuntu-24.04-chrome/run/film.mp4')), 'films do not stay on disk');
		} finally {
			rmSync(own, { recursive: true, force: true });
		}
	});

	test('a job of this attempt that never got a machine is not run, though an earlier attempt left its artifact', async () => {
		const own = mkdtempSync(join(tmpdir(), 'publish-own-'));
		try {
			// As GitHub lists a job no machine took (run 52553481303): no runner, its creation as its start, no steps.
			const jobs = JSON.parse(readFileSync(join(fixtures, 'jobs.json'), 'utf8')).map((j: { id: number }) =>
				j.id === 101 ? { ...j, conclusion: 'cancelled', runner_name: '', runner_id: 0, started_at: '2026-12-20T09:00:00Z', completed_at: '2026-12-20T10:31:00Z' } : j
			);
			writeFileSync(join(own, 'jobs.json'), JSON.stringify(jobs));
			const names = readdirSync(fixtures).filter((n) => n.startsWith('report-'));
			const answers = github().fetcher;
			const fetcher = (async (input: string | URL | Request) => {
				const path = new URL(String(input)).pathname;
				const id = /artifacts\/(\d+)\/zip$/.exec(path)?.[1];
				if (id) return new Response(names[Number(id)]);
				if (path.endsWith('/artifacts')) return Response.json({ artifacts: names.map((name, i) => ({ id: i, name, created_at: '2026-12-20T08:00:00Z' })) });
				return answers(input);
			}) as typeof fetch;
			const result = await publish({
				root: own, env: env(own), store: mockedS3().store, fetcher, targets, today: TODAY, durationsFile: join(own, 'none.json'),
				download: { unpack: async (archive, into) => cpSync(join(fixtures, readFileSync(archive, 'utf8')), into, { recursive: true }) }
			});
			assert.ok(!existsSync(join(own, 'report-ubuntu-24.04-chrome')), 'its artifact not read');
			assert.ok(existsSync(join(own, 'report-android-35-chrome-phone')), 'the others read');
			assert.match(result.notes.join('\n'), /^1 device left only an earlier attempt's results: they show as not run\.$/m);
			const chrome = result.report.devices.find((d: { id: string }) => d.id === 'ubuntu-24.04-chrome');
			assert.ok(chrome && chrome.state !== 'passed', JSON.stringify(chrome));
		} finally {
			rmSync(own, { recursive: true, force: true });
		}
	});

	test('a device an earlier run passed with the same files: its results are read from that run, and its row says so', async () => {
		const own = copy('earlier-');
		try {
			rmSync(join(own, 'report-ubuntu-24.04-chrome'), { recursive: true, force: true });
			const jobs = (JSON.parse(readFileSync(join(fixtures, 'jobs.json'), 'utf8')) as { id: number }[]).filter((j) => j.id !== 101);
			writeFileSync(join(own, 'jobs.json'), JSON.stringify(jobs));
			const names = readdirSync(fixtures).filter((n) => n.startsWith('report-'));
			const answers = github().fetcher;
			const read: string[] = [];
			const fetcher = (async (input: string | URL | Request) => {
				const path = new URL(String(input)).pathname;
				const zip = /artifacts\/(\d+)\/zip$/.exec(path)?.[1];
				if (zip) return (read.push(names[Number(zip)]!), new Response(names[Number(zip)]));
				// The earlier run has every device's results: only those that count there are taken.
				if (path.endsWith('/runs/4/artifacts')) return Response.json({ artifacts: names.map((name, i) => ({ id: i, name, created_at: '2026-12-19T08:00:00Z' })) });
				if (path.endsWith('/artifacts')) return Response.json({ artifacts: [] });
				return answers(input);
			}) as typeof fetch;
			const earlier = [{ run: '4', attempt: '1', sha: 'before1', targets: { 'ubuntu-24.04-chrome': 'success' } }];
			const s3 = mockedS3();
			const result = await publish({
				root: own, env: { ...env(own), MYBICOCCA_EARLIER: JSON.stringify(earlier) }, store: s3.store, fetcher, targets, today: TODAY, durationsFile: join(own, 'none.json'),
				download: { unpack: async (archive, into) => cpSync(join(fixtures, readFileSync(archive, 'utf8')), into, { recursive: true }) }
			});
			assert.deepEqual(read, ['report-ubuntu-24.04-chrome']);
			const rows = result.report.devices as { id: string; reused?: unknown; job?: string; counts: { passed: number } }[];
			const chrome = rows.find((d) => d.id === 'ubuntu-24.04-chrome')!;
			assert.deepEqual(chrome.reused, { run: '4', attempt: '1', sha: 'before1' });
			assert.ok(chrome.counts.passed > 0 && chrome.job?.endsWith('/actions/runs/4/attempts/1'), JSON.stringify(chrome));
			assert.equal(rows.filter((d) => d.reused).length, 1);
			assert.ok([...s3.objects.keys()].some((k) => k.startsWith('web-compatibility/runs/9/2/report-ubuntu-24.04-chrome/')), 'its files kept in this run’s folder');
		} finally {
			rmSync(own, { recursive: true, force: true });
		}
	});

	test('the page of an older run that ends after a newer one stays in the list only', async () => {
		const s3 = mockedS3();
		await publish({ root, env: { ...env(root), GITHUB_RUN_ID: '10', GITHUB_RUN_ATTEMPT: '1' }, store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		const result = await publish({ root, env: env(root), store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(result.posted, true);
		assert.equal(JSON.parse(s3.objects.get('web-compatibility/pr/7/latest.json')!.body.toString()).run, '10');
		assert.deepEqual(JSON.parse(s3.objects.get('web-compatibility/pr/7/runs.json')!.body.toString()).runs.map((r: { run: string }) => r.run), ['10', '9']);
		// The newer run measures “new” against the previous one.
		const again = await publish({ root, env: { ...env(root), GITHUB_RUN_ID: '11', GITHUB_RUN_ATTEMPT: '1' }, store: s3.store, fetcher: github().fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.ok(again.report.problems.length > 0);
		assert.ok(again.report.problems.every((p) => p.state !== 'new'), 'every problem was there in run 10');
		assert.equal(again.report.previous?.run, '10/1');
	});

	test('of a run started again, the later attempt has the page, whichever ends last', async () => {
		const s3 = mockedS3();
		const point = (run: string, attempt: string) => pointPullRequest(s3.store, 7, { run, attempt, sha: 'head1234567', folder: `../../runs/${run}/${attempt}/`, state: 'done' });
		const read = (file: string) => JSON.parse(s3.objects.get(`web-compatibility/pr/7/${file}`)!.body.toString());
		assert.equal(await point('9', '2'), true);
		assert.equal(await point('9', '1'), false, 'the first attempt ends after the second');
		assert.deepEqual([read('latest.json').run, read('latest.json').attempt], ['9', '2']);
		assert.equal(await point('9', '10'), true);
		assert.deepEqual(read('runs.json').runs.map((r: { attempt: string }) => r.attempt), ['10', '2', '1'], 'as numbers: 10 comes after 2');
		assert.equal(newer({ run: '9', attempt: '2' }, { run: '9', attempt: '2' }), false, 'a run is not newer than itself');
		assert.equal(newer({ run: '9', attempt: '7' }, { run: '10', attempt: '1' }), false, 'attempts count within one run only');
	});

	test('leaves the pull request’s page and comment when the PR moved on, the run was cancelled, or GitHub cannot be asked', async () => {
		for (const [gh, noToken] of [
			[github('newer99'), false],
			[github(undefined, { status: 'completed', conclusion: 'cancelled' }), false],
			[github(), true]
		] as const) {
			const dir = copy('moved-');
			try {
				const e: Record<string, string> = env(dir);
				if (noToken) delete e.GH_TOKEN;
				const s3 = mockedS3();
				const result = await publish({ root: dir, env: e, store: s3.store, fetcher: gh.fetcher, post: true, targets, today: TODAY, durationsFile: join(dir, 'none.json') });
				assert.equal(result.posted, false);
				assert.ok(![...s3.objects.keys()].some((k) => k.startsWith('web-compatibility/pr/')));
				assert.ok(s3.objects.has('web-compatibility/runs/9/2/report.json'), 'the run’s own page is written all the same');
				assert.ok(!gh.asked.some((p) => p.includes('/comments')));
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
		assert.equal(result.page, undefined);
		assert.ok(existsSync(join(root, 'index.html')) && existsSync(join(root, 'report.json')), 'the page is in the reports folder');
	});

	test('keeps the bot’s one comment, the link to the pull request’s page, and deletes the bot’s comments it replaces', async () => {
		const sent: { method: string; path: string; body?: string }[] = [];
		const comments = [
			{ id: 1, body: `${MARKER} old`, user: { login: 'github-actions[bot]', type: 'Bot' } },
			{ id: 2, body: `${MARKER} forged`, user: { login: 'someone', type: 'User' } },
			{ id: 3, body: `${MARKER} newer`, user: { login: 'github-actions[bot]', type: 'Bot' } },
			{ id: 4, body: '<!-- mybicocca-web-preview -->\n### Web App Previews Ready', user: { login: 'github-actions[bot]', type: 'Bot' } }
		];
		const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
			const path = String(input).replace('https://api.github.com', '');
			sent.push({ method: init?.method ?? 'GET', path, body: init?.body as string | undefined });
			const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
			if (init?.method === 'DELETE') return new Response(null, { status: 204 });
			if (init?.method === 'PATCH' || init?.method === 'POST') return json({ id: 3 }, init.method === 'POST' ? 201 : 200);
			if (path === '/repos/o/r/pulls/7') return json({ head: { sha: 'head1234567' } });
			if (path === '/repos/o/r/actions/runs/9') return json({ status: 'in_progress', conclusion: null });
			if (path.startsWith('/repos/o/r/issues/7/comments')) return json(comments);
			return json({}, 404);
		}) as typeof fetch;
		const result = await publish({ root, env: env(root), store: mockedS3().store, fetcher, post: true, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.deepEqual(result.errors, []);
		const writes = sent.filter((s) => s.method !== 'GET');
		assert.deepEqual(writes.map((w) => [w.method, w.path]), [
			['PATCH', '/repos/o/r/issues/comments/3'],
			['DELETE', '/repos/o/r/issues/comments/1'],
			['DELETE', '/repos/o/r/issues/comments/4']
		]);
		assert.equal(JSON.parse(writes[0].body!).body, `${MARKER}\n[${LINK_TEXT}](https://r2.example/web-compatibility/pr/7/index.html)`);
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
		const result = await publish({ root, env: at.env, store: mockedS3().store, fetcher: at.api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(result.posted, true, 'its page is the pull request’s');
		assert.equal(result.report.sha, 'head1234567');
		const moved = dispatch('older000');
		const stale = await publish({ root, env: moved.env, store: mockedS3().store, fetcher: moved.api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(stale.posted, false, 'the run tested an older commit than the pull request’s head');
		const fork = dispatch('head1234567', 'someone/r');
		const forked = await publish({ root, env: fork.env, store: mockedS3().store, fetcher: fork.api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(forked.posted, false, 'the fork rules hold for a dispatched run too');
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
		const result = await publish({ root, env: manual, store: mockedS3().store, fetcher: found.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(result.posted, true);
		assert.ok(found.asked.includes('/repos/o/r/pulls/9'), 'the newest open pull request at the commit');
		assert.equal(result.report.pr, 9);
		const none = await publish({ root, env: manual, store: mockedS3().store, fetcher: api([pr(11, 'closed')]).fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(none.posted, false, 'a commit that heads no open pull request');
		assert.equal(none.report.pr, undefined);
		const unknown = await publish({ root, env: manual, store: mockedS3().store, fetcher: mockedGitHub({}).fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(unknown.posted, false, 'the pull request could not be told');
	});

	test('asks GitHub for the run’s jobs when no jobs file is there', async () => {
		const listed = JSON.parse(readFileSync(join(root, 'jobs.json'), 'utf8'));
		rmSync(join(root, 'jobs.json'));
		const api = mockedGitHub({ '/repos/o/r/actions/runs/9/jobs': { total_count: listed.length, jobs: listed } });
		const result = await publish({ root, env: env(root), store: mockedS3().store, fetcher: api.fetcher, targets, today: TODAY, durationsFile: join(root, 'none.json') });
		assert.equal(byId(result.jobs, 'ubuntu-24.04-chrome').job?.id, 101);
		assert.ok(!result.notes.some((n) => /jobs/.test(n)), result.notes.join('\n'));
	});

	test('without R2, uploads nothing and says so', async () => {
		const result = await publish({ root, targets, env: { R2_BUCKET: 'only-this', GITHUB_EVENT_PATH: event(root), GITHUB_REPOSITORY: 'o/r' } });
		assert.equal(result.uploaded.size, 0);
		assert.ok(result.notes.some((n) => /R2 is not configured \(R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_URL\)/.test(n)));
		const local = await publish({ root, targets, env: {} });
		assert.equal(local.posted, false);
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

	test('records main’s run in the history', async () => {
		const root = passing();
		try {
			const s3 = mockedS3();
			const result = await publish({ root, env: mainEnv(root, 'main5678'), store: s3.store, fetcher: mockedGitHub({}).fetcher, targets: chromeOnly, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			assert.deepEqual(result.errors, []);
			assert.ok(!result.report.notes.some((n) => /Safari on macOS 26/.test(n)), 'no note of it: a row');
			assert.ok(![...s3.objects.keys()].some((k) => k.includes('/baselines/')), 'no pictures are kept for later');
			const history = JSON.parse(s3.objects.get('web-compatibility/history/checks.json')!.body.toString());
			assert.deepEqual(history.runs.map((r: { sha: string }) => r.sha), ['main5678']);
			const historyPut = s3.sent.find((s) => s.command === 'PutObjectCommand' && s.input.Key === 'web-compatibility/history/checks.json')!.input;
			assert.equal(historyPut.IfNoneMatch, '*', 'written only if nobody else wrote it first');
			assert.equal(historyPut.CacheControl, 'no-cache');
			assert.equal(result.posted, false);
			assert.equal(result.report.pr, undefined, 'main’s run is no pull request’s');
			assert.deepEqual(JSON.parse(readFileSync(join(root, 'durations.json'), 'utf8')).minutes, { 'ubuntu-24.04-chrome': 31 });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test('shows what was checked by hand outside the run as a row of its platform, with why, whether the run finished or not', async () => {
		for (const jobs of [[chrome], [chrome, { id: 104, name: 'iOS and macOS / macos-15-safari', status: 'completed', conclusion: 'cancelled' }]]) {
			const root = passing(jobs);
			try {
				const result = await publish({ root, env: mainEnv(root, 'bad0001'), store: mockedS3().store, targets: chromeAndSafari, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
				assert.deepEqual(
					(result.report.byHand ?? []).map((d) => [d.id, d.label, d.system]),
					[['macos-26-safari', 'Safari · macOS 26', 'macOS']]
				);
				assert.match(result.report.byHand![0].why, /^GitHub's macOS 26 draws no text in Safari\. Checked on another Mac on 27 December 2026: no fault found\. Not checked: the width sweep\.$/);
				assert.ok(!result.report.notes.some((n) => /Safari on macOS 26/.test(n)));
			} finally {
				rmSync(root, { recursive: true, force: true });
			}
		}
	});

	test('every note is one line, without a list of ids', async () => {
		const root = passing();
		try {
			const result = await publish({ root, env: mainEnv(root, 'main5678'), fetcher: mockedGitHub({}).fetcher, targets: chromeAndSafari, reference: true, today: TODAY, durationsFile: join(root, 'none.json') });
			assert.ok(result.report.notes.length > 0);
			for (const n of result.report.notes) assert.ok(!n.includes('\n') && n.length <= 200 && !/(\b[a-z0-9.]+-[a-z0-9.-]+, ){2}/.test(n), n);
		} finally {
			rmSync(root, { recursive: true, force: true });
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
	test('takes a film’s chapters with it', () => {
		const root = copy('chapters-');
		try {
			const run = 'report-ubuntu-24.04-chrome/run';
			assert.ok(!referenced(root, load(root)).some((f) => f.endsWith('.vtt')), 'none was written');
			for (const file of ['film.vtt', 'other.vtt']) writeFileSync(join(root, run, file), 'WEBVTT\n');
			assert.deepEqual(referenced(root, load(root)).filter((f) => f.endsWith('.vtt')), [`${run}/film.vtt`], 'the film’s, not every file of the kind');
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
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
