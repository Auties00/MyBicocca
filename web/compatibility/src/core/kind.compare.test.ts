// Until the suite's failures go by core/errors.ts, its signs and its verdicts are those of report/kind.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceDied, NotPressable, PressCovered } from '../devices/device.ts';
import { classify, type Facts, fromMachinery, INFRASTRUCTURE } from '../report/kind.ts';
import { SetupStopped } from '../setup/steadily.ts';
import { run } from './process.ts';
import { MACHINE_SIGNS, machineWork, sideOf, TimedOut } from './errors.ts';

test('the signs are the same', () => assert.deepEqual(MACHINE_SIGNS.map(String), INFRASTRUCTURE.map(String)));

test('a failure is laid at the same door', async () => {
	/** An error as thrown in a file: what report/kind.ts goes by. */
	const thrownIn = (file: string, message: string) => Object.assign(Error(message), { stack: `Error: ${message}\n    at press (${file}:1:1)` });
	const died = new DeviceDied('no answer', { cause: Error('socket hang up') });
	// As the shared runner ends a simctl that hangs: here another program with its words.
	const hung = await run(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'xcrun', 'simctl', 'io'], { limit: 300 }).then(() => assert.fail('ended'), (error: Error) => error);
	assert.match(hung.message, /simctl io took longer than 0\.3 s/);
	hung.stack = `Error: ${hung.message}\n    at async xcrun (/w/src/devices/ios/shell.ts:1:1)`;
	assert.equal(sideOf(hung), 'infrastructure');
	const failures: [error: Error, outOfADevice: boolean][] = [
		[thrownIn('/w/src/devices/ios/device.ts', 'invalid session id'), true],
		[thrownIn('/w/node_modules/webdriverio/build/index.js', 'connect ECONNREFUSED 127.0.0.1:4723'), true],
		[thrownIn('/w/src/devices/android/device.ts', 'button "Accedi" cannot be scrolled into view'), true],
		[thrownIn('/w/src/suite/areas/network.ts', 'the page said ECONNREFUSED'), false],
		[new SetupStopped('`apt-get update` brought nothing for 3 minutes, twice'), false],
		[died, true],
		[hung, false],
		[thrownIn('/w/src/suite/areas/network.ts', 'the page says simctl took longer than 60 s'), false],
		// What a device finds wrong with the page, and a check's own wait: the product's.
		[new NotPressable('button "Accedi": busy', 'busy'), true],
		[new PressCovered('button "Accedi": the page says a press where it is marked meets div.bar, not the control', 'div.bar'), true],
		[new TimedOut('the menu', 2000, { says: 'Timed out after 2 s waiting for the menu', last: 'missing' }), false]
	];
	for (const [error, device] of failures) {
		if (device) await assert.rejects(machineWork(() => Promise.reject(error)));
		for (const facts of [{}, { died: true }, { timedOut: true }, { cancelled: true }] satisfies Facts[])
			for (const one of [error, Error('The step failed', { cause: error })]) {
				const words = [one, one.cause].filter((e) => e instanceof Error).map((e) => [e.message, (e.cause as Error | undefined)?.message].join('\n')).join('\n');
				if (error instanceof NotPressable || error instanceof PressCovered || error instanceof TimedOut) assert.equal(sideOf(one, facts), facts.died || facts.timedOut || facts.cancelled ? 'unknown' : 'product', error.message);
				assert.equal(sideOf(one, facts), classify(words, { ...facts, machinery: fromMachinery(one) }), `${error.message}, ${JSON.stringify(facts)}`);
			}
	}
});
