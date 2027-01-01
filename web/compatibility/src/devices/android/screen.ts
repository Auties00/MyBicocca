// A screen configuration (config/schema.ts `Screen`) as adb commands, applied to the emulator and
// checked. Orientation, posture and the browser's bar position are applied by the device itself
// (they need the browser or the hinge).
import type { Screen } from '../../config/schema.ts';
import { describeScreen as inWords } from '../../config/screenWords.ts';
import type { Site } from '../../site/contract.ts';
import { DeviceFault, type Settings } from '../device.ts';
import { firstLine, messageOf } from '../../errors.ts';
import type { Emulator } from './adb.ts';
import type { AndroidTarget } from './browsers.ts';
import { compareDumps } from './dumps.ts';
import { applyDeviceSettings, THREE_BUTTONS_ONLY_API } from './provision.ts';

const NAVBAR = 'com.android.internal.systemui.navbar';
const CUTOUT = 'com.android.internal.display.cutout.emulation';
/**
 * Every cutout overlay an image may carry (AOSP frameworks/base/packages/overlays): corner, double,
 * narrow, tall and wide from Android 9; hole and waterfall from Android 11 (API 30). The one asked
 * for is enabled after the rest are off.
 */
export const CUTOUTS = ['tall', 'corner', 'double', 'narrow', 'wide', 'hole', 'waterfall'] as const;

/** The cutout overlays AOSP ships per API level, for the matrix's checks (images may differ: checked on the device). */
export function cutoutsOf(api: number): string[] {
	return api >= 30 ? [...CUTOUTS] : ['tall', 'corner', 'double', 'narrow', 'wide'];
}

/** Navigation overlays came with Android 10: on Android 9 the three buttons are simply the default. */
const NAVBAR_OVERLAYS_FROM_API = 29;

/** The display's physical pixels, before `wm size` overrides them. */
export interface Physical {
	width: number;
	height: number;
}

/**
 * The density that gives the display a smallest width of `dp`: Android's "display size" setting,
 * below the default where a small phone shows under 320 dp.
 */
export function densityFor(dp: number, size: Physical): number {
	return Math.round((Math.min(size.width, size.height) * 160) / dp);
}

function parseSize(size: string): Physical {
	const [width, height] = size.split('x').map(Number);
	return { width, height };
}

/** Gesture navigation came with Android 10: Android 9 has the three buttons (and its two-button pill). */
const GESTURES_FROM_API = 29;

/** What `cmd overlay list` says: every overlay the image has, and those enabled. */
export interface Overlays {
	available: string[];
	enabled: string[];
}

/**
 * The commands that set a configuration, each as the arguments of one `adb shell` call. A navigation
 * mode already on is not switched again (that restarts SystemUI for nothing). A setting this image
 * cannot show throws, naming it, rather than running in another configuration than the matrix says.
 */
export function screenCommands(screen: Screen, physical: Physical, overlays: Overlays, api: number): string[][] {
	const { available, enabled } = overlays;
	const commands: string[][] = [];
	commands.push(screen.size ? ['wm', 'size', screen.size] : ['wm', 'size', 'reset']);
	const size = screen.size ? parseSize(screen.size) : physical;
	const density = screen.displaySize ? densityFor(screen.displaySize, size) : screen.density;
	commands.push(density ? ['wm', 'density', String(density)] : ['wm', 'density', 'reset']);
	if (screen.navigation === 'gestural' && api < GESTURES_FROM_API)
		throw Error(`Gesture navigation needs Android 10 (API ${GESTURES_FROM_API}); this image is API ${api}`);
	// Android 9: three buttons, unless the two-button pill was turned on, which this turns off.
	if (screen.navigation === 'threebutton' && api < NAVBAR_OVERLAYS_FROM_API)
		commands.push(['settings', 'put', 'secure', 'swipe_up_to_switch_apps_enabled', '0']);
	if (screen.navigation && api >= NAVBAR_OVERLAYS_FROM_API) {
		const overlay = `${NAVBAR}.${screen.navigation}`;
		if (!available.includes(overlay)) throw Error(`This image has no ${screen.navigation} navigation (${overlay})`);
		if (!enabled.includes(overlay)) commands.push(['cmd', 'overlay', 'enable-exclusive', '--category', overlay]);
	}
	for (const cutout of CUTOUTS) {
		const overlay = `${CUTOUT}.${cutout}`;
		if (cutout !== screen.cutout && enabled.includes(overlay)) commands.push(['cmd', 'overlay', 'disable', overlay]);
	}
	if (screen.cutout && screen.cutout !== 'none') {
		const overlay = `${CUTOUT}.${screen.cutout}`;
		if (!available.includes(overlay)) throw Error(`This image has no ${screen.cutout} cutout (${overlay})`);
		if (!enabled.includes(overlay)) commands.push(['cmd', 'overlay', 'enable', overlay]);
	}
	commands.push(['settings', 'put', 'system', 'font_scale', String(screen.text)]);
	commands.push(['cmd', 'uimode', 'night', screen.dark ? 'yes' : 'no']);
	return commands;
}

