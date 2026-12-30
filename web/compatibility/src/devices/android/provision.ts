// Readies a booted emulator for a target, once per job, before any screen configuration runs:
// system settings that keep Android's own windows away, the pinned browser (or the test app and its
// WebView or Custom Tabs host), the browser made the default, its flags read as the debug app, the
// device owner's policies, and the Play Store kept from updating anything mid-run.
//
// Popups are prevented here, not answered later. What is set, and what it prevents:
// - screen never off, keyguard dismissed, error and "not responding" dialogs hidden;
// - no rotate button in the navigation bar, no autofill service, no spell checker over the keyboard;
// - window and transition animations off; the animator scale stays, browsers read 0 as reduced motion;
// - the browser holds the BROWSER role, so it never asks to become the default;
// - notifications granted, so Chrome's notification sheet never asks (API 33+);
// - Chromium flags and Firefox prefs read as the debug app (browsers.ts);
// - TestDPC policies for Chrome (policies.ts);
// - the Play Store disabled where Chrome is tested, so it does not replace Chrome mid-run;
// - the system in Italian, as our students have it (SYSTEM_LOCALE).
import { execFile } from 'node:child_process';
import { access, mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { madeUpCamera } from '../../config/camera.ts';
import { firefoxOnGpu, softwarePaint } from './drawing.ts';
import { Emulator } from './adb.ts';
import { testApp } from './apps/build.ts';
import {
	toStop,
	WEBVIEW_PACKAGE,
	appOf,
	chromiumFlags,
	commandLine,
	driving,
	firefoxPrefs,
	geckoConfig,
	geckoConfigPath,
	type AndroidTarget,
	type BrowserApp
} from './browsers.ts';
import { fetchPin } from './download.ts';
import { messageOf } from '../../errors.ts';
import { APPIUM_HOME } from '../../setup/appium.ts';
import { HOME_TIME_ZONE } from '../device.ts';
import { pinsFor, type Pin } from './pins.ts';
import { applyPolicies } from './policies.ts';

/** The settings that keep Android's own windows away, applied again after every reboot. */
const DEVICE_SETTINGS: ReadonlyArray<[namespace: 'system' | 'secure' | 'global', key: string, value: string]> = [
	['system', 'screen_off_timeout', '2147483647'],
	['secure', 'show_ime_with_hard_keyboard', '1'],
	['global', 'hide_error_dialogs', '1'],
	['secure', 'anr_show_background', '0'],
	['secure', 'show_rotation_suggestions', '0'],
	['secure', 'autofill_service', 'null'],
	['secure', 'spell_checker_enabled', '0'],
	['global', 'window_animation_scale', '0'],
	['global', 'transition_animation_scale', '0'],
	['system', 'accelerometer_rotation', '0'],
	['global', 'auto_time_zone', '0'],
	// Android's one-time hint over the first full-screen video ("Visualizzazione a schermo intero"), confirmed
	// ahead on every target alike: on Android 9 it stood over a video as the phone turned, System UI crashed in
	// the rotation (ForcedSeamlessRotator), and Firefox was out of full screen after the turn; whether the hint,
	// the crash or neither did it is not known (android-28-phone-firefox-1, first wave). No run shows the hint
	// since, as a person's first full-screen video does. The turn scenarios say so in the report (turning.ts
	// `answerFullScreenHint`).
	['secure', 'immersive_mode_confirmations', 'confirmed'],
	// Android's notifications wait in the status bar, and none drops down over the browser's bar for some seconds:
	// Android 9's Chrome asks for newer Google Play services on every start ("Aggiorna Google Play Services"), at
	// twice the text over the whole of its bar. The tap meant for its menu landed on that, the browser did not
	// start, and 286 scenarios were not run (android-28-phone-chrome-3, CI run 52878852159).
	['global', 'heads_up_notifications_enabled', '0']
];

/** Tablets and foldables can show apps in free windows; set before any window opens. */
const WINDOWING_SETTINGS: ReadonlyArray<['global', string, string]> = [
	['global', 'enable_freeform_support', '1'],
	['global', 'force_resizable_activities', '1']
];

/**
 * The API whose images restart their whole system about every 20 s with gesture navigation: API 37.0
 * (CE2A.260420.051.A2 and .A3). surfaceflinger's region sampling reads a colour buffer back, and the
 * goldfish mapper aborts on it ("Assertion failed: !rcEnc->featureInfo()->hasReadColorBufferDma"), the
 * emulator (37.3.10) offering no DMA read-back. Probe runs 51774457432 and 51776921132: 8 to 11
 * restarts in 180 s with gestures, idle or not, none with three buttons; -feature GLDirectMem and
 * -gpu guest cured nothing. There three buttons are set first, before anything else, and kept
 * (screen.ts `screenOn`): gestures are not tested on that API. It is these image builds, not the API:
 * gestural 37.0 targets ran normally on 23 December (CI run 51320866412, 600 to 730 scenarios each).
 * Try gestures again when the image changes; the start's notes name it ("The image: …").
 */
export const THREE_BUTTONS_ONLY_API = 37;
export const THREE_BUTTONS_OVERLAY = 'com.android.internal.systemui.navbar.threebutton';

export async function applyDeviceSettings(emulator: Emulator, target: AndroidTarget) {
	await emulator.retry('Applying device settings', async () => {
		if ((await emulator.api()) === THREE_BUTTONS_ONLY_API && !(await emulator.sh(['cmd', 'overlay', 'list'])).includes(`[x] ${THREE_BUTTONS_OVERLAY}`))
			await emulator.sh(['cmd', 'overlay', 'enable-exclusive', '--category', THREE_BUTTONS_OVERLAY]);
		await emulator.sh(['wm', 'dismiss-keyguard']);
		await emulator.sh(['svc', 'power', 'stayon', 'true']);
		for (const [namespace, key, value] of DEVICE_SETTINGS) await emulator.setting(namespace, key, value);
		if (target.family !== 'phone')
			for (const [namespace, key, value] of WINDOWING_SETTINGS) await emulator.setting(namespace, key, value);
	});
	await setTimeZone(emulator, HOME_TIME_ZONE);
	await setLocale(emulator, SYSTEM_LOCALE);
}

/**
 * The system's language: Italian, as our students' phones are, the browsers' own words and the
 * on-screen keyboard with it (Gboard in English turned "di" into "did" as the suite typed Italian).
 */
export const SYSTEM_LOCALE = { language: 'it', country: 'IT' } as const;

/** Appium Settings, which UiAutomator2 installs: its APK in or beside the driver. */
async function settingsApk(): Promise<string> {
	const tried = [
		join(APPIUM_HOME, 'node_modules', 'appium-uiautomator2-driver', 'node_modules', 'io.appium.settings', 'apks', 'settings_apk-debug.apk'),
		join(APPIUM_HOME, 'node_modules', 'io.appium.settings', 'apks', 'settings_apk-debug.apk')
	];
	for (const file of tried) if (await access(file).then(() => true, () => false)) return file;
	throw Error(`No Appium Settings APK to set the system's language with: looked at ${tried.join(', ')}`);
}

/**
 * The hidden API policy the UiAutomator2 driver sets at each session's start (appium-adb's
 * setHiddenApiPolicy('1'), its three keys): Appium Settings' locale receiver reaches the system's
 * configuration through hidden methods (ActivityManagerNative.getDefault, IActivityManager's
 * updateConfiguration), and Android refuses the last of them, max-target-o, to an app of its target
 * level (35) without it. Provisioning runs before any session, so it opens them itself. Probe run
 * 51772254854, API 31 to 36: without it the broadcast answered result=0, data="java.lang.
 * NoSuchMethodException: android.app.IActivityManager$Stub$Proxy.updateConfiguration […]" and the
 * language stayed unset; with it, it-IT 0.3 to 2.9 s after the broadcast began on API 31 to 36, and on
 * API 32 only after 9.7 s (Play image) and 11.1 s (Google APIs), hence up to 30 s waited for it.
 */
export const HIDDEN_API_POLICY: ReadonlyArray<[key: string, value: string]> = [
	['hidden_api_policy_pre_p_apps', '1'],
	['hidden_api_policy_p_apps', '1'],
	['hidden_api_policy', '1']
];

/**
 * The log lines that tell why the receiver did not set the language: its own (tag LocaleSettingReceiver),
 * its process's (tag appium.settings: the hidden methods Android refused it), and the system's about its
 * process. Other apps' refused hidden methods are many on a fresh emulator (the Play Store's, Messages')
 * and are left out, and so are a stack trace's frames, which carry the receiver's tag on each line: either
 * would push the lines that say what went wrong out of the last twelve.
 */
export function receiverLines(log: string): string[] {
	return log
		.split('\n')
		.filter((line) => /LocaleSetting|appium\.settings/.test(line))
		.filter((line) => !/^\w\/[^:]*:\s+at\s/.test(line))
		.map((line) => line.trim())
		.slice(-12);
}

/**
 * Sets the system's language without root: the shell may not change the configuration itself, but it
 * may grant CHANGE_CONFIGURATION to Appium Settings, whose receiver then does (API 28 locally: the
 * configuration and `persist.sys.locale` read it-IT at once, no restart). The emulator's
 * `-change-locale` changed nothing there. The hidden API policy is opened first (HIDDEN_API_POLICY),
 * and the app stopped, so that the receiver runs in a process that reads it. Only `persist.sys.locale`
 * reading the locale counts; when it does not, the failure carries the broadcast's whole answer and the
 * receiver's own log lines (CI run 51769718450: every target from API 31 up stopped here, saying only
 * "Broadcasting: Intent …").
 */
export async function setLocale(emulator: Pick<Emulator, 'sh' | 'install' | 'api'>, locale: { language: string; country: string }, settle = 30_000, apk = settingsApk) {
	const wanted = `${locale.language}-${locale.country}`;
	const current = async () => (await emulator.sh(['getprop', 'persist.sys.locale'])).trim();
	if ((await current()) === wanted) return;
	const pkg = 'io.appium.settings';
	// With its runtime permissions, as the UiAutomator2 driver installs it (appium-adb installOrUpgrade,
	// grantPermissions). The driver finds it installed at the same version and leaves it as it is, and its
	// ForegroundService, of type location, may start from API 34 on only with a location permission
	// granted: without one, no session started ("Appium Settings app is not running after 30000ms", CI run
	// 51774613083, API 35 and 36). An emulator kept from a run before this, already in Italian, keeps
	// the app as it was then: `adb uninstall io.appium.settings` once.
	if (!(await installed(emulator, pkg))) await emulator.install([await apk()], { grant: true });
	await emulator.sh(['pm', 'grant', pkg, 'android.permission.CHANGE_CONFIGURATION']);
	for (const [key, value] of HIDDEN_API_POLICY) await emulator.sh(['settings', 'put', 'global', key, value]);
	await emulator.sh(['am', 'force-stop', pkg]);
	await emulator.sh(['logcat', '-c']).catch(() => '');
	// Stopped, the app could be passed over by a broadcast that leaves stopped packages out: it is
	// asked for in so many words.
	const broadcast = () =>
		emulator.sh([
			'am', 'broadcast', '--include-stopped-packages', '-a', 'io.appium.settings.locale', '-n', `${pkg}/.receivers.LocaleSettingReceiver`,
			'--es', 'lang', locale.language, '--es', 'country', locale.country
		]);
	let answer = await broadcast();
	// Refused the hidden method all the same, right after the app was installed (API 36, probe run
	// 51897277885, run 4: the second start set it, 46 s later): probably the policy had not reached the
	// system when the receiver's process started. Stopped and asked once more a second later; whether a
	// second is enough has not been measured, and if it is not, the start fails as before.
	if (/NoSuchMethodException/.test(answer)) {
		console.log(`The language's receiver was refused the hidden method on API ${await emulator.api()}: asked once more`);
		await delay(1000);
		await emulator.sh(['am', 'force-stop', pkg]);
		answer = await broadcast();
	}
	for (const end = Date.now() + settle; ; await delay(250)) {
		if ((await current()) === wanted) return;
		if (Date.now() >= end) break;
	}
	const lines = receiverLines(await emulator.sh(['logcat', '-d', '-v', 'brief']).catch((error: unknown) => `logcat unread: ${messageOf(error)}`));
	throw Error(
		`The system's language stayed ${(await current()) || 'unset'}, not ${wanted}, on API ${await emulator.api()}: ` +
			`${answer.trim().replace(/\s*\n\s*/g, ' | ')}; the receiver's log: ${lines.join(' | ') || 'nothing'}`
	);
}

/**
 * The ways to set the system time zone, in the order tried. The shell (uid 2000) holds SET_TIME_ZONE
 * on every level, not SUGGEST_MANUAL_TIME_AND_ZONE: the time zone detector's manual suggestion
 * fails with a SecurityException from API 31, on Google APIs and Play images alike. So:
 * - `cmd alarm set-timezone`: AlarmManagerService's shell command, on API 28 to 37 (AOSP: Android 9's
 *   services/core/…/AlarmManagerService.java to main's apex/jobscheduler/…), which calls its
 *   `setTimeZone`, guarded by SET_TIME_ZONE;
 * - `service call alarm 3`: the same `setTimeZone` through Binder (IAlarmManager's third method on
 *   every level), which set it on API 28 to 30 in CI;
 * - as root, the detector's suggestion: `su` exists on Google APIs images only (userdebug builds),
 *   never on Play images.
 * Whichever answers, only `persist.sys.timezone` reading the zone counts.
 */
export const TIME_ZONE_METHODS: ReadonlyArray<(zone: string) => string[]> = [
	(zone) => ['cmd', 'alarm', 'set-timezone', zone],
	(zone) => ['service', 'call', 'alarm', '3', 's16', zone],
	(zone) => ['su', '0', 'cmd', 'time_zone_detector', 'suggest_manual_time_zone', '--zone_id', zone]
];

/**
 * Sets the system time zone (TIME_ZONE_METHODS), or fails saying what each way answered. `settle`:
 * how long the property may take to read the zone after a way answers.
 */
export async function setTimeZone(emulator: Pick<Emulator, 'sh' | 'api'>, zone: string, settle = 3000) {
	if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(zone)) throw Error(`Not a time zone: ${zone}`);
	const current = async () => (await emulator.sh(['getprop', 'persist.sys.timezone'])).trim();
	if ((await current()) === zone) return;
	const answers: string[] = [];
	for (const method of TIME_ZONE_METHODS) {
		const command = method(zone);
		const answer = await emulator.sh(command, 30_000).then(
			(out) => out.trim() || 'no output',
			(error: unknown) => `failed: ${messageOf(error).replace(/\s+/g, ' ').slice(0, 300)}`
		);
		answers.push(`\`${command.join(' ')}\`: ${answer}`);
		for (const end = Date.now() + settle; ; await delay(250)) {
			if ((await current()) === zone) return;
			if (Date.now() >= end) break;
		}
	}
	throw Error(`The time zone stayed ${(await current()) || 'unset'}, not ${zone}, on API ${await emulator.api()}. Tried:\n${answers.join('\n')}`);
}

