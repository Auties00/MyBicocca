// How `scenario()` (src/suite/context.ts) behaves, with a fake device: a dead browser fails its
// scenario and is restarted within the job's budget, which is written back, a restart that fails again within it;
// with none left, the rest fail as "Not run"; a scenario that runs over its time is given up, its lease abandoned and the browser
// restarted before the next begins; a browser that never started fails everything after as "Not run"; evidence
// that fails never hides the real error; the page's exceptions fail; skips are skips; MYBICOCCA_ONLY
// filters. Each case runs fixtures/scenarios.ts in a process of its own.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { Told } from '../contracts/outcome.ts';
import { deletionUnanswered, restart, type Context } from './context.ts';
import { KNOWN_LIMIT } from './safariShift.ts';

const FIXTURE = fileURLToPath(new URL('./fixtures/scenarios.ts', import.meta.url));

interface Result {
	name: string;
	status: 'pass' | 'fail' | 'skip';
	todo?: string | boolean;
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
	const notes: string[] = [];
	try {
		for await (const event of run({ files: [FIXTURE], isolation: 'process', concurrency: false })) {
			if (event.type === 'test:diagnostic') notes.push((event.data as { message: string }).message);
			if (event.type !== 'test:pass' && event.type !== 'test:fail') continue;
			const data = event.data as { name: string; skip?: string | boolean; todo?: string | boolean; details: { error?: { cause?: unknown; message?: string } } };
			if (event.type === 'test:pass')
				results.push({ name: data.name, status: data.skip === undefined ? 'pass' : 'skip', reason: typeof data.skip === 'string' ? data.skip : undefined });
			else {
				const cause = data.details.error?.cause;
				results.push({ name: data.name, status: 'fail', todo: data.todo, error: cause instanceof Error ? cause.message : String((cause as { message?: string })?.message ?? data.details.error?.message) });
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
	const all = new Map(JSON.parse(lines.find((l) => l.startsWith('told '))?.slice('told '.length) ?? '[]') as [string, Told][]);
	const told = Object.assign((name: string) => all.get(name), { all });
	return { results, lines, left, notes, told, by: (name: string) => results.find((r) => r.name === name) };
}

test('Safari left at the keyboard\u2019s height is started afresh after the scenario was judged: its picture and its findings stay', async () => {
	const { lines, notes, by } = await runCase('stuck', { MYBICOCCA_FIXTURE_KIND: 'ios' });
	assert.equal(by('fails, stuck')!.error, 'the app is left');
	assert.ok(lines.includes('evidence of fails, stuck: 216 px shown'), lines.join('\n'));
	assert.match(by('leaves a sheet, stuck')!.error ?? '', /^The scenario left over the page: Never Forget a Password Again/);
	assert.equal(by('passes, stuck')!.status, 'pass');
	assert.equal(lines.filter((l) => l === 'Safari afresh').length, 3);
	assert.equal(notes.filter((n) => n.startsWith('Safari was started afresh')).length, 3);
});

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

test('a deletion Firefox never answers fails its scenario, named, and the browser is started again for the next', async () => {
	const { by, lines, left } = await runCase('deletion');
	assert.equal(by('forgets')?.status, 'fail');
	assert.match(by('forgets')!.error!, /^window\.__ci\.forget did not answer in 30000 ms: Firefox never answered the suite's deletion of the app's database; it is started again/);
	assert.equal(by('forgets again')?.status, 'pass');
	assert.ok(lines.indexOf('restart ends') < lines.lastIndexOf('call forget'), lines.join('\n'));
	assert.equal(left, 2);
});

test('a deletion Firefox never answers after a known finding is told with it, and is no known red', async () => {
	const { by } = await runCase('deletion-found');
	const failed = by('finds, then forgets')!;
	assert.equal(failed.status, 'fail');
	assert.equal(failed.todo, undefined);
	assert.match(failed.error!, / \|\| window\.__ci\.forget did not answer in 30000 ms: Firefox never answered/);
});

test('with no restart left, scenarios whose deletion is not answered fail one by one, as they came, and none is left out', async () => {
	const { by, lines } = await runCase('deletion', { MYBICOCCA_FIXTURE_RESTARTS: '0' });
	for (const name of ['forgets', 'forgets again']) assert.equal(by(name)!.error, 'window.__ci.forget did not answer in 30000 ms', name);
	assert.ok(!lines.includes('restart begins'), lines.join('\n'));
});

test('no other browser is started again for an unanswered deletion, nor Firefox for another call', () => {
	const silent = Error('window.__ci.forget did not answer in 30000 ms');
	const on = (platform: 'desktop' | 'android', browser: 'firefox' | 'chrome', error = silent) => deletionUnanswered(error, { platform, browser });
	assert.deepEqual(
		[on('desktop', 'firefox'), on('android', 'firefox'), on('desktop', 'chrome'), on('desktop', 'firefox', Error('window.__ci.go did not answer in 30000 ms'))],
		[true, false, false, false]
	);
});

test('with no restart left, the remaining scenarios fail as not run: the browser keeps dying', async () => {
	const { by, left } = await runCase('budget', { MYBICOCCA_FIXTURE_RESTARTS: '1' });
	assert.equal(by('dies')?.status, 'fail');
	assert.equal(by('dies again')?.status, 'fail');
	assert.equal(by('after')?.status, 'fail');
	assert.match(by('after')!.error!, /^Not run: The browser keeps dying/);
	assert.equal(left, 0);
});

test('a restart that fails is tried again, charged to the job, and the rest runs', async () => {
	const { by, lines, left } = await runCase('restart-fails-once');
	assert.equal(by('dies')?.status, 'fail');
	assert.ok(lines.includes('restart fails'), lines.join('\n'));
	assert.ok(lines.includes('dies again starts after 1 restarts'), lines.join('\n'));
	assert.equal(by('after')?.status, 'pass');
	assert.equal(left, 0, 'two tries after the first death, one after the second');
});

test('a restart that fails after its time is over is not tried again: the rest is left to the next wave', async () => {
	let tries = 0;
	const failsLate = async () => {
		tries++;
		await delay(200);
		throw Error('its window is gone');
	};
	const c = { target: { id: 'a target' }, device: { restart: failsLate }, results: mkdtempSync(join(tmpdir(), 'suite-late-')), restartsLeft: 3 } as unknown as Context;
	await restart(c, 'dies', 'dead', [], { limit: 50 });
	await delay(400);
	assert.equal(tries, 1);
	assert.equal(readFileSync(join(c.results, 'restarts-left'), 'utf8'), '2');
	assert.match(c.stopped!.says, /^The browser could not be restarted after dies: dead: The restart took longer than/);
	assert.deepEqual([...c.left!], ['dies']);
});

test('a restart that fails to the last of the job\'s ends the rest as failed "Not run", never as skipped', async () => {
	const { by, results, lines, left } = await runCase('restart-fails');
	for (let n = 1; n <= 5; n++) assert.match(by(`menu ${n}`)!.error!, /^Safari's page menu shows no Page Zoom/, `menu ${n}`);
	assert.equal(lines.filter((l) => l === 'restart fails').length, 3, lines.join('\n'));
	assert.equal(left, 0);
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

test('a browser that runs under another window fails its start by name, and the rest runs', async () => {
	const { by, lines } = await runCase('covered');
	assert.match(by('the browser starts')!.error!, /^The screen does not show/);
	assert.ok(lines.some((l) => l.startsWith('hook failed the browser starts: The screen does not show')), lines.join('\n'));
	assert.deepEqual(lines.filter((l) => l.startsWith('launch ')), ['launch 1']);
	assert.equal(by('runs all the same')?.status, 'pass');
	assert.equal(by('restarted under a window')?.error, 'Covered after the restart');
	assert.equal(by('fails by itself there')?.error, 'the press did not land');
	assert.equal(by('skips there')?.error, 'Covered, then skipped');
	assert.equal(by('after')?.status, 'pass', 'said once');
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

test('a device lacking something skips with the reason; so does a scenario that needs it, before its first step', async () => {
	const { by, lines } = await runCase('skip');
	assert.deepEqual(by('lacks something'), { name: 'lacks something', status: 'skip', reason: 'no hinge to fold' });
	assert.deepEqual(by('needs something'), { name: 'needs something', status: 'skip', reason: 'chrome on test has no hinge' });
	assert.ok(!lines.includes('went on'));
});

test('a scenario to end as skipped runs on, and fails with whatever else is wrong', async () => {
	const { by, lines } = await runCase('skipped at its end');
	assert.deepEqual(by('nothing else is wrong'), { name: 'nothing else is wrong', status: 'skip', reason: 'a known limit' });
	assert.ok(lines.includes('went on'), lines.join('\n'));
	assert.deepEqual(by('explained by the plain page'), { name: 'explained by the plain page', status: 'skip', reason: KNOWN_LIMIT });
	assert.equal(by('a step fails after it')?.error, 'the step after');
	assert.match(by('the page threw too')?.error ?? '', /^Exceptions: TypeError: x is undefined/);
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

/** What a flow of the case noted, and the flows the page was opened for. */
const said = (notes: string[]) => notes.filter((n) => /^(fails|not here|passes|hides|hangs|last)\b/.test(n)).map((n) => n.replace(/\d+ s/, 'N s'));
const opened = (lines: string[]) => lines.filter((l) => /^open (fails|not here|passes|hides|hangs|last)$/.test(l)).map((l) => l.slice('open '.length));

test('what the device did again is told with the scenario it did it in, also of one given up', async () => {
	const { told, lines, notes, by } = await runCase('events');
	const events = (name: string) => told(name)?.events;
	assert.deepEqual(events('presses again'), [{ event: 'pressed-again', why: 'moved' }]);
	assert.match(by('presses again and hangs')!.error!, /given up/);
	assert.deepEqual(events('presses again and hangs'), [{ event: 'pressed-again', why: 'menu' }]);
	assert.deepEqual(events('presses once'), [], 'not what was put back after the one before it');
	assert.deepEqual(notes.filter((n) => /pressed once more/.test(n)), [
		'moved: pressed once more',
		'menu: pressed once more',
		'before this scenario: moved: pressed once more'
	]);
	assert.deepEqual(lines.filter((l) => l.startsWith('nobody took')), []);
});

test('flows in turn: each once, whatever the one before gave, until one stands in the way of the rest', async () => {
	const { by, lines, notes, told } = await runCase('in-turn');
	assert.equal(told('flows in turn')?.findings.length, 2);
	assert.deepEqual(opened(lines), ['fails', 'not here', 'passes', 'hides']);
	assert.equal(by('flows in turn')?.error, 'fails: no button "Continua" || a tab in front; not judged: hides, last');
	assert.ok(notes.includes('Pressed #go'), 'what a step says of itself');
	assert.ok(notes.includes('the week: Narrow, reached by its free strip: button.card "Analisi", 7 px wide'), 'what the audit notes');
	assert.deepEqual(said(notes), [
		'fails: failed after N s: no button "Continua"',
		'not here not run: no camera',
		'passes: N s',
		'hides: failed after N s: a tab in front; not judged: hides, last'
	]);
});

test('a scenario of flows given up still says which had run, and the failure of one before', async () => {
	const { by, lines, notes } = await runCase('in-turn-hangs');
	assert.match(by('flows in turn')!.error!, /^fails: no button "Continua" \|\| The scenario took longer than/);
	assert.deepEqual(opened(lines), ['fails', 'not here', 'passes', 'hangs']);
	assert.deepEqual(said(notes), ['fails: failed after N s: no button "Continua"', 'not here not run: no camera', 'passes: N s']);
});

test('MYBICOCCA_ONLY keeps the scenarios it matches, and the start', async () => {
	const { results } = await runCase('only', { MYBICOCCA_ONLY: '^page ' });
	assert.deepEqual(
		results.map((r) => r.name),
		['the browser starts', 'page alpha', 'page beta']
	);
});

// A scenario whose iOS simulator stood still gave no verdict: once more after the restart, within limits.
// Everything on the other side of that border stays a failure.
const ios = { MYBICOCCA_FIXTURE_KIND: 'ios' };
const begun = (lines: string[], name: string) => lines.filter((l) => l.startsWith(`${name}: attempt`));

test('a scenario whose simulator stood still runs once more after the restart, and says so', async () => {
	const { by, lines, notes, told } = await runCase('still', ios);
	assert.ok([...told.all.values()].some((one) => one.events.some((e) => e.event === 'ran-again' && e.stillFor === 80)), 'and told as an event');
	assert.equal(by('stands still once')?.status, 'pass');
	assert.deepEqual(begun(lines, 'stands still once'), ['stands still once: attempt 1 after 0 restarts', 'stands still once: attempt 2 after 1 restarts']);
	assert.ok(lines.some((l) => l.startsWith('hook failed stands still once: mobile: dragFromToWithVelocity: XCTest gave no answer in 60 s')), "the first attempt's evidence is taken");
	assert.ok(notes.some((n) => /^ran again: the simulator stood still for 80 s \(mobile: dragFromToWithVelocity: XCTest gave no answer in 60 s/.test(n)));
	assert.equal(by('after')?.status, 'pass');
});

test('a second stall in the same scenario fails it, named, without a third attempt', async () => {
	const { by, lines } = await runCase('still-twice', ios);
	assert.equal(by('stands still twice')?.status, 'fail');
	assert.match(by('stands still twice')!.error!, /^The simulator stood still again in the scenario run once more for it: not run again: mobile: dragFromToWithVelocity/);
	assert.equal(begun(lines, 'stands still twice').length, 2);
});

test('only three scenarios of a job run once more: a fourth stall fails, named', async () => {
	const { by, lines } = await runCase('still-budget', { ...ios, MYBICOCCA_FIXTURE_RESTARTS: '10' });
	for (const n of [1, 2, 3]) assert.equal(by(`stands still ${n}`)?.status, 'pass', `stands still ${n}`);
	assert.equal(by('stands still 4')?.status, 'fail');
	assert.match(by('stands still 4')!.error!, /^The simulator stood still in a fourth scenario of this job: only 3 run once more/);
	assert.equal(begun(lines, 'stands still 4').length, 1);
});

test('a red second run is red, with its own failure', async () => {
	const { by } = await runCase('still-red', ios);
	assert.equal(by('red the second time')?.status, 'fail');
	assert.match(by('red the second time')!.error!, /^Horizontal page overflow/);
});

test('on the other side of the border it stays a failure: the browser hung, it could not be told, a page over its time, words alone, not iOS', async () => {
	for (const [which, name, error, env] of [
		['still-browser', 'the browser hung', /the simulator's own screenshot came in 0\.4 s: the browser or WebDriverAgent hung, not the simulator/, ios],
		['still-unclear', 'could not be told', /whether the simulator stood still could not be told \(simctl: no such device\): taken as the browser's/, ios],
		['still-slow', 'a page that hangs', /The scenario took longer than 0 minutes: it was given up/, ios],
		['still-words', 'says it stood still', /^ran again: the simulator stood still/, ios],
		['still', 'stands still once', /XCTest gave no answer in 60 s, nor the simulator's own screenshot/, { MYBICOCCA_FIXTURE_KIND: 'android' }]
	] as const) {
		const { by, lines, notes } = await runCase(which, env);
		assert.equal(by(name)?.status, 'fail', which);
		assert.match(by(name)!.error!, error, which);
		assert.equal(begun(lines, name).length, 1, `${which}: begun once`);
		assert.ok(!notes.some((n) => n.startsWith('ran again')), `${which}: no rerun noted`);
	}
});

test('what the checks of a scenario found is told with whatever ends it, and no check takes a dead browser or a skip for a finding', async () => {
	const { by, lines, told } = await runCase('found', { MYBICOCCA_FIXTURE_RESTARTS: '5' });
	// Each finding once, and never what ended the scenario among them.
	const [first, third] = ['the first page overflows', 'the third page overflows'].map((says) => ({ says }));
	assert.deepEqual(told('told at its end')?.findings, [first, third]);
	assert.equal(told('fails between its checks')?.endedBy !== undefined, true, 'what ended it is kept apart');
	for (const name of ['told at its end', 'skips after a finding']) assert.equal(told(name)?.endedBy, undefined, name);
	for (const name of ['forgets to tell', 'dies in a check', 'fails between its checks', 'skips after a finding', 'hangs after a finding']) assert.deepEqual(told(name)?.findings, [first], name);
	assert.equal(by('told at its end')?.error, 'the first page overflows || the third page overflows');
	assert.ok(lines.includes('open the second page'), 'each check runs whatever the one before gave');
	assert.equal(by('forgets to tell')?.error, 'the first page overflows');
	assert.equal(by('dies in a check')?.error, 'the first page overflows || dead');
	assert.ok(lines.includes('hook failed dies in a check: DeviceDied: the first page overflows || dead'), 'the evidence has both, and a dead browser stays one');
	assert.ok(lines.some((l) => l.startsWith('hook failed hangs after a finding: GivenUp: the first page overflows')), lines.join('\n'));
	assert.equal(by('fails between its checks')?.error, 'the first page overflows | the dialog did not open');
	assert.deepEqual(by('skips in a check'), { name: 'skips in a check', status: 'skip', reason: 'no hinge to fold' });
	assert.equal(by('skips after a finding')?.error, 'the first page overflows || no hinge to fold');
	assert.match(by('hangs after a finding')?.error ?? '', /^the first page overflows \|\| The scenario took longer than/);
	assert.ok(!lines.includes('the hung check went on as if it had failed'), lines.join('\n'));
	// Two restarts: the browser that died, and the scenario given up.
	assert.equal(lines.filter((l) => l === 'restart ends').length, 2, lines.join('\n'));
});

test('the scenario the device was lost in is left to the next wave, but not where something was found before', async () => {
	const lost = await runCase('lost');
	assert.ok(lost.lines.includes('left: loses the browser, after'), lost.lines.join('\n'));
	const found = await runCase('lost-found');
	assert.equal(found.by('loses the browser')?.error, 'the first page overflows || dead');
	assert.ok(found.lines.includes('left: after'), found.lines.join('\n'));
});

test('a simulator that stood still in a check runs its scenario once more, but not where something was found before', async () => {
	const { by, lines } = await runCase('found-still', ios);
	assert.equal(by('stands still in a check')?.status, 'pass');
	assert.equal(begun(lines, 'stands still in a check').length, 2);
	assert.equal(begun(lines, 'stands still after a finding').length, 1);
	assert.match(
		by('stands still after a finding')?.error ?? '',
		/^The simulator stood still after the scenario had found something: not run again: the first page overflows \|\| mobile: dragFromToWithVelocity: XCTest gave no answer/
	);
});

test('a known red is marked so, and only its own failure: another one in its scenario, or its words in another scenario, count', async () => {
	const { by, notes, told } = await runCase('known');
	assert.equal(told('known fails')?.known?.until, '9999-12-31');
	assert.equal(told('known fails otherwise')?.known, undefined);
	assert.deepEqual([told('known, and the page threw')?.known, told('known, and the page threw')?.findings], [undefined, [{ rule: 'exception', says: 'TypeError: the app threw meanwhile' }]]);
	assert.deepEqual([by('known fails')?.status, by('known fails')?.error], ['fail', 'the marks are not drawn: 1 of 3']);
	assert.match(String(by('known fails')?.todo), /^Known red until 9999-12-31: a reason /);
	assert.deepEqual([by('known fails otherwise')?.status, by('known fails otherwise')?.todo], ['fail', undefined]);
	assert.match(String(by('known found by a check')?.todo), /^Known red until /);
	// Found, and then something else ended the scenario: that is not known.
	for (const [name, error] of [
		['known found, then another failure', /^the marks are not drawn: 1 of 3 \|\| the dialog did not open$/],
		['known found, then no end', /^the marks are not drawn: 1 of 3 \|\| The scenario took longer than/]
	] as const) {
		assert.deepEqual([by(name)?.status, by(name)?.todo], ['fail', undefined], name);
		assert.match(by(name)!.error!, error);
	}
	assert.deepEqual([by('in no entry')?.status, by('in no entry')?.todo], ['fail', undefined]);
	assert.equal(by('known passes')?.status, 'pass');
	// What the page threw meanwhile keeps it red: a known red hides no fault of the app's.
	assert.deepEqual([by('known, and the page threw')?.status, by('known, and the page threw')?.todo], ['fail', undefined]);
	assert.match(by('known, and the page threw')!.error!, /^the marks are not drawn: 1 of 3 \| Exceptions: TypeError: the app threw meanwhile$/);
	assert.equal(notes.filter((n) => /^Known red passed: .*remove the entry$/.test(n)).length, 1);
});

test('no red is known in a run that is not a pull request’s: main tests for a release', async () => {
	const { by } = await runCase('known', { MYBICOCCA_KNOWN: '0' });
	assert.deepEqual([by('known fails')?.status, by('known fails')?.todo], ['fail', undefined]);
});
