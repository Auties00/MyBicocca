// Every file the Android jobs download, pinned by SHA-256. The weekly pin job opens a pull request
// with new versions and hashes; another job checks that every address still serves its hash.
//
// Sources:
// - Firefox: Mozilla's archive, which publishes no checksums for Fenix: each hash is ours.
// - Samsung Internet, Edge, Chrome and the WebView: APKMirror, which signs a fresh link at each visit
//   and shows the file's SHA-256 on its page (download.ts follows the links).
// - Opera: Opera's own server, which publishes a .sha256sum next to each APK.
// - TestDPC: Google's sample device owner, from its GitHub release.
// - geckodriver: Mozilla's GitHub releases.
import { FIREFOX_CURRENT, SAMSUNG_CURRENT } from '../../config/pins.ts';
import type { AndroidTarget } from './browsers.ts';

export type Source = { kind: 'direct'; url: string } | { kind: 'apkmirror'; page: string };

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

/**
 * The current Samsung Internet, and the oldest built on Chromium 91 or later (16.0 is Chromium 92,
 * 15.0 Chromium 90); 16.0.2.19 is its first stable release on APKMirror.
 */
export const SAMSUNG: Readonly<Record<string, Pin>> = {
	'31': samsung(
		'31.1.0.83',
		'fdc35e6f73ca4379d9a634f5bd67c9e8f0f6b44f505cd0f43d71628ee51090e1',
		30,
		'samsung-browser-31-1-0-83-release/samsung-browser-31-1-0-83-android-apk-download/'
	),
	'16': samsung(
		'16.0.2.19',
		'790d327bff358ad18662aafb969e427956a2ac52ef6229b45585774357819ff5',
		24,
		'samsung-internet-for-android-16-0-2-19-release/samsung-internet-browser-16-0-2-19-android-apk-download/'
	)
};

/** Edge publishes ARM builds only: it runs on images with ARM translation. */
export const EDGE: Pin = {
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
};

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
 * The current stable Chrome, over the image's own on every API level the matrix pins it on. Its
 * page names no Trichrome library; provisioning reads the manifest to be sure (`needs` otherwise).
 */
export const CHROME_STABLE: Pin = {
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
};

/**
 * Android 9 runs no Chrome after 138: its last release, kept for API 28 (a standalone x86 + x86_64
 * build, minimum API 26, maximum 28).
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
 * The pinned Android System WebView, by major release (the target's `browserVersion`). A standalone
 * build, published signed with two keys; the image's own decides which one installs over it.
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
	}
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

/** The pinned current Chrome for an API level: the stable one, or the last one a level supports. */
export function chromeFor(api: number): Pin {
	return api < CHROME_STABLE.minApi ? CHROME_LAST_ON_28 : CHROME_STABLE;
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
			host === 'chrome' ? chromeFor(api) : host === 'firefox' ? FIREFOX[FIREFOX_CURRENT] : host === 'samsung' ? SAMSUNG[SAMSUNG_CURRENT] : EDGE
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