/** The SDK's newest aapt2, which reads an APK's manifest (also mirror.ts update's, on a person's machine). */
export async function aapt2(): Promise<string> {
	const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
	if (!sdk) throw Error('Set ANDROID_HOME: reading an APK manifest needs build-tools/aapt2');
	const tools = join(sdk, 'build-tools');
	const versions = (await readdir(tools).catch(() => [] as string[])).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
	if (!versions.length) throw Error(`No build-tools in ${sdk}: reading an APK manifest needs aapt2`);
	return join(tools, versions.at(-1)!, process.platform === 'win32' ? 'aapt2.exe' : 'aapt2');
}

/** What `aapt2 dump badging` says of an APK: its package, version and lowest API level. */
export function badging(text: string): { package: string; versionCode: number; versionName: string; minSdk: number } {
	const line = text.match(/^package: (.*)$/m)?.[1] ?? '';
	const value = (name: string) => line.match(new RegExp(`\\b${name}='([^']*)'`))?.[1];
	const minSdk = text.match(/^(?:minSdkVersion|sdkVersion):'(\d+)'/m)?.[1];
	const [pkg, code, name] = [value('name'), value('versionCode'), value('versionName')];
	if (!pkg || !code || !minSdk) throw Error(`aapt2 dump badging names no package, versionCode or minimum SDK:\n${text.slice(0, 500)}`);
	return { package: pkg, versionCode: Number(code), versionName: name ?? '', minSdk: Number(minSdk) };
}

