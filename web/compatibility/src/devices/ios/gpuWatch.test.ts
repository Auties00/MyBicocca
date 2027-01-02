// The watch for a crash of the simulator's graphics beside each command (device.ts `gpuWatch`), on the real clock.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IosDevice } from './device.ts';

test('the watch beside a command leaves no timer behind once the command is done', async () => {
	const device = Object.assign(Object.create(IosDevice.prototype) as object, { core: { since: new Date() } }) as unknown as { gpuWatch(what: string): { stop(): void } };
	const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
	const before = timers();
	const watch = device.gpuWatch('open');
	assert.equal(timers(), before + 1);
	watch.stop();
	await new Promise(setImmediate);
	assert.equal(timers(), before);
});
