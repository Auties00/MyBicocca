// The layout shift checks, against a stand-in browser that reports none, or some.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lease as onAndroid } from '../devices/android/lease.ts';
import { lease as onDesktop } from '../devices/desktop/lease.ts';
import type { Device } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { Skip } from './context.ts';
import { needsLayoutShifts } from './shift.ts';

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