/**
 * The overlays a configuration needs enabled, read back after the commands ran (an overlay that
 * did not take leaves the image in its old configuration).
 */
export function expectedOverlays(screen: Screen, api: number): string[] {
	const wanted: string[] = [];
	if (screen.navigation && api >= NAVBAR_OVERLAYS_FROM_API) wanted.push(`${NAVBAR}.${screen.navigation}`);
	if (screen.cutout && screen.cutout !== 'none') wanted.push(`${CUTOUT}.${screen.cutout}`);
	return wanted;
}

/**
 * Whether Android 9 shows its three buttons: it has no navigation overlays, only the two-button pill
 * (`swipe_up_to_switch_apps_enabled`) as the other mode; `navigation_mode` is unset or 0.
 */
export function threeButtonsOnPie(navigationMode: string, swipeUp: string): boolean {
	return (navigationMode === 'null' || navigationMode === '' || navigationMode === '0') && swipeUp !== '1';
}

/** Every overlay `cmd overlay list` names (`[x] name` enabled, `[ ] name` not), and those enabled. */
export function overlays(list: string): Overlays {
	return {
		available: [...list.matchAll(/^\s*\[[x ]\]\s+(\S+)/gm)].map((m) => m[1]),
		enabled: enabledOverlays(list)
	};
}

/** The overlays `cmd overlay list` shows as enabled (`[x] name`). */
export function enabledOverlays(list: string): string[] {
	return [...list.matchAll(/^\s*\[x\]\s+(\S+)/gm)].map((m) => m[1]);
}

/**
 * The configuration in words, for the report: the shared words, after what only the emulator knows
 * (its own size where the configuration names none, the density a display size comes to).
 */
export function describeScreen(screen: Screen, physical?: Physical): string {
	const pixels = screen.size ? parseSize(screen.size) : physical;
	return inWords(screen, {
		lead: !screen.size && physical ? [`${physical.width}x${physical.height}`] : [],
		displayDpi: screen.displaySize && pixels ? densityFor(screen.displaySize, pixels) : undefined
	});
}

/** `pixel_tablet` → `Pixel Tablet`. */
export function deviceName(profile: string): string {
	return profile
		.split('_')
		.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
		.join(' ');
}

/** The display's natural size, from `wm size` (before any override). */
export function physicalSize(wmSize: string): Physical {
	const size = wmSize.match(/Physical size:\s*(\d+x\d+)/)?.[1];
	if (!size) throw Error(`No physical size in: ${wmSize}`);
	return parseSize(size);
}

/** The size `wm size` overrides the display's natural one with, if any. */
export function overrideSize(wmSize: string): Physical | undefined {
	const size = wmSize.match(/Override size:\s*(\d+x\d+)/)?.[1];
	return size ? parseSize(size) : undefined;
}

/**
 * The display's shape as it is turned now: the size `wm size` overrides it with, on its side for a
 * quarter or three-quarter turn (`rotation`, as `dumpsys display` counts). Not the screenshot's own
 * shape: Android 9 gives the panel's pixels, and a tablet's panel lies on its side by nature, so its
 * picture is wide even when the display is upright (android-28-tablet-firefox-1, CI run 51320866412:
 * every tap of the layers missed, the pictures they were aimed in still fitted in the panel's).
 */
export function displayShape(override: Physical, rotation: number): Physical {
	return rotation % 2 === 1 ? { width: override.height, height: override.width } : override;
}

/** The touch panel's own coordinates run from 0 to this, whatever its pixels (the emulator's virtio screen). */
const TOUCH_MAX = 32767;

/**
 * Where the panel is touched for a point of the display as it is turned: turned back to the natural
 * orientation, then onto the panel, where a display of another size (`wm size`) is fitted, centred.
 * `rotation` counts quarter turns, as `dumpsys display` does.
 */
