// Every file the Android jobs download, pinned by SHA-256: which pin each target takes. Their
// addresses and hashes are data, in config/android.lock.json (checked by config/pins.ts). The weekly
// pin job names newer versions, which a person pins, and checks that every address still serves its hash.
//
// Sources:
// - Firefox: Mozilla's archive, which publishes no checksums for Fenix: each hash is ours.
// - Chrome and the WebView: Google Play, asked as a device profile (src/pins/play) by
//   `node src/cli/mirror.ts update` from a person's machine, which pins each release's base APK and
//   splits by hash and stores them on the R2 mirror; the jobs download them from there (Google Play's
//   token dispenser refuses GitHub's runners). Until a Play release is pinned, the APKMirror pin it
//   replaces is used.
// - Chrome's last release for Android 9: APKMirror, which signs a fresh link at each visit and shows
//   the file's SHA-256 on its page (download.ts follows the links). Google Play does not serve it: to
//   an Android 9 x86_64 profile it answers Chrome 101.
// - Opera: Opera's own server, which publishes a .sha256sum next to each APK.
// - TestDPC: Google's sample device owner, from its GitHub release.
// - geckodriver: Mozilla's GitHub releases.
import { ANDROID_LOCK, FIREFOX_CURRENT } from '../../config/pins.ts';
import type { AndroidTarget } from './browsers.ts';

/** A Google Play device profile (src/pins/play/profiles): the ABI Google Play delivers for. */
export type PlayProfile = 'x86_64';

export type Source =
	| { kind: 'direct'; url: string }
	| { kind: 'apkmirror'; page: string }
	/** A Google Play release, as `profile` is delivered it: its files are on the R2 mirror. */
	| { kind: 'play'; package: string; profile: PlayProfile; versionCode: number; versionName: string };

/** One file of a pin delivered in several: the base APK or a split. */
export interface PinFile {
	/** `base`, or the split's id (`config.en`). */
	name: string;
	sha256: string;
	size: number;
	/** The file name it is kept under. */
	file: string;
}

export interface Pin {
	/** For logs and errors: `Firefox 115.2.1`. */
	what: string;
	package: string;
	version: string;
	sha256: string;
	source: Source;
	/** The file name it is kept under. */
	file: string;
	/** The instruction set its native code needs: the images' own (x86_64, and x86 beside it). */
	abi: 'x86_64' | 'x86';
	/** The lowest API level it installs on. */
	minApi: number;
	/** `apkm`: an APKMirror bundle of split APKs, installed together. */
	format: 'apk' | 'apkm';
	/**
	 * A Google Play release: the base APK (`sha256` and `file` are its own) and every split,
	 * installed together (`adb install-multiple`).
	 */
	files?: readonly PinFile[];
	/** Installed first: the Trichrome library a Chrome or WebView build is linked against. */
	needs?: Pin;
	/**
	 * The same build signed with another key: an update installs only over an app with the same
	 * signature, and which one an image carries is found by installing (APKMirror lists both).
	 */
	alternative?: Pin;
}

/**
 * Firefox by major release (the target's `browserVersion`): the matrix spreads them over API levels,
 * from 115 (the oldest the app is built for) to the current one.
 */
export const FIREFOX: Readonly<Record<string, Pin>> = ANDROID_LOCK.firefox;

/** Firefox 115 and 122, the releases the geckodriver prototype must pass on before Firefox leaves the probe. */
export const FIREFOX_PROTOTYPE = ['115', '122'] as const;

// ---------------------------------------------------------------------------------------------
// Google Play

/** An app pinned from Google Play: what it is asked as, and how it is installed. */
export interface PlayApp {
	/** For logs and errors: `Chrome`. */
	what: string;
	package: string;
	profile: PlayProfile;
	/**
	 * `stable`: an account enrolled in the app's beta is set aside, its build never pinned; `any`:
	 * the app has no testing program on Google Play, so its details cannot say.
	 */
	track: 'stable' | 'any';
	/** The file names' prefix: `chrome-159.0.8154.107-base.apk`. */
	slug: string;
	abi: Pin['abi'];
	/** The lowest API level the matrix installs it on; a release whose manifest asks more raises it. */
	minApi: number;
	/**
	 * Pinned by major release, as the matrix asks for it (the WebView, at Chrome's stable major of
	 * the StatCounter month): a newer major is added beside the others, which stay while the matrix
	 * asks for them. Google Play serves only an app's latest release, so the next major is pinned and
	 * mirrored as soon as it is out, before the matrix moves to it.
	 */
	byMajor?: boolean;
}

