// A screen configuration (config/schema.ts `Screen`) as adb commands. Orientation, posture and the
// browser's bar position are applied by the device itself (they need the browser or the hinge).
import type { Screen } from '../../config/schema.ts';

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
export const NAVBAR_OVERLAYS_FROM_API = 29;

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

export function parseSize(size: string): Physical {
	const [width, height] = size.split('x').map(Number);
	return { width, height };
}

/** Gesture navigation came with Android 10: Android 9 has the three buttons (and its two-button pill). */
export const GESTURES_FROM_API = 29;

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

/** The configuration in words, for the report: size, density, navigation, text, theme and so on. */
export function describeScreen(screen: Screen, physical?: Physical): string {
	const size = screen.size ?? (physical ? `${physical.width}x${physical.height}` : 'default size');
	const density = screen.displaySize
		? `${screen.displaySize} dp wide${physical || screen.size ? ` (${densityFor(screen.displaySize, screen.size ? parseSize(screen.size) : physical!)} dpi)` : ''}`
		: screen.density
			? `${screen.density} dpi`
			: 'default density';
	const parts = [size, density];
	if (screen.navigation) parts.push(screen.navigation === 'gestural' ? 'gesture navigation' : 'three-button navigation');
	if (screen.cutout && screen.cutout !== 'none') parts.push(`${screen.cutout} cutout`);
	parts.push(`text ×${screen.text}`, screen.dark ? 'dark' : 'light');
	if (screen.turned) parts.push('landscape');
	if (screen.bars) parts.push(`${screen.bars} bar`);
	if (screen.posture) parts.push(screen.posture === 'half' ? 'half open' : screen.posture);
	return parts.join(', ');
}
