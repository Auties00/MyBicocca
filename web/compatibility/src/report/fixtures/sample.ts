// A tiny run for the reporter's test, driven by run-sample.ts. `scenario` belongs to the suite
// module, so this stands in for it: the hooks around each test, as suite/context.ts describes them,
// and the scenario's place remembered for the report.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { before, describe, test, type TestContext } from 'node:test';
import { getCallSites } from 'node:util';
import { machineWork } from '../../core/errors.ts';
import { DeviceDied, type Device } from '../../devices/device.ts';
import { context, hooks } from '../../suite/context.ts';
import { callerLocation, remember } from '../../suite/locations.ts';

function scenario(name: string, run: (t: TestContext) => Promise<void> | void) {
	// As suite/context.ts will: where the scenario is written, not where test() is called. Here the
	// helper itself is a frame to skip.
	const callers = getCallSites().slice(1);
	remember(name, callerLocation(callers));
	test(name, async (t) => {
		const c = context();
		await hooks.start(name, c);
		try {
			await run(t);
		} catch (error) {
			await hooks.failed(name, error, c);
			// What the suite does when the browser died: a restart, charged to the job.
			if (error instanceof DeviceDied) c.restartsLeft--;
			throw error;
		} finally {
			await hooks.finished(name, c);
		}
	});
}

/** How many tests the report on disk has right now. */
const onDisk = () => {
	const file = join(context().results, 'ctrf.json');
	return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).results.tests.length : -1;
};

scenario('the browser starts', async (t) => {
	t.diagnostic(`report before any result: ${onDisk()} tests`);
	const c = context();
	c.device = (await c.launch()) as Device;
});
scenario('the home page loads', async (t) => {
	t.diagnostic('bars: 56 px at the top, 48 px at the bottom');
	await new Promise((r) => setTimeout(r, 20));
});
scenario('the dialog fits', () => {
	throw Error('The dialog overflows the viewport by 12 px');
});
scenario('the camera opens', (t) => {
	t.skip('This device has no camera');
});
scenario('the browser survives the map', () => {
	throw new DeviceDied('The browser stopped answering');
});
scenario('the driver is gone', () => {
	const error = Error('chrome not reachable');
	error.stack = 'Error: chrome not reachable\n    at Browser.url (/runner/node_modules/webdriverio/build/commands/url.js:10:5)';
	// As it comes out of a device's lease.
	machineWork(() => {
		throw error;
	});
});
scenario('the network check', () => {
	throw Error('The page shows a raw error: connect ECONNREFUSED 127.0.0.1:9');
});
test('decided before the run', { skip: 'Only on phones' }, () => {});
describe('layers', () => {
	scenario('the menu opens', (t) => {
		t.diagnostic('contrast 4.4:1 on the menu (stored list)');
	});
});
scenario('the report keeps up', async (t) => {
	// Longer than the reporter's interval: its trailing write has the results so far.
	await new Promise((r) => setTimeout(r, 600));
	t.diagnostic(`report mid-run: ${onDisk()} tests`);
});
test('a later check', { todo: 'not written yet' }, () => {
	throw Error('not yet');
});
test('a slow check', { timeout: 50 }, () => new Promise((r) => setTimeout(r, 300)));
describe('a suite that throws', () => {
	test('never runs', () => {});
	throw Error('The suite could not be built');
});
describe('a suite whose hook fails', () => {
	before(() => {
		throw Error('The fixture did not load');
	});
	test('first after the hook', () => {});
	test('second after the hook', () => {});
});
test('a parent', async (t) => {
	await t.test('a child that passes', () => {});
	await t.test('a child that fails', () => {
		throw Error('The child found a problem');
	});
});
test('a parent that passes', async (t) => {
	await t.test('its only child', () => {});
});
// Registered, and no test of it ever ran.
remember('lost on the way', { file: import.meta.filename, line: 1 });
