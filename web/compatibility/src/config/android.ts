// The Android targets: every level's phones, tablets and foldables in one to three screen configurations,
// the browsers on the images they run on, and the in-app views.
import type { z } from 'zod';
import { MOVABLE_BARS, type Screen, type Target } from './schema.ts';
import { seed } from './runners.ts';
import { lowest, oldestSamsung, snapshot } from './support.ts';
import { FIREFOX_CURRENT, SAMSUNG_CURRENT } from './pins.ts';

type Input = z.input<typeof Target>;
type AndroidInput = Extract<Input, { kind: 'android' }>;
const raw: Input[] = [];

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
const NEWEST = ANDROID_LEVELS[ANDROID_LEVELS.length - 1];
/**
 * The Pixel Fold boots from Android 14: the images of Android 11 to 13 refuse it ("requires foldable
 * feature, but the system image does not support"), so earlier levels have phones and tablets only.
 */
const FOLDABLE_FROM = 34;
/** Samsung Internet, Edge and Opera are built for ARM: Android 11's image translates ARM on x86. */
const ARM = '30';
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
/** Android font scales, from the smallest Settings offers to the largest. */
export const ANDROID_TEXT = [0.85, 1, 1.15, 1.3, 1.5, 2] as const;
/** A smallest width under 320 dp, from a larger display size. */
const SMALL_DISPLAY = 300;

/**
 * The screens of one emulator. Each setting starts from a value the id's seed picks, with bits of its
 * own, and moves on by one per screen: within a job the screens differ, and across jobs every pair
 * of values meets (matrix.test.ts checks the key pairs). Bars are set only where the browser can move
 * them and the screen is phone-sized; one phone screen in two jobs or so has a display size under
 * 320 dp instead of its density.
 */
function androidScreens(id: string, t: Omit<AndroidInput, 'runner' | 'id' | 'screens'>): Screen[] {
	const k = seed(id);
	const at = (shift: number, i: number, length: number) => ((k >>> shift) + i) % length;
	const count = t.family === 'foldable' ? POSTURES.length : SIZES[t.family].length;
	const movable = MOVABLE_BARS.includes(t.browser) && t.chrome !== 'image';
	const small = (k >>> 8) & 1 ? at(9, 0, count) : -1;
	return Array.from({ length: count }, (_, i): Screen => {
		const screen: Screen = {
			// Gesture navigation came with Android 10 (API 29).
			navigation: Number(t.api) < 29 || at(0, i, 2) ? 'threebutton' : 'gestural',
			text: ANDROID_TEXT[at(12, i, ANDROID_TEXT.length)],
			dark: at(3, i, 2) === 1,
			turned: at(2, i, 2) === 1
		};
		if (t.family === 'foldable') screen.posture = POSTURES[i];
		else {
			const [size, density] = SIZES[t.family][i];
			screen.size = size;
			if (t.family === 'phone' && i === small) screen.displaySize = SMALL_DISPLAY;
			else screen.density = density;
			const cutouts = cutoutsFor(t.api);
			screen.cutout = cutouts[at(4, i, cutouts.length)];
		}
		if (movable && (t.family === 'phone' || screen.posture === 'closed'))
			screen.bars = at(1, i, 2) ? 'bottom' : 'top';
		return screen;
	});
}

function android(target: Omit<AndroidInput, 'runner' | 'id' | 'screens' | 'device'>, name: string) {
	const id = `android-${target.api}-${target.family}-${name}`;
	const t = { ...target, device: DEVICE[target.family] };
	raw.push({ ...t, runner: 'ubuntu-24.04', id, screens: androidScreens(id, t) });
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
// Samsung Internet, current and the oldest on a Chromium the app supports, on phones and tablets: its
// ARM-translating image (Android 11) is below the Pixel Fold's Android 14. Edge the same; Opera too.
for (const family of families(ARM)) {
	for (const [which, version] of [
		['oldest', String(oldestSamsung())],
		['current', SAMSUNG_CURRENT]
	] as const)
		android(
			{
				kind: 'android',
				browser: 'samsung',
				api: ARM,
				family,
				image: 'google_apis',
				browserVersion: version
			},
			`samsung-${which}`
		);
	android({ kind: 'android', browser: 'edge', api: ARM, family, image: 'google_apis' }, 'edge');
}
for (const family of ['phone', 'tablet'] as const)
	android({ kind: 'android', browser: 'opera', api: ARM, family, image: 'google_apis' }, 'opera');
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
export const androidTargets: readonly Input[] = raw;