export const PLAY_APPS = {
	chrome: {
		what: 'Chrome',
		package: 'com.android.chrome',
		profile: 'x86_64',
		track: 'stable',
		slug: 'chrome',
		abi: 'x86_64',
		minApi: 29
	},
	webview: {
		what: 'Android System WebView',
		package: 'com.google.android.webview',
		profile: 'x86_64',
		track: 'stable',
		slug: 'webview',
		abi: 'x86_64',
		// Every x86 build of WebView 158 on APKMirror needs Android 12L, as the matrix's oldest level.
		minApi: 32,
		byMajor: true
	}
} as const satisfies Record<string, PlayApp>;

export type PlayAppName = keyof typeof PLAY_APPS;

/** A release pinned from Google Play, as `node src/cli/mirror.ts update` writes it. */
export interface PlayRelease {
	app: PlayAppName;
	versionCode: number;
	versionName: string;
	/** The base APK's minSdkVersion. */
	minSdk: number;
	/** The base APK first, then every split the profile was delivered. */
	files: readonly PinFile[];
}

// The releases below are written by `node src/cli/mirror.ts update`, between these markers, after
// their files are on the mirror: change them by hand only to drop one.
// <play-releases>
export const PLAY_RELEASES: readonly PlayRelease[] = [];
// </play-releases>

/** The file name of one file of a Play release: `chrome-159.0.8154.107-config.en.apk`. */
export const playFile = (app: PlayAppName, versionName: string, name: string) =>
	`${PLAY_APPS[app].slug}-${versionName}-${name.replace(/[^A-Za-z0-9._-]/g, '_')}.apk`;

/** The pin of a Play release. */
export function playPin(release: PlayRelease): Pin {
	const app: PlayApp = PLAY_APPS[release.app];
	const [base] = release.files;
	if (base?.name !== 'base') throw Error(`${app.what} ${release.versionName}: the base APK is not its first file`);
	return {
		what: `${app.what} ${release.versionName}`,
		package: app.package,
		version: release.versionName,
		sha256: base.sha256,
		source: { kind: 'play', package: app.package, profile: app.profile, versionCode: release.versionCode, versionName: release.versionName },
		file: base.file,
		files: release.files,
		abi: app.abi,
		minApi: Math.max(app.minApi, release.minSdk),
		format: 'apk'
	};
}

/** The pinned Play releases of an app. */
export const playReleases = (app: PlayAppName) => PLAY_RELEASES.filter((r) => r.app === app);

/** The app's pinned Play release, or the APKMirror pin it replaces until one is pinned. */
function fromPlay(app: PlayAppName, before: Pin): Pin {
	const releases = playReleases(app);
	if (releases.length > 1) throw Error(`${PLAY_APPS[app].what} has ${releases.length} Play releases pinned: one is kept`);
	return releases[0] ? playPin(releases[0]) : before;
}

/** The major release of a version: `159` of `159.0.8154.107`. */
export const majorOf = (version: string) => version.split('.')[0];

// ---------------------------------------------------------------------------------------------
// The pins

// Raised: look at chrome://version again. This one reads none of the suite's flags, and
// suite/areas/start.ts and config/camera.ts depend on that.
export const OPERA: Pin = ANDROID_LOCK.opera;

/**
 * The current stable Chrome, over the image's own on every API level the matrix pins it on. Google
 * Play names no Trichrome library among its dependencies (mirror.ts update checks, and fails on
 * one); provisioning reads the manifest to be sure (`needs` otherwise).
 */
export const CHROME_STABLE: Pin = fromPlay('chrome', ANDROID_LOCK.chrome);

/**
 * Android 9 runs no Chrome after 138: its last release, kept for API 28 (a standalone x86 + x86_64
 * build, minimum API 26, maximum 28). From APKMirror: Google Play offers an Android 9 x86_64
 * profile Chrome 101, and no delivery of 138.
 */
export const CHROME_LAST_ON_28: Pin = ANDROID_LOCK.chromeLastOn28;

/**
 * The pinned Android System WebView, by major release (the target's `browserVersion`): its Play
 * releases, one per major, and 158 from APKMirror (a standalone build, published signed with two
 * keys; the image's own decides which one installs over it). Google Play delivers one signature.
 * Every x86 build of WebView 158 needs Android 12L; only the ARM builds go down to Android 10.
 */
export const WEBVIEW: Readonly<Record<string, Pin>> = {
	...ANDROID_LOCK.webview,
	...Object.fromEntries(playReleases('webview').map((r) => [majorOf(r.versionName), playPin(r)]))
};

export const TESTDPC: Pin = ANDROID_LOCK.testdpc;

/** geckodriver for Linux x86_64, for the releases devices/geckodriver.ts picks for Android's Firefox (115 on). */
export const GECKODRIVER = ANDROID_LOCK.geckodriver;

