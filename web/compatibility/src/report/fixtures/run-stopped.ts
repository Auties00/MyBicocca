// A run that GitHub cancels, as the reporter sees it: SIGINT while the scenario `second` runs, SIGTERM later. Writes
// the report each time, and prints its scenarios after each step:
// node src/report/fixtures/run-stopped.ts <results-folder> <when it failed: before | between | never>
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestEvent } from 'node:test/reporters';
import { setTimeout as delay } from 'node:timers/promises';
import { DeviceDied } from '../../devices/device.ts';
import { recorderFor } from '../evidence.ts';
import { reporter } from '../reporter.ts';
import { fakeContext, fakeDevice } from './fake.ts';

const [results, failed] = process.argv.slice(2);
const c = fakeContext(results);
const device = fakeDevice();
c.device = device;
const recorder = recorderFor(c);
// As cli/screen.ts listens: the reporter leaves the process's end to it.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {});

const place = { nesting: 0, file: 'x.test.ts', line: 1, column: 1 };
const start = (name: string) => ({ type: 'test:start', data: { ...place, name } }) as TestEvent;
const pass = (name: string) => ({ type: 'test:pass', data: { ...place, name, details: { duration_ms: 5 } } }) as TestEvent;
const fail = (name: string, cause: Error) => ({ type: 'test:fail', data: { ...place, name, details: { duration_ms: 5, error: Object.assign(Error(cause.message, { cause }), { failureType: 'testCodeFailure' }) } } }) as unknown as TestEvent;
const signal = async (name: 'SIGINT' | 'SIGTERM') => {
	process.emit(name, name);
	await delay(100);
	const { results: report } = JSON.parse(readFileSync(join(results, 'ctrf.json'), 'utf8')) as { results: { tests: { name: string; status: string; rawStatus: string; message?: string }[] } };
	console.log(JSON.stringify(report.tests.map((t) => [t.name, t.status, t.rawStatus, t.message?.split('\n')[0]])));
};

async function* events() {
	yield start('first');
	await recorder.start('first', c);
	await recorder.finished('first', c);
	yield pass('first');
	yield start('second');
	await recorder.start('second', c);
	const wrong = Error('The dialog overflows the viewport by 12 px');
	if (failed === 'before') {
		// Its picture takes longer than the job has left.
		device.screenshot = () => new Promise(() => {});
		void recorder.failed('second', wrong, c);
	}
	await signal('SIGINT');
	if (failed === 'between') {
		const gone = new DeviceDied('The browser is not running');
		await recorder.failed('second', gone, c);
		await recorder.finished('second', c);
		yield fail('second', gone);
	}
	await signal('SIGTERM');
}

const run = reporter(c, { github: false, interval: 0 })(events());
while (!(await run.next()).done);
process.exit(0);
