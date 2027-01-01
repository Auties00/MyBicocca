import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { SimulatorStill } from '../device.ts';
import { NoAnswer, answered, beforeBrowser, retry, run } from './shell.ts';

test('a command that gave no answer in its time is the Mac’s standing still; an app that did not start, or an error it told, is not', async () => {
	for (const stream of [false, true]) {
		const command = (script: string, timeout?: number) => beforeBrowser(() => run(process.execPath, ['-e', script, 'xcodebuild'], { timeout, stream }));
		await assert.rejects(command('setTimeout(() => {}, 20_000)', 500), (e) => e instanceof SimulatorStill && e.stillFor === 0.5 && e.message.includes('xcodebuild: timed out after 500ms'));
		await assert.rejects(command('console.error("timed out after 500ms"); process.exitCode = 3'), (e) => !(e instanceof SimulatorStill) && /ended with 3|xcodebuild: timed out after 500ms/.test((e as Error).message));
	}
	// A boot that failed at once told why; one that used its whole time did not.
	const boot = (after: number) => beforeBrowser(() => answered("The simulator's boot", 200, () => delay(after).then(() => Promise.reject(Error('no such runtime')))));
	await assert.rejects(boot(0), (e) => !(e instanceof SimulatorStill) && (e as Error).message === 'no such runtime');
	await assert.rejects(boot(250), (e) => e instanceof SimulatorStill && e.stillFor === 0.2);
	// Safari's first start: a refusal is asked again, no answer is not.
	const start = async (after: number) => {
		let asked = 0;
		const launch = () => (asked++, answered("Safari's first start", 100, () => delay(after).then(() => Promise.reject(Error('refused')))));
		const error = await beforeBrowser(() => retry(3, 1, launch, (e) => e instanceof NoAnswer)).catch((e: unknown) => e);
		return { asked, still: error instanceof SimulatorStill };
	};
	assert.deepEqual(await start(0), { asked: 3, still: false });
	assert.deepEqual(await start(150), { asked: 1, still: true });
	// As node-simctl says it.
	const theirs = (command: string) => beforeBrowser(() => Promise.reject(Error(`Command '/usr/bin/xcrun simctl ${command} UDID com.apple.mobilesafari' timed out after 120000ms`)));
	await assert.rejects(theirs('appinfo'), (e) => e instanceof SimulatorStill && e.stillFor === 120);
	await assert.rejects(theirs('launch'), (e) => !(e instanceof SimulatorStill));
	assert.equal(await beforeBrowser(async () => 'answer'), 'answer');
});
