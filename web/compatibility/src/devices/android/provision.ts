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
// - TestDPC policies for Chrome and Edge (policies.ts);
// - the Play Store disabled where Chrome is tested, so it does not replace Chrome mid-run.
//
//   node src/devices/android/provision.ts '<target JSON>'      (inside android-emulator-runner)
import { execFile } from 'node:child_process';
import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { Emulator } from './adb.ts';
import { testApp } from './apps/build.ts';
import {
	APPS,
	TEST_APP,
	WEBVIEW_PACKAGE,
	appOf,
	chromiumFlags,
	commandLine,
	driving,
	FIREFOX_PREFS,
	geckoConfig,
	geckoConfigPath,
	type AndroidTarget,
	type BrowserApp
} from './browsers.ts';
import { fetchPinned } from './download.ts';
import { parseTarget } from './emulator.ts';
import { pinsFor, type Pin } from './pins.ts';
import { applyPolicies } from './policies.ts';

/** The time zone the run starts in, and every scenario's reset returns to: the students'. */
export const HOME_TIME_ZONE = 'Europe/Rome';

/** The settings that keep Android's own windows away, applied again after every reboot. */
export const DEVICE_SETTINGS: ReadonlyArray<[namespace: 'system' | 'secure' | 'global', key: string, value: string]> = [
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
	['global', 'auto_time_zone', '0']
];

/** Tablets and foldables can show apps in free windows; set before any window opens. */
export const WINDOWING_SETTINGS: ReadonlyArray<['global', string, string]> = [
	['global', 'enable_freeform_support', '1'],
	['global', 'force_resizable_activities', '1']
];

export async function applyDeviceSettings(emulator: Emulator, target: AndroidTarget) {
	await emulator.retry('Applying device settings', async () => {
		await emulator.sh(['wm', 'dismiss-keyguard']);
		await emulator.sh(['svc', 'power', 'stayon', 'true']);
		for (const [namespace, key, value] of DEVICE_SETTINGS) await emulator.setting(namespace, key, value);
		if (target.family !== 'phone')
			for (const [namespace, key, value] of WINDOWING_SETTINGS) await emulator.setting(namespace, key, value);
	});
	await setTimeZone(emulator, HOME_TIME_ZONE);
}

/**
 * Sets the system time zone without root: the time zone detector's manual suggestion from API 31,
 * the alarm service's call before it. Checked through `persist.sys.timezone`.
 */
export async function setTimeZone(emulator: Emulator, zone: string) {
	if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*$/.test(zone)) throw Error(`Not a time zone: ${zone}`);
	const api = await emulator.api();
	if (api >= 31) await emulator.sh(['cmd', 'time_zone_detector', 'suggest_manual_time_zone', '--zone_id', zone]);
	else await emulator.sh(['service', 'call', 'alarm', '3', 's16', zone]);
	for (let i = 0; i < 20; i++) {
		if ((await emulator.sh(['getprop', 'persist.sys.timezone'])).trim() === zone) return;
		await delay(250);
	}
	throw Error(`The time zone stayed ${(await emulator.sh(['getprop', 'persist.sys.timezone'])).trim()}, not ${zone}`);
}

/** The SDK's newest aapt2, which reads an APK's manifest. */
async function aapt2(): Promise<string> {
	const sdk = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT;
	if (!sdk) throw Error('Set ANDROID_HOME: reading an APK manifest needs build-tools/aapt2');
	const tools = join(sdk, 'build-tools');
	const versions = (await readdir(tools).catch(() => [] as string[])).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
	if (!versions.length) throw Error(`No build-tools in ${sdk}: reading an APK manifest needs aapt2`);
	return join(tools, versions.at(-1)!, 'aapt2');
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
	const { stdout } = await promisify(execFile)(await aapt2(), ['dump', 'xmltree', '--file', 'AndroidManifest.xml', file], {
		timeout: 120_000,
		killSignal: 'SIGKILL',
		maxBuffer: 64 * 1024 * 1024
	});
	const libraries = staticLibraries(stdout);
	const trichrome = libraries.find((l) => l.startsWith('com.google.android.trichromelibrary'));
	if (trichrome && pin.needs?.package !== trichrome)
		throw Error(`${pin.what} is a Trichrome build: it needs ${trichrome} pinned as its \`needs\` (src/devices/android/pins.ts)`);
	if (!trichrome && pin.needs) throw Error(`${pin.what} is standalone, but pins.ts installs ${pin.needs.what} before it`);
}

