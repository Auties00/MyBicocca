// How `scenario()` (src/suite/context.ts) behaves, with a fake device: a dead browser fails its
// scenario and is restarted within the job's budget, which is written back; with none left, or a
// restart that fails, the rest fail as "Not run"; a scenario that runs over its time is given up, its lease abandoned and the browser
// restarted before the next begins; a browser that never started fails everything after as "Not run"; evidence
// that fails never hides the real error; the page's exceptions fail; skips are skips; MYBICOCCA_ONLY
// filters. Each case runs fixtures/scenarios.ts in a process of its own.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const FIXTURE = fileURLToPath(new URL('./fixtures/scenarios.ts', import.meta.url));

interface Result {
	name: string;
	status: 'pass' | 'fail' | 'skip';
	reason?: string;
	error?: string;
}

async function runCase(which: string, extra: Record<string, string> = {}) {
	const logFile = join(mkdtempSync(join(tmpdir(), 'suite-case-')), 'log');
	const saved = { ...process.env };
	Object.assign(process.env, { MYBICOCCA_FIXTURE_CASE: which, MYBICOCCA_FIXTURE_LOG: logFile, ...extra });
	// Run as a test file of its own, not as a child of the runner running this file.
	delete process.env.NODE_TEST_CONTEXT;
	const results: Result[] = [];
	try {
		for await (const event of run({ files: [FIXTURE], isolation: 'process', concurrency: false })) {
			if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
			const data = event.data as { name: string; skip?: string | boolean; details: { error?: { cause?: unknown; message?: string } } };
			if (event.type === 'test:pass')
				results.push({ name: data.name, status: data.skip === undefined ? 'pass' : 'skip', reason: typeof data.skip === 'string' ? data.skip : undefined });
			else {
				const cause = data.details.error?.cause;
				results.push({ name: data.name, status: 'fail', error: cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? data.details.error?.message) });
			}
		}
	} finally {
		process.env = saved;
	}
	const lines = readFileSync(logFile, 'utf8').trim().split('\n');
	const folder = lines.find((l) => l.startsWith('results '))!.slice('results '.length);
	const left = (() => {
		try {
			return Number(readFileSync(join(folder, 'restarts-left'), 'utf8'));
		} catch {
			return undefined;
		}
	})();
	return { results, lines, left, by: (name: string) => results.find((r) => r.name === name) };
}

test('a dead browser fails its scenario, is restarted once, and the next scenario waits for it', async () => {
	const { by, lines, left } = await runCase('death');
	assert.equal(by('the browser starts')?.status, 'pass');
	assert.equal(by('dies')?.status, 'fail');
	assert.match(by('dies')!.error!, /dead/);
	assert.equal(by('dies again')?.status, 'fail');
	assert.equal(by('after')?.status, 'pass');
	assert.ok(lines.includes('dies again starts after 1 restarts'), lines.join('\n'));
	assert.ok(lines.includes('after starts after 2 restarts'), lines.join('\n'));
	assert.equal(left, 1, 'two of three restarts used, written back');
	// Evidence is taken before the restart begins.
	assert.ok(lines.indexOf('hook failed dies: dead') < lines.indexOf('restart begins'));
});

test('with no restart left, the remaining scenarios fail as not run: the browser keeps dying', async () => {
	const { by, left } = await runCase('budget', { MYBICOCCA_FIXTURE_RESTARTS: '1' });
	assert.equal(by('dies')?.status, 'fail');
	assert.equal(by('dies again')?.status, 'fail');
	assert.equal(by('after')?.status, 'fail');
	assert.match(by('after')!.error!, /^Not run: The browser keeps dying/);
	assert.equal(left, 0);
});

