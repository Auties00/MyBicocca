import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { type CTRFReport, generateTestId, validate } from 'ctrf';
import { hooks } from '../suite/context.ts';
import { save, saveSync } from './build.ts';
import { DeviceExtra, ScenarioExtra } from '../contracts/report.ts';
import { ffmetadata, webvtt } from './chapters.ts';
import { EVIDENCE_TIMEOUT, Recorder, filmStopLimit, install } from './evidence.ts';
import { INFRASTRUCTURE, classify, fromMachinery } from './kind.ts';
import { REPORT_FILE, clock, readable, slug } from './names.ts';
import { describeScreen } from '../config/screenWords.ts';
import { github } from './summary.ts';
import { fakeContext, fakeDevice } from './fixtures/fake.ts';

const run = promisify(execFile);

describe('the reporter on a run of tiny tests', () => {
	let folder: string;
	let output: string;
	let report: CTRFReport;
	const byName = (name: string) => {
		const found = report.results.tests.find((t) => t.name === name);
		assert.ok(found, name);
		return { ...found, scenario: ScenarioExtra.parse(found.extra) };
	};

	before(async () => {
		folder = mkdtempSync(join(tmpdir(), 'ctrf-'));
		const script = fileURLToPath(new URL('./fixtures/run-sample.ts', import.meta.url));
		const env = { ...process.env, GITHUB_ACTIONS: '', GITHUB_STEP_SUMMARY: '' };
		({ stdout: output } = await run(process.execPath, [script, folder], { env }));
		report = JSON.parse(readFileSync(join(folder, 'ctrf.json'), 'utf8'));
	});
	after(() => rmSync(folder, { recursive: true, force: true }));

	test('writes a valid CTRF report with every test, each counted once', () => {
		const result = validate(report);
		assert.ok(result.valid, JSON.stringify(result.errors));
		const { tests, passed, failed, skipped, pending, other } = report.results.summary;
		assert.deepEqual({ tests, passed, failed, skipped, pending, other }, { tests: 20, passed: 6, failed: 11, skipped: 2, pending: 1, other: 0 });
		assert.match(output, /6 passed, 11 failed, 2 skipped, 1 todo/);
		const names = report.results.tests.map((t) => t.name);
		assert.ok(!names.includes('a parent') && !names.includes('a parent that passes'), 'parents are not checks of their own');
		assert.equal(byName('a child that fails').status, 'failed');
	});

	test('keeps suites whose body or hook failed, and fails what they cancelled', () => {
		assert.equal(byName('a suite that throws').message, 'The suite could not be built');
		assert.equal(byName('a suite that throws').rawStatus, 'suite');
		assert.equal(byName('a suite whose hook fails').message, 'A hook failed: The fixture did not load');
		for (const name of ['never runs', 'first after the hook', 'second after the hook']) {
			const t = byName(name);
			assert.equal(t.status, 'failed', name);
			assert.equal(t.rawStatus, 'cancelled');
			assert.equal(t.scenario.kind, 'unknown');
		}
	});

	test('keeps timeouts as failures and todos as pending', () => {
		assert.equal(byName('a slow check').message, 'test timed out after 50ms');
		assert.equal(byName('a slow check').scenario.kind, 'unknown');
		assert.equal(byName('a later check').status, 'pending');
		assert.match(byName('a later check').message!, /^not written yet \(failed: not yet\)$/);
	});

	test('writes the report before the first result, and keeps it current during the run', () => {
		assert.deepEqual(byName('the browser starts').scenario.notes[0], 'report before any result: 0 tests');
		assert.deepEqual(byName('the report keeps up').scenario.notes, ['report mid-run: 9 tests']);
	});

	test('fills the device extra, with the death counted once and the popup named', () => {
		const device = DeviceExtra.parse(report.results.environment?.extra);
		assert.equal(device.target, 'ubuntu-24.04-chrome');
		assert.deepEqual(device.builds, { prod: '1000', demo: '2000' }, 'which builds of the app were tested');
		assert.equal(device.film, 'film.mp4');
		assert.ok(device.ended! >= device.started);
		assert.deepEqual(device.died, ['the browser survives the map: The browser stopped answering']);
		assert.deepEqual(device.unprevented, ['Translate this page?']);
		assert.deepEqual(device.lost, ['lost on the way'], 'registered, and without a result');
	});

	test('films anew after the restart, and places each scenario in its part', () => {
		for (const file of ['film.mp4', 'film.vtt', 'film-2.mp4', 'film-2.vtt']) assert.ok(existsSync(join(folder, file)), file);
		assert.equal(byName('the dialog fits').scenario.film, undefined);
		assert.equal(byName('the driver is gone').scenario.film, 'film-2.mp4');
		assert.ok(byName('the driver is gone').scenario.filmAt! < 1000);
		assert.equal(byName('the browser starts').scenario.filmAt, undefined, 'filmed only once the browser is up');
		assert.match(readFileSync(join(folder, 'film-2.vtt'), 'utf8'), /the driver is gone/);
	});

	test('turns diagnostics into notes, and keeps suites and skip reasons', () => {
		assert.deepEqual(byName('the home page loads').scenario.notes, ['bars: 56 px at the top, 48 px at the bottom']);
		assert.deepEqual(byName('the menu opens').suite, ['layers']);
		assert.deepEqual(byName('the menu opens').scenario.notes, ['contrast 4.4:1 on the menu (stored list)']);
		assert.equal(byName('the camera opens').message, 'This device has no camera');
		assert.equal(byName('decided before the run').message, 'Only on phones');
	});

	test('keeps failures with their message, kind, screenshot and trace', () => {
		const dialog = byName('the dialog fits');
		assert.equal(dialog.scenario.kind, 'product');
		assert.ok(existsSync(join(folder, dialog.scenario.screenshot!)));
		const trace = dialog.attachments?.find((a) => a.name === 'trace');
		assert.equal(JSON.parse(readFileSync(join(folder, trace!.path), 'utf8')).url, 'http://127.0.0.1:4173/home');
		const source = dialog.attachments?.find((a) => a.name === 'source');
		assert.equal(source?.path, 'evidence/003-the-dialog-fits.html');
		assert.match(readFileSync(join(folder, source!.path), 'utf8'), /<body>home<\/body>/);
		assert.equal(byName('the browser survives the map').scenario.kind, 'unknown');
		assert.equal(byName('the driver is gone').scenario.kind, 'infrastructure');
		assert.equal(byName('the network check').scenario.kind, 'product', 'a check’s own words are not the machine’s');
	});

	test('says as data how each ended, beside its words', () => {
		const ended = Object.fromEntries(report.results.tests.map((t) => [t.name, byName(t.name).scenario.outcome]));
		assert.deepEqual(ended['the home page loads'], { state: 'passed' });
		assert.deepEqual(ended['the camera opens'], { state: 'skipped', lacks: 'This device has no camera' });
		assert.deepEqual(ended['the dialog fits'], { state: 'failed', failure: { side: 'product', code: 'Error', says: 'The dialog overflows the viewport by 12 px', died: false, findings: [] } });
		const map = ended['the browser survives the map'];
		assert.ok(map?.state === 'failed' && map.failure.died && map.failure.code === 'device-died', JSON.stringify(map));
		// Whose each failure is: here the same by the errors as by the words and the stack.
		for (const t of report.results.tests) {
			const one = ended[t.name];
			if (one?.state === 'failed') assert.equal(one.failure.side, byName(t.name).scenario.kind, t.name);
		}
		// What the test's own status says, no outcome says otherwise; a todo no known red explains has none.
		const states = { passed: 'passed', failed: 'failed', skipped: 'skipped', pending: undefined, other: 'interrupted' };
		for (const t of report.results.tests) assert.equal(ended[t.name]?.state, states[t.status], t.name);
	});

	test('gives each scenario its own place, not suite/context.ts', () => {
		assert.equal(byName('the dialog fits').filePath, 'src/report/fixtures/sample.ts');
		assert.equal(byName('the dialog fits').line, 49);
		assert.equal(byName('decided before the run').line, 69);
	});

	test('gives each check an id of its own, the same in every run, by its name, suites and file', () => {
		const { tests } = report.results;
		assert.equal(new Set(tests.map((t) => t.testId)).size, tests.length);
		for (const t of tests) assert.equal(t.testId, generateTestId({ name: t.name, suite: t.suite ?? [], filePath: t.filePath }), t.name);
		assert.ok(tests.some((t) => t.suite?.length) && tests.some((t) => t.filePath), 'there are suites and files to tell apart');
	});
});

