// What depends only on the iOS version, the device and the screen configuration: no simulator here,
// so all of it is unit-tested (versions.test.ts).
import type { Screen, TargetOf } from '../../config/schema.ts';
import type { WindowMode } from '../device.ts';

export type IosTarget = TargetOf<'ios'>;

/** Pins, kept together here. Appium and its driver as the old run.sh installed them. */
export const PINS = {
	appium: '4.1.0',
	xcuitest: '13.11.1',
	/** Firefox for iOS, built from this tag on the runner (firefox.sh). */
	firefox: 'firefox-v162.1.1',
	/** The Xcode that tag builds with (its README's badge). */
	firefoxXcode: '/Applications/Xcode_27.1.app'
} as const;

export const SAFARI = 'com.apple.mobilesafari';
export const FENNEC = 'org.mozilla.ios.Fennec';
/** The in-app test apps built from apps/ (apps/build.sh). */
export const APPS = {
	wkwebview: { bundle: 'ci.compat.wkwebview', scheme: 'ci-wkwebview', name: 'WKWebView' },
	sfsafariviewcontroller: {
		bundle: 'ci.compat.sfsafariviewcontroller',
		scheme: 'ci-sfsafariviewcontroller',
		name: 'SFSafariViewController'
	}
} as const;

export interface Version {
	major: number;
	minor: number;
}

export function parseVersion(version: string): Version {
	const match = /^(\d+)(?:\.(\d+))?/.exec(version);
	if (!match) throw Error(`Not an iOS version: ${version}`);
	return { major: Number(match[1]), minor: Number(match[2] ?? 0) };
}

/** `com.apple.CoreSimulator.SimRuntime.iOS-15-5`. */
export function runtimeId(version: string) {
	const { major, minor } = parseVersion(version);
	return `com.apple.CoreSimulator.SimRuntime.iOS-${major}-${minor}`;
}

/**
 * Apple's older runtimes are packages on its CDN, not Xcode platform disk images (apple.sh installed
 * 15.5 so). Pinned from Apple's index of downloadable simulators
 * (devimages-cdn.apple.com/downloads/xcode/simulators/index2.dvtdownloadableindex), with their size;
 * the package's signature is checked with pkgutil before it is installed.
 */
export const PACKAGES: Record<string, { url: string; size: number }> = {
	'15.4': {
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_4-15.4.1.1650505652.dmg',
		size: 5425406116
	},
	'15.5': {
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_5-15.5.1.1653527639.dmg',
		size: 5430783739
	}
};
/** The index's hostRequirements for those packages: maxXcodeVersion 26.99.0. */
export const PACKAGE_MAX_XCODE = 26;

/** How the runtime gets onto the runner when it is missing. */
export type RuntimeSource = { kind: 'package'; url: string; size: number } | { kind: 'xcodebuild'; args: string[] };

export function runtimeSource(version: string): RuntimeSource {
	const { major, minor } = parseVersion(version);
	const pkg = PACKAGES[`${major}.${minor}`];
	if (pkg) return { kind: 'package', ...pkg };
	return { kind: 'xcodebuild', args: ['-downloadPlatform', 'iOS', '-buildVersion', `${major}.${minor}`] };
}

/**
 * The Xcode a version needs, when not the runner's default: WDA built with Xcode 16.4 repeatedly
 * fails to attach on iOS 16.4, so that version switches to Xcode 16.2, whose actool then needs the
 * iOS 18.2 platform to compile WDA's icons (apple.sh).
 */
export function xcodeFor(version: string): { app: string; platform: string } | undefined {
	const { major, minor } = parseVersion(version);
	if (major === 16 && minor === 4) return { app: '/Applications/Xcode_16.2.app', platform: '18.2' };
	return undefined;
}

/** UIContentSizeCategory names as `simctl ui content_size` takes them, with their body text size. */
export const CONTENT_SIZES = [
	['extra-small', 14],
	['small', 15],
	['medium', 16],
	['large', 17],
	['extra-large', 19],
	['extra-extra-large', 21],
	['extra-extra-extra-large', 23],
	['accessibility-medium', 28],
	['accessibility-large', 33],
	['accessibility-extra-large', 40],
	['accessibility-extra-extra-large', 47],
	['accessibility-extra-extra-extra-large', 53]
] as const;
export type ContentSize = (typeof CONTENT_SIZES)[number][0];

/** The content size whose body text is nearest the factor of the default (`large`, 17 pt). */
export function contentSize(factor: number): ContentSize {
	if (!(factor > 0)) throw Error(`Not a text factor: ${factor}`);
	let best: ContentSize = 'large';
	let distance = Infinity;
	for (const [name, points] of CONTENT_SIZES) {
		// Compared as ratios: 1.3 is as far from 1.2 as 1.2 from 1.1 is not.
		const d = Math.abs(Math.log((points / 17) / factor));
		if (d < distance - 1e-9) [best, distance] = [name, d];
	}
	return best;
}