test('a restart that fails ends the rest as failed "Not run", never as skipped', async () => {
	const { by, results, lines } = await runCase('restart-fails');
	for (let n = 1; n <= 5; n++) assert.match(by(`menu ${n}`)!.error!, /^Safari's page menu shows no Page Zoom/, `menu ${n}`);
	assert.ok(lines.includes('restart fails'), lines.join('\n'));
	for (const n of [6, 7, 8]) {
		assert.equal(by(`menu ${n}`)?.status, 'fail', `menu ${n}`);
		assert.match(by(`menu ${n}`)!.error!, /^Not run: The browser could not be restarted after menu 5: .*the restart broke/, `menu ${n}`);
	}
	assert.ok(!results.some((r) => r.status === 'skip'), 'nothing skipped');
	assert.ok(!lines.includes('open menu 6'), 'not run');
});

test('a browser that no longer answers after an ordinary failure is restarted too', async () => {
	const { by, lines, left } = await runCase('alive');
	assert.equal(by('fails and the browser is gone')?.status, 'fail');
	assert.equal(by('fails and the browser is gone')?.error, 'an ordinary failure');
	assert.equal(by('after')?.status, 'pass');
	assert.ok(lines.includes('after starts after 1 restarts'));
	assert.equal(left, 2);
});

test('a scenario over its time is given up: lease abandoned, browser restarted, next one waits', async () => {
	const { by, lines, left } = await runCase('timeout');
	assert.equal(by('hangs')?.status, 'fail');
	assert.match(by('hangs')!.error!, /given up/);
	assert.equal(by('after')?.status, 'pass');
	assert.ok(lines.includes('after starts after 1 restarts'), lines.join('\n'));
	assert.ok(lines.includes('the hung scenario was stopped: Abandoned'), lines.join('\n'));
	// Nothing the abandoned scenario did reached the browser once the restart began.
	const restart = lines.indexOf('restart begins');
	assert.ok(restart > 0);
	assert.ok(!lines.slice(restart).some((l) => l.startsWith('open loop')), lines.join('\n'));
	assert.equal(left, 2);
});

test('a browser that did not start fails the first scenario and the rest as not run, with the reason', async () => {
	const { by } = await runCase('stopped');
	assert.equal(by('the browser starts')?.status, 'fail');
	assert.equal(by('never runs')?.status, 'fail');
	assert.match(by('never runs')!.error!, /^Not run: .*did not start: no browser here/);
});

test('a browser whose first start fails is started once more, before any scenario, and only once', async () => {
	const { by, lines } = await runCase('flaky-start');
	assert.equal(by('the browser starts')?.status, 'pass');
	assert.equal(by('runs after the second start')?.status, 'pass');
	assert.deepEqual(lines.filter((l) => l.startsWith('launch ')), ['launch 1', 'launch 2']);
	const stopped = await runCase('stopped');
	assert.deepEqual(stopped.lines.filter((l) => l.startsWith('launch ')), ['launch 1', 'launch 2'], 'twice, never more');
});

test('the same failure of the browser\'s side 5 times restarts it once; once more after that, the rest fail "Not run"', async () => {
	const { by, lines } = await runCase('cascade');
	for (let n = 1; n <= 6; n++) assert.match(by(`menu ${n}`)!.error!, /^Safari's page menu shows no Page Zoom/, `menu ${n}`);
	for (const n of [7, 8]) {
		assert.equal(by(`menu ${n}`)?.status, 'fail');
		assert.match(by(`menu ${n}`)!.error!, /^Not run: the same failure of the browser's side failed 6 scenarios in a row, from "menu 1" to "menu 6"/);
	}
	assert.equal(lines.filter((l) => l === 'restart begins').length, 1, 'one restart');
	assert.ok(lines.indexOf('restart begins') > lines.indexOf('open menu 5') && lines.indexOf('restart begins') < lines.indexOf('open menu 6'), lines.join('\n'));
	assert.ok(!lines.includes('open menu 7'), 'not run');
});

test('the same failed check of the app on every page ends nothing: each page is a finding of its own', async () => {
	const { by, lines } = await runCase('app-checks');
	for (let n = 1; n <= 10; n++) assert.match(by(`page ${n}`)!.error!, /^Horizontal page overflow/, `page ${n}`);
	assert.ok(!lines.includes('restart begins'));
});

test('what the device layer reports about the page, unmarked, ends nothing: a control it cannot scroll into view, a page call that does not answer', async () => {
	const { by, lines } = await runCase('page-findings');
	for (let n = 1; n <= 10; n++) {
		assert.equal(by(`finding ${n}`)?.status, 'fail');
		assert.doesNotMatch(by(`finding ${n}`)!.error!, /^Not run/, `finding ${n}`);
	}
	assert.ok(!lines.includes('restart begins'));
});

test('a lost session, said by the driver in the device layer, is the device side\'s own: it ends the rest too', async () => {
	const { by, lines } = await runCase('session-lost');
	assert.equal(lines.filter((l) => l === 'restart begins').length, 1);
	for (const n of [7, 8]) assert.match(by(`session ${n}`)!.error!, /^Not run: the same failure of the browser's side/);
});

test('two failures of the browser\'s side in turn are no cascade', async () => {
	const { by, lines } = await runCase('alternating');
	for (let n = 1; n <= 10; n++) assert.doesNotMatch(by(`step ${n}`)!.error!, /^Not run/, `step ${n}`);
	assert.ok(!lines.includes('restart begins'));
});

test('evidence that fails never hides the real error', async () => {
	const { by } = await runCase('evidence');
	assert.equal(by('fails with its own error')?.status, 'fail');
	assert.equal(by('fails with its own error')?.error, 'the real failure');
});

test("the page's exceptions fail the scenario, and the next one starts clean", async () => {
	const { by } = await runCase('exceptions');
	assert.equal(by('the page threw')?.status, 'fail');
	assert.match(by('the page threw')!.error!, /^Exceptions: TypeError: x is undefined/);
	assert.equal(by('clean')?.status, 'pass');
});

test('a device lacking something skips with the reason; so does a skip decided before', async () => {
	const { by } = await runCase('skip');
	assert.deepEqual(by('lacks something'), { name: 'lacks something', status: 'skip', reason: 'no hinge to fold' });
	assert.equal(by('skipped before')?.status, 'skip');
});

test('a device that cannot take a setting (Unsupported) skips the scenario with its reason', async () => {
	const { by } = await runCase('unsupported');
	assert.deepEqual(by('cannot be set'), { name: 'cannot be set', status: 'skip', reason: 'Android cannot set forced colours' });
});

test('what a scenario changed is put back when it ends, and after the restart when the browser died', async () => {
	const { by, lines } = await runCase('undo');
	assert.equal(by('stores a preference')?.status, 'pass');
	assert.ok(lines.includes('open restore preference'), lines.join('\n'));
	assert.equal(by('stores one and dies')?.status, 'fail');
	assert.ok(lines.includes('undo after 1 restarts'), lines.join('\n'));
	assert.ok(lines.indexOf('open restore after restart') < lines.indexOf('next starts'), 'put back before the next scenario');
});

test('a scenario given up can change neither the site nor the context of the next one', async () => {
	const { by, lines } = await runCase('abandoned');
	assert.equal(by('given up, still writing')?.status, 'fail');
	assert.equal(by('the next sees its own site')?.status, 'pass');
	assert.ok(lines.includes('next sees network ok, active unset'), lines.join('\n'));
	assert.ok(lines.some((l) => l.startsWith('redeploy refused: This scenario was given up')), lines.join('\n'));
});

test('MYBICOCCA_ONLY keeps the scenarios it matches, and the start', async () => {
	const { results } = await runCase('only', { MYBICOCCA_ONLY: '^page ' });
	assert.deepEqual(
		results.map((r) => r.name),
		['the browser starts', 'page alpha', 'page beta']
	);
});