/** Runs aapt2 on an APK: `dump badging`, or the manifest's `dump xmltree`. */
export async function dumpApk(file: string, what: 'badging' | 'xmltree'): Promise<string> {
	const args = what === 'badging' ? ['dump', 'badging', file] : ['dump', 'xmltree', '--file', 'AndroidManifest.xml', file];
	const { stdout } = await promisify(execFile)(await aapt2(), args, {
		timeout: 120_000,
		killSignal: 'SIGKILL',
		maxBuffer: 64 * 1024 * 1024
	});
	return stdout;
}

/** The static libraries an APK's manifest needs (`uses-static-library`), from `aapt2 dump xmltree`. */
export function staticLibraries(xmltree: string): string[] {
	const libraries: string[] = [];
	const blocks = xmltree.split(/\n(?=\s*E: )/);
	for (const block of blocks)
		if (/^\s*E: uses-static-library\b/.test(block)) {
			const name = block.match(/:name\([^)]*\)="([^"]+)"/)?.[1];
			if (name) libraries.push(name);
		}
	return libraries;
}

/**
 * Chrome and the WebView come either standalone or linked against a Trichrome library of the same
 * version. Which one a download is, its manifest says: a Trichrome build without its library pinned
 * stops the run here, before an install that would fail with a less clear error.
 */
