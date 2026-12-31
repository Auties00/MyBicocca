// The gate and the page say the same of the same run: every kind of target, every way its job can end and every
// state of its results, through gate() and publish() with one GitHub behind both.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, beforeEach, mock, test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { groupOf, jobName } from '../config/groups.ts';
import { Target } from '../config/schema.ts';
import { REPORT_FILE } from '../report/names.ts';
import { passed } from '../report/passed.ts';
import { summaryText } from './comment.ts';
import { gate } from './gate.ts';
import type { Job } from './github.ts';
import type { DeviceRow } from './page/model.ts';
import { publish } from './run.ts';

const TODAY = '2026-12-20';
const root = mkdtempSync(join(tmpdir(), 'agree-'));
after(() => rmSync(root, { recursive: true, force: true }));
// The gate and the report say what they find as commands to GitHub, which would show them as this job's own.
beforeEach(() => {
	const write = process.stdout.write.bind(process.stdout);
	mock.method(process.stdout, 'write', ((chunk: string | Uint8Array) => (typeof chunk === 'string' && chunk.startsWith('::') ? true : write(chunk))) as typeof process.stdout.write);
});
afterEach(() => {
	mock.restoreAll();
	process.exitCode = 0;
});

const quarantine = (expires: string) => ({ reason: 'crashes on the hosted image', issue: 'https://github.com/o/r/issues/1', expires });
const TARGETS = {
	plain: {},
	'report only': { reportOnly: true },
	quarantined: { quarantine: quarantine(TODAY) },
	'quarantine expired': { quarantine: quarantine('2026-12-19') }
};
const targetOf = (kind: keyof typeof TARGETS) => Target.parse({ kind: 'desktop', id: 'a', runner: 'ubuntu-24.04', browser: 'chrome', ...TARGETS[kind] });

/** What the job left: the report's own words, by which the job itself ends (src/report/passed.ts). */
const KNOWN = 'Known red until 2027-01-31: a fault of the browser (run 1; config/known.ts)';
const REPORTS: Record<string, object | undefined> = {
	'no results': undefined,
	'all passed': report(['passed', 'passed'], true),
	'a known red': report(['passed', 'skipped'], true, KNOWN),
	'a failure': report(['passed', 'failed'], true, 'Error: planted'),
	'stopped early': report(['passed'], false)
};
function report(statuses: string[], ended: boolean, message?: string) {
	const tests = statuses.map((status, i) => ({ name: `check ${i}`, status, duration: 5, ...(status === 'passed' ? {} : { message }) }));
	const of = (status: string) => statuses.filter((s) => s === status).length;
	return {
		reportFormat: 'CTRF',
		specVersion: '0.0.0',
		results: {
			tool: { name: 'node:test' },
			summary: { tests: tests.length, passed: of('passed'), failed: of('failed'), skipped: of('skipped'), pending: 0, other: 0, start: 1, stop: 2 },
			tests,
			environment: { extra: { target: 'a', platform: 'desktop', device: 'ubuntu-24.04', browser: 'chrome', browserVersion: '143.0.7499.40', system: 'Ubuntu 24.04', screen: '1280x800', started: 1, ...(ended ? { ended: 2 } : {}) } }
		}
	};
}

const ENDINGS = ['success', 'failure', 'cancelled', 'timed_out', 'skipped', 'neutral', 'in progress', 'no machine', 'no job'] as const;
/** How GitHub hands the results out, when the job left any: whole, cut short each time, or an earlier attempt's. */
const HANDED = ['read', 'not read', 'of an earlier attempt'] as const;

interface Case {
	kind: keyof typeof TARGETS;
	/** The job of this run, or of the earlier one that stands for it. */
	ending: (typeof ENDINGS)[number];
	left: string;
	handed: (typeof HANDED)[number] | 'its run gone';
	reused: boolean;
}

