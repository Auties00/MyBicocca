// The Android targets: every level's phones, tablets and foldables in one to three screen configurations,
// the browsers on the images they run on, and the in-app views.
import { inParts } from './parts.ts';
import { MOVABLE_BARS, topBarOnly, type Listed, type Screen } from './schema.ts';
import { type Needs, seed } from './runners.ts';
import { lowest, snapshot } from './support.ts';
import { FIREFOX_CURRENT } from './pins.ts';

type AndroidInput = Extract<Listed, { kind: 'android' }>;
const raw: Listed[] = [];
/** The machine an emulator runs on. */
const HOST: Needs = { system: 'linux', version: '24.04', kvm: true };

/** Android 9 to 17. API 37 is named as its system image is. */
export const ANDROID_LEVELS = [
	'28',
	'29',
	'30',
	'31',
	'32',
	'33',
	'34',
	'35',
	'36',
	'37.0'
] as const;
const api = (level: string) => parseInt(level);
const OLDEST = ANDROID_LEVELS[0];

/**
 * The Chrome each Google Play image ships, by level: what a phone that never updated runs. Read from
 * the image (system/app/Chrome/Chrome.apk, `aapt2 dump badging`; API 28 rev 8) and checked against the
 * emulator's `dumpsys package` when the browser starts. Below the app's oldest Chrome (support.ts
 * `lowest`) the app turns it away, and its targets check only that notice (suite/files.ts `suiteFiles`).
 */
export const IMAGE_CHROME: Readonly<Record<string, string>> = { '28': '69.0.3497.100' };

/** Whether a target's browser is the image's Chrome, older than the oldest the app supports. */
export function imageChromeBelow(target: { kind: string; browser?: string; chrome?: string; api?: string }): boolean {
	if (target.kind !== 'android' || target.browser !== 'chrome' || target.chrome !== 'image') return false;
	const version = IMAGE_CHROME[target.api ?? ''];
	if (!version) throw Error(`No Chrome declared for the API ${target.api} image (config/android.ts IMAGE_CHROME)`);
	return Number.parseInt(version, 10) < lowest.chrome;
}
const NEWEST = ANDROID_LEVELS[ANDROID_LEVELS.length - 1];
/**
 * The Pixel Fold boots from Android 14: the images of Android 11 to 13 refuse it ("requires foldable
 * feature, but the system image does not support"), so earlier levels have phones and tablets only.
 */
const FOLDABLE_FROM = 34;
/** Opera's level: Android 11, whose x86_64 image also runs its pinned x86 build. */
const OPERA_API = '30';
/** The oldest level the current WebView and Custom Tabs' Chrome install on (Android 10). */
const IN_APP_OLDEST = '29';
/**
 * Firefox per level: on Android 12 to 16 one release each, from 115, the oldest the app supports, so
 * several Gecko versions run; on the other levels the current release. Majors: provisioning pins the
 * build and its hash.
 */
const FIREFOX_BY_LEVEL: Readonly<Record<string, string>> = {
	'31': String(lowest.firefox),
	'32': '122',
	'33': '128',
	'34': '136',
	'35': '144',
	'36': '152'
};
/**
 * The WebView pinned for the in-app test app: Chrome's stable major at the end of the snapshot's
 * month (statcounter.json), since WebView ships on Chrome's schedule; provisioning pins the build.
 */
const WEBVIEW_PINNED = String(snapshot.stable.chrome);
/** The oldest level the pinned WebView's x86_64 builds install on. */
const WEBVIEW_OLDEST = '32';

const DEVICE = { phone: 'pixel_5', tablet: 'pixel_tablet', foldable: 'pixel_fold' } as const;
const SIZES = {
	phone: [
		['720x1280', 320],
		['1080x2340', 440],
		['1440x3200', 540]
	],
	tablet: [
		['1200x1920', 320],
		['1600x2560', 320]
	]
} as const;
const POSTURES = ['closed', 'half', 'open'] as const;
const CUTOUTS = ['none', 'tall', 'corner', 'hole'] as const;
/** The hole-punch cutout overlay came with Android 11 (API 30); tall and corner exist from Android 9. */
const cutoutsFor = (api: string) =>
	Number(api) >= 30 ? CUTOUTS : CUTOUTS.filter((c) => c !== 'hole');
