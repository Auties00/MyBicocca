// What depends only on the iOS version, the device and the screen configuration: no simulator here,
// so all of it is unit-tested (versions.test.ts).
import type { Screen, TargetOf } from '../../config/schema.ts';
import { describeScreen as inWords } from '../../config/screenWords.ts';
import type { WindowMode } from '../device.ts';

export type IosTarget = TargetOf<'ios'>;

/** Pins, kept together here (Appium's and its driver's: appium/, src/setup/appium.ts). */
export const PINS = {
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
 * Apple's older runtimes are packages on its CDN, not Xcode platform disk images. The URLs are pinned from Apple's index of downloadable simulators
 * (devimages-cdn.apple.com/downloads/xcode/simulators/index2.dvtdownloadableindex). The sizes are the
 * disk images' own (Content-Length), not the index's fileSize (the installed size): a download of
 * another size is refused early. The authority is the package's signature, checked with pkgutil.
 */
export const PACKAGES: Record<string, { url: string; size: number }> = {
	'15.2': {
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_2-15.2.1.1643410298.dmg',
		size: 5366291475
	},
	'15.4': {
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_4-15.4.1.1650505652.dmg',
		size: 5410170892
	},
	'15.5': {
		url: 'https://devimages-cdn.apple.com/downloads/xcode/simulators/com.apple.pkg.iPhoneSimulatorSDK15_5-15.5.1.1653527639.dmg',
		size: 5415504705
	}
};
/** The index's hostRequirements for those packages: maxXcodeVersion 26.99.0. */
export const PACKAGE_MAX_XCODE = 26;

/**
 * How the runtime gets onto the runner when it is missing. From iOS 26 Apple's index lists each
 * runtime twice, universal and arm64 (`architectures`), and Xcode 26's `-downloadPlatform` finds
 * none of them by version alone ("iOS 26.0 is not available for download", run 50716138970; Apple
 * Developer Forums thread 812146): the variant is named, arm64, the runners' own. Older runtimes are
 * listed once and are found by version (17.5 downloaded so with Xcode 26.6).
 */
type RuntimeSource = { kind: 'package'; url: string; size: number } | { kind: 'xcodebuild'; args: string[] };

export function runtimeSource(version: string): RuntimeSource {
	const { major, minor } = parseVersion(version);
	const pkg = PACKAGES[`${major}.${minor}`];
	if (pkg) return { kind: 'package', ...pkg };
	const args = ['-downloadPlatform', 'iOS', '-buildVersion', `${major}.${minor}`];
	return { kind: 'xcodebuild', args: major >= 26 ? [...args, '-architectureVariant', 'arm64'] : args };
}

/** UIContentSizeCategory names as `simctl ui content_size` takes them, with their body text size. */
const CONTENT_SIZES = [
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
type ContentSize = (typeof CONTENT_SIZES)[number][0];

/** How large the system's body text is at a text factor, in points. */
export const bodySize = (factor: number) => new Map<string, number>(CONTENT_SIZES).get(contentSize(factor))!;

/** The same, over its default (17 pt). */
export const bodyFactor = (factor: number) => bodySize(factor) / 17;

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

/**
 * Whether a keyboard leaves its mark on the browser until it ends: an iPhone's Safari on 26.0. Once one was opened
 * and closed, Safari takes 24 px less of its window for visible, 68 with its bar at the top, and draws what is fixed
 * too high on a scrolled page (https://bugs.webkit.org/show_bug.cgi?id=297779). On the iPad with 26.0, and on 26.5
 * and 27.2, it was never seen.
 */
export const keepsKeyboardMark = (target: Pick<IosTarget, 'browser' | 'family' | 'version'>) =>
	target.browser === 'safari' && target.family === 'phone' && target.version === '26.0';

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

/** Which edge of the screen a bar position puts the address bar on (upright, on a phone). */
export function barEdge(where: NonNullable<Screen['bars']>): 'top' | 'bottom' {
	return where === 'top' ? 'top' : 'bottom';
}

/**
 * Whether the address bar's position is proven upright. On a phone in landscape the browser puts the
 * address bar at the top whatever the setting: Firefox moves it there while the vertical size class
 * is compact (ToolbarHelper.shouldShowNavigationToolbar, BrowserViewController's
 * updateAddressToolbarContainerPosition), and Safari did on iOS 15.5 with the bottom bar set (CI,
 * iPhone SE turned). The setting is the student's either way; it shows in portrait, where it is proven.
 * The iPad's bar is at the top in both orientations.
 */
export function barsProvenUpright(target: Pick<IosTarget, 'family' | 'device'>) {
	return !isTablet(target);
}

/**
 * What puts the browser's bar where the configuration wants it: values for a plist the browser reads
 * at launch, or why that position does not exist here. Every placement is proven after the relaunch
 * (device.ts), since these keys come from decompiled or source code, not from a documented setting.
 * - Safari on iPhone: PreferredCapsuleLayoutStyle (capsuleLayout).
 * - Safari on iPad: Settings' "Separate Tab Bar" / "Compact Tab Bar" picker writes
 *   SFEnableStandaloneTabBarKey (exported by MobileSafari.framework from iPadOS 15.2; the picker is
 *   gone under Solarium in 26.0, and the compact bar came back in 26.4). Its string is
 *   `EnableStandaloneTabBar`: the cstring went from MobileSafari.framework to SafariServices with the
 *   constant in 27.3 (blacktop/ipsw-diffs, 27.2 vs 27.3). Safari shows no separate tab bar for a
 *   single tab, so the layouts are measured with two tabs open (bars.ts).
 * - Firefox for iOS: `SearchBarPositionUsersPrefsKey` (`top`/`bottom`) in its app group's defaults, under
 *   its profile's prefix (`FIREFOX_PREFS`); the iPad has its address bar at the top only.
 */
type BarsPlan = { plist: 'safari' | 'firefox'; values: Record<string, number | boolean | string> } | { unsupported: string };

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
			return { plist: 'firefox', values: { [`${FIREFOX_PREFS}SearchBarPositionUsersPrefsKey`]: where } };
		case 'sfsafariviewcontroller':
		case 'wkwebview':
			return { unsupported: `${target.browser} has no bar of its own to move` };
	}
}