async function checkPackaging(pin: Pin, file: string) {
	if (pin.package !== 'com.android.chrome' && pin.package !== 'com.google.android.webview') return;
	const libraries = staticLibraries(await dumpApk(file, 'xmltree'));
	const trichrome = libraries.find((l) => l.startsWith('com.google.android.trichromelibrary'));
	if (trichrome && pin.needs?.package !== trichrome)
		throw Error(`${pin.what} is a Trichrome build: it needs ${trichrome} pinned as its \`needs\` (src/devices/android/pins.ts)`);
	if (!trichrome && pin.needs) throw Error(`${pin.what} is standalone, but pins.ts installs ${pin.needs.what} before it`);
}

/**
 * Installs a pin, after its Trichrome library; one built for another ABI than x86_64 (Opera's x86)
 * only where the image runs it.
 * A Google Play pin's base APK and splits are installed together (`adb install-multiple`).
 */
async function installPin(emulator: Emulator, pin: Pin, cache: string) {
	if (pin.abi !== 'x86_64') {
		const abis = (await emulator.sh(['getprop', 'ro.product.cpu.abilist'])).trim().split(',');
		if (!abis.includes(pin.abi))
			throw Error(`${pin.what} is built for ${pin.abi}, which this image does not run (it runs ${abis.join(', ')})`);
	}
	const candidates = [pin, ...(pin.alternative ? [pin.alternative] : [])];
	for (const [i, candidate] of candidates.entries()) {
		const [file, ...rest] = await fetchPin(candidate, cache);
		// The base APK's manifest: a Play pin's splits carry none of their own libraries.
		await checkPackaging(candidate, file);
		try {
			await emulator.install(candidate.format === 'apkm' ? await splits(file) : [file, ...rest]);
			return;
		} catch (error) {
			// Signed with another key than the image's own copy: the other signature may install.
			const other = /INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test(messageOf(error));
			if (!other || i === candidates.length - 1) throw error;
			console.warn(`${candidate.what} is signed with another key than the image's: trying ${candidates[i + 1].what}`);
		}
	}
}

