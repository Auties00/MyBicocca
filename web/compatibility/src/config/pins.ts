// Pins that more than one layer reads. Devices and the pins job may both import config, never each
// other, so they are kept here; a person moves them, told by the weekly pins job (cli/pins.ts) what is newer.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/**
 * The current Firefox for Android major. Mozilla ships Android and desktop releases together, so it can
 * be newer than the snapshot month's desktop stable when the snapshot is older.
 */
export const FIREFOX_CURRENT = '162';

// ---------------------------------------------------------------------------------------------
// Every file the Android jobs download (android.lock.json); what each is for: devices/android/pins.ts

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'a SHA-256 in lower case');
const Address = z.url({ protocol: /^https$/ });
const FileName = z.string().regex(/^[\w.-]+$/, 'a plain file name');

/** Where a pinned file comes from. */
const PinSource = z.discriminatedUnion('kind', [
	z.strictObject({ kind: z.literal('direct'), url: Address }),
	/** APKMirror signs a fresh link at each visit: its page is what is pinned, and shows the file's hash. */
	z.strictObject({ kind: z.literal('apkmirror'), page: z.string().regex(/^https:\/\/www\.apkmirror\.com\/apk\/.+-android-apk-download\/$/, "a variant's page on APKMirror") })
]);

const ApkPin = z.strictObject({
	/** For logs and errors: `Firefox 115.2.1`. */
	what: z.string(),
	package: z.string(),
	version: z.string(),
	sha256: Sha256,
	source: PinSource,
	/** The file name it is kept under. */
	file: FileName,
	/** The instruction set its native code needs: the images' own (x86_64, and x86 beside it). */
	abi: z.enum(['x86_64', 'x86']),
	/** The lowest API level it installs on. */
	minApi: z.int()
});
const ApkPinOfTwoKeys = ApkPin.extend({
	/**
	 * The same build signed with another key: an update installs only over an app with the same
	 * signature, and which one an image carries is found by installing (APKMirror lists both).
	 */
	alternative: ApkPin.optional()
});
export type AndroidPin = z.infer<typeof ApkPinOfTwoKeys>;

const DriverPin = z.strictObject({ url: Address, sha256: Sha256, file: FileName });

const AndroidLock = z.strictObject({
	/** By major release. */
	firefox: z.record(z.string(), ApkPin),
	chrome: ApkPin,
	chromeLastOn28: ApkPin,
	/** By major release. */
	webview: z.record(z.string(), ApkPinOfTwoKeys),
	opera: ApkPin,
	testdpc: ApkPin,
	geckodriver: z.strictObject({ '0.35.0': DriverPin, '0.37.1': DriverPin }),
	chromedriverForChrome138: DriverPin.extend({ version: z.string(), disableBuildCheck: z.literal(true), win64: DriverPin })
});
export type AndroidLock = z.infer<typeof AndroidLock>;

/** The lockfile's text checked: an entry of the wrong shape fails here, naming it. */
export function parseAndroidLock(text: string): AndroidLock {
	const parsed = AndroidLock.safeParse(JSON.parse(text));
	if (!parsed.success) throw Error(`android.lock.json: ${z.prettifyError(parsed.error)}`);
	return parsed.data;
}

export const ANDROID_LOCK: AndroidLock = parseAndroidLock(readFileSync(fileURLToPath(new URL('./android.lock.json', import.meta.url)), 'utf8'));

/** Where the mirror keeps a pinned APK: by its hash, so a file there is the pin or nothing. */
export const mirrorKey = (sha256: string) => `android-apks/${sha256.toLowerCase()}.apk`;

/** The mirror's public address of a pinned APK. */
export const mirrorUrl = (mirror: string, sha256: string) => `${mirror.replace(/\/+$/, '')}/${mirrorKey(sha256)}`;