/**
 * Android 9 is tested without a cutout. Its image has an early window manager that fails on a turn with one
 * drawn: SystemUI hides the cutout, `ForcedSeamlessRotator.finish` reads its missing surface, and SystemUI
 * dies. Android then acts as if the lock screen showed: the browser stops, and a full-screen video leaves full
 * screen (CI runs 51976516744, 52091081027 and 52122564327). Later releases of Android 9 check for the
 * surface (android-9.0.0_r11). So no cutout is covered on Android 9, and a real phone still on such an early
 * release, whose cutout the system draws, could meet the same. The image's own Chrome keeps its cutout: only
 * its notice is looked at.
 */
const diesTurnedWithCutout = (t: { kind: string; browser?: string; chrome?: string; api: string }) => t.api === '28' && !imageChromeBelow(t);
/**
 * A Pixel Tablet on Android 12 (API 31) is tested without a cutout: with any cutout overlay SystemUI dies at
 * once and again (FATAL EXCEPTION: ScreenDecorations, `PrivacyDotViewController.initialize`: "parameter topLeft"
 * null), and Android never becomes ready. android-31-tablet-firefox-2 ran no scenario in any wave (CI runs
 * 52150353281, 52371075583). On this PC, the image of 26 Aug 2022 (SE1A.220826.008), tall, corner and hole each
 * did it at the natural 2560x1600, at 1600x2560 and 1200x1920 and turned upright, none without a cutout; the
 * phones' displays, upright by nature, keep theirs, and Android 12L's tablet (SE1B.240122.005) took the same
 * commands without a crash. The tablet's display lies on its side by nature, and Android 12 puts its
 * decorations on the sides there, where the privacy dot may find none of its corners (read from the stack, not
 * proven).
 */
const diesWithCutout = (t: { api: string; family: string }) => t.api === '31' && t.family === 'tablet';
/** Android font scales, from the smallest Settings offers to the largest. */
export const ANDROID_TEXT = [0.85, 1, 1.15, 1.3, 1.5, 2] as const;

/**
 * The largest text size an image takes, where it has one. Android 11's Play Store image refuses a
 * font_scale above 1.3: "Invalid value: 1.5 for setting: font_scale" (SettingsProvider), and
 * android-30-tablet-chrome-1 could not start (CI run 51976516744). Its Google APIs image took 1.5, 2 and
 * 2.3 in the same run (Firefox and Opera on Android 11).
 */
export const androidTextMax = (t: { api: string; image: string }): number | undefined => (t.api === '30' && t.image === 'playstore' ? 1.3 : undefined);

/** A screen's text size: the one drawn, the large ones no larger than the image takes. */
export const androidText = (t: { api: string; image: string }, drawn: number) => Math.min(drawn, androidTextMax(t) ?? drawn);
/**
 * Whether a screen may be turned on its side: a tablet's, and an unfolded foldable's, whose whole
 * screen is a tablet's (the Pixel Fold's inner one, half folded too). A phone's and a closed foldable's
 * stay upright, as in the Android app (PR #185): the web app asks to turn them back.
 */
export const mayTurn = (family: string, posture?: string) => family === 'tablet' || (family === 'foldable' && posture !== 'closed');
/**
 * Whether the browser leaves the system's dark mode out of the page: Chrome on Android 9 (138, the API 28
 * image). Its dark screens ran light wherever a page was saved (CI runs 51976516744 and 52122564327, probe
 * run 52138395834): the light theme colour on every one (android-28-phone-chrome-3, android-28-tablet-
 * chrome-1), while every other dark Android screen was dark; likely, Chrome follows the system there only
 * from Android 10. Its screens are light (the image's own Chrome 69's too, which no page call reaches), so
 * that no dark one is counted as tested; the start's colour check (areas/start.ts) holds it. A student
 * there has the app dark through Chrome's own Settings > Theme, and so have the dark scenarios (chromeTheme
 * in devices/android/browserUi.ts): the page then sees the dark mode (device runs 53005403520, 53006538147).
 */
export const noSystemDark = (t: { api: string; browser: string }) => t.api === '28' && t.browser === 'chrome';
/**
 * Whether the browser is Chrome 138, Android 9's last, which differs from the later ones in three ways the
 * suite has to know:
 * - it leaves the system's text size out of a page that sets `text-size-adjust`, and does not know the
 *   page's `text-scale` yet: enlarging the page there is Chrome's own zoom;
 * - one Escape is the page's key and Android's Back both, though the page kept the key for itself: in the
 *   search it empties the field and closes the dialog (film of device run 53006538147);
 * - it cannot show chrome://policy (ERR_FAILED), only chrome://prefs-internals.
 */
export const chrome138 = (t: { api: string; browser: string }) => noSystemDark(t);