/**
 * The prefix of the Firefox profile's own settings in its app group's defaults (NSUserDefaultsPrefs, "<profile
 * name>."). Started with FIREFOX_PERFORMANCE_TEST (capabilities.ts FIREFOX_ARGUMENTS), Firefox 162 runs its
 * UITestAppDelegate and its profile "testProfile", not "profile": the bar written as "profile.…" was not read,
 * and the address bar stayed at the bottom where the top was asked (ios-26.5-phone-firefox, CI run 52060593509).
 */
export const FIREFOX_PREFS = 'testProfile.';

/** Firefox's own settings that keep its offers from coming: it does not offer to save logins. */
export const FIREFOX_PREVENT: Record<string, boolean> = { [`${FIREFOX_PREFS}saveLogins`]: false };
export const FIREFOX_GROUP = 'group.org.mozilla.ios.Fennec';

/**
 * Safari's sidebar (bookmarks, the reading list) stays shut on iPads. Safari 15.5 opened it by itself on a
 * 12.9-inch iPad held sideways: its rows were taken for Safari's top bars, so that ios-15.5-tablet-2 never
 * started, and the page got 1046 of the screen's 1366 points (rented Mac, 26 Dec 2026).
 */
export const SAFARI_IPAD_PREVENT: Record<string, boolean> = { ShowSidebar: false };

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
	// The keyboard's introduction to sliding to type. And the keyboard kept whole: with automatic
	// minimization on (the simulator's default) iPadOS showed only its shortcut bar for every field
	// once it took a hardware keyboard to be there (CI run 51154186076, iPadOS 15.5:
	// AutomaticMinimizationEnabled = 1 read back from this domain).
	{ domain: 'com.apple.keyboard.preferences', values: { DidShowContinuousPathIntroduction: true, AutomaticMinimizationEnabled: false } }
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

