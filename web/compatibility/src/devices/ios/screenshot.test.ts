// The simulator's own picture, taken by `xcrun simctl`: here a stand-in that refuses or draws one. Asked for
// again where a busy simulator refuses, and its time told apart from turning it upright (timing.ts).
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { PNG } from 'pngjs';
import { targets } from '../../config/matrix.ts';
import type { DeviceInfo } from '../device.ts';
import { internals } from './device.ts';
import { Token } from './lease.ts';
import { taken } from './timing.ts';
import type { IosTarget } from './versions.ts';

const target = targets.find((t) => t.kind === 'ios') as IosTarget;
const info: DeviceInfo = { platform: 'ios', browser: 'safari', browserVersion: '26.0', system: 'iOS 26.0', device: 'iPhone', screen: '', touch: true };
/** As simctl draws it: upright, 20 wide and 30 high, also of a simulator turned on its side. */
const PICTURE = PNG.sync.write(new PNG({ width: 20, height: 30 }));

/** A device on a simulator that refuses its first `refusals` pictures; `asked` counts them all. */
function device(t: TestContext, refusals: number, orientation: 'portrait' | 'landscape' = 'portrait') {
	const results = mkdtempSync(join(tmpdir(), 'ci-screenshot-'));
	let asked = 0;
	const real = childProcess.execFile;
	childProcess.execFile = ((program: string, args: string[], _options: unknown, done: (error: Error | null, stdout: string, stderr: string) => void) => {
		assert.deepEqual([program, ...args.slice(0, 5)], ['xcrun', 'simctl', 'io', 'UDID', 'screenshot', '--type=png']);
		if (++asked <= refusals) return done(Error('exit 60'), '', 'Timeout waiting for screen surfaces');
		writeFileSync(args[5], PICTURE);
		done(null, '', '');
	}) as unknown as typeof childProcess.execFile;
	syncBuiltinESMExports();
	t.after(() => {
		childProcess.execFile = real;
		syncBuiltinESMExports();
		rmSync(results, { recursive: true, force: true });
	});
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '26.0', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', results);
	core.scale = 2;
	core.state.orientation = orientation;
	return { d: new internals.IosDevice(core, info, () => true, new Token(), 'com.apple.mobilesafari'), asked: () => asked, left: () => readdirSync(results) };
}

test('a picture the busy simulator refuses is asked for twice more, and its file does not stay in the results', async (t) => {
	const twice = device(t, 2);
	assert.deepEqual(await twice.d.screenshot('screen'), PICTURE);
	assert.deepEqual([twice.asked(), twice.left()], [3, []]);
	const never = device(t, 3);
	await assert.rejects(never.d.screenshot('screen'), /Timeout waiting for screen surfaces/);
	assert.deepEqual([never.asked(), never.left()], [3, []]);
});

test("the simulator's own time and the turning upright are told apart within a picture's", async (t) => {
	taken();
	const { d } = device(t, 1, 'landscape');
	const { width, height } = PNG.sync.read(await d.screenshot('screen'));
	assert.deepEqual([width, height], [30, 20]);
	const { screenshots, simctl, orient } = taken();
	assert.deepEqual([screenshots.calls, simctl.calls, orient.calls], [1, 1, 1]);
	// The pause after a refusal is the simulator's; both parts are inside the whole.
	assert.ok(simctl.ms >= 1400, `${simctl.ms} ms`);
	assert.ok(simctl.ms + orient.ms <= screenshots.ms + 1, JSON.stringify({ screenshots, simctl, orient }));
});
