// An iPad's turn is over when the page has turned too, whatever covers the page: read from the page itself,
// around a stand-in driver; no simulator.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import type { DeviceInfo } from '../device.ts';
import { internals } from './device.ts';
import { Token } from './lease.ts';
import type { IosTarget } from './versions.ts';

type Page = { innerWidth: number; innerHeight: number; layout: [width: number, height: number]; orientation?: number; screen?: { width: number; height: number }; visualViewport?: { scale: number } };

const target: IosTarget = {
	kind: 'ios',
	id: 'ios-15.5-tablet-1',
	runner: 'macos-15',
	reportOnly: false,
	browser: 'safari',
	version: '15.5',
	family: 'tablet',
	device: 'iPad (9th generation)',
	screen: { text: 1, dark: false, turned: false, bars: 'bottom' }
};
const info: DeviceInfo = { platform: 'ios', browser: 'safari', browserVersion: '15.5', system: 'iPadOS 15.5', device: 'iPad (9th generation)', screen: '', touch: true };

/** An iPad whose page is as in `pages`, one after the other as it is asked, the last from then on. */
function ipad(pages: Page[]) {
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '15.5', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	let orientation = 'PORTRAIT';
	let asked = 0;
	core.browser = {
		sessionId: 'S',
		setOrientation: async (to: string) => void (orientation = to),
		getOrientation: async () => orientation,
		execute: async (script: string) => {
			const page = pages[Math.min(asked++, pages.length - 1)]!;
			const [width, height] = page.layout;
			const window: Record<string, unknown> = {
				...page,
				devicePixelRatio: 2,
				scrollX: 0,
				scrollY: 0,
				matchMedia: (query: string) => ({ matches: query.includes('landscape') === width > height })
			};
			window.window = window;
			vm.createContext(window);
			return vm.runInContext(`(function () {${script}\n})()`, window) as unknown;
		}
	} as unknown as WebdriverIO.Browser;
	const device = new internals.IosDevice(core, info, () => true, new Token(), 'com.apple.mobilesafari');
	(device as unknown as { toWeb: () => Promise<void> }).toWeb = async () => {};
	return { device, asked: () => asked };
}

// As measured on iPadOS 15.5 with a field of the PIN dialog focused, 27 Dec 2026.
const upright: Page = { innerWidth: 810, innerHeight: 781, layout: [810, 1010] };
const onItsSide: Page = { innerWidth: 1080, innerHeight: 711, layout: [1080, 740] };

test('an upright iPad with its keyboard up has turned, though its page is wider than it is high', async () => {
	const { device, asked } = ipad([upright]);
	await device.turn('portrait');
	assert.equal(asked(), 1);
});

test('a page that has not turned yet is waited for, both ways', async () => {
	const back = ipad([onItsSide, onItsSide, upright]);
	await back.device.turn('portrait');
	assert.equal(back.asked(), 3);
	const over = ipad([upright, onItsSide]);
	await over.device.turn('landscape');
	assert.equal(over.asked(), 2);
});

test('an upright iPhone whose page Firefox lays out above the keyboard has turned; one still as wide as on its side has not', async () => {
	const phone = { screen: { width: 402, height: 874 }, visualViewport: { scale: 1 }, orientation: 0 };
	const typing: Page = { ...phone, innerWidth: 402, innerHeight: 324, layout: [402, 324] };
	const wide: Page = { ...phone, innerWidth: 874, innerHeight: 324, layout: [874, 324] };
	const { device, asked } = ipad([wide, typing]);
	await device.turn('portrait');
	assert.equal(asked(), 2);
	// Zoomed, its page counts fewer pixels; and on its side the device says so.
	const zoomed = ipad([{ ...wide, innerWidth: 291, layout: [291, 108], visualViewport: { scale: 3 } }, typing]);
	await zoomed.device.turn('portrait');
	assert.equal(zoomed.asked(), 2);
	const over = ipad([typing, { ...wide, orientation: 90 }]);
	await over.device.turn('landscape');
	assert.equal(over.asked(), 2);
});