describe('the hooks', () => {
	test("ask for a failure's evidence through a lease of its own, which ends with it", async () => {
		const folder = mkdtempSync(join(tmpdir(), 'hooks-'));
		try {
			const device = fakeDevice({ platform: 'ios' });
			const asked: string[] = [];
			let abandoned = 0;
			const leased = Object.assign(Object.create(device) as typeof device, {
				abandon: () => void abandoned++,
				call: async (name: string) => void asked.push(abandoned ? `${name} late` : name)
			});
			Object.assign(device, { lease: () => leased, call: () => Promise.reject(Error('asked of the device itself')) });
			const c = fakeContext(folder, device);
			c.device = device;
			const recorder = new Recorder(c, { chapters: false });
			await recorder.start('one', c);
			await recorder.failed('one', Error('broken'), c);
			assert.deepEqual(asked, ['url', 'trace', 'source']);
			assert.equal(abandoned, 1);
			await recorder.finished('one', c);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	test('film each scenario on its own on Android, and swallow evidence that fails', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'hooks-'));
		try {
			const calls = { films: [] as string[], stopped: 0, screenshots: 0 };
			const device = fakeDevice({ platform: 'android' }, calls);
			Object.assign(device, {
				screenshot: async () => {
					throw Error('adb: device offline');
				}
			});
			const c = fakeContext(folder, device);
			c.device = device;
			const recorder = new Recorder(c, { chapters: false });
			await recorder.start('one', c);
			await recorder.failed('one', Error('broken'), c);
			await recorder.finished('one', c);
			await recorder.start('two', c);
			await recorder.finished('two', c);
			await recorder.finish();
			assert.equal(calls.films.length, 2);
			assert.equal(calls.stopped, 2);
			const [one, two] = recorder.entries;
			assert.equal(one.film, 'films/001-one.mp4');
			assert.equal(two.film, 'films/002-two.mp4');
			assert.ok(one.notes.some((n) => n.startsWith('No screenshot: adb: device offline')));
			assert.ok(one.trace, 'the trace is still written');
			assert.ok(one.source, 'and the page source');
			assert.equal(recorder.film, undefined);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	test('keep with a failure what was in front of the browser, and say when it was not the browser', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'system-'));
		try {
			const device = fakeDevice({ platform: 'android' });
			const state = {
				browser: 'org.mozilla.firefox',
				resumed: 'com.google.android.apps.nexuslauncher',
				windows: ['com.android.systemui', 'com.google.android.apps.nexuslauncher'],
				events: ['12-23 11:20:01.1 I wm_set_resumed_activity: [0,com.google.android.apps.nexuslauncher/.NexusLauncherActivity,…]']
			};
			Object.assign(device, { systemState: async () => state });
			const c = fakeContext(folder, device);
			c.device = device;
			const recorder = new Recorder(c, { chapters: false });
			await recorder.start('one', c);
			await recorder.failed('one', Error('menu has no item'), c);
			await recorder.finished('one', c);
			await recorder.finish();
			const [one] = recorder.entries;
			assert.deepEqual(JSON.parse(readFileSync(join(folder, one.trace!), 'utf8')).system, state);
			assert.ok(one.notes.includes('In front when it failed: com.google.android.apps.nexuslauncher, not the browser (org.mozilla.firefox)'), one.notes.join(' | '));
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	test('keep with a failure the last presses the page saw', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'inputs-'));
		try {
			const device = fakeDevice({ platform: 'ios' });
			const notes = { trace: [], inputs: ['1204 pointerdown BUTTON Vedi calendari at 1063,142 (734 high, scrolled 0)'] };
			const call = device.call.bind(device) as (...args: unknown[]) => Promise<unknown>;
			Object.assign(device, { call: async (...args: unknown[]) => (args[0] === 'trace' ? notes : call(...args)) });
			const c = fakeContext(folder, device);
			c.device = device;
			const recorder = new Recorder(c, { chapters: false });
			await recorder.start('one', c);
			await recorder.failed('one', Error('the dialog did not open'), c);
			await recorder.finished('one', c);
			await recorder.finish();
			assert.deepEqual(JSON.parse(readFileSync(join(folder, recorder.entries[0].trace!), 'utf8')).page, notes);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	test('never throw into the scenario, even when the device throws at once', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'total-'));
		try {
			const device = fakeDevice({ platform: 'android' });
			const broken = () => {
				throw Error('thrown before any promise');
			};
			Object.assign(device, { film: { start: broken, stop: broken }, popups: { answer: broken, windows: broken }, screenshot: broken });
			const c = fakeContext(folder, device);
			c.device = device;
			install(c, { chapters: false, groups: false });
			assert.ok(existsSync(join(folder, 'ctrf.json')), 'install writes the first report');
			await hooks.start('one', c);
			await hooks.failed('one', Error('x'), c);
			await hooks.finished('one', c);
			// Even with a context that makes the recorder itself fail.
			await hooks.finished('two', null as never);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

	test('record every restart, charged to the scenario that failed before it', async () => {
		const c = fakeContext('unused');
		const recorder = new Recorder(c);
		await recorder.start('fine', c);
		await recorder.finished('fine', c);
		await recorder.start('timed out', c);
		recorder.entries[1].error = 'test timed out after 600000ms';
		c.restartsLeft -= 2;
		await recorder.start('next', c);
		assert.deepEqual(recorder.died, ['timed out: test timed out after 600000ms', 'timed out: the browser was restarted again']);
		assert.equal(recorder.entries[1].died, true);
	});

	test('tell the scenario a stop cuts short from the ones that ended or failed before it', async () => {
		const c = fakeContext('unused');
		const recorder = new Recorder(c);
		for (const name of ['ended', 'failed', 'running']) await recorder.start(name, c);
		await recorder.finished('ended', c);
		// Its evidence is still being taken when the stop comes.
		recorder.entry('failed')!.error = 'The dialog overflows the viewport by 12 px';
		assert.equal(recorder.cutShort('running'), false, 'nothing is cut short while no stop came');
		recorder.stop('SIGTERM');
		await recorder.start('after the stop', c);
		assert.deepEqual(['ended', 'failed', 'running', 'after the stop'].map((name) => recorder.cutShort(name)), [false, false, true, true]);
	});

	test('take nothing of a browser that is being closed', async () => {
		const calls = { films: [] as string[], stopped: 0, screenshots: 0 };
		const c = fakeContext('unused', fakeDevice({}, calls));
		const recorder = new Recorder(c);
		await recorder.start('running', c);
		c.device = await c.launch();
		recorder.stop('SIGTERM');
		await recorder.failed('running', Object.assign(Error('The browser is not running'), { name: 'DeviceDied' }), c);
		await recorder.start('after the stop', c);
		assert.deepEqual([calls.screenshots, calls.films, recorder.died], [0, [], []]);
	});

	test('start a new film part on a restarted device', async () => {
		const folder = mkdtempSync(join(tmpdir(), 'parts-'));
		try {
			const calls = { films: [] as string[], stopped: 0, screenshots: 0 };
			const c = fakeContext(folder, fakeDevice({}, calls));
			c.device = await c.launch();
			let now = 1000;
			const recorder = new Recorder(c, { chapters: false, now: () => now });
			await recorder.start('a', c);
			now = 5000;
			await recorder.finished('a', c);
			await recorder.start('b', c);
			now = 9000;
			c.device = fakeDevice({}, calls);
			await recorder.start('c', c);
			now = 12000;
			await recorder.finish();
			assert.deepEqual(calls.films.map((f) => f.slice(folder.length + 1)), ['film.mp4', 'film-2.mp4']);
			assert.equal(calls.stopped, 2);
			assert.deepEqual(recorder.entries.map((e) => [e.film, e.filmAt]), [[undefined, 0], [undefined, 4000], ['film-2.mp4', 0]]);
			assert.deepEqual(recorder.chapters(0, now), [
				{ title: 'a', start: 0, end: 4000 },
				{ title: 'b', start: 4000, end: 8000 }
			]);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});

});

describe('a run GitHub cancels, with SIGINT and then SIGTERM', () => {
	const first = ['first', 'passed', 'pass', null];
	const interrupted = ['second', 'other', 'interrupted', 'Interrupted: the job was stopped (SIGINT) before this scenario ended'];
	/** The report's scenarios after the first signal and after the second. */
	const stopped = async (failed: 'before' | 'between' | 'never') => {
		const folder = mkdtempSync(join(tmpdir(), 'stopped-'));
		try {
			const { stdout } = await run(process.execPath, [fileURLToPath(new URL('./fixtures/run-stopped.ts', import.meta.url)), folder, failed]);
			return stdout.trim().split('\n').map((line) => JSON.parse(line) as unknown);
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	};

	test('has the scenario that ran as interrupted, though its own result never came', async () => {
		assert.deepEqual(await stopped('never'), [[first, interrupted], [first, interrupted]]);
	});

	test('has it once when its own result came between the two signals', async () => {
		assert.deepEqual(await stopped('between'), [[first, interrupted], [first, interrupted]]);
	});

	test('has a scenario that had failed before as failed, though its evidence was never whole', async () => {
		const red = ['second', 'failed', 'fail', 'The dialog overflows the viewport by 12 px'];
		assert.deepEqual(await stopped('before'), [[first, red], [first, red]]);
	});
});

describe('saving', () => {
	test('a save still writing never replaces a report made after it', async () => {
		const results = mkdtempSync(join(tmpdir(), 'compat-save-'));
		try {
			const c = fakeContext(results);
			const named = (reportId: string) => ({ reportId }) as CTRFReport;
			const slow = save(c, named('running'));
			saveSync(c, named('interrupted'));
			await slow;
			assert.equal(JSON.parse(readFileSync(join(results, REPORT_FILE), 'utf8')).reportId, 'interrupted');
			assert.deepEqual(readdirSync(results).filter((name) => name.endsWith('.tmp')), []);
			await save(c, named('ended'));
			assert.equal(JSON.parse(readFileSync(join(results, REPORT_FILE), 'utf8')).reportId, 'ended');
		} finally {
			rmSync(results, { recursive: true, force: true });
		}
	});
});

describe('failure kinds', () => {
	const machine = (message: string) => {
		const e = Error(message);
		e.stack = `Error: ${message}\n    at Adb.shell (/r/node_modules/appium-adb/build/lib/tools/adb-commands.js:1:1)`;
		return e;
	};
	test('infrastructure when the machinery fails in a known runner way', () => {
		const messages = [
			'The runner has received a shutdown signal.',
			'The runner has lost communication with the server',
			'The hosted runner was lost',
			'ENOSPC: no space left on device, write',
			'SimMetalHost crashed (EXC_BAD_ACCESS)',
			'simctl boot timed out after 120 s',
			'Unable to boot the Simulator',
			'CoreSimulatorService connection became invalid',
			'xcodebuild failed with code 65',
			'The emulator did not boot in 300 s',
			'The instrumentation process cannot be initialized',
			'Could not proxy command to the remote server',
			'chromedriver exited unexpectedly with code 1',
			'adb: device offline',
			'adb: protocol fault (couldn\'t read status)',
			"error: device 'emulator-5554' not found",
			'chrome not reachable',
			'invalid session id',
			'connect ECONNREFUSED 127.0.0.1:4723',
			'Remote debugger is not connected'
		];
		for (const message of messages) {
			assert.ok(fromMachinery(machine(message)));
			assert.equal(classify(message, { machinery: true }), 'infrastructure', message);
		}
		for (const sign of INFRASTRUCTURE) assert.ok(messages.some((m) => sign.test(m)), `no failure here shows what ${sign} is for`);
		const died = Object.assign(Error('wrapped', { cause: Object.assign(Error('adb: device offline'), { name: 'DeviceDied' }) }));
		assert.ok(fromMachinery(died));
	});
	test('never from a check’s words alone', () => {
		assert.ok(!fromMachinery(Error('connect ECONNREFUSED 127.0.0.1:9')));
		assert.equal(classify('connect ECONNREFUSED 127.0.0.1:9', { machinery: false }), 'product');
		assert.equal(classify("Provisioning failed, so the browser was not started: The machine's setup stopped: `apt-get update` brought nothing"), 'infrastructure');
	});
	test('unknown for deaths, timeouts and cancellations without those signs', () => {
		assert.equal(classify('session deleted because of page crash', { died: true, machinery: true }), 'unknown');
		assert.equal(classify('test timed out after 600000ms', { timedOut: true }), 'unknown');
		assert.equal(classify('Cancelled', { cancelled: true }), 'unknown');
	});
});

describe('names, messages and chapters', () => {
	test('slugs, clocks and screens', () => {
		assert.equal(slug('Dialog: “Esami” at 320×568!'), 'dialog-esami-at-320-568');
		assert.equal(clock(65_400), '1:05');
		assert.equal(clock(3_725_000), '1:02:05');
		assert.equal(
			describeScreen({ size: '1080x2400', density: 420, navigation: 'threebutton', text: 1.3, dark: true, turned: true, bars: 'bottom' }),
			'1080x2400, 420 dpi, 3 buttons, text 130%, dark, landscape, bars bottom'
		);
	});
	test('readable failures without the measurements phones attach', () => {
		assert.equal(readable('Covered: {"url":"/home","rect":{"x":1},"violation":"button under the bar"} more\nstack'), 'Covered: button under the bar');
		assert.equal(readable('a | b | c | d | e'), 'a; b; c; and 2 more');
	});
	test('WebVTT and FFMETADATA chapters', () => {
		const chapters = [
			{ title: 'start', start: 0, end: 1500 },
			{ title: 'a=b; #c', start: 1500, end: 61_000 }
		];
		assert.equal(webvtt(chapters), 'WEBVTT\n\n1\n00:00:00.000 --> 00:00:01.500\nstart\n\n2\n00:00:01.500 --> 00:01:01.000\na=b; #c\n');
		assert.match(ffmetadata(chapters), /title=a\\=b\\; \\#c/);
	});
});

describe('what GitHub is told', () => {
	test('annotations per failure, and one warning for the popups', () => {
		const report: CTRFReport = {
			reportFormat: 'CTRF',
			specVersion: '0.3.0',
			results: {
				tool: { name: 'node:test' },
				summary: { tests: 1, passed: 0, failed: 1, skipped: 0, pending: 0, other: 0, start: 0, stop: 1 },
				tests: [{ name: 'dialog fits', status: 'failed', duration: 1, message: 'Overflows {"url":"/x","violation":"by 3 px"}\nstack' }],
				environment: {
					extra: {
						target: 'pixel',
						platform: 'android',
						device: 'Pixel 5',
						browser: 'chrome',
						browserVersion: '140',
						system: 'Android 15',
						screen: 'text 130%',
						started: 0,
						died: ['x: adb: device offline'],
						unprevented: ['Translate', 'Save password?']
					}
				}
			}
		};
		const lines: string[] = [];
		const write = process.stdout.write;
		process.stdout.write = ((chunk: string) => (lines.push(String(chunk)), true)) as typeof process.stdout.write;
		try {
			github(report);
		} finally {
			process.stdout.write = write;
		}
		const text = lines.join('');
		assert.match(text, /::error title=pixel · text 130%25%3A dialog fits::Overflows by 3 px/);
		assert.match(text, /::warning title=pixel · text 130%25%3A the browser was restarted::x: adb: device offline/);
		assert.equal(text.match(/popups not prevented/g)?.length, 1);
		assert.match(text, /Translate, Save password\?/);
	});
});

test('stopping a film may take a minute, and a second for every ten it ran: a 2-hour film 13 minutes', () => {
	assert.equal(filmStopLimit(0), EVIDENCE_TIMEOUT * 2);
	assert.equal(filmStopLimit(2 * 3600_000), 60_000 + 720_000);
	assert.equal(filmStopLimit(-5), EVIDENCE_TIMEOUT * 2);
});