/** Whether a job that ended so can have left that: it passes by its report alone, and one that never had a machine leaves none. */
function possible({ ending, left, handed, reused, kind }: Case) {
	const results = REPORTS[left];
	if (!results && handed !== 'read') return false;
	if (['no machine', 'no job', 'skipped'].includes(ending) && (results || reused)) return false;
	if (ending === 'success' && results) {
		const file = join(root, 'left.json');
		writeFileSync(file, JSON.stringify(results));
		if (!passed(file)) return false;
	}
	if (!reused) return handed !== 'its run gone';
	// What the search for earlier runs hands on (earlierRuns): a job that passed and left its results, or one the gate asks nothing of.
	if (handed === 'of an earlier attempt' || ['cancelled', 'in progress'].includes(ending)) return false;
	return ending === 'success' ? !!results : kind === 'report only' || kind === 'quarantined';
}

const cases = (Object.keys(TARGETS) as Case['kind'][])
	.flatMap((kind) => ENDINGS.flatMap((ending) => Object.keys(REPORTS).flatMap((left) => [...HANDED, 'its run gone' as const].flatMap((handed) => [false, true].map((reused): Case => ({ kind, ending, left, handed, reused }))))))
	.filter(possible);

/** GitHub as the case has it: this run's jobs and artifacts (run 9), and the earlier run's (run 4). */
function gitHubOf({ ending, left, handed, reused }: Case) {
	const jobs: Job[] = [];
	if (!reused && ending !== 'no job')
		jobs.push({
			id: 1,
			name: jobName(groupOf(targetOf('plain')), 'a'),
			status: ending === 'in progress' ? 'in_progress' : 'completed',
			conclusion: ending === 'in progress' ? null : ending === 'no machine' ? 'failure' : ending,
			runner_name: ending === 'no machine' ? '' : 'GitHub Actions 1',
			started_at: '2026-12-20T10:00:00Z'
		});
	const artifacts = REPORTS[left] ? [{ id: 1, name: 'report-a', created_at: handed === 'of an earlier attempt' ? '2026-12-20T09:00:00Z' : '2026-12-20T10:30:00Z' }] : [];
	return (async (input: string | URL | Request) => {
		const { pathname } = new URL(String(input));
		if (pathname.endsWith('/runs/9/jobs')) return Response.json({ jobs });
		if (pathname.endsWith(`/runs/${reused ? 4 : 9}/artifacts`) && handed !== 'its run gone') return Response.json({ artifacts });
		if (pathname.endsWith('/runs/9/artifacts')) return Response.json({ artifacts: [] });
		if (pathname.endsWith('/zip')) return new Response(JSON.stringify(REPORTS[left]).slice(0, handed === 'not read' ? 40 : undefined));
		return new Response('', { status: 404 });
	}) as typeof fetch;
}

const env = { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '9', GITHUB_RUN_ATTEMPT: '1', GH_TOKEN: 't' };

/** progress.js, which counts for the page, run as the page runs it. */
const page: { ReportProgress?: { standing: (devices: DeviceRow[], stateOf?: (device: DeviceRow) => string) => { failed: number; notRun: number } } } = {};
runInNewContext(readFileSync(new URL('./page/progress.js', import.meta.url), 'utf8'), page);

/** What the gate and the page make of a case; `before` is how the target ended in the earlier run, when one is named. */
async function both(one: Case, before = one.reused ? one.ending : undefined) {
	const targets = [targetOf(one.kind)];
	const earlier = [{ run: '4', attempt: '1', sha: 'before1', targets: { a: before } }];
	const given = { env: { ...env, ...(before ? { MYBICOCCA_EARLIER: JSON.stringify(earlier) } : {}) }, targets, today: TODAY, fetcher: gitHubOf(one) };
	const judged = await gate(given);
	const own = mkdtempSync(join(root, 'run-'));
	const unpack = async (archive: string, into: string) => {
		mkdirSync(join(into, 'a'));
		writeFileSync(join(into, 'a', REPORT_FILE), readFileSync(archive));
		if (one.handed === 'not read') throw Error('unexpected end of file');
	};
	const { report } = await publish({ root: own, ...given, download: { pauses: [], unpack }, durationsFile: join(own, 'none.json') });
	return { judged, report, device: report.devices[0] };
}

