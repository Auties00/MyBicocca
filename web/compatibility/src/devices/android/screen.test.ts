import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import type { Screen } from '../../config/schema.ts';
import { makeBuilds } from '../../site/sampleBuilds.ts';
import { serveWith } from '../../site/server.ts';
import { messageOf } from '../../errors.ts';
import { isDeviceFault } from '../device.ts';
import { apiLevel } from './pins.ts';
import { cutoutsOf, densityFor, displayShape, describeScreen, deviceName, overrideSize, physicalSize, reachSite, touchAt, enabledOverlays, expectedOverlays, overlays, screenCommands, screenOn, threeButtonsOnPie, type Overlays } from './screen.ts';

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
		'1080x2340, 440 dpi, gestures, hole cutout, text 115%, dark, landscape, bars bottom, half'
	);
	assert.equal(describeScreen({ ...base, displaySize: 300 }, pixel5), '1080x2340, display 300 (576 dpi), text 100%, light');
});

test('device names and physical sizes', () => {
	assert.equal(deviceName('pixel_tablet'), 'Pixel Tablet');
	assert.equal(deviceName('pixel_5'), 'Pixel 5');
	assert.deepEqual(physicalSize('Physical size: 1080x2340\nOverride size: 720x1280\n'), pixel5);
	assert.throws(() => physicalSize('nothing'));
	assert.deepEqual(overrideSize('Physical size: 1080x2340\nOverride size: 720x1280\n'), { width: 720, height: 1280 });
	assert.equal(overrideSize('Physical size: 1080x2340\n'), undefined);
});

// Every screen the matrix runs, on an image of its API level as AOSP ships it: what the
// configuration asks for must exist there.
test('every screen of the matrix can be set on its API level', () => {
	const wrong = targets.flatMap((t) => {
		if (t.kind !== 'android') return [];
		const api = apiLevel(t.api);
		try {
			for (const screen of t.screens) screenCommands(screen, pixel5, image(api), api);
			return [];
		} catch (error) {
			return [`${t.id}: ${messageOf(error)}`];
		}
	});
	assert.deepEqual(wrong, []);
});

test('a touch lands on the panel where the display shows the point, however it is turned and fitted', () => {
	const display = { width: 1440, height: 3200 };
	// Checked on the API 28 emulator: the page saw 192,326 and 288,539 (at 3.75 px each, below its bars).
	assert.deepEqual(touchAt({ x: 720, y: 1600 }, 0, pixel5, display), { x: 16384, y: 16384 });
	assert.deepEqual(touchAt({ x: 1080, y: 2400 }, 0, pixel5, display), { x: 24370, y: 24575 });
	// The same spot of the panel, with the display turned each way.
	const upright = touchAt({ x: 100, y: 300 }, 0, pixel5, display);
	assert.deepEqual(touchAt({ x: 300, y: 1340 }, 1, pixel5, display), upright);
	assert.deepEqual(touchAt({ x: 1340, y: 2900 }, 2, pixel5, display), upright);
	assert.deepEqual(touchAt({ x: 2900, y: 100 }, 3, pixel5, display), upright);
	// A display of the panel's own size covers it.
	assert.deepEqual(touchAt({ x: 1080, y: 2340 }, 0, pixel5), { x: 32767, y: 32767 });
});

test("a display's shape follows its rotation, not its screenshot's: a tablet's panel is wide when upright", () => {
	// android-28-tablet-firefox-1: a 1200x1920 display, upright, on a panel that lies on its side.
	assert.deepEqual(displayShape({ width: 1200, height: 1920 }, 0), { width: 1200, height: 1920 });
	assert.deepEqual(displayShape({ width: 1200, height: 1920 }, 1), { width: 1920, height: 1200 });
	assert.deepEqual(displayShape({ width: 1200, height: 1920 }, 2), { width: 1200, height: 1920 });
	assert.deepEqual(displayShape({ width: 1200, height: 1920 }, 3), { width: 1920, height: 1200 });
	// A phone's panel stands upright: its turned display lies on its side, as its picture did.
	assert.deepEqual(displayShape({ width: 720, height: 1280 }, 1), { width: 1280, height: 720 });
});

test('API 37.0 is given three buttons whatever its configuration says; other levels as the matrix says', () => {
	const gestures = { size: '1080x2340', density: 440, navigation: 'gestural' as const, cutout: 'none' as const, text: 1, dark: false, turned: false };
	assert.equal(screenOn(gestures, 37).navigation, 'threebutton');
	assert.equal(screenOn({ ...gestures, navigation: undefined }, 37).navigation, 'threebutton');
	assert.equal(screenOn(gestures, 36), gestures);
	assert.equal(screenOn({ ...gestures, navigation: 'threebutton' as const }, 37).navigation, 'threebutton');
	// Its words say what the image shows.
	assert.match(describeScreen(screenOn(gestures, 37)), /3 buttons/);
	// The overlay checked after the commands is the three buttons'.
	assert.deepEqual(expectedOverlays(screenOn(gestures, 37), 37), ['com.android.internal.systemui.navbar.threebutton']);
});

/** adb's words as the job had them (android-34-tablet-firefox-2, CI run 53017330283). */
const IN_USE = "Error executing adbExec. Original error: 'Command 'adb -P 5037 -s emulator-5554 reverse tcp\\:35149 tcp\\:35149' exited with code 1'; Command output: adb: error: cannot bind listener: Address already in use\n";

/** A device that has these ports in use; `reached` are those it then reaches here. */
function device(inUse: (port: number) => boolean, words = IN_USE) {
	const reached: number[] = [];
	return {
		reached,
		async reverse(port: number) {
			if (inUse(port)) throw Error(words);
			reached.push(port);
		}
	};
}

test('a port the device has in use: the build moves to another, the other stays, and both are reached and served', async () => {
	const site = await serveWith({}, { builds: makeBuilds(), bundle: async () => '' });
	try {
		const { prod, demo } = site;
		const e = device((port) => port === demo);
		await reachSite(e, site);
		assert.equal(site.prod, prod);
		assert.notEqual(site.demo, demo);
		assert.deepEqual(e.reached, [prod, site.demo]);
		assert.equal((await fetch(site.url('demo', ''))).status, 200);
	} finally {
		await site.close();
	}
});

test("a device that reaches the site on no port, or not at all, is the machine's fault, not the app's", async () => {
	const site = () => {
		let next = 2000;
		return { prod: 1000, demo: 2000, moves: 0, async move() { this.moves++; this.prod = ++next; } };
	};
	const full = site();
	await assert.rejects(reachSite(device(() => true), full), (error: Error) => isDeviceFault(error) && /^The device had each of 5 ports for the site in use, last 2004: /.test(error.message));
	assert.equal(full.moves, 4);
	const gone = site();
	await assert.rejects(reachSite(device(() => true, 'adb: device offline'), gone), (error: Error) => isDeviceFault(error) && /does not reach the site's port 1000: adb: device offline$/.test(error.message));
	assert.equal(gone.moves, 0, 'another port does not help there');
});
