// The layout shift checks, against a stand-in browser that reports none, or some.
import '../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lease as onAndroid } from '../devices/android/lease.ts';
import { lease as onDesktop } from '../devices/desktop/lease.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { Skip } from './context.ts';
import { layoutShift, needsLayoutShifts } from './shift.ts';

const site = { url: (build: string, path: string) => `${build}/${path}` } as unknown as Site;

function browser(supported: boolean) {
	const done: string[] = [];
	const device = {
		info: { browser: 'safari', browserVersion: '26.5' },
		open: async (url: string) => void done.push(url),
		call: async (name: string) => {
			done.push(name);
			return { supported };
		}
	} as unknown as Device;
	return { device, done };
}

// As the suite does it: every scenario has a lease of its own.
for (const [where, lease] of [['a desktop', onDesktop], ['Android', onAndroid], ['iOS', (d: Device) => ({ ...d, info: d.info }) as Device]] as const)
	test(`a browser on ${where} that reports no layout shifts skips in every scenario, asked once`, async () => {
		const { device, done } = browser(false);
		for (let i = 0; i < 3; i++)
			await assert.rejects(needsLayoutShifts(lease(device), site), (e: Error) => e instanceof Skip && e.message === 'safari 26.5 reports no layout shifts');
		assert.deepEqual(done, ['demo/__ci/blank', 'layoutShift']);
	});

test('a browser that reports them goes on, asked once', async () => {
	const { device, done } = browser(true);
	await needsLayoutShifts(onDesktop(device), site);
	await needsLayoutShifts(onDesktop(device), site);
	assert.deepEqual(done, ['demo/__ci/blank', 'layoutShift']);
});

test('a shift over the limit is told, with the font file that came just before it', async () => {
	const shift = { supported: true, measured: true, value: 0.2, since: 0, shifts: 1, largest: 'div.list', at: 1075, font: null as number | null };
	const device = { info: { browser: 'chrome', browserVersion: '143' }, call: async () => shift } as unknown as Device;
	const told = async (font: number | null) => {
		shift.font = font;
		return layoutShift(device, 'map', 0).then(String, (e: Error) => e.message);
	};
	const plain = 'map: layout shift 0.200 > 0.1 (1 shifts, most by div.list at 1075 ms';
	assert.equal(await told(null), `${plain})`);
	assert.equal(await told(40), `${plain}, 40 ms after a font file came)`);
	assert.equal(await told(900), `${plain})`);
});
