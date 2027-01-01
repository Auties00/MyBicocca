// Every file the Android jobs download, pinned by SHA-256: which pin each target takes. Their
// addresses and hashes are data, in config/android.lock.json (checked by config/pins.ts). The weekly
// pin job names newer versions, which a person pins, and checks that every address still serves its hash.
//
// Sources:
// - Firefox: Mozilla's archive, which publishes no checksums for Fenix: each hash is ours.
// - Chrome and the WebView: APKMirror, which signs a fresh link at each visit and shows the file's
//   SHA-256 on its page (download.ts follows the links). It answers GitHub's runners with a challenge, so
//   the jobs take these from the R2 mirror, where a person stores them (src/cli/mirror.ts). Google Play's
//   token dispenser refuses the runners too.
// - Chrome's last release for Android 9: APKMirror too. Google Play does not serve it: to an Android 9
//   x86_64 profile it answers Chrome 101.
// - Opera: Opera's own server, which publishes a .sha256sum next to each APK.
// - TestDPC: Google's sample device owner, from its GitHub release.
// - geckodriver: Mozilla's GitHub releases.
import { ANDROID_LOCK, FIREFOX_CURRENT, type AndroidPin } from '../../config/pins.ts';
import type { AndroidTarget } from './browsers.ts';

/**
 * Firefox by major release (the target's `browserVersion`): the matrix spreads them over API levels,
 * from 115 (the oldest the app is built for) to the current one.
 */
export const FIREFOX: Readonly<Record<string, AndroidPin>> = ANDROID_LOCK.firefox;

/** Firefox 115 and 122, the releases the geckodriver prototype must pass on before Firefox leaves the probe. */
export const FIREFOX_PROTOTYPE = ['115', '122'] as const;

// Raised: look at chrome://version again. This one reads none of the suite's flags, and
// suite/areas/start.ts and config/camera.ts depend on that.
export const OPERA = ANDROID_LOCK.opera;

/**
 * The current stable Chrome, over the image's own on every API level the matrix pins it on: a
 * standalone build, as provisioning makes sure from its manifest.
 */
export const CHROME_STABLE = ANDROID_LOCK.chrome;

/**
 * Android 9 runs no Chrome after 138: its last release, kept for API 28 (a standalone x86 + x86_64
 * build, minimum API 26, maximum 28). From APKMirror: Google Play offers an Android 9 x86_64
 * profile Chrome 101, and no delivery of 138.
 */
export const CHROME_LAST_ON_28 = ANDROID_LOCK.chromeLastOn28;

/**
 * The pinned Android System WebView, by major release (the target's `browserVersion`): 158 from
 * APKMirror (a standalone build, published signed with two keys; the image's own decides which one
 * installs over it). Every x86 build of WebView 158 needs Android 12L; only the ARM builds go down to
 * Android 10.
 */
export const WEBVIEW: Readonly<Record<string, AndroidPin>> = ANDROID_LOCK.webview;

export const TESTDPC = ANDROID_LOCK.testdpc;

/** geckodriver for Linux x86_64, for the releases config/geckodriver.ts picks for Android's Firefox (115 on). */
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

function pick(table: Readonly<Record<string, AndroidPin>>, name: string, major: string | undefined): AndroidPin {
	if (!major) throw Error(`${name} is pinned by its major version, and the target names none`);
	const pin = table[major];
	if (!pin) throw Error(`No pinned ${name} ${major}: pinned are ${Object.keys(table).join(', ')}`);
	return pin;
}

export const firefoxFor = (major: string | undefined) => pick(FIREFOX, 'Firefox', major);
export const webviewFor = (major: string | undefined) => pick(WEBVIEW, 'WebView', major);

/** The pinned current Chrome for an API level: the stable one, or the last one Android 9 runs. */
export function chromeFor(api: number): AndroidPin {
	return api <= 28 ? CHROME_LAST_ON_28 : CHROME_STABLE;
}

/** `37.0` and `36.1` name minor levels of 37 and 36. */
export const apiLevel = (api: string) => Number.parseInt(api, 10);

/**
 * What a target installs. The image's own Chrome installs nothing; Custom Tabs install their host browser, at its current release.
 */
export function pinsFor(target: AndroidTarget): AndroidPin[] {
	const api = apiLevel(target.api);
	const chosen: AndroidPin[] = [];
	if (target.browser === 'customtabs') {
		const host = target.host ?? 'chrome';
		chosen.push(host === 'firefox' ? FIREFOX[FIREFOX_CURRENT] : chromeFor(api));
	} else if (target.browser === 'chrome') {
		if (target.chrome === 'pinned') chosen.push(chromeFor(api));
	} else if (target.browser === 'firefox') chosen.push(firefoxFor(target.browserVersion));
	else if (target.browser === 'webview') chosen.push(webviewFor(target.browserVersion));
	else if (target.browser === 'opera') chosen.push(OPERA);
	for (const pin of chosen)
		if (api < pin.minApi) throw Error(`${pin.what} needs API ${pin.minApi}; ${target.id} runs API ${target.api}`);
	return chosen;
}

/** Every pin, for the job that checks each address still serves its hash. */
export function allPins(): AndroidPin[] {
	const pins: AndroidPin[] = [...Object.values(FIREFOX), OPERA, CHROME_STABLE, CHROME_LAST_ON_28, ...Object.values(WEBVIEW), TESTDPC];
	return pins.flatMap((pin) => (pin.alternative ? [pin, pin.alternative] : [pin]));
}