/**
 * What Safari keeps for single sites (page zoom, desktop site) is in the same database, a row per site in a
 * table with a `domain`: the statement that lists those tables, and the ones that empty them.
 */
export const SITE_TABLES_SQL = "SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c ON c.name = 'domain' WHERE m.type = 'table';";
export const forgetSitesSql = (tables: string[]) => tables.map((table) => `DELETE FROM "${table.replaceAll('"', '""')}";`).join(' ');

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

/**
 * The screen configuration in words, for the report: the shared words, after the content size it
 * comes to, and without a bar position that does not exist on this browser. With `noMap`, it says
 * that the map draws no graphics there (config/ios.ts IOS_DRAWS_MAP), so that no pass on a map page
 * reads as the map working.
 */
export function describeScreen(target: IosTarget, screen: Screen, noMap = false) {
	const bars = screen.bars && !('unsupported' in barsPlan(target, target.version, screen.bars)) ? screen.bars : undefined;
	const words = inWords({ ...screen, bars }, { lead: [`content size ${contentSize(screen.text)}`] });
	return noMap ? `${words}; map not drawn (no WebGL on the simulator)` : words;
}

/**
 * Window modes that can be driven, per iPadOS version (device.ts drives them): the multitasking
 * menu before 26 (and Stage Manager by its setting from 16), the Multitasking & Gestures
 * setting from 26, which replaced the menu with windows.
 */
export function windowModes(version: string, device: string): WindowMode[] {
	const { major } = parseVersion(version);
	const stage = stageManager(device, version) ? (['stage-manager'] as const) : [];
	if (major >= 26) return ['full', 'ipados-windows', ...stage];
	return ['full', 'split-half', 'split-third', 'slide-over', ...stage];
}

/**
 * Whether the iPad has Stage Manager (Apple's lists for iPadOS 16 to 18): every iPad Pro 11-inch,
 * the 12.9-inch from its 3rd generation (iPadOS 16.1 for the A12 ones), the M-chip iPad Pros, and the
 * iPad Air from its 5th generation (M1) and the M-chip Airs. Other iPads (iPad 9th and 10th
 * generation, iPad (A16), the minis) are not offered it here.
 */