/** The split APKs of an APKMirror bundle, unpacked next to it. */
async function splits(bundle: string): Promise<string[]> {
	const dir = await mkdtemp(join(tmpdir(), 'apkm-'));
	await promisify(execFile)('unzip', ['-o', '-q', bundle, '*.apk', '-d', dir], { timeout: 300_000, killSignal: 'SIGKILL' });
	return (await readdir(dir)).filter((f) => f.endsWith('.apk')).map((f) => join(dir, f));
}

/** The installed version of a package, as `dumpsys package` names it. */
export async function installedVersion(emulator: Emulator, pkg: string): Promise<string | undefined> {
	const dump = await emulator.sh(['dumpsys', 'package', pkg]).catch(() => '');
	return dump.match(/versionName=(\S+)/)?.[1];
}

/** Opera's own preferences for its night mode, with one set: not to offer it (`declineNightMode`). */
export const NO_NIGHT_MODE_OFFER = `<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <boolean name="onboarding_show" value="false" />
</map>
`;

/**
 * Keeps Opera from offering its night mode, which it does over the page from nine in the evening (ui.ts
 * `offerSheet`): `onboarding_show` false is what Opera writes itself once a person has seen the night
 * mode's settings, and leaves night mode off. Written before its first start, as the app's own file,
 * which takes the root the Google APIs images give. Where it cannot be written, or a file is there
 * already, the offer is closed when it comes.
 */
