// The simulator's own picture, taken by `xcrun simctl`: here a stand-in that refuses or draws one. Asked for
// again where a busy simulator refuses, and its time told apart from ours with it (timing.ts).
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { PNG } from 'pngjs';
import { targets } from '../../config/matrix.ts';
import type { DeviceInfo } from '../device.ts';
import { internals } from './device.ts';
import { mac } from './shell.ts';
import { taken } from './timing.ts';
import type { IosTarget } from './versions.ts';

const target = targets.find((t) => t.kind === 'ios') as IosTarget;
const info: DeviceInfo = { platform: 'ios', browser: 'safari', browserVersion: '26.0', system: 'iOS 26.0', device: 'iPhone', screen: '', touch: true };
/** As simctl draws it: upright, 20 wide and 30 high, also of a simulator turned on its side. */
const PICTURE = PNG.sync.write(new PNG({ width: 20, height: 30 }));

/** A device on a simulator that refuses its first `refusals` pictures; `asked` counts them all. */
function device(t: TestContext, refusals: number, orientation: 'portrait' | 'landscape' = 'portrait', refusal = 'Timeout waiting for screen surfaces') {
	const results = mkdtempSync(join(tmpdir(), 'ci-screenshot-'));
	let asked = 0;
	const pictures = t.mock.method(mac, 'run', async (program: string, args: readonly string[]) => {
		assert.deepEqual([program, ...args.slice(0, 5)], ['xcrun', 'simctl', 'io', 'UDID', 'screenshot', '--type=png']);
		if (++asked <= refusals) throw Error(refusal);
		writeFileSync(args[5]!, PICTURE);
		return { stdout: '', stderr: '', code: 0 };
	});
	t.after(() => {
		pictures.mock.restore();
		rmSync(results, { recursive: true, force: true });
	});
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '26.0', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', results);
	core.scale = 2;
	core.state.orientation = orientation;
	return { d: new internals.IosDevice(core, info, () => true, 'com.apple.mobilesafari'), asked: () => asked, left: () => readdirSync(results) };
}

test('a picture the busy simulator refuses is asked for twice more, and its file does not stay in the results', async (t) => {
	const twice = device(t, 2);
	assert.deepEqual(await twice.d.screenshot('screen'), PICTURE);
	assert.deepEqual([twice.asked(), twice.left()], [3, []]);
	const never = device(t, 3);
	await assert.rejects(never.d.screenshot('screen'), /Timeout waiting for screen surfaces/);
	assert.deepEqual([never.asked(), never.left()], [3, []]);
});

test('the driver is asked for the picture where simctl timed out, by its own word or ours', async (t) => {
	for (const refusal of ['An error was encountered processing the command (code=60): Operation timed out', 'xcrun simctl io: timed out after 60000ms']) {
		const { d, asked } = device(t, 3, 'portrait', refusal);
		d.core.browser = { takeScreenshot: async () => PICTURE.toString('base64') } as unknown as WebdriverIO.Browser;
		assert.deepEqual(await d.screenshot('screen'), PICTURE);
		assert.equal(asked(), 3);
	}
});

test("the simulator's own time is told apart within a picture's, and ours with it beside", async (t) => {
	taken();
	const { d } = device(t, 1, 'landscape');
	const { width, height } = PNG.sync.read(await d.screenshot('screen'));
	assert.deepEqual([width, height], [30, 20]);
	const { screenshots, simctl, decode } = taken();
	assert.deepEqual([screenshots.calls, simctl.calls, decode.calls], [1, 1, 2]);
	// The pause after a refusal is the simulator's, inside the whole.
	assert.ok(simctl.ms >= 1400, `${simctl.ms} ms`);
	assert.ok(simctl.ms <= screenshots.ms + 1, JSON.stringify({ screenshots, simctl }));
});