export function stageManager(device: string, version: string): boolean {
	const { major, minor } = parseVersion(version);
	if (major < 16) return false;
	if (/^iPad Pro/.test(device)) {
		const generation = Number(/\((\d+)(?:st|nd|rd|th) generation\)/.exec(device)?.[1] ?? 0);
		if (/\(M\d/.test(device) || / \d+-inch \(M/.test(device)) return true;
		const early = /12\.9-inch/.test(device) ? generation >= 3 && generation <= 4 : generation <= 2;
		if (early) return major > 16 || minor >= 1;
		return /12\.9-inch/.test(device) ? generation >= 5 : /11-inch/.test(device) && generation >= 3;
	}
	if (/^iPad Air/.test(device)) return /\(M\d/.test(device) || Number(/\((\d+)th generation\)/.exec(device)?.[1] ?? 0) >= 5;
	return false;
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
	window: { x: number; y: number; width: number; height: number },
	screen: { width: number; height: number }
): boolean {
	const near = (a: number, b: number) => Math.abs(a - b) <= 2;
	const share = window.width / screen.width;
	const whole = near(window.width, screen.width) && near(window.height, screen.height);
	// Split View: side by side, against the left or the right edge, as tall as the screen. Slide Over
	// floats over the app under it: away from both edges, or shorter than the screen.
	// Upright, iPadOS rests the divider at a third or at two thirds only (iPad Pro, 18.6: drawn to the middle
	// it stood at 375 or 647 of 1032, 14 of 14): the wider share is what an upright iPad has of a half.
	const sideBySide = (near(window.x, 0) || near(window.x + window.width, screen.width)) && near(window.height, screen.height);
	switch (mode) {
		case 'full':
			return whole;
		case 'split-half':
			return sideBySide && share > 0.4 && share < (screen.height > screen.width ? 0.65 : 0.6);
		case 'split-third':
			return sideBySide && share > 0.2 && share < 0.42;
		case 'slide-over':
			return !sideBySide && share > 0.15 && share < 0.5;
		case 'stage-manager':
		case 'ipados-windows':
		case 'freeform':
		case 'desktop-windowing':
			return !whole && window.width > 0 && window.height > 0;
	}
}

/**
 * How many of Safari's first starts after a boot may give no answer, 120 s each, before the Mac is given up. On iOS 27
 * one: five jobs asked ten times and none was answered, while the others needed 9 to 21 s, settings and all. Before
 * it three: on 18.6 and 26.0 the same took 67 to 170 s and once 220, so that up to 6 of 22 jobs were opened by a later
 * try (CI run 53017330283, by their times).
 */
export const silentStarts = (version: string) => (parseVersion(version).major >= 27 ? 1 : 3);

/**
 * How long Safari stays open the first time after a boot, in ms. On iOS 17.5 a new simulator's Safari
 * closed as soon as it started leaves the next one without pages for the web inspector, for as long as
 * that one lives ("3 web applications, but none of them had pages"), so no session starts. Measured on
 * new 17.5 simulators (25 Dec 2026): closed at once, the next Safari listed no page in 45 s, nor after a
 * page was opened in it; open for 15 s first, it listed its page after 15 s. On 15.5, 18.6 and 26 the
 * same start leaves none of this.
 */
export const firstLife = (version: string) => (parseVersion(version).major === 17 ? 20000 : 0);

/**
 * How often Safari may be started when the suite starts it afresh, before a page the web inspector
 * never lists is taken for a dead browser. On iOS 17.5 a restarted Safari can live without ever listing
 * its page (25 Dec 2026, phone and iPad: ten minutes with none, the page on the screen). Its tabs cleared
 * and the address opened once more did not help: none of 16 such starts listed it within 20 s. Ended and
 * only launched, with the tab it had, it listed it each time (7 of 7, after 0.8 to 7.1 s). Elsewhere it
 * has not been seen.
 */
export const safariStarts = (version: string) => (parseVersion(version).major === 17 ? 3 : 1);
/** How long a restarted Safari has to list its page, where another start is left (1 to 3 s when it does). */
export const LISTED_WITHIN = 20000;

/** Starts a browser until its page is listed, `starts` times at most (`start` is told which); which start it was that counts. */
export async function startUntilListed(starts: number, start: (n: number) => Promise<void>, listed: () => Promise<boolean>): Promise<number> {
	for (let n = 1; ; n++) {
		await start(n);
		if (n >= starts || (await listed())) return n;
	}
}

/**
 * Whether `ask` says yes within `timeout` ms, asked again each `pause` ms. Not waited for longer when it
 * does not answer: Appium's list of contexts waits as long as a cold start may take (capabilities.ts,
 * WEBVIEW_TIMEOUT) when Safari lists no page, and answers once a Safari started again lists its own.
 */
export async function answersWithin(timeout: number, ask: () => Promise<boolean>, pause = 500): Promise<boolean> {
	const end = Date.now() + timeout;
	for (;;) {
		const asked = ask();
		asked.catch(() => {}); // Left behind, it may fail later.
		const left = Math.max(0, end - Date.now());
		const answer = await Promise.race([asked, new Promise<undefined>((done) => setTimeout(done, left))]);
		if (answer) return true;
		if (answer === undefined || Date.now() + pause > end) return false;
		await new Promise((done) => setTimeout(done, pause));
	}
}