export function isTablet(target: Pick<IosTarget, 'family' | 'device'>) {
	return target.family === 'tablet' || target.device.startsWith('iPad');
}

/**
 * Safari's tab bar, in its container's `com.apple.mobilesafari.plist`, read once at launch by
 * SFFeatureManager.preferredCapsuleLayoutStyle (decompiled, iOS 18 and 26):
 * - iPad always gets 2 (top) whatever is written, so there is nothing to write on a tablet;
 * - 1 is the bottom bar ("Tab Bar" before 26), 2 the top ("Single Tab"), 3 the compact bar, kept only
 *   where Solarium is on (26 and later); other values are removed;
 * - on 26 and later, until `HasMigratedToSolariumCapsuleLayoutStyle` is set, a 1 is removed (the old
 *   default gives way to the new one), so a bottom bar is written together with that flag.
 */
export function capsuleLayout(
	version: string,
	where: NonNullable<Screen['bars']>
): Record<string, number | boolean> {
	const { major } = parseVersion(version);
	const style = { bottom: 1, top: 2, compact: 3 }[where];
	if (where === 'compact' && major < 26) throw Error(`Safari has a compact tab bar from iOS 26, not ${version}`);
	return major >= 26
		? { PreferredCapsuleLayoutStyle: style, HasMigratedToSolariumCapsuleLayoutStyle: true }
		: { PreferredCapsuleLayoutStyle: style };
}

/** Which edge of the screen a bar position puts the address bar on. */
export function barEdge(where: NonNullable<Screen['bars']>): 'top' | 'bottom' {
	return where === 'top' ? 'top' : 'bottom';
}

/**
 * What puts the browser's bar where the configuration wants it: values for a plist the browser reads
 * at launch, or why that position does not exist here. Every placement is proven after the relaunch
 * (device.ts), since these keys come from decompiled or source code, not from a documented setting.
 * - Safari on iPhone: PreferredCapsuleLayoutStyle (capsuleLayout).
 * - Safari on iPad: Settings' "Separate Tab Bar" / "Compact Tab Bar" picker writes
 *   SFEnableStandaloneTabBarKey (iPadOS 15–18; the picker is gone under Solarium in 26.0, and the
 *   compact bar came back in 26.4). The key's string is not in the decompiled code: `EnableStandaloneTabBar`
 *   is assumed, and the measured change of the top bar proves it or fails the run.
 * - Firefox for iOS: `profile.SearchBarPositionUsersPrefsKey` (`top`/`bottom`) in its app group's
 *   defaults (ProfilePrefsReader.swift); the iPad has its address bar at the top only.
 */
export type BarsPlan = { plist: 'safari' | 'firefox'; values: Record<string, number | boolean | string> } | { unsupported: string };

export function barsPlan(target: Pick<IosTarget, 'browser' | 'family' | 'device'>, version: string, where: NonNullable<Screen['bars']>): BarsPlan {
	const { major, minor } = parseVersion(version);
	const tablet = isTablet(target);
	switch (target.browser) {
		case 'safari':
			if (!tablet) {
				if (where === 'compact' && major < 26) return { unsupported: `Safari has a compact tab bar on iPhone from iOS 26, not ${version}` };
				return { plist: 'safari', values: capsuleLayout(version, where) };
			}
			if (where === 'bottom') return { unsupported: 'Safari on iPad has no bottom tab bar' };
			if (major === 26 && minor < 4) return { unsupported: `iPadOS ${version} offers no tab bar layout (Compact came back in 26.4)` };
			return { plist: 'safari', values: { EnableStandaloneTabBar: where === 'top' } };
		case 'firefox':
			if (where === 'compact') return { unsupported: 'Firefox for iOS has no compact bar' };
			if (tablet && where === 'bottom') return { unsupported: 'Firefox on iPad keeps its address bar at the top' };
			return { plist: 'firefox', values: { 'profile.SearchBarPositionUsersPrefsKey': where } };
		default:
			return { unsupported: `${target.browser} has no bar of its own to move` };
	}
}

/** Firefox's own settings that keep its offers from coming: it does not offer to save logins. */
export const FIREFOX_PREVENT: Record<string, boolean> = { 'profile.saveLogins': false };
export const FIREFOX_GROUP = 'group.org.mozilla.ios.Fennec';

/** The arguments `defaults write <domain>` takes for each value. */
export function defaultsArgs(values: Record<string, number | boolean | string>): string[][] {
	return Object.entries(values).map(([key, value]) =>
		typeof value === 'boolean'
			? [key, '-bool', value ? 'YES' : 'NO']
			: typeof value === 'number'
				? [key, Number.isInteger(value) ? '-int' : '-float', String(value)]
				: [key, '-string', value]
	);
}

