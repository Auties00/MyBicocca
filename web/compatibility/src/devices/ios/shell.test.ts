import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { SimulatorStill } from '../device.ts';
import { answered, beforeBrowser, firstStart, run } from './shell.ts';
import { silentStarts } from './versions.ts';

test("Safari's first start: a refusal is asked again, no answer only as often as its iOS allows, and both are said", async (t) => {
	const log = t.mock.method(console, 'log', () => {});
	/** What each start does: 'silent' ends after its time, 'refused' at once, else it starts. */
	const start = async (silent: number, ...does: string[]) => {
		log.mock.resetCalls();
		let asked = 0;
		const launch = async () => {
			const now = does[asked++] ?? does.at(-1);
			if (now === 'silent') await delay(70);
			if (now !== 'starts') throw Error(now);
		};
		const error = await beforeBrowser(() => firstStart(launch, silent, 50, 1)).catch((e: unknown) => e);
		return { asked, ended: error === undefined ? 'started' : error instanceof SimulatorStill ? 'still' : 'failed', said: log.mock.calls.map((c) => String(c.arguments[0]).replace(/in \d+ s/, 'in')) };
	};
	assert.deepEqual(await start(1, 'silent', 'starts'), { asked: 1, ended: 'still', said: ["Safari's first start gave no answer in 0.05 s (1 of at most 1)"] });
	assert.deepEqual(await start(3, 'silent', 'refused', 'silent', 'starts'), {
		asked: 4,
		ended: 'started',
		said: ["Safari's first start gave no answer in 0.05 s (1 of at most 3)", "Safari's first start gave no answer in 0.05 s (2 of at most 3)", 'Safari first started in, after 2 without an answer']
	});
	assert.equal((await start(3, 'silent')).asked, 3);
	assert.equal((await start(3, 'silent')).ended, 'still');
	const refused = await start(1, 'refused');
	assert.deepEqual([refused.asked, refused.ended, refused.said], [10, 'failed', []]);
	assert.deepEqual(['15.5', '18.6', '26.0', '26.5', '27.0', '27.2'].map(silentStarts), [3, 3, 3, 3, 1, 1]);
});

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
	// As node-simctl says it.
	const theirs = (command: string) => beforeBrowser(() => Promise.reject(Error(`Command '/usr/bin/xcrun simctl ${command} UDID com.apple.mobilesafari' timed out after 120000ms`)));
	await assert.rejects(theirs('appinfo'), (e) => e instanceof SimulatorStill && e.stillFor === 120);
	await assert.rejects(theirs('launch'), (e) => !(e instanceof SimulatorStill));
	assert.equal(await beforeBrowser(async () => 'answer'), 'answer');
});