/**
 * chromedriver for Chrome 138 on Android 9 (`CHROME_LAST_ON_28`). The chromedriver of Chrome 138, as
 * Appium would download it, cannot start a session there: chromedriver 137 to 139 check that the
 * browser is installed with `pm path --user cur <package>`, and Android 9 and 10 resolve no "current"
 * user in `pm path` (PackageManagerService looks the user -2 up, finds none, prints nothing), so every
 * session failed "com.android.chrome is not installed on device" (CI run 50828125237). chromedriver 136,
 * 140 and 144, which find it, crash (SIGSEGV) as the sign-in's "Torna all'app" leaves the university's
 * page: the session was gone, "socket hang up" (CI run 52878852159, device runs 53015854468 and
 * 53018801427). 150 and 159 do not (53018801427). The pinned Appium knows 150 by its checksum, 159 not
 * yet. It drives Chrome 138 with `--disable-build-check` (its version check otherwise accepts its own
 * major only). From Chrome for Testing; the hash is ours. `win64` is the same release for Windows,
 * where the suite runs on a person's machine.
 */
export const CHROMEDRIVER_FOR_CHROME_138 = ANDROID_LOCK.chromedriverForChrome138;

/**
 * The chromedriver a target's sessions must use instead of the one Appium picks for the browser's
 * version, if any: `CHROMEDRIVER_FOR_CHROME_138` wherever Chrome 138 is the browser (Chrome, or the
 * Custom Tabs host, on API 28).
 */
export function chromedriverPinFor(target: AndroidTarget): typeof CHROMEDRIVER_FOR_CHROME_138 | undefined {
	const chrome = target.browser === 'chrome' ? target.chrome === 'pinned' : target.browser === 'customtabs' && (target.host ?? 'chrome') === 'chrome';
	return chrome && chromeFor(apiLevel(target.api)) === CHROME_LAST_ON_28 ? CHROMEDRIVER_FOR_CHROME_138 : undefined;
}

/** Whether a geckodriver release is pinned for Android. */
export function pinnedGeckodriver(version: string): version is keyof typeof GECKODRIVER {
	return Object.hasOwn(GECKODRIVER, version);
}

function pick(table: Readonly<Record<string, Pin>>, name: string, major: string | undefined): Pin {
	if (!major) throw Error(`${name} is pinned by its major version, and the target names none`);
	const pin = table[major];
	if (!pin) throw Error(`No pinned ${name} ${major}: pinned are ${Object.keys(table).join(', ')}`);
	return pin;
}

export const firefoxFor = (major: string | undefined) => pick(FIREFOX, 'Firefox', major);
export const webviewFor = (major: string | undefined) => pick(WEBVIEW, 'WebView', major);

/** The pinned current Chrome for an API level: the stable one, or the last one Android 9 runs. */
export function chromeFor(api: number): Pin {
	return api <= 28 ? CHROME_LAST_ON_28 : CHROME_STABLE;
}

/** `37.0` and `36.1` name minor levels of 37 and 36. */
export const apiLevel = (api: string) => Number.parseInt(api, 10);

/**
 * What a target installs, in order (a Trichrome library before its Chrome). The image's own Chrome
 * installs nothing; Custom Tabs install their host browser, at its current release.
 */
export function pinsFor(target: AndroidTarget): Pin[] {
	const api = apiLevel(target.api);
	const chosen: Pin[] = [];
	if (target.browser === 'customtabs') {
		const host = target.host ?? 'chrome';
		chosen.push(host === 'firefox' ? FIREFOX[FIREFOX_CURRENT] : chromeFor(api));
	} else if (target.browser === 'chrome') {
		if (target.chrome === 'pinned') chosen.push(chromeFor(api));
	} else if (target.browser === 'firefox') chosen.push(firefoxFor(target.browserVersion));
	else if (target.browser === 'webview') chosen.push(webviewFor(target.browserVersion));
	else if (target.browser === 'opera') chosen.push(OPERA);
	const ordered = chosen.flatMap((pin) => (pin.needs ? [pin.needs, pin] : [pin]));
	for (const pin of ordered)
		if (api < pin.minApi) throw Error(`${pin.what} needs API ${pin.minApi}; ${target.id} runs API ${target.api}`);
	return ordered;
}

/** Every pin, for the job that checks each address still serves its hash. */
export function allPins(): Pin[] {
	const pins = [
		...Object.values(FIREFOX),
		OPERA,
		CHROME_STABLE,
		CHROME_LAST_ON_28,
		...Object.values(WEBVIEW),
		TESTDPC
	];
	return pins.flatMap((pin) => [pin.needs, pin, pin.alternative].filter((p): p is Pin => !!p));
}
