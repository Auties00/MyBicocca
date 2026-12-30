import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { KEEP, checkKey, durations, empty, readHistory, record, stats, updateHistory } from './history.ts';
import { keys } from './store.ts';
import { mockedS3 } from './fixtures/mocks.ts';
import { Jobs, Matrix, collect, readJson } from './load.ts';

const root = fileURLToPath(new URL('./fixtures/run', import.meta.url));
const jobs = collect(root, {
	jobs: readJson(`${root}/jobs.json`, Jobs, 'jobs'),
	matrix: readJson(`${root}/matrix.json`, Matrix, 'matrix')
});

describe('the check history', () => {
	test('records the checks and durations of jobs that ran to the end', () => {
		const h = record(empty(), jobs, { run: '1', sha: 'a', at: 0 });
		const chrome = jobs.find((j) => j.id === 'ubuntu-24.04-chrome')!;
		const key = checkKey(chrome.id, chrome.configurations[0], chrome.configurations[0].scenarios[2]);
		assert.equal(key, 'ubuntu-24.04-chrome › 1280x800 › the exam dialog fits 320x568');
		assert.deepEqual(h.checks[key], [['1', 'failed', 4000]]);
		// GitHub's times when it gives them (31 minutes), else the reports' own.
		assert.deepEqual(h.targets['ubuntu-24.04-chrome'], [['1', 31 * 60000]]);
		assert.deepEqual(h.targets['android-35-chrome-phone'], [['1', 2 * 1700000]]);
		assert.equal(h.targets['ios-18.5-iphone-16'], undefined, 'a job that stopped early says nothing');
		assert.deepEqual(record(h, jobs, { run: '1', sha: 'a', at: 0 }), h, 'a run is recorded once');
	});

	test('keeps one result a run of a check that every part of its target runs, the failed one', () => {
		const chrome = jobs.find((j) => j.id === 'ubuntu-24.04-chrome')!;
		const configuration = chrome.configurations[0];
		const part = (n: number, status: 'passed' | 'failed') => {
			const scenario = { ...configuration.scenarios[0], test: { ...configuration.scenarios[0].test, status } };
			return { ...chrome, id: `${chrome.id}-part${n}`, configurations: [{ ...configuration, scenarios: [scenario] }] };
		};
		let h = empty();
		for (const [run, first, second] of [['1', 'failed', 'passed'], ['2', 'passed', 'failed'], ['3', 'passed', 'passed']] as const)
			h = record(h, [part(1, first), part(2, second)], { run, sha: 'a', at: 0 });
		const [[key, entries], ...others] = Object.entries(h.checks);
		assert.deepEqual(others, []);
		assert.ok(key.startsWith('ubuntu-24.04-chrome › '), key);
		assert.deepEqual(entries.map(([run, result]) => [run, result]), [['1', 'failed'], ['2', 'failed'], ['3', 'passed']]);
		assert.deepEqual(Object.keys(h.targets), ['ubuntu-24.04-chrome-part1', 'ubuntu-24.04-chrome-part2'], 'each job has its own minutes');
	});

	test('keeps the last runs only, and forgets checks that stopped running', () => {
		let h = empty();
		h.checks['gone › - › old'] = [['0', 'passed', 1]];
		for (let run = 1; run <= KEEP + 5; run++) h = record(h, jobs, { run: String(run), sha: 'a', at: run });
		assert.equal(h.runs.length, KEEP);
		assert.ok(Object.values(h.checks).every((entries) => entries.length <= KEEP));
		assert.equal(h.checks['gone › - › old'], undefined);
	});

	test('measures flakiness as flips between runs', () => {
		const s = stats([
			['1', 'passed', 100],
			['2', 'failed', 300],
			['3', 'passed', 200],
			['4', 'skipped', 0],
			['5', 'passed', 200]
		])!;
		assert.equal(s.runs, 4);
		assert.equal(s.failures, 1);
		assert.equal(s.flakeRate, 2 / 3);
		assert.equal(s.medianMs, 200);
		assert.equal(stats(undefined), undefined);
	});

	test('gives each target the minutes its job last took, keeping old values and dropping gone targets', () => {
		const h = empty();
		h.targets['macos-26-safari'] = [['1', 10 * 60000], ['2', 30 * 60000]];
		const previous = { measured: '2026-12-01T00:00:00.000Z', minutes: { 'windows-2025-msedge': 7, gone: 3, 'ubuntu-24.04-chrome': 99 } };
		const ids = ['ubuntu-24.04-chrome', 'android-35-chrome-phone', 'macos-26-safari', 'windows-2025-msedge', 'ios-18.5-iphone-16'];
		const now = new Date('2026-12-20T12:00:00Z');
		assert.deepEqual(durations(jobs, { history: h, previous, ids, run: 'https://github.com/o/r/actions/runs/9', now }), {
			measured: '2026-12-20T12:00:00.000Z',
			run: 'https://github.com/o/r/actions/runs/9',
			minutes: {
				// This run's: GitHub's job times (31 min), or the reports added up (2 × 1,700 s).
				'android-35-chrome-phone': 57,
				'ubuntu-24.04-chrome': 31,
				// Cancelled here: the history's last.
				'macos-26-safari': 30,
				// No report: the previous file's.
				'windows-2025-msedge': 7
			}
		});
		assert.deepEqual(Object.keys(durations(jobs, { previous }).minutes), ['android-35-chrome-phone', 'gone', 'ubuntu-24.04-chrome', 'windows-2025-msedge']);
	});

	test('a job that ran a target’s chosen scenarios only (the small set) is no measure of the target', () => {
		const chosen = jobs.map((j) => (j.id === 'ubuntu-24.04-chrome' ? { ...j, target: { ...j.target!, only: '^layer ' } } : j));
		assert.ok(chosen.find((j) => j.id === 'ubuntu-24.04-chrome')!.target, 'the fixture’s job has its target');
		const previous = { measured: '2026-12-01T00:00:00.000Z', minutes: { 'ubuntu-24.04-chrome': 99 } };
		const minutes = durations(chosen, { previous, ids: ['ubuntu-24.04-chrome', 'android-35-chrome-phone'] }).minutes;
		assert.equal(minutes['ubuntu-24.04-chrome'], 99, 'the previous file’s, not the small set’s 31');
		assert.equal(minutes['android-35-chrome-phone'], 57);
		const h = record(empty(), chosen, { run: '1', sha: 'a', at: 0 });
		assert.equal(h.targets['ubuntu-24.04-chrome'], undefined);
		assert.ok(Object.keys(h.checks).some((k) => k.startsWith('ubuntu-24.04-chrome › ')), 'its checks are still recorded');
	});

	test('reads again and retries when another run wrote meanwhile (412)', async () => {
		const s3 = mockedS3();
		s3.raceOn.add(keys.history);
		const next = await updateHistory(s3.store, (h) => record(h, jobs, { run: '7', sha: 'a', at: 0 }));
		assert.deepEqual(next.runs.map((r) => r.run), ['7']);
		const puts = s3.sent.filter((s) => s.command === 'PutObjectCommand');
		assert.equal(puts.length, 2);
		assert.equal(puts[0].input.IfNoneMatch, '*');
		assert.ok(puts[1].input.IfMatch, 'the second write is over the version read again');
		assert.deepEqual((await readHistory(s3.store)).runs.map((r) => r.run), ['7']);
	});

	test('gives up after a few lost races', async () => {
		const s3 = mockedS3();
		const store = { get: s3.store.get.bind(s3.store), put: async (key: string, body: string | Buffer, options?: object) => (s3.raceOn.add(key), s3.store.put(key, body, options)) };
		await assert.rejects(updateHistory(store, (h) => h), /changed meanwhile/);
	});

	test('refuses a history that does not follow its schema', async () => {
		const s3 = mockedS3();
		s3.put(keys.history, '{"version":2}');
		await assert.rejects(readHistory(s3.store), /does not follow its schema/);
		s3.put(keys.history, 'not json');
		await assert.rejects(readHistory(s3.store), /is not JSON/);
	});
});
