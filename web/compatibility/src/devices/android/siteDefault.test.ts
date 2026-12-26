// The site the device keeps as its default (device.ts `#desktopDefault`, `apply`) where no page can be
// asked: the API 28 image's Chrome 69 is driven 'native', and a page call there throws on purpose.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import { driving, type AndroidTarget } from './browsers.ts';
import { AndroidDevice } from './device.ts';

test("the default site is put back without a page where none can be asked (the API 28 image's Chrome 69)", async () => {
	const target = targets.find((t) => t.id === 'android-28-phone-chrome-image-1') as AndroidTarget | undefined;
	assert.ok(target, 'android-28-phone-chrome-image-1 in the matrix');
	assert.equal(driving(target), 'native');
	// Every emulator command answers empty: the device must not need one for this.
	const emulator = new Proxy({ serial: 'emulator-5554' } as Record<string, unknown>, {
		get: (o, k) => (k in o ? o[k as string] : async () => '')
	});
	const d = new AndroidDevice({
		target,
		screen: target.screens[0]!,
		site: { url: () => 'http://localhost/' },
		emulator,
		driving: 'native',
		physical: { width: 1080, height: 1920 },
		modes: [],
		cache: '',
		info: { platform: 'android', browser: 'chrome', browserVersion: '69', system: 'Android 9 (API 28)', device: 'Pixel 5', screen: '', touch: true }
	} as never);
	await d.apply({ desktopSite: false });
});