export async function declineNightMode(emulator: Pick<Emulator, 'sh' | 'write'>, pkg: string): Promise<void> {
	await preset(emulator, pkg, { folder: 'shared_prefs', name: 'night_mode.xml', from: 'opera-night-mode.xml', text: NO_NIGHT_MODE_OFFER }).catch((error: unknown) =>
		console.log(`::warning title=Popups::Opera may offer its night mode, which is closed then: ${messageOf(error)}`)
	);
}

/** Opera's page engine's preferences with its password manager off, as a student who saves none has it. */
export const NO_PASSWORDS = JSON.stringify({ credentials_enable_service: false, credentials_enable_autosignin: false });

/**
 * Keeps Opera from asking whether to save a password, and from offering one of its own for a new account: Chrome
 * is told so by policy (policies.ts), Opera has none. Its question slides up over the page after a sign-in and
 * takes the Back key, and its offer's window lets no picture of the screen be taken (Android 11, CI run
 * 52878852159, android-30-phone-opera-1). Written before its first start, as the night mode's is, where Opera's
 * page engine keeps its preferences: `prefs.json`, not Chromium's `Default/Preferences`, which it never reads.
 */
export async function declinePasswords(emulator: Pick<Emulator, 'sh' | 'write'>, pkg: string): Promise<void> {
	await preset(emulator, pkg, { folder: 'app_opera', name: 'prefs.json', from: 'opera-preferences.json', text: NO_PASSWORDS }).catch((error: unknown) =>
		console.log(`::warning title=Popups::Opera may ask to save a password: ${messageOf(error)}`)
	);
}

/** Writes a file of the app's own before its first start; one that is there already stays as it is. */
async function preset(emulator: Pick<Emulator, 'sh' | 'write'>, pkg: string, file: { folder: string; name: string; from: string; text: string }) {
	const data = `/data/data/${pkg}`;
	const folder = `${data}/${file.folder}`;
	const ready = `/data/local/tmp/${file.from}`;
	const root = (...args: string[]) => emulator.sh(['su', '0', ...args]);
	if ((await root('ls', folder).catch(() => '')).split(/\s+/).includes(file.name)) return;
	const owner = (await root('stat', '-c', '%u:%g', data)).trim();
	if (!/^\d+:\d+$/.test(owner)) throw Error(`the owner of ${data} reads "${owner}"`);
	await emulator.write(ready, file.text);
	await root('mkdir', '-p', folder);
	await root('cp', ready, `${folder}/${file.name}`);
	await root('chown', '-R', owner, folder);
	await root('chmod', '771', folder);
	await root('chmod', '660', `${folder}/${file.name}`);
	await root('restorecon', '-R', folder);
}

/** Writes the browser's flags or prefs where it reads them, and makes it the debug app that reads them. */
async function writeFlags(emulator: Emulator, app: BrowserApp, target: AndroidTarget, camera: boolean) {
	if (app.engine === 'gecko') await emulator.write(geckoConfigPath(app.package), geckoConfig(firefoxPrefs(camera, firefoxOnGpu(target))));
	else if (app.flagsFile) await emulator.write(`/data/local/tmp/${app.flagsFile}`, commandLine(chromiumFlags(app.name, camera, softwarePaint(target))));
	else return;
	await emulator.sh(['am', 'set-debug-app', '--persistent', app.package]);
}

