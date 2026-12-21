// Every file the Android jobs download, pinned by SHA-256. The weekly pin job opens a pull request
// with new versions and hashes; another job checks that every address still serves its hash.
//
// Sources:
// - Firefox: Mozilla's archive, which publishes no checksums for Fenix: each hash is ours.
// - Chrome, the WebView, Edge and the current Samsung Internet: Google Play, asked as a device
//   profile (src/pins/play) by `node src/cli/mirror.ts update` from a person's machine, which pins
//   each release's base APK and splits by hash and stores them on the R2 mirror; the jobs download
//   them from there (Google Play's token dispenser refuses GitHub's runners). Until a Play release is
//   pinned, the APKMirror pin it replaces is used.
// - Chrome's last release for Android 9 and the oldest Samsung Internet: APKMirror, which signs a
//   fresh link at each visit and shows the file's SHA-256 on its page (download.ts follows the
//   links). Google Play serves neither: only an app's latest release, and to an Android 9 x86_64
//   profile Chrome 101.
// - Opera: Opera's own server, which publishes a .sha256sum next to each APK.
// - TestDPC: Google's sample device owner, from its GitHub release.
// - geckodriver: Mozilla's GitHub releases.
import { FIREFOX_CURRENT, SAMSUNG_CURRENT } from '../../config/pins.ts';
import type { AndroidTarget } from './browsers.ts';

/** A Google Play device profile (src/pins/play/profiles): the ABI Google Play delivers for. */
export type PlayProfile = 'x86_64' | 'arm64-v8a';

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
	/** The instruction set its native code needs: ARM-only apps need an image with ARM translation. */
	abi: 'x86_64' | 'x86' | 'arm64-v8a';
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

const firefox = (version: string, sha256: string, minApi = 21): Pin => ({
	what: `Firefox ${version}`,
	package: 'org.mozilla.firefox',
	version,
	sha256,
	source: {
		kind: 'direct',
		url: `https://archive.mozilla.org/pub/fenix/releases/${version}/android/fenix-${version}-android-x86_64/fenix-${version}.multi.android-x86_64.apk`
	},
	file: `fenix-${version}-x86_64.apk`,
	abi: 'x86_64',
	minApi,
	format: 'apk'
});

/**
 * Firefox by major release (the target's `browserVersion`): the matrix spreads them over API levels,
 * from 115 (the oldest the app is built for) to the current one.
 */
export const FIREFOX: Readonly<Record<string, Pin>> = {
	'115': firefox('115.2.1', 'f9e79b09c85608bd7165acab147174e16f3b3649ca32f13f0f5aa08ca5c2e487'),
	'122': firefox('122.1.0', '32020dfb38323f770c29fef4a78433e0bee2f3aced6df682e15f4ed865e9610b'),
	'128': firefox('128.0.3', '461e5f9ef4339d0ba488722cb4f960ae54dab3f4ac71ed3d3596317c78c9c005'),
	'136': firefox('136.0.2', '6bd7bdc67b436fc9ef591c84da6f3ec6f4f3c45be5c921762ee8c511be651d08'),
	'144': firefox('144.0.2', 'bfdadc385fa9738ad43e945177b298ba041093e65d0fb8bf3c9ad67003c842de'),
	'152': firefox('152.0.6', 'c36035c9b88bdbf1a95a573b775da38978642b5c106fa532b8f584a9b5071804'),
	'162': firefox('162.0.1', '2a7e00a2707a011310eb1ceca8b8557b72d423ddeace27fc0f98b3086081d33a')
};

/** Firefox 115 and 122, the releases the geckodriver prototype must pass on before Firefox leaves the probe. */
export const FIREFOX_PROTOTYPE = ['115', '122'] as const;

const APKMIRROR = 'https://www.apkmirror.com/apk/';

// ---------------------------------------------------------------------------------------------
// Google Play

