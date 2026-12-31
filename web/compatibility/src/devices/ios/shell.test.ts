import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SimulatorStill } from '../device.ts';
import { beforeBrowser, run } from './shell.ts';

test('a question the simulator did not answer in its time is its standing still; an app that did not start, or an error it told, is not', async () => {
	const silent = (...args: string[]) => run(process.execPath, ['-e', 'setTimeout(() => {}, 20_000)', 'simctl', ...args], { timeout: 500 });
	await assert.rejects(beforeBrowser(() => silent('spawn', 'UDID', 'defaults')), (e) => e instanceof SimulatorStill && e.stillFor === 0.5 && e.message.includes('simctl spawn UDID'));
	await assert.rejects(beforeBrowser(() => silent('launch', 'UDID', 'com.apple.mobilesafari')), (e) => !(e instanceof SimulatorStill));
	await assert.rejects(beforeBrowser(() => run(process.execPath, ['-e', 'process.exit(3)', 'simctl', 'spawn'])), (e) => !(e instanceof SimulatorStill));
	// As node-simctl says it.
	const theirs = Error("Command '/usr/bin/xcrun simctl appinfo UDID com.apple.mobilesafari' timed out after 120000ms");
	await assert.rejects(beforeBrowser(() => Promise.reject(theirs)), (e) => e instanceof SimulatorStill && e.stillFor === 120);
	assert.equal(await beforeBrowser(async () => 'answer'), 'answer');
});