/** The simulator defaults that keep Safari's and the keyboard's own sheets from coming. */
export const PREVENT: { domain: string; values: Record<string, boolean> }[] = [
	// The sheets that offer to save or suggest a password.
	{ domain: 'com.apple.WebUI', values: { AutoFillPasswords: false } },
	// The keyboard's introduction to sliding to type.
	{ domain: 'com.apple.keyboard.preferences', values: { DidShowContinuousPathIntroduction: true } }
];

/**
 * Safari's camera answer for every site, in PerSitePreferences.db: 1 is Deny (Safari's
 * default_preferences, as administrators set it on macOS; not documented for iOS, so the table's
 * shape is checked first and the value read back). The simulator has no camera; the scanner's
 * answer to a refusal is what is checked.
 */
export const CAMERA_SCHEMA_SQL = 'PRAGMA table_info(default_preferences);';
export const CAMERA_DENIED_SQL = [
	"DELETE FROM default_preferences WHERE preference = 'PerSitePreferencesCamera';",
	"INSERT INTO default_preferences (preference, default_value) VALUES ('PerSitePreferencesCamera', 1);"
].join(' ');
export const CAMERA_READ_SQL = "SELECT default_value FROM default_preferences WHERE preference = 'PerSitePreferencesCamera';";

/** Whether `PRAGMA table_info(default_preferences)` (sqlite3's `cid|name|type|...` lines) has the columns written. */
export function cameraSchemaOk(pragma: string) {
	const columns = new Set(pragma.split('\n').map((line) => line.split('|')[1]?.trim()).filter(Boolean));
	return columns.has('preference') && columns.has('default_value');
}

/** The `simctl` commands, after `xcrun`, that put a booted simulator in the screen configuration. */
export function screenCommands(udid: string, screen: Screen): string[][] {
	return [
		['simctl', 'ui', udid, 'appearance', screen.dark ? 'dark' : 'light'],
		['simctl', 'ui', udid, 'content_size', contentSize(screen.text)]
	];
}

/** The screen configuration in words, for the report. */
export function describeScreen(target: IosTarget, screen: Screen) {
	const parts = [
		screen.turned ? 'landscape' : 'portrait',
		`text ${contentSize(screen.text)}`,
		screen.dark ? 'dark' : 'light'
	];
	if (screen.bars && !('unsupported' in barsPlan(target, target.version, screen.bars))) parts.push(`bar ${screen.bars}`);
	return parts.join(', ');
}

/**
 * Whether the map draws no WebGL here. The iPad Pro's large canvas brings down the hosted Mac's
 * stand-in for the GPU (SimMetalHost on a paravirtual GPU), Safari with it; on macOS 15 hosts
 * (Darwin 24) every simulator loses it on the map's WebGL 2 uniform blocks (mobile.ts did the same).
 */
export function noWebGL(device: string, darwinMajor: number) {
	return device.startsWith('iPad Pro') || darwinMajor < 25;
}

/**
 * Window modes that can be driven, per iPadOS version (device.ts drives them): the multitasking
 * menu before 26 (and Stage Manager from Control Center from 16), the Multitasking & Gestures
 * setting from 26, which replaced the menu with windows.
 */
export function windowModes(version: string): WindowMode[] {
	const { major } = parseVersion(version);
	if (major >= 26) return ['full', 'ipados-windows', 'stage-manager'];
	if (major >= 16) return ['full', 'split-half', 'split-third', 'slide-over', 'stage-manager'];
	return ['full', 'split-half', 'split-third', 'slide-over'];
}

/** Whether what `defaults read` prints is the value written (booleans print as 1 and 0). */
export function defaultsEqual(read: string | undefined, value: number | boolean | string) {
	if (read === undefined) return false;
	if (typeof value === 'boolean') return read === (value ? '1' : '0');
	return read === String(value);
}

/**
 * Whether the browser's window (points) is what the mode gives on this screen: the whole screen; about
 * half or a third of it; a narrow Slide Over window; a window smaller than the screen (Stage Manager,
 * iPadOS 26 windows).
 */
export function windowFits(
	mode: WindowMode,
	window: { width: number; height: number },
	screen: { width: number; height: number }
): boolean {
	const share = window.width / screen.width;
	const whole = Math.abs(window.width - screen.width) <= 2 && Math.abs(window.height - screen.height) <= 2;
	switch (mode) {
		case 'full':
			return whole;
		case 'split-half':
			return share > 0.4 && share < 0.6;
		case 'split-third':
			return share > 0.2 && share < 0.42;
		case 'slide-over':
			return share > 0.15 && share < 0.5;
		default:
			return !whole && window.width > 0 && window.height > 0;
	}
}