/** A smallest width under 320 dp, from a larger display size. */
const SMALL_DISPLAY = 300;

/**
 * The screens of one emulator. Each setting starts from a value the id's seed picks, with bits of its
 * own, and moves on by one per screen: within a job the screens differ, and across jobs every pair
 * of values meets (matrix.test.ts checks the key pairs). Bars are set only where the browser can move
 * them and the screen is phone-sized; one phone screen in two jobs or so has a display size under
 * 320 dp instead of its density.
 */
function androidScreens(id: string, t: Omit<AndroidInput, 'needs' | 'id' | 'screens'>): Screen[] {
	const k = seed(id);
	const at = (shift: number, i: number, length: number) => ((k >>> shift) + i) % length;
	const count = t.family === 'foldable' ? POSTURES.length : SIZES[t.family].length;
	const movable = MOVABLE_BARS.includes(t.browser) && t.chrome !== 'image';
	const small = (k >>> 8) & 1 ? at(9, 0, count) : -1;
	return Array.from({ length: count }, (_, i): Screen => {
		const screen: Screen = {
			// Gesture navigation came with Android 10 (API 29).
			navigation: Number(t.api) < 29 || at(0, i, 2) ? 'threebutton' : 'gestural',
			text: androidText(t, ANDROID_TEXT[at(12, i, ANDROID_TEXT.length)]),
			dark: at(3, i, 2) === 1 && !noSystemDark(t),
			turned: at(2, i, 2) === 1
		};
		if (t.family === 'foldable') screen.posture = POSTURES[i];
		else {
			const [size, density] = SIZES[t.family][i];
			screen.size = size;
			if (t.family === 'phone' && i === small) screen.displaySize = SMALL_DISPLAY;
			else screen.density = density;
			const cutouts = cutoutsFor(t.api);
			screen.cutout = diesTurnedWithCutout(t) || diesWithCutout(t) ? 'none' : cutouts[at(4, i, cutouts.length)];
		}
		// A phone stays upright: the app no longer turns where the whole screen's short side is under 600 px,
		// a closed foldable's too (owner's decision, 25 Dec 2026). The seed's value stays for the others, so
		// every other setting keeps the value it had.
		if (!mayTurn(t.family, screen.posture)) screen.turned = false;
		// Chrome 138 on Android 9 has no setting that moves its bar (schema.ts topBarOnly): the top.
		if (movable && (t.family === 'phone' || screen.posture === 'closed'))
			screen.bars = topBarOnly(t) || !at(1, i, 2) ? 'top' : 'bottom';
		return screen;
	});
}

/**
 * The jobs of a target that runs the whole suite, each half of the scenarios (`-part1`, `-part2`); Chrome on
 * Android 9 a third (`ANDROID_9_CHROME_PARTS`), Firefox on the tablets of Android 12 and
 * 12L a third or a fifth (`firefox12Tablet`). All of them, whatever they were measured at: the machine decides. Most took 130 to 290 minutes for all, but
 * on slow machines of GitHub's two tablets had done 353 of 830 and 451 of 812 when the 295 minutes a job
 * has were over (CI runs 51918258875 and 51769718450): by what the same scenarios took others, all of
 * them would have taken 350 to 440. A second job costs about 5 minutes of starting, and the halves of the
 * runs measured differ by at most 7.
 */
const ANDROID_PARTS = 2;

/**
 * Chrome on Android 9 runs in three parts: in the first wave a part of two started scenarios for 280 of the
 * 295 minutes a job may (android-28-tablet-chrome-1-part1, a job of 284 minutes, CI run 51976516744).
 */
export const ANDROID_9_CHROME_PARTS = 3;

/**
 * Firefox on the tablets of Android 12 and 12L: drawn as it is there (drawing.ts), scenarios take up to 1.8 times
 * as long (CI runs 52878852159 and 53037942519). By the times measured in software, a third has about 105 to 145
 * minutes of scenarios so. On the larger tablet of 12L, whose first half had taken 247 of a job's 295 minutes
 * already, a fifth has 115; four parts would be uneven there (191 and 99): long and short scenarios take turns.
 */
const FIREFOX_12_TABLET_PARTS = 3;
const FIREFOX_12L_LARGE_PARTS = 5;

/** Whether a target is Firefox on a tablet of Android 12 or 12L. */
export const firefox12Tablet = (target: { browser?: string; api?: string; family?: string }) =>
	['31', '32'].includes(target.api ?? '') && target.browser === 'firefox' && target.family === 'tablet';