/** Installs a pin, after its Trichrome library; an ARM-only app only where the image translates ARM. */
export async function installPin(emulator: Emulator, pin: Pin) {
	if (pin.abi !== 'x86_64') {
		const abis = (await emulator.sh(['getprop', 'ro.product.cpu.abilist'])).trim().split(',');
		if (!abis.includes(pin.abi))
			throw Error(`${pin.what} is built for ${pin.abi}, which this image does not run (it runs ${abis.join(', ')})`);
	}
	const candidates = [pin, ...(pin.alternative ? [pin.alternative] : [])];
	for (const [i, candidate] of candidates.entries()) {
		const file = await fetchPinned(candidate);
		await checkPackaging(candidate, file);
		try {
			await emulator.install(candidate.format === 'apkm' ? await splits(file) : [file]);
			return;
		} catch (error) {
			// Signed with another key than the image's own copy: the other signature may install.
			const other = /INSTALL_FAILED_UPDATE_INCOMPATIBLE|signatures do not match/i.test((error as Error).message);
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

/** Writes the browser's flags or prefs where it reads them, and makes it the debug app that reads them. */
export async function writeFlags(emulator: Emulator, app: BrowserApp) {
	if (app.engine === 'gecko') await emulator.write(geckoConfigPath(app.package), geckoConfig(FIREFOX_PREFS));
	else if (app.flagsFile) await emulator.write(`/data/local/tmp/${app.flagsFile}`, commandLine(chromiumFlags(app.name)));
	else return;
	await emulator.sh(['am', 'set-debug-app', '--persistent', app.package]);
}

/**
 * Edge with no data shows its new tab page over the tab it was started on, and asks for notifications
 * over the page. Opened once, it saves a normal tab and opens that afterwards (browsertime's routine).
 */
async function warmEdge(emulator: Emulator) {
	const pkg = APPS.edge.package;
	await emulator.sh(['am', 'force-stop', pkg]);
	// A port nothing listens on: Edge shows its error page at once and uses no network.
	await emulator.sh(['am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-p', pkg, '-d', 'http://127.0.0.1:1/']);
	const end = Date.now() + 30_000;
	while (Date.now() < end) {
		if ((await emulator.sh(['dumpsys', 'window', 'displays']).catch(() => '')).includes('ChromeTabbedActivity')) break;
		await delay(500);
	}
	await delay(2000);
	await emulator.keyevent(3);
	await delay(2000);
	await emulator.sh(['am', 'force-stop', pkg]);
}

/** Whether a package is installed. */
async function installed(emulator: Emulator, pkg: string): Promise<boolean> {
	return (await emulator.sh(['pm', 'path', pkg]).catch(() => '')).includes('package:');
}

export async function provision(target: AndroidTarget, emulator?: Emulator): Promise<void> {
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
		await installPin(emulator, pin);
		const version = await installedVersion(emulator, pin.package);
		if (!version?.startsWith(pin.version)) throw Error(`${pin.what} was installed, but ${pin.package} reports ${version}`);
	}
	if (target.browser === 'webview' || target.browser === 'customtabs') {
		log('Installing the test app');
		await emulator.install([await testApp()]);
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
	await writeFlags(emulator, app);
	if (app.name === 'edge') await warmEdge(emulator);
	if (app.name === 'chrome' || app.name === 'edge') {
		log(`Handing ${app.label} its policies through TestDPC`);
		await applyPolicies(emulator, [app.package]);
	}
	// geckodriver writes the same prefs into its own config file when it starts Firefox.
	if (app.name === 'firefox' && driving(target) === 'geckodriver') log('Firefox will be started by geckodriver');
	await emulator.sh(['am', 'force-stop', app.package]);
	if (target.browser === 'customtabs') await emulator.sh(['am', 'force-stop', TEST_APP.package]);
}

if (import.meta.main) await provision(parseTarget(process.argv[2] ?? process.env.MYBICOCCA_TARGET ?? ''));