/** An app pinned from Google Play: what it is asked as, and how it is installed. */
export interface PlayApp {
	/** For logs and errors: `Edge`. */
	what: string;
	package: string;
	profile: PlayProfile;
	/**
	 * `stable`: an account enrolled in the app's beta is set aside, its build never pinned; `any`:
	 * the app has no testing program on Google Play, so its details cannot say (Edge's Beta, Dev and
	 * Canary are apps of their own).
	 */
	track: 'stable' | 'any';
	/** The file names' prefix: `edge-159.0.4402.56-base.apk`. */
	slug: string;
	abi: Pin['abi'];
	/** The lowest API level the matrix installs it on; a release whose manifest asks more raises it. */
	minApi: number;
	/**
	 * The build asked instead of the one Google Play answers the profile with: its versionCode with
	 * the last two digits (Chromium's build variant: package and ABI) replaced by these. Google Play
	 * delivers any variant of a release by its versionCode, whichever one it would pick itself.
	 */
	variant?: number;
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
	},
	// Edge and Samsung publish ARM builds only: they run on images with ARM translation.
	edge: {
		what: 'Edge',
		package: 'com.microsoft.emmx',
		profile: 'arm64-v8a',
		track: 'any',
		slug: 'edge',
		abi: 'arm64-v8a',
		minApi: 29,
		// Google Play answers the profile (on any API level it names) with Edge's Monochrome bundle,
		// variant 23, which needs API 32; the matrix runs Edge on API 30. Variant 05 is the standalone
		// arm64 APK, for API 29 on (159.0.4402.56: 440205605, one file, minSdkVersion 29).
		variant: 5
	},
	samsung: {
		what: 'Samsung Internet',
		package: 'com.sec.android.app.sbrowser',
		profile: 'arm64-v8a',
		track: 'stable',
		slug: 'samsung',
		abi: 'arm64-v8a',
		minApi: 30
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

/** The file name of one file of a Play release: `edge-159.0.4402.56-config.en.apk`. */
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

const samsung = (version: string, sha256: string, minApi: number, page: string): Pin => ({
	what: `Samsung Internet ${version}`,
	package: 'com.sec.android.app.sbrowser',
	version,
	sha256,
	source: { kind: 'apkmirror', page: APKMIRROR + 'samsung-electronics-co-ltd/samsung-internet-for-android/' + page },
	file: `samsung-${version}.apk`,
	// Samsung publishes ARM builds only: they run on images with ARM translation.
	abi: 'arm64-v8a',
	minApi,
	format: 'apk'
});

/** The current Samsung Internet: its Play release (SAMSUNG_CURRENT, config/pins.ts, names its major). */
const SAMSUNG_LATEST = fromPlay(
	'samsung',
	samsung(
		'31.1.0.83',
		'fdc35e6f73ca4379d9a634f5bd67c9e8f0f6b44f505cd0f43d71628ee51090e1',
		30,
		'samsung-browser-31-1-0-83-release/samsung-browser-31-1-0-83-android-apk-download/'
	)
);

/**
 * The current Samsung Internet, and the oldest built on Chromium 91 or later (16.0 is Chromium 92,
 * 15.0 Chromium 90); 16.0.2.19 is its first stable release on APKMirror.
 */
export const SAMSUNG: Readonly<Record<string, Pin>> = {
	[majorOf(SAMSUNG_LATEST.version)]: SAMSUNG_LATEST,
	'16': samsung(
		'16.0.2.19',
		'790d327bff358ad18662aafb969e427956a2ac52ef6229b45585774357819ff5',
		24,
		'samsung-internet-for-android-16-0-2-19-release/samsung-internet-browser-16-0-2-19-android-apk-download/'
	)
};

/** Edge publishes ARM builds only: it runs on images with ARM translation. */
export const EDGE: Pin = fromPlay('edge', {
	what: 'Edge 159.0.4402.56',
	package: 'com.microsoft.emmx',
	version: '159.0.4402.56',
	sha256: 'd6d3cd4ce9df060df1485b7a9540f09b48b52f9b8bfa56427f6815c3e93bd486',
	source: {
		kind: 'apkmirror',
		page:
			APKMIRROR +
			'microsoft-corporation/microsoft-edge/microsoft-edge-159-0-4402-56-release/microsoft-edge-159-0-4402-56-android-apk-download/'
	},
	file: 'edge-159.0.4402.56-arm64.apk',
	abi: 'arm64-v8a',
	minApi: 29,
	format: 'apk'
});

export const OPERA: Pin = {
	what: 'Opera 105.1.5290.92006',
	package: 'com.opera.browser',
	version: '105.1.5290.92006',
	sha256: 'c1759f07e00eabb1400f76f07770bd9a36e817dc20a888331021e80b39dd7fb2',
	source: {
		kind: 'direct',
		url: 'https://get.geo.opera.com/pub/opera/android/10500/Opera_105_1_5290_92006_Generic_Opera_x86_LZMA.apk'
	},
	file: 'opera-105.1.5290.92006-x86.apk',
	abi: 'x86',
	minApi: 28,
	format: 'apk'
};

/**
 * The current stable Chrome, over the image's own on every API level the matrix pins it on. Google
 * Play names no Trichrome library among its dependencies (mirror.ts update checks, and fails on
 * one); provisioning reads the manifest to be sure (`needs` otherwise).
 */
export const CHROME_STABLE: Pin = fromPlay('chrome', {
	what: 'Chrome 159.0.8154.112',
	package: 'com.android.chrome',
	version: '159.0.8154.112',
	sha256: '2a8d9b750ce331fb2aac1100e73cf26b064fdcf896bcb97dc0548188bfebf8b6',
	source: {
		kind: 'apkmirror',
		page: APKMIRROR + 'google-inc/chrome/google-chrome-159-0-8154-112-release/google-chrome-159-0-8154-112-10-android-apk-download/'
	},
	file: 'chrome-159.0.8154.112-x86_64.apk',
	abi: 'x86_64',
	minApi: 29,
	format: 'apk'
});

/**
 * Android 9 runs no Chrome after 138: its last release, kept for API 28 (a standalone x86 + x86_64
 * build, minimum API 26, maximum 28). From APKMirror: Google Play offers an Android 9 x86_64
 * profile Chrome 101, and no delivery of 138.
 */
export const CHROME_LAST_ON_28: Pin = {
	what: 'Chrome 138.0.7204.180',
	package: 'com.android.chrome',
	version: '138.0.7204.180',
	sha256: 'd2d064b0ab78fd620e2e65328f3163f6deaff3a547bc62a1c52e98e2518704a8',
	source: {
		kind: 'apkmirror',
		page: APKMIRROR + 'google-inc/chrome/google-chrome-138-0-7204-180-release/google-chrome-138-0-7204-180-5-android-apk-download/'
	},
	file: 'chrome-138.0.7204.180-x86_64.apk',
	abi: 'x86_64',
	minApi: 26,
	format: 'apk'
};

const webview = (version: string, sha256: string, page: string, key: string): Pin => ({
	what: `Android System WebView ${version} (${key} key)`,
	package: 'com.google.android.webview',
	version,
	sha256,
	source: { kind: 'apkmirror', page: APKMIRROR + 'google-inc/android-system-webview/' + page },
	file: `webview-${version}-${key}.apk`,
	abi: 'x86_64',
	// Every x86 build of WebView 158 needs Android 12L; only the ARM builds go down to Android 10.
	minApi: 32,
	format: 'apk'
});

/**
 * The pinned Android System WebView, by major release (the target's `browserVersion`): its Play
 * releases, one per major, and 158 from APKMirror (a standalone build, published signed with two
 * keys; the image's own decides which one installs over it). Google Play delivers one signature.
 */
export const WEBVIEW: Readonly<Record<string, Pin>> = {
	'158': {
		...webview(
			'158.0.8127.92',
			'cfc04596d04d5ab0deff3ee97e2d82d6e10ac34bf1f8716b41ceda48d1cc5271',
			'android-system-webview-158-0-8127-92-release/android-system-webview-158-0-8127-92-5-android-apk-download/',
			'0d46'
		),
		alternative: webview(
			'158.0.8127.92',
			'97eb2e94080b368cab29345946b87c357daa7e4ff184eb71d7d571cf8a8788f1',
			'android-system-webview-158-0-8127-92-release/android-system-webview-158-0-8127-92-6-android-apk-download/',
			'1f38'
		)
	},
	...Object.fromEntries(playReleases('webview').map((r) => [majorOf(r.versionName), playPin(r)]))
};

export const TESTDPC: Pin = {
	what: 'TestDPC 9.0.12',
	package: 'com.afwsamples.testdpc',
	version: '9.0.12',
	sha256: 'aad38c1f608b1c7289405c4e866977f5d231502643ce2e2401a7c305808f9c00',
	source: {
		kind: 'direct',
		url: 'https://github.com/googlesamples/android-testdpc/releases/download/v9.0.12/TestDPC_9.0.12.apk'
	},
	file: 'testdpc-9.0.12.apk',
	abi: 'x86_64',
	minApi: 21,
	format: 'apk'
};

/** geckodriver for Linux x86_64, for the releases devices/geckodriver.ts picks for Android's Firefox (115 on). */
export const GECKODRIVER: Readonly<Record<'0.35.0' | '0.37.1', { url: string; sha256: string; file: string }>> = {
	'0.35.0': {
		url: 'https://github.com/mozilla/geckodriver/releases/download/v0.35.0/geckodriver-v0.35.0-linux64.tar.gz',
		sha256: 'ac26e9ba8f3b8ce0fbf7339b9c9020192f6dcfcbf04a2bcd2af80dfe6bb24260',
		file: 'geckodriver-v0.35.0-linux64.tar.gz'
	},
	'0.37.1': {
		url: 'https://github.com/mozilla/geckodriver/releases/download/v0.37.1/geckodriver-v0.37.1-linux64.tar.gz',
		sha256: 'e815130ea95983e162ae91843b48d3a3ce991735635fce83a647afde21e09f7e',
		file: 'geckodriver-v0.37.1-linux64.tar.gz'
	}
};

/**
 * chromedriver for Chrome 138 on Android 9 (`CHROME_LAST_ON_28`). The chromedriver of Chrome 138, as
 * Appium would download it, cannot start a session there: chromedriver 137 to 139 check that the
 * browser is installed with `pm path --user cur <package>`, and Android 9 and 10 resolve no "current"
 * user in `pm path` (PackageManagerService looks the user -2 up, finds none, prints nothing), so every
 * session failed "com.android.chrome is not installed on device" (CI run 50828125237). chromedriver 140
 * asks Android 10 and older without `--user`. 136, the last release before the change, drives Chrome
 * 138 with `--disable-build-check` (its version check otherwise accepts its own major and the next):
 * a driver older than the browser, the direction chromedriver itself tolerates, rather than one newer
 * that may send DevTools commands Chrome 138 lacks. From Chrome for Testing; the hash is ours.
 */
export const CHROMEDRIVER_FOR_CHROME_138 = {
	version: '136.0.7103.113',
	url: 'https://storage.googleapis.com/chrome-for-testing-public/136.0.7103.113/linux64/chromedriver-linux64.zip',
	sha256: '121e7af496671aec492ac910d192446c3038d565f8be93e1eaaef7b113f4ce8c',
	file: 'chromedriver-136.0.7103.113-linux64.zip',
	disableBuildCheck: true
} as const;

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
export const samsungFor = (major: string | undefined) => pick(SAMSUNG, 'Samsung Internet', major);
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
		chosen.push(
			host === 'chrome' ? chromeFor(api) : host === 'firefox' ? FIREFOX[FIREFOX_CURRENT] : host === 'samsung' ? samsungFor(SAMSUNG_CURRENT) : EDGE
		);
	} else if (target.browser === 'chrome') {
		if (target.chrome === 'pinned') chosen.push(chromeFor(api));
	} else if (target.browser === 'firefox') chosen.push(firefoxFor(target.browserVersion));
	else if (target.browser === 'samsung') chosen.push(samsungFor(target.browserVersion));
	else if (target.browser === 'webview') chosen.push(webviewFor(target.browserVersion));
	else if (target.browser === 'edge') chosen.push(EDGE);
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
		...Object.values(SAMSUNG),
		EDGE,
		OPERA,
		CHROME_STABLE,
		CHROME_LAST_ON_28,
		...Object.values(WEBVIEW),
		TESTDPC
	];
	return pins.flatMap((pin) => [pin.needs, pin, pin.alternative].filter((p): p is Pin => !!p));
}