test('the page and the gate give one answer to every run', async () => {
	const differ: string[] = [];
	const answers = new Set<boolean>();
	for (const one of cases) {
		const { judged, report, device } = await both(one);
		// A group none of whose targets has a job fails the gate on its own account, as a part of the page.
		const ok = judged.ok || (one.ending === 'no job' && !judged.problems.some((p) => p.includes('did not pass')));
		const { failed, notRun } = page.ReportProgress!.standing(report.devices);
		answers.add(ok);
		const words = summaryText(report).split('\n')[0];
		if (ok !== (failed + notRun === 0) || ok !== words.endsWith('all passed')) differ.push(`${JSON.stringify(one)}: the gate ${ok ? 'passes' : 'fails'}, the page ${failed} failed, ${notRun} not run; ${words}; ${device.state} ${device.why ?? ''}`);
	}
	assert.equal(answers.size, 2, 'runs of both answers');
	assert.deepEqual(differ, []);
});

test('results that cannot be read leave a device as its job ended, here or in the earlier run, and its row says so', async () => {
	const passes = { kind: 'plain', ending: 'success', left: 'all passed' } as const;
	const reused = { run: '4', attempt: '1', sha: 'before1' };
	for (const handed of ['not read', 'its run gone'] as const) {
		const { report, device } = await both({ ...passes, handed, reused: true });
		assert.deepEqual([device.state, device.why, device.unread, device.reused], ['passed', undefined, true, reused], handed);
		assert.deepEqual(report.problems, []);
		assert.ok(report.notes.includes('The results of 1 device of the earlier run 4 could not be read: they show as they ended there.'), report.notes.join('\n'));
	}
	const own = await both({ ...passes, handed: 'not read', reused: false });
	assert.deepEqual([own.device.state, own.device.unread, own.device.reused], ['passed', true, undefined]);
	const none = await both({ ...passes, left: 'no results', handed: 'read', reused: false });
	assert.deepEqual([none.device.state, none.device.why, none.device.unread], ['broken', 'left no report', undefined], 'one that left none did not pass');
	const again = await both({ kind: 'plain', ending: 'failure', left: 'no results', handed: 'read', reused: false }, 'success');
	assert.deepEqual([again.judged.ok, again.device.state, again.device.reused], [false, 'broken', undefined], 'its own job counts, not the earlier run’s pass');
});

test('a failure that fails nothing keeps its state and its tag, and is counted apart, while the run goes too', async () => {
	for (const [kind, tag] of [['report only', 'report only'], ['quarantined', `quarantined until ${TODAY}`]] as const) {
		const { report, device } = await both({ kind, ending: 'failure', left: 'a failure', handed: 'read', reused: false });
		assert.deepEqual([device.state, device.tags, device.counts.failed, report.totals.devices.failed, report.totals.exempt], ['failed', [tag], 1, 0, 1]);
		assert.equal(report.problems.length, 1, 'its failure is listed');
		assert.match(summaryText(report), /0 failed · 0 not run · 1 not counted/);
		// As GitHub says while the run goes, before the report knows: its job failed, or was stopped.
		for (const state of ['failed', 'cancelled']) assert.deepEqual({ ...page.ReportProgress!.standing([{ ...device, state: 'running' }], () => state) }, { failed: 0, notRun: 0 });
	}
	const { device, report } = await both({ kind: 'quarantine expired', ending: 'failure', left: 'a failure', handed: 'read', reused: false });
	assert.deepEqual([device.exempt, report.totals.devices.failed], [undefined, 1]);
});