/** Whether a package is installed. */
async function installed(emulator: Pick<Emulator, 'sh'>, pkg: string): Promise<boolean> {
	return (await emulator.sh(['pm', 'path', pkg]).catch(() => '')).includes('package:');
}

/**
 * `cache`: where pinned files are kept between runs (MYBICOCCA_CACHE).
 * `from`: what puts the pinned APKs and the test app on the device.
 */
export async function provision(target: AndroidTarget, cache: string, emulator?: Emulator, from = { installPin, testApp }): Promise<void> {
	emulator ??= await Emulator.connect();
	const log = (line: string) => console.log(`[provision ${target.id}] ${line}`);
	await emulator.ready();
	log(`API ${await emulator.api()}; ${(await emulator.sh(['df', '-h', '/data'])).trim().split('\n').pop()}`);
	await applyDeviceSettings(emulator, target);

	const app = appOf(target);
	const chrome = app?.name === 'chrome';
	if (chrome && target.image === 'playstore')
		// The store replaces Chrome a few minutes after the first boot, closing it mid-test.
		await emulator.sh(['pm', 'disable-user', '--user', '0', 'com.android.vending']);

	for (const pin of pinsFor(target)) {
		log(`Installing ${pin.what}`);
		await from.installPin(emulator, pin, cache);
		const version = await installedVersion(emulator, pin.package);
		if (!version?.startsWith(pin.version)) throw Error(`${pin.what} was installed, but ${pin.package} reports ${version}`);
	}
	if (target.browser === 'webview' || target.browser === 'customtabs') {
		log('Installing the test app');
		await emulator.install([await from.testApp()]);
	}
	if (target.browser === 'webview') {
		await emulator.sh(['cmd', 'webviewupdate', 'set-webview-implementation', WEBVIEW_PACKAGE]);
		const current = await emulator.sh(['dumpsys', 'webviewupdate']);
		const wanted = pinsFor(target).at(-1)!.version;
		if (!current.includes(`(${WEBVIEW_PACKAGE}, ${wanted})`))
			throw Error(`The WebView in use is not ${WEBVIEW_PACKAGE} ${wanted}:\n${current}`);
	}
	if (!app) return;
	if (!(await installed(emulator, app.package))) throw Error(`${app.label} (${app.package}) is not on the device`);

	// A browser that is already the default never asks to become it.
	await emulator.sh(['cmd', 'role', 'add-role-holder', 'android.app.role.BROWSER', app.package]).catch((e: Error) =>
		console.log(`::warning title=Popups::${app.package} could not be made the default browser: ${e.message}`)
	);
	if ((await emulator.api()) >= 33)
		await emulator.sh(['pm', 'grant', app.package, 'android.permission.POST_NOTIFICATIONS']).catch((e: Error) =>
			console.log(`::warning title=Popups::${app.package} was not granted notifications: ${e.message}`)
		);
	const camera = madeUpCamera(target);
	// The made-up camera is the browser's own (no camera of the emulator's is there to be used); the
	// system's question for it is answered beforehand, as the page's is by the browser's switch.
	if (camera)
		await emulator.sh(['pm', 'grant', app.package, 'android.permission.CAMERA']).catch((e: Error) =>
			console.log(`::warning title=Popups::${app.package} was not granted the camera: ${e.message}`)
		);
	await writeFlags(emulator, app, target, camera);
	if (app.name === 'chrome') {
		log(`Handing ${app.label} its policies through TestDPC`);
		await applyPolicies(emulator, [app.package], cache);
	}
	if (app.name === 'opera') {
		await declineNightMode(emulator, app.package);
		await declinePasswords(emulator, app.package);
	}
	// geckodriver writes the same prefs into its own config file when it starts Firefox.
	if (app.name === 'firefox' && driving(target) === 'geckodriver') log('Firefox will be started by geckodriver');
	for (const pkg of toStop(target, app.package)) await emulator.sh(['am', 'force-stop', pkg]);
}
