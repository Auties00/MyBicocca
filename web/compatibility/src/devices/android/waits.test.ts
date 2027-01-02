// The waits that end in a failure: how long each goes on, how often it looks, and what it says it last saw.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ADB } from 'appium-adb';
import { Emulator } from './adb.ts';
import { WebDriverChannel } from './page.ts';
import { fold, type Hinged } from './posture.ts';
import { setLocale, SYSTEM_LOCALE } from './provision.ts';

/** The words of a wait that fails once its limit is over, and no later than the pause it is in then. */
async function failing(wait: () => Promise<unknown>, limit: number, pause: number): Promise<string> {
	const start = Date.now();
	try {
		await wait();
	} catch (error) {
		const ms = Date.now() - start;
		assert.ok(ms >= limit && ms < limit + pause + 200, `failed after ${ms} ms`);
		return (error as Error).message;
	}
	throw Error('it did not fail');
}

/** A page whose document reads so, look by look, the last one from then on. */
function page(...reads: string[]) {
	const looks: number[] = [];
	const channel = new WebDriverChannel(async <T>() => {
		looks.push(Date.now());
		return reads[Math.min(looks.length, reads.length) - 1] as T;
	});
	return { channel, looks };
}

test('the next document: another one, and ready; a second look 250 ms after the first', async () => {
	const { channel, looks } = page('1 /a ready', '2 /b loading', '2 /b ready');
	await channel.next('1 /a ready');
	assert.equal(looks.length, 3);
	assert.ok(looks[1] - looks[0] >= 250 && looks[1] - looks[0] < 400, String(looks[1] - looks[0]));
	assert.equal(await failing(() => page('1 /a ready').channel.next('1 /a ready', 20_000), 20_000, 250), 'No new document within 20000 ms (still 1 /a ready)');
});

test('a page that never has its bundle', async () => {
	const { channel, looks } = page('1 /a loading', '1 /a ready');
	await channel.ready();
	assert.equal(looks.length, 2);
	assert.equal(await failing(() => page('1 /a loading').channel.ready(), 45_000, 250), 'The page did not become interactive within 45000 ms (1 /a loading)');
});

/** A foldable whose posture Android names so, look by look. */
function hinge(...states: string[]) {
	const done: string[] = [];
	let looks = 0;
	const e = {
		emu: async (...args: string[]) => void done.push(args.join(' ')),
		api: async () => 34,
		sh: async () => {
			done.push('look');
			return states[Math.min(looks++, states.length - 1)];
		}
	};
	const sleep = async (ms: number) => void (await new Promise((then) => setTimeout(then, ms)), done.push(`${ms} ms`));
	return { h: { e: e as unknown as Emulator, physical: { width: 1, height: 1 }, sleep } satisfies Hinged, done };
}

test("a fold is looked for through the device's own pause, which ends it where the scenario is given up", async () => {
	const { h, done } = hinge('OPENED', 'OPENED', 'CLOSED');
	await fold(h, 'closed');
	assert.deepEqual(done, ['fold', 'look', '500 ms', 'look', '500 ms', 'look']);
	assert.equal(await failing(() => fold(hinge('HALF_OPENED').h, 'open'), 15_000, 500), 'The hinge did not reach open: HALF_OPENED');
	const given = { ...hinge('OPENED').h, sleep: () => Promise.reject(Error('abandoned')) };
	assert.equal(await failing(() => fold(given, 'closed'), 0, 0), 'abandoned');
});

test('an emulator that does not boot again', async () => {
	const adb = { adbExec: async () => 'the crash', shell: async () => '0', waitForDevice: async () => {} } as unknown as ADB;
	assert.equal(await failing(() => new Emulator(adb, 'emulator-5554').reboot(), 400_000, 2000), 'The emulator did not boot again.\nthe crash');
});

test('a language that stays as it is', async () => {
	const emulator = { api: async () => 36, install: async () => {}, sh: async (args: string[]) => (args[0] === 'getprop' ? 'en-US' : args[0] === 'pm' ? 'package:/x' : args[1] === 'broadcast' ? 'result=0' : '') };
	const words = await failing(() => setLocale(emulator, SYSTEM_LOCALE), 30_000, 250);
	assert.match(words, /^The system's language stayed en-US, not it-IT, on API 36: result=0; the receiver's log: nothing$/);
});
