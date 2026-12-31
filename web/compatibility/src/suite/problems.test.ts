import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Abandoned, DeviceDied, DeviceFault, SimulatorStill, Unsupported } from '../devices/device.ts';
import { GivenUp, Skip } from './context.ts';
import { Problems } from './problems.ts';

const failing = (error: unknown) => async () => Promise.reject(error);

test('a check that fails is kept, and said in the scenario\u2019s words; one that passes leaves nothing', async () => {
	const problems = new Problems(' | ');
	assert.equal(await problems.of(async () => 'fine'), true);
	problems.judge();
	assert.equal(await problems.of(failing(Error('overflow')), (said) => `1280x800 ${said}`), false);
	problems.add('no ring', 'no focus');
	assert.throws(() => problems.judge(), { message: '1280x800 overflow | no ring | no focus' });
	// Told once: what it is told in may be kept by another.
	problems.judge();
	assert.deepEqual(problems.untold(), []);
});

test('what ends a scenario goes through a check, as it was thrown', async () => {
	const problems = new Problems();
	const still = new DeviceDied('no answer', { cause: new SimulatorStill('stood still', 80) });
	for (const error of [new DeviceDied('dead'), still, Error('wrapped', { cause: still }), new Abandoned('over'), new GivenUp('late'), new Skip('no hinge'), new Unsupported('no forced colours')])
		await assert.rejects(problems.of(failing(error)), (thrown) => thrown === error, error.message);
	problems.judge();
});

test('a single failure can be thrown as it came, with its cause; two are told together', async () => {
	const fault = new DeviceFault('no Page Zoom');
	const one = new Problems();
	await one.of(failing(fault));
	assert.throws(() => one.judge({ alone: true }), (thrown) => thrown === fault);
	const two = new Problems();
	await two.of(failing(fault));
	two.add('overflow');
	assert.throws(() => two.judge({ alone: true }), { name: 'Error', message: 'no Page Zoom || overflow' });
});