/**
 * The jobs a target runs in with a screen of this size: one for the image's own Chrome (its notice only), three
 * for Chrome on Android 9, three or five for Firefox on a tablet of Android 12 or 12L, else two.
 */
export function androidParts(target: { kind: string; browser?: string; chrome?: string; api?: string; family?: string }, size = ''): number {
	if (imageChromeBelow(target)) return 1;
	if (target.api === '28' && target.browser === 'chrome') return ANDROID_9_CHROME_PARTS;
	if (firefox12Tablet(target)) return target.api === '32' && size === '1600x2560' ? FIREFOX_12L_LARGE_PARTS : FIREFOX_12_TABLET_PARTS;
	return ANDROID_PARTS;
}

/**
 * One target per screen configuration, as on iOS: `<id>-1`, `-2`, `-3`. A job running all three took
 * 102 to 272 minutes a configuration (CI run 50965071702), past the 340-minute job limit and GitHub's
 * six hours. The screens are still chosen together, from the id without the number, so
 * the three differ as they did in one job and every pair of values still meets across jobs.
 */
function android(target: Omit<AndroidInput, 'needs' | 'id' | 'screens' | 'device'>, name: string) {
	const id = `android-${target.api}-${target.family}-${name}`;
	const t = { ...target, device: DEVICE[target.family] };
	androidScreens(id, t).forEach((screen, i) => raw.push(...inParts({ ...t, needs: HOST, id: `${id}-${i + 1}`, screens: [screen] }, androidParts(target, screen.size))));
}
const families = (level: string) =>
	api(level) >= FOLDABLE_FROM
		? (['phone', 'tablet', 'foldable'] as const)
		: (['phone', 'tablet'] as const);

for (const level of ANDROID_LEVELS)
	for (const family of families(level)) {
		// The current Chrome, pinned, on every level (on Android 9, its last: Chrome 138).
		android(
			{
				kind: 'android',
				browser: 'chrome',
				api: level,
				family,
				image: 'playstore',
				chrome: 'pinned'
			},
			'chrome'
		);
		android(
			{
				kind: 'android',
				browser: 'firefox',
				api: level,
				family,
				image: 'google_apis',
				browserVersion: FIREFOX_BY_LEVEL[level] ?? FIREFOX_CURRENT
			},
			'firefox'
		);
	}
// The image's own Chrome on the oldest level: what a phone that never updated runs, which may be
// older than the oldest Chrome the app supports.
for (const family of families(OLDEST))
	android(
		{
			kind: 'android',
			browser: 'chrome',
			api: OLDEST,
			family,
			image: 'playstore',
			chrome: 'image'
		},
		'chrome-image'
	);
// Opera on phones and tablets: its level (Android 11) is below the Pixel Fold's Android 14.
// Not tested, as no x86 build of theirs runs on an x86 emulator and no ARM emulator runs here (GitHub's
// arm64 runners have no /dev/kvm, and Google ships no Linux arm64 emulator):
// - Samsung Internet: Samsung publishes it for ARM only (Google Play and the Galaxy Store offer no x86
//   build), and Android 11's ARM translation stops both its releases with SIGILL (CI run 50965071702).
// - Edge: Microsoft publishes Edge 159 for arm64 only. API 30's ARM translation stops it with SIGILL;
//   the API 31 to 33 images translate no ARM (INSTALL_FAILED_NO_MATCHING_ABIS); on API 34 it crashes
//   with SIGSEGV in libchrome.so, and on API 37 its renderers cannot load libchrome.so.
for (const family of ['phone', 'tablet'] as const)
	android({ kind: 'android', browser: 'opera', api: OPERA_API, family, image: 'google_apis' }, 'opera');
// The in-app views, on the oldest level they install on and the newest: Chrome's Custom Tabs, and the
// system WebView, pinned (its x86 builds need API 32).
for (const level of [IN_APP_OLDEST, NEWEST])
	android(
		{
			kind: 'android',
			browser: 'customtabs',
			api: level,
			family: 'phone',
			image: 'playstore',
			host: 'chrome'
		},
		'customtabs'
	);
for (const level of [WEBVIEW_OLDEST, NEWEST])
	android(
		{
			kind: 'android',
			browser: 'webview',
			api: level,
			family: 'phone',
			image: 'google_apis',
			browserVersion: WEBVIEW_PINNED
		},
		'webview'
	);


/** The Android targets, in the order written. */
export const androidTargets: readonly Listed[] = raw;