export function touchAt(at: { x: number; y: number }, rotation: number, panel: Physical, display: Physical = panel) {
	const { width: w, height: h } = display;
	const { x, y } = [at, { x: w - at.y, y: at.x }, { x: w - at.x, y: h - at.y }, { x: at.y, y: h - at.x }][rotation];
	const scale = Math.min(panel.width / w, panel.height / h);
	const raw = (value: number, size: number, whole: number) => Math.round((((whole - size * scale) / 2 + value * scale) / whole) * TOUCH_MAX);
	return { x: raw(x, w, panel.width), y: raw(y, h, panel.height) };
}

/** Android has none of these: asking for them fails, rather than leaving the page as it was. */
export function unsupported(settings: Partial<Settings>): string[] {
	const asked: string[] = [];
	if (settings.forcedColors) asked.push('forced colours');
	if (settings.zoom !== undefined && settings.zoom !== 100) asked.push(`page zoom ${settings.zoom}%`);
	if (settings.pointer === 'fine') asked.push('a fine pointer (the screen is touch)');
	if (settings.fontSize !== undefined && settings.fontSize !== 16) asked.push(`a default font size of ${settings.fontSize}px (a desktop setting)`);
	if (settings.minimumFontSize !== undefined && settings.minimumFontSize !== 0)
		asked.push(`a minimum font size of ${settings.minimumFontSize}px (a desktop setting)`);
	return asked;
}

/** What `prepare` applies a screen configuration with. */
interface Prepared {
	emulator: Emulator;
	screen: Screen;
	site: Site;
	target: AndroidTarget;
	/** The display's natural size, before `wm size`. */
	physical: Physical;
}

/**
 * The configuration as the image is given it: on THREE_BUTTONS_ONLY_API always with three buttons, whose
 * gesture navigation restarts the system (provision.ts); elsewhere as the matrix says.
 */
export function screenOn(screen: Screen, api: number): Screen {
	return api === THREE_BUTTONS_ONLY_API && screen.navigation !== 'threebutton' ? { ...screen, navigation: 'threebutton' } : screen;
}

/** How many ports a build of the site is tried on. */
const PORTS = 5;

/**
 * The site at the same address on the device as here. Its ports are free on this machine, but Android hands out
 * the same range to its own apps: one of them had the demo's (android-34-tablet-firefox-2, CI run 53017330283), and
 * 440 scenarios were not run. The build then moves to another port. Nothing of the app is open yet, so a device
 * that is still not reached is the machine's fault (`DeviceFault`).
 */
export async function reachSite(e: Pick<Emulator, 'reverse'>, site: Pick<Site, 'prod' | 'demo' | 'move'>): Promise<void> {
	for (const build of ['prod', 'demo'] as const)
		for (let n = 1; ; n++)
			try {
				await e.reverse(site[build]);
				break;
			} catch (error) {
				const said = firstLine(error);
				if (!/Address already in use/i.test(messageOf(error))) throw new DeviceFault(`The device does not reach the site's port ${site[build]}: ${said}`, { cause: error });
				if (n === PORTS) throw new DeviceFault(`The device had each of ${PORTS} ports for the site in use, last ${site[build]}: ${said}`, { cause: error });
				console.warn(`The device has port ${site[build]} in use: the site's ${build} build moves to another`);
				await site.move(build);
			}
}

/** Applies what the emulator itself holds for a screen configuration (again after a reboot). */
export async function prepare(setup: Prepared): Promise<void> {
	const e = setup.emulator;
	await e.ready();
	await applyDeviceSettings(e, setup.target);
	await reachSite(e, setup.site);
	const api = await e.api();
	const screen = screenOn(setup.screen, api);
	const commands = screenCommands(screen, setup.physical, overlays(await e.sh(['cmd', 'overlay', 'list'])), api);
	await e.retry('Applying the screen configuration', async () => {
		for (const command of commands) await e.sh(command);
	});
	await e.setting('global', 'animator_duration_scale', 1);
	// A navigation mode or cutout change restarts SystemUI: a browser started meanwhile stays black.
	await e.ready();
	const enabled = overlays(await e.sh(['cmd', 'overlay', 'list'])).enabled;
	const missing = expectedOverlays(screen, api).filter((o) => !enabled.includes(o));
	if (missing.length) throw Error(`The screen configuration did not take: ${missing.join(', ')} not enabled`);
	if (setup.screen.navigation === 'threebutton' && api < NAVBAR_OVERLAYS_FROM_API) {
		const mode = await e.getSetting('secure', 'navigation_mode');
		const swipe = await e.getSetting('secure', 'swipe_up_to_switch_apps_enabled');
		if (!threeButtonsOnPie(mode, swipe)) throw Error(`Android ${api} does not show three buttons (navigation_mode ${mode}, swipe up ${swipe})`);
	}
	await compareDumps(e, 'before the browser');
}
