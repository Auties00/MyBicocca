import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import type { Screen } from '../../config/schema.ts';
import { deviceName, physicalSize } from './index.ts';
import { apiLevel } from './pins.ts';
import { cutoutsOf, densityFor, describeScreen, enabledOverlays, expectedOverlays, overlays, screenCommands, threeButtonsOnPie, type Overlays } from './screen.ts';

const pixel5 = { width: 1080, height: 2340 };
const base: Screen = { text: 1, dark: false, turned: false };
const NAV = 'com.android.internal.systemui.navbar';
const CUT = 'com.android.internal.display.cutout.emulation';
/**
 * The overlays an image of each API level has, as AOSP ships them (frameworks/base/packages/overlays):
 * Android 9 has cutouts (corner, double, narrow, tall, wide) and no navigation overlays; Android 10
 * adds the navigation modes; Android 11 adds the hole and waterfall cutouts.
 */
function image(api: number): Overlays {
	const nav = api >= 29 ? [`${NAV}.2button`, `${NAV}.threebutton`, `${NAV}.gestural`] : [];
	return {
		available: [...nav, ...cutoutsOf(api).map((c) => `${CUT}.${c}`)],
		enabled: api >= 29 ? [`${NAV}.gestural`] : []
	};
}
const all = image(35);

test('a bare configuration resets size and density, sets text and theme', () => {
	assert.deepEqual(screenCommands(base, pixel5, all, 35), [
		['wm', 'size', 'reset'],
		['wm', 'density', 'reset'],
		['settings', 'put', 'system', 'font_scale', '1'],
		['cmd', 'uimode', 'night', 'no']
	]);
});

test('size, density, navigation, cutout, large text and dark', () => {
	const screen: Screen = { size: '720x1280', density: 320, navigation: 'threebutton', cutout: 'tall', text: 1.3, dark: true, turned: true };
	assert.deepEqual(screenCommands(screen, pixel5, all, 35), [
		['wm', 'size', '720x1280'],
		['wm', 'density', '320'],
		['cmd', 'overlay', 'enable-exclusive', '--category', `${NAV}.threebutton`],
		['cmd', 'overlay', 'enable', `${CUT}.tall`],
		['settings', 'put', 'system', 'font_scale', '1.3'],
		['cmd', 'uimode', 'night', 'yes']
	]);
});

test('a navigation mode already on is not switched again; other cutouts are turned off', () => {
	const enabled = { ...all, enabled: [`${NAV}.gestural`, `${CUT}.corner`] };
	const commands = screenCommands({ ...base, navigation: 'gestural', cutout: 'none' }, pixel5, enabled, 35);
	assert.ok(!commands.some((c) => c.includes('enable-exclusive')));
	assert.deepEqual(
		commands.filter((c) => c[1] === 'overlay'),
		[['cmd', 'overlay', 'disable', `${CUT}.corner`]]
	);
});

test('Android 9: three buttons are its default, checked rather than looked up as an overlay', () => {
	const commands = screenCommands({ ...base, navigation: 'threebutton' }, pixel5, image(28), 28);
	assert.ok(!commands.some((c) => c[1] === 'overlay'));
	assert.deepEqual(commands.find((c) => c.includes('swipe_up_to_switch_apps_enabled')), ['settings', 'put', 'secure', 'swipe_up_to_switch_apps_enabled', '0']);
	assert.deepEqual(expectedOverlays({ ...base, navigation: 'threebutton', cutout: 'tall' }, 28), [`${CUT}.tall`]);
	assert.equal(threeButtonsOnPie('null', '0'), true);
	assert.equal(threeButtonsOnPie('null', '1'), false, 'the two-button pill');
	assert.equal(threeButtonsOnPie('2', 'null'), false);
	assert.throws(() => screenCommands({ ...base, navigation: 'gestural' }, pixel5, image(28), 28), /Gesture navigation needs Android 10 \(API 29\); this image is API 28/);
});

test('cutouts an image lacks fail by name: the hole comes with Android 11', () => {
	assert.throws(() => screenCommands({ ...base, cutout: 'hole' }, pixel5, image(29), 29), /no hole cutout/);
	assert.throws(() => screenCommands({ ...base, cutout: 'hole' }, pixel5, image(28), 28), /no hole cutout/);
	assert.doesNotThrow(() => screenCommands({ ...base, cutout: 'hole' }, pixel5, image(30), 30));
	assert.doesNotThrow(() => screenCommands({ ...base, cutout: 'corner' }, pixel5, image(28), 28));
	assert.deepEqual(expectedOverlays({ ...base, navigation: 'gestural', cutout: 'hole' }, 30), [`${NAV}.gestural`, `${CUT}.hole`]);
});

test('display size under 320 dp becomes a density for the smallest width', () => {
	assert.equal(densityFor(300, pixel5), 576);
	assert.equal(densityFor(300, { width: 720, height: 1280 }), 384);
	const commands = screenCommands({ ...base, size: '720x1280', displaySize: 300 }, pixel5, all, 35);
	assert.deepEqual(commands[1], ['wm', 'density', '384']);
});

test('overlays from `cmd overlay list`', () => {
	const list = `com.android.internal.systemui.navbar.gestural
[x] com.android.internal.systemui.navbar.gestural
[ ] com.android.internal.systemui.navbar.threebutton
android
[x] com.android.internal.display.cutout.emulation.hole
`;
	assert.deepEqual(enabledOverlays(list), [`${NAV}.gestural`, `${CUT}.hole`]);
	assert.deepEqual(overlays(list).available, [`${NAV}.gestural`, `${NAV}.threebutton`, `${CUT}.hole`]);
});

test('the configuration in words', () => {
	assert.equal(
		describeScreen({ size: '1080x2340', density: 440, navigation: 'gestural', cutout: 'hole', text: 1.15, dark: true, turned: true, bars: 'bottom', posture: 'half' }),
		'1080x2340, 440 dpi, gesture navigation, hole cutout, text ×1.15, dark, landscape, bottom bar, half open'
	);
	assert.equal(describeScreen({ ...base, displaySize: 300 }, pixel5), '1080x2340, 300 dp wide (576 dpi), text ×1, light');
});

test('device names and physical sizes', () => {
	assert.equal(deviceName('pixel_tablet'), 'Pixel Tablet');
	assert.equal(deviceName('pixel_5'), 'Pixel 5');
	assert.deepEqual(physicalSize('Physical size: 1080x2340\nOverride size: 720x1280\n'), pixel5);
	assert.throws(() => physicalSize('nothing'));
});

// Every screen the matrix runs, on an image of its API level as AOSP ships it: what the
// configuration asks for must exist there. Known gaps (reported to the config): the hole cutout
// before Android 11.
for (const t of targets)
	if (t.kind === 'android') {
		const api = apiLevel(t.api);
		const gap = api < 30 && t.screens.some((s) => s.cutout === 'hole') ? 'config: no hole cutout before Android 11 (API 30)' : undefined;
		test(`the matrix's ${t.id} screens can be set`, { todo: gap }, () => {
			for (const screen of t.screens) screenCommands(screen, pixel5, image(api), api);
		});
	}
