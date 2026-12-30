// The parts of the device that run without an emulator: the marker search off the main thread
// (with its timings), leases stopping work already started, quoting for the device shell, the
// manifest check for Trichrome builds, and film names after a restart.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import { Abandoned, type Device } from '../device.ts';
import { findMarkers } from '../native.ts';
import { commandOutput, inputText, installArgs, isWhole, quote } from './adb.ts';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { ffmpegPath } from '../../ffmpeg.ts';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { joinFilms, partOf } from './films.ts';
import { checkLease, guarded, lease, sameLease } from './lease.ts';
import type { Point } from '../device.ts';
import { cropOff, drawingOff, findMarkersOff, markersGoneOff, stopMarkers, unfitOff } from './markers.ts';
import { BROWSER_PAGE_TEXT } from './device.ts';
import { orientationOf } from './posture.ts';
import { unsupported } from './screen.ts';
import { CheckedTarget } from '../../config/schema.ts';
import { Claims, ProbeChannel, openedDocument, successor } from './page.ts';
import { ProbeError, type Probe } from '../../site/contract.ts';
import { chromiumFlags, unreadFlags, type AndroidTarget } from './browsers.ts';
import { SYSTEM_LOCALE, THREE_BUTTONS_OVERLAY, TIME_ZONE_METHODS, applyDeviceSettings, badging, receiverLines, setLocale, NO_NIGHT_MODE_OFFER, NO_PASSWORDS, declineNightMode, declinePasswords, setTimeZone, staticLibraries } from './provision.ts';
import { HOME_TIME_ZONE } from '../device.ts';

after(stopMarkers);

function screen(width: number, height: number, sets: Array<[number, number]>) {
	const png = new PNG({ width, height });
	png.data.fill(245);
	for (const [cx, cy] of sets)
		MARKERS.forEach((hex, i) => {
			const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
			for (let y = cy - 60 + i * 60 - 9; y < cy - 60 + i * 60 + 9; y++)
				for (let x = cx - 15; x < cx + 15; x++) {
					const j = 4 * (y * width + x);
					png.data[j] = r;
					png.data[j + 1] = g;
					png.data[j + 2] = b;
					png.data[j + 3] = 255;
				}
		});
	return PNG.sync.write(png);
}

test('the marker search runs in a worker and answers as on the main thread', async () => {
	const png = screen(1080, 2340, [[400, 1200]]);
	// A screenshot sent to the worker is moved there: each call gets its own copy here.
	assert.deepEqual(await findMarkersOff(Buffer.from(png)), { markers: findMarkers(png), current: true });
	assert.deepEqual(await findMarkersOff(Buffer.from(png), { at: { x: 410, y: 1190 }, radius: 120 }), { markers: { found: { x: 400, y: 1200 } }, current: true });
	assert.equal(await markersGoneOff(Buffer.from(png), { at: { x: 400, y: 1200 }, radius: 140 }), false);
	// A copy elsewhere says nothing about whether this control's markers are gone.
	assert.equal(await markersGoneOff(screen(1080, 2340, [[400, 300]]), { at: { x: 400, y: 1800 }, radius: 140 }), true);
});

test('the event loop keeps running while a screenshot is searched', async () => {
	const png = screen(1440, 3200, []);
	await findMarkersOff(Buffer.from(png)); // the worker started
	// What the same search holds the loop for on the main thread, on this machine as loaded as it is now.
	const before = performance.now();
	findMarkers(png);
	const mainThread = performance.now() - before;
	let last = performance.now(),
		gap = 0;
	const timer = setInterval(() => {
		const now = performance.now();
		gap = Math.max(gap, now - last);
		last = now;
	}, 5);
	const start = (last = performance.now());
	await findMarkersOff(png);
	const took = performance.now() - start;
	// Up to the answer itself: a loop held for the whole search runs no timer at all before it.
	gap = Math.max(gap, performance.now() - last);
	clearInterval(timer);
	// On the main thread the search would hold the loop for all of it; here timers still fire.
	assert.ok(
		gap < mainThread / 2,
		`the longest stall was ${gap.toFixed(0)} ms of ${took.toFixed(0)} ms; on the main thread the search takes ${mainThread.toFixed(0)} ms`
	);
});

test('an abandoned lease stops work already running, at its next step', async () => {
	let steps = 0;
	const emulator = guarded({ tap: async () => void steps++ });
	const device = {
		info: {},
		async press() {
			await emulator.tap();
			await delay(50);
			await emulator.tap();
		},
		async wait() {
			await delay(50);
			checkLease('wait');
		}
	} as unknown as Device & { wait(): Promise<void> };
	const copy = lease(device) as Device & { abandon(): void; wait(): Promise<void> };
	const pressing = copy.press({ css: 'a' });
	const waiting = copy.wait();
	copy.abandon();
	await assert.rejects(pressing, Abandoned);
	await assert.rejects(waiting, Abandoned);
	// The first tap ran before the abandon; the second never did.
	assert.equal(steps, 1);
	// The device itself, outside the lease, still works.
	await device.press({ css: 'a' });
	assert.equal(steps, 3);
});

test('an abandoned lease throws on every member, nested ones included', async () => {
	const device = {
		info: { platform: 'android' },
		press: async () => {},
		bars: { measure: async () => ({ top: 1, bottom: 2 }) }
	} as unknown as Device;
	const copy = lease(device);
	assert.deepEqual(await copy.bars!.measure(), { top: 1, bottom: 2 });
	copy.abandon();
	// Rejected promises, as from any async method, not throws from the call.
	const pressing = copy.press({ css: 'a' });
	assert.ok(pressing instanceof Promise);
	await assert.rejects(pressing, /abandoned/);
	await assert.rejects(copy.bars!.measure(), /bars\.measure: this scenario was abandoned/);
	assert.equal(copy.info.platform, 'android');
});

test('arguments are quoted for the device shell; input text takes printable ASCII', () => {
	assert.equal(quote('settings'), 'settings');
	assert.equal(quote("it's & more"), `'it'\\''s & more'`);
	assert.equal(quote('a b'), "'a b'");
	assert.equal(inputText('Mario Rossi'), 'Mario%sRossi');
	assert.throws(() => inputText('Università'), /printable ASCII/);
});

test('the pinned Chrome 159 is standalone: its manifest (aapt2 dump xmltree) names no static library', () => {
	// From the pinned APK itself (SHA-256 2a8d9b75…), trimmed.
	const chrome159 = `E: manifest (line=1)
  A: http://schemas.android.com/apk/res/android:versionCode(0x0101021b)=815411208
  A: http://schemas.android.com/apk/res/android:versionName(0x0101021c)="159.0.8154.112" (Raw: "159.0.8154.112")
      E: application (line=180)
        E: uses-library (line=214)
          A: http://schemas.android.com/apk/res/android:name(0x01010003)="androidx.window.extensions" (Raw: "androidx.window.extensions")
          A: http://schemas.android.com/apk/res/android:required(0x0101028e)=false
        E: uses-library (line=215)
          A: http://schemas.android.com/apk/res/android:name(0x01010003)="androidx.window.sidecar" (Raw: "androidx.window.sidecar")
          A: http://schemas.android.com/apk/res/android:required(0x0101028e)=false`;
	assert.deepEqual(staticLibraries(chrome159), []);
});

test('pixel work off the main thread: the viewport crop and the drawing check', async () => {
	const png = screen(1080, 2340, []);
	const part = PNG.sync.read(await cropOff(Buffer.from(png), { left: 0, top: 100, right: 500, bottom: 700 }));
	assert.deepEqual([part.width, part.height], [500, 600]);
	assert.equal(await drawingOff(Buffer.from(png)), true);
	const black = new PNG({ width: 200, height: 200 });
	for (let i = 3; i < black.data.length; i += 4) black.data[i] = 255;
	assert.equal(await drawingOff(PNG.sync.write(black)), false);
});

test('a screenshot cut short is told from a whole one, before its reader fails on it', async () => {
	const png = screen(1080, 2340, []);
	assert.equal(isWhole(png), true);
	for (const at of [30, png.length >> 1, png.length - 1]) {
		const cut = Buffer.from(png.subarray(0, at));
		assert.equal(isWhole(cut), false, `cut at ${at}`);
		assert.throws(() => PNG.sync.read(cut));
	}
});

test("a picture of the panel gives a control's place on the display drawn on it (Android 9, wm size)", async () => {
	// 1440x3200 fitted into 1080x2340: drawn at 0.73125, with 13.5 px of black at each side. A control
	// at 1200,800 stands at 891,585 of the panel, where a tap would land 308 px short of it.
	const png = screen(1080, 2340, [[891, 585]]);
	assert.deepEqual((await findMarkersOff(Buffer.from(png))).markers, { found: { x: 891, y: 585 } });
	const { found } = (await findMarkersOff(await unfitOff(png, { width: 1440, height: 3200 }))).markers as { found: Point };
	assert.ok(Math.abs(found.x - 1200) <= 2 && Math.abs(found.y - 800) <= 2, JSON.stringify(found));
	const own = screen(720, 1280, []);
	assert.deepEqual(await unfitOff(Buffer.from(own), { width: 720, height: 1280 }), own);
});

test('settings Android cannot set are refused by name', () => {
	assert.deepEqual(unsupported({ fontSize: 16, minimumFontSize: 0, zoom: 100, pointer: 'coarse', forcedColors: false }), []);
	assert.deepEqual(unsupported({ fontSize: 20, minimumFontSize: 12, zoom: 150, pointer: 'fine', forcedColors: true }), [
		'forced colours',
		'page zoom 150%',
		'a fine pointer (the screen is touch)',
		'a default font size of 20px (a desktop setting)',
		'a minimum font size of 12px (a desktop setting)'
	]);
});

test('a Trichrome build is told from its manifest', () => {
	const trichrome = `N: android=http://schemas.android.com/apk/res/android (line=2)
  E: manifest (line=2)
    A: package="com.android.chrome" (Raw: "com.android.chrome")
    E: uses-static-library (line=40)
      A: http://schemas.android.com/apk/res/android:name(0x01010003)="com.google.android.trichromelibrary" (Raw: "com.google.android.trichromelibrary")
      A: http://schemas.android.com/apk/res/android:version(0x01010519)=815411200
    E: uses-library (line=41)
      A: http://schemas.android.com/apk/res/android:name(0x01010003)="androidx.window.extensions" (Raw: "androidx.window.extensions")`;
	assert.deepEqual(staticLibraries(trichrome), ['com.google.android.trichromelibrary']);
	assert.deepEqual(staticLibraries(trichrome.replace(/uses-static-library/, 'uses-library')), []);
});

test("aapt2's badging: the package, version and lowest API level of a Play release's base APK", () => {
	// Edge 159.0.4402.56 from Google Play (variant 05), as aapt2 36 prints it.
	const edge = [
		"package: name='com.microsoft.emmx' versionCode='440205605' versionName='159.0.4402.56' platformBuildVersionName='17' platformBuildVersionCode='37' compileSdkVersion='37' compileSdkVersionCodename='17'",
		"minSdkVersion:'29'",
		"targetSdkVersion:'37'",
		"native-code: 'arm64-v8a'"
	].join('\n');
	assert.deepEqual(badging(edge), { package: 'com.microsoft.emmx', versionCode: 440205605, versionName: '159.0.4402.56', minSdk: 29 });
	// Older aapt2 names the lowest level sdkVersion.
	assert.equal(badging(edge.replace('minSdkVersion', 'sdkVersion')).minSdk, 29);
	assert.throws(() => badging("targetSdkVersion:'37'"), /names no package/);
});

test('a film recorded in parts (a restart in the middle) is joined into the one file, parts deleted', async () => {
	const ffmpeg = ffmpegPath();
	const dir = await mkdtemp(join(tmpdir(), 'films-'));
	try {
		const file = join(dir, 'login.mp4');
		const parts = [partOf(file, 1), partOf(file, 2)];
		for (const [i, part] of parts.entries())
			await promisify(execFile)(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${i ? 'blue' : 'red'}:s=64x64:d=1:r=10`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', part]);
		await joinFilms(parts, file);
		assert.ok(existsSync(file));
		assert.ok(parts.every((p) => !existsSync(p)), 'the parts are deleted');
		const { stderr } = await promisify(execFile)(ffmpeg, ['-i', file, '-f', 'null', '-']).catch((e: { stderr: string }) => e);
		const seconds = stderr.match(/Duration: 00:00:(\d+\.\d+)/)?.[1];
		assert.ok(Number(seconds) >= 1.8, `the joined film lasts ${seconds} s`);
		// One part is only renamed.
		const single = join(dir, 'one.mp4');
		await promisify(execFile)(ffmpeg, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x64:d=1:r=10', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', partOf(single, 1)]);
		await joinFilms([partOf(single, 1)], single);
		assert.ok(existsSync(single) && !existsSync(partOf(single, 1)));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("orientation from appium-adb's rotation, turned from the display's natural shape", () => {
	const phone = { width: 1080, height: 2340 },
		tablet = { width: 2560, height: 1600 };
	assert.equal(orientationOf(0, phone), 'portrait');
	assert.equal(orientationOf(1, phone), 'landscape');
	assert.equal(orientationOf(3, phone), 'landscape');
	assert.equal(orientationOf(0, tablet), 'landscape');
	assert.equal(orientationOf(1, tablet), 'portrait');
});

test("the browser's-own-page script is one parseable constant", () => {
	assert.doesNotThrow(() => new Function(BROWSER_PAGE_TEXT));
});

test('flags left unread, for the suite\'s own check (not run at launch)', async () => {
	const target = CheckedTarget.parse({
		kind: 'android', runner: 'ubuntu-24.04', id: 'android-test', browser: 'chrome', chrome: 'pinned', api: '35',
		family: 'phone', image: 'playstore', device: 'pixel_5', screens: [{ text: 1, dark: false, turned: false }]
	}) as AndroidTarget;
	// A phone in Chrome has the made-up camera (config/camera.ts), and its flags are looked for too.
	const all = chromiumFlags('chrome', true);
	const device = (text: string) => ({ inspect: async () => text }) as unknown as Device;
	assert.deepEqual(await unreadFlags(device(`Command Line ${all.join(' ')}`), target), []);
	assert.deepEqual(await unreadFlags(device('Command Line --no-first-run'), target), all.filter((f) => f !== '--no-first-run'));
	await assert.rejects(unreadFlags({} as Device, target), /cannot be read/);
});

test('every install path passes --no-streaming and allows downgrades', () => {
	assert.deepEqual(installArgs(['/c/chrome.apk']), ['install', '--no-streaming', '-r', '-d', '/c/chrome.apk']);
	assert.deepEqual(installArgs(['/c/base.apk', '/c/split_config.x86_64.apk']), [
		'install-multiple', '--no-streaming', '-r', '-d', '/c/base.apk', '/c/split_config.x86_64.apk'
	]);
	assert.throws(() => installArgs([]), /Nothing to install/);
	// Granted at install, as the UiAutomator2 driver installs Appium Settings.
	assert.deepEqual(installArgs(['/c/settings.apk'], true), ['install', '--no-streaming', '-r', '-d', '-g', '/c/settings.apk']);
});

test("adb's answer to a refused install is read from appium-adb's error, not only its message", () => {
	// CI run 50828125237's WebView: the reason was on `stdout`, the message named only the exit code.
	const teen = Object.assign(Error("Command 'adb install' exited with code 1"), {
		stdout: 'Performing Push Install\nFailure [INSTALL_FAILED_UPDATE_INCOMPATIBLE: Package com.google.android.webview signatures do not match previously installed version; ignoring!]\n',
		stderr: 'webview.apk: 1 file pushed, 0 skipped.\n'
	});
	const wrapped = Error("Error executing adbExec. Original error: 'Command exited with code 1'", { cause: teen });
	const output = commandOutput(wrapped);
	assert.match(output, /INSTALL_FAILED_UPDATE_INCOMPATIBLE/);
	assert.match(output, /1 file pushed/);
	assert.equal(commandOutput(Error('plain')), 'plain');
});

test("a tab a leased device opened runs in its own context and stops with the scenario's lease", async () => {
	const { AsyncLocalStorage } = await import('node:async_hooks');
	const tab = new AsyncLocalStorage<string>();
	let lastTab: string | undefined;
	let child: Device | undefined;
	const device = {
		info: {},
		press: async () => void (lastTab = tab.getStore()),
		opened: async () => (child = sameLease(device, (work) => tab.run('tab-2', work)))
	} as unknown as Device;
	const copy = lease(device);
	await copy.opened!();
	await child!.press({ css: 'a' });
	assert.equal(lastTab, 'tab-2', 'the new tab\'s calls run in its context');
	await copy.press({ css: 'a' });
	assert.equal(lastTab, undefined, 'the device\'s own calls do not');
	copy.abandon();
	await assert.rejects(child!.press({ css: 'a' }), Abandoned);
});

/** A probe with documents that come and go, as site/probe.ts keeps them; calls answer with the document's id. */
function fakeProbe() {
	let live: { id: string; url: string; connectedAt: number }[] = [];
	let generation = 0;
	// Wall-clock times, as the site stamps them (the channel compares them with Date.now()).
	let clock = Date.now();
	const asked: (string | undefined)[] = [];
	const probe = {
		get generation() {
			return generation;
		},
		get newest() {
			return live.at(-1)?.id;
		},
		documents: () => [...live],
		next: async () => {},
		call: async (_name: string, _args: unknown[], _timeout?: number, doc?: string) => {
			asked.push(doc);
			if (doc && !live.some((d) => d.id === doc)) throw new ProbeError('left', 'unloaded');
			return doc;
		}
	} as unknown as Probe;
	return {
		probe,
		asked,
		connect(id: string) {
			clock = Math.max(clock + 1, Date.now());
			live.push({ id, url: `http://127.0.0.1/${id}`, connectedAt: clock });
			generation++;
		},
		leave(id: string) {
			live = live.filter((d) => d.id !== id);
		},
		now: () => clock
	};
}

test('probe devices are bound to their documents: the opener keeps its own while a tab is open and after', async () => {
	const site = fakeProbe();
	const claims = new Claims();
	const running = async () => true;
	site.connect('A');
	const main = new ProbeChannel(site.probe, running, claims);
	assert.equal(main.resolve(), 'A');
	// A press opens a tab: its document is the one after the action that nobody holds.
	const action = Date.now();
	site.connect('B');
	assert.equal(openedDocument(site.probe.documents(), claims, action), 'B');
	const tab = new ProbeChannel(site.probe, running, claims, 'B');
	assert.equal(await main.call('url', []), 'A', 'the opener answers while the tab is open');
	assert.equal(await tab.call('url', []), 'B');
	// The tab closes: the opener is still there.
	site.leave('B');
	tab.release();
	assert.equal(await main.call('url', []), 'A');
	// The opener's own tab navigates: it moves to the next document there, never to another tab's.
	site.connect('C');
	const tab2 = new ProbeChannel(site.probe, running, claims, 'C');
	site.leave('A');
	site.connect('D');
	assert.equal(await main.call('url', [], { again: true }), 'D');
	assert.equal(await tab2.call('url', []), 'C');
	assert.ok(site.asked.every((doc) => doc !== undefined), 'every call names its document');
});

test('a call across its own document leaving throws, unless it asks the next one', async () => {
	const site = fakeProbe();
	const claims = new Claims();
	site.connect('A');
	const main = new ProbeChannel(site.probe, async () => true, claims, 'A');
	const realCall = site.probe.call;
	let first = true;
	(site.probe as { call: Probe['call'] }).call = (async (...args: Parameters<Probe['call']>) => {
		if (first) {
			first = false;
			site.leave('A');
			site.connect('B');
			throw new ProbeError('left', 'unloaded');
		}
		return realCall(...args);
	}) as Probe['call'];
	await assert.rejects(main.call('url', []), /unloaded during url/);
	first = true;
	site.connect('C');
	assert.equal(await main.call('url', [], { again: true }), 'C');
});

test('which document is a tab the page opened, and which took a tab\'s place', () => {
	const claims = new Claims();
	claims.take('A');
	const live = [
		{ id: 'A', connectedAt: 1000 },
		{ id: 'B', connectedAt: 5000 },
		{ id: 'C', connectedAt: 6000 }
	];
	assert.throws(() => openedDocument(live, claims, 4500), /2 new documents appeared/);
	assert.equal(openedDocument(live.slice(0, 2), claims, 4500), 'B');
	assert.equal(openedDocument(live.slice(0, 2), claims, 9000), undefined, 'nothing after the action');
	claims.take('B');
	assert.equal(successor(live, claims, 5500), 'C');
	assert.equal(successor(live.slice(0, 2), claims, 5500), undefined);
	claims.keepOnly('A');
	assert.ok(!claims.has('B') && claims.has('A'));
});

/**
 * An emulator whose Appium Settings sets `persist.sys.locale` once it may change the configuration and,
 * as from API 31 on, once the hidden API policy was open when its process started (it is stopped after
 * the policy changes); otherwise its receiver logs the refusal and answers without the locale.
 */
function localeEmulator(installed: boolean, takes = true, locale = 'en-US', lateStops = 0) {
	const commands: string[] = [];
	let granted = false;
	let policy = false;
	let readsPolicy = false;
	/** Stops of the app before the policy has reached the system: its process does not read it yet. */
	let late = lateStops;
	let log = '';
	const emulator = {
		api: async () => 31,
		install: async (paths: string[], options: { grant?: boolean } = {}) => {
			commands.push(`install ${paths.length}${options.grant ? ', its permissions granted' : ''}`);
			installed = true;
		},
		sh: async (args: string[]) => {
			const line = args.join(' ');
			if (line === 'getprop persist.sys.locale') return locale + '\n';
			commands.push(line);
			if (line === 'pm path io.appium.settings') return installed ? 'package:/data/app/io.appium.settings/base.apk\n' : '';
			if (line.startsWith('pm grant io.appium.settings android.permission.CHANGE_CONFIGURATION')) granted = installed;
			if (line === 'settings put global hidden_api_policy 1') policy = true;
			if (line === 'am force-stop io.appium.settings') readsPolicy = policy && late-- <= 0;
			if (line === 'logcat -c') log = '';
			if (line === 'logcat -d -v brief') return log;
			if (args[0] === 'am' && args[1] === 'broadcast') {
				const head = 'Broadcasting: Intent { act=io.appium.settings.locale flg=0x400000 cmp=io.appium.settings/.receivers.LocaleSettingReceiver (has extras) }\n';
				if (granted && readsPolicy && takes) {
					locale = `${args[args.indexOf('lang') + 1]}-${args[args.indexOf('country') + 1]}`;
					return head + 'Broadcast completed: result=-1, data="it_IT"';
				}
				log =
					'I/LocaleSettingReceiver( 1234): Obtained locale: it_IT\n' +
					'W/.apps.messaging( 4692): Accessing hidden field Ljava/util/Collections$SynchronizedCollection;->mutex:Ljava/lang/Object; (max-target-o, reflection, denied)\n' +
					'W/appium.settings( 1234): Accessing hidden method Landroid/app/IActivityManager$Stub$Proxy;->updateConfiguration(Landroid/content/res/Configuration;)Z (max-target-o, reflection, denied)\n' +
					'E/LocaleSettingReceiver( 1234): Cannot set the system locale to it_IT\n' +
					'E/LocaleSettingReceiver( 1234): java.lang.NoSuchMethodException: android.app.ActivityManagerNative.getDefault []\n' +
					Array.from({ length: 14 }, (_, i) => `E/LocaleSettingReceiver( 1234): \tat io.appium.settings.Frame.call${i}(Frame.java:${i})\n`).join('') +
					'I/ActivityManager(  512): Start proc 1234:io.appium.settings/u0a120 for broadcast\n' +
					'I/chatty(  512): uid=1000(system) system_server expire 3 lines\n';
				return head + 'Broadcast completed: result=0, data="java.lang.NoSuchMethodException: android.app.ActivityManagerNative.getDefault []"';
			}
			return '';
		}
	};
	return { emulator, commands };
}

test("the system's language, Italian, through Appium Settings once it may change the configuration", async () => {
	assert.deepEqual(SYSTEM_LOCALE, { language: 'it', country: 'IT' });
	const works = localeEmulator(true);
	await setLocale(works.emulator, SYSTEM_LOCALE, 0);
	assert.deepEqual(works.commands, [
		'pm path io.appium.settings',
		'pm grant io.appium.settings android.permission.CHANGE_CONFIGURATION',
		// The hidden API policy UiAutomator2 opens at a session's start, before any session here; the app
		// stopped, so its receiver runs in a process that reads it.
		'settings put global hidden_api_policy_pre_p_apps 1',
		'settings put global hidden_api_policy_p_apps 1',
		'settings put global hidden_api_policy 1',
		'am force-stop io.appium.settings',
		'logcat -c',
		'am broadcast --include-stopped-packages -a io.appium.settings.locale -n io.appium.settings/.receivers.LocaleSettingReceiver --es lang it --es country IT'
	]);
	// Not there yet: installed with its runtime permissions, as UiAutomator2 installs it, or no session
	// starts after it from API 34 on (its location-type foreground service).
	const fresh = localeEmulator(false);
	await setLocale(fresh.emulator, SYSTEM_LOCALE, 0, async () => 'settings_apk-debug.apk');
	assert.deepEqual(fresh.commands.slice(0, 2), ['pm path io.appium.settings', 'install 1, its permissions granted']);
	// Already Italian: nothing to run.
	const already = localeEmulator(true, true, 'it-IT');
	await setLocale(already.emulator, SYSTEM_LOCALE, 0);
	assert.deepEqual(already.commands, []);
});

test("the system's language is asked once more where the receiver's process started before the policy reached it", async () => {
	const late = localeEmulator(true, true, 'en-US', 1);
	await setLocale(late.emulator, SYSTEM_LOCALE, 0);
	const broadcast = 'am broadcast --include-stopped-packages -a io.appium.settings.locale -n io.appium.settings/.receivers.LocaleSettingReceiver --es lang it --es country IT';
	assert.deepEqual(late.commands.slice(-4), ['am force-stop io.appium.settings', 'logcat -c', broadcast, 'am force-stop io.appium.settings', broadcast].slice(-4));
	assert.equal(late.commands.filter((command) => command === broadcast).length, 2);
	// Once only: a receiver refused again fails as before.
	const never = localeEmulator(true, true, 'en-US', 5);
	await assert.rejects(setLocale(never.emulator, SYSTEM_LOCALE, 0), /stayed en-US, not it-IT/);
	assert.equal(never.commands.filter((command) => command === broadcast).length, 2);
});

test("the system's language left unset names the broadcast's whole answer and the receiver's own log", async () => {
	const stays = localeEmulator(true, false);
	await assert.rejects(setLocale(stays.emulator, SYSTEM_LOCALE, 0), (error: Error) => {
		assert.match(error.message, /stayed en-US, not it-IT, on API 31: Broadcasting: Intent .* \| Broadcast completed: result=0, data="java\.lang\.NoSuchMethodException/);
		assert.match(error.message, /the receiver's log: .*W\/appium\.settings\( 1234\): Accessing hidden method .*updateConfiguration.*denied/);
		// Another app's refused hidden methods are not the receiver's.
		assert.doesNotMatch(error.message, /apps\.messaging/);
		assert.match(error.message, /E\/LocaleSettingReceiver\( 1234\): Cannot set the system locale to it_IT/);
		// A trace's 14 frames, tagged like the rest, leave the lines that say what went wrong in.
		assert.match(error.message, /NoSuchMethodException: android\.app\.ActivityManagerNative\.getDefault \[\]( \||$)/);
		assert.doesNotMatch(error.message, /Frame\.call/);
		// The process the broadcast started is said; the system's unrelated lines stay out.
		assert.match(error.message, /Start proc 1234:io\.appium\.settings/);
		assert.doesNotMatch(error.message, /chatty/);
		return true;
	});
	assert.deepEqual(receiverLines('I/Other( 1): nothing\nE/LocaleSettingReceiver( 2): Cannot set\n'), ['E/LocaleSettingReceiver( 2): Cannot set']);
});

/** An emulator whose shell runs `answer` for each command and keeps `persist.sys.timezone`. */
function zoneEmulator(answer: (args: string[], set: (zone: string) => void) => string, zone = 'America/New_York') {
	const commands: string[] = [];
	const emulator = {
		api: async () => 33,
		sh: async (args: string[]) => {
			if (args.join(' ') === 'getprop persist.sys.timezone') return zone + '\n';
			commands.push(args.join(' '));
			return answer(args, (z) => (zone = z));
		}
	};
	return { emulator, commands };
}

test('the time zone through the alarm service, which the shell may call on every level', async () => {
	assert.deepEqual(TIME_ZONE_METHODS[0]('Europe/Rome'), ['cmd', 'alarm', 'set-timezone', 'Europe/Rome']);
	const works = zoneEmulator((args, set) => (args[0] === 'cmd' && args[1] === 'alarm' ? (set(args[3]), '') : ''));
	await setTimeZone(works.emulator, 'Europe/Rome', 0);
	assert.deepEqual(works.commands, ['cmd alarm set-timezone Europe/Rome']);
	// Already the zone: nothing to run.
	const already = zoneEmulator(() => '', 'Europe/Rome');
	await setTimeZone(already.emulator, 'Europe/Rome', 0);
	assert.deepEqual(already.commands, []);
});

test('the time zone: the next way after a refusal, and every answer named when none takes', async () => {
	const refused = 'java.lang.SecurityException: Neither user 2000 nor current process has android.permission.SET_TIME_ZONE.';
	const second = zoneEmulator((args, set) => {
		if (args[0] === 'cmd') throw Error(refused);
		if (args[0] === 'service') set(args[5]);
		return 'Result: Parcel(00000000    \'....\')';
	});
	await setTimeZone(second.emulator, 'Europe/Rome', 0);
	assert.deepEqual(second.commands, ['cmd alarm set-timezone Europe/Rome', 'service call alarm 3 s16 Europe/Rome']);
	const none = zoneEmulator((args) => {
		if (args[0] === 'su') throw Error('/system/bin/sh: su: inaccessible or not found');
		if (args[0] === 'cmd') throw Error(refused);
		return '';
	});
	await assert.rejects(setTimeZone(none.emulator, 'Europe/Rome', 0), (error: Error) => {
		assert.match(error.message, /stayed America\/New_York, not Europe\/Rome, on API 33/);
		assert.match(error.message, /`cmd alarm set-timezone Europe\/Rome`: failed: java\.lang\.SecurityException/);
		assert.match(error.message, /`service call alarm 3 s16 Europe\/Rome`: no output/);
		assert.match(error.message, /`su 0 cmd time_zone_detector .*`: failed: .*su: inaccessible/);
		return true;
	});
	await assert.rejects(setTimeZone(none.emulator, 'Rome; reboot', 0), /Not a time zone/);
});

/** An emulator for the device settings: settled time zone and language, `cmd overlay list` as given. */
function settingsEmulator(api: number, threeButtons: boolean) {
	const commands: string[] = [];
	let on = threeButtons;
	const emulator = {
		api: async () => api,
		retry: async (_what: string, work: () => Promise<void>) => work(),
		setting: async (namespace: string, key: string, value: string | number) => {
			commands.push(`settings put ${namespace} ${key} ${value}`);
		},
		sh: async (args: string[]) => {
			const line = args.join(' ');
			if (line === 'getprop persist.sys.timezone') return HOME_TIME_ZONE + '\n';
			if (line === 'getprop persist.sys.locale') return 'it-IT\n';
			if (line === 'cmd overlay list') return `android\n[${on ? 'x' : ' '}] ${THREE_BUTTONS_OVERLAY}\n[${on ? ' ' : 'x'}] com.android.internal.systemui.navbar.gestural\n`;
			commands.push(line);
			if (line === `cmd overlay enable-exclusive --category ${THREE_BUTTONS_OVERLAY}`) on = true;
			return '';
		}
	};
	return { emulator: emulator as unknown as Parameters<typeof applyDeviceSettings>[0], commands };
}

test("Android's full-screen hint is confirmed ahead on every target, phone or not, any level", async () => {
	for (const [api, family] of [[28, 'phone'], [34, 'tablet'], [37, 'foldable']] as const) {
		const one = settingsEmulator(api, true);
		await applyDeviceSettings(one.emulator, { family } as Parameters<typeof applyDeviceSettings>[1]);
		assert.ok(one.commands.includes('settings put secure immersive_mode_confirmations confirmed'), `API ${api} ${family}`);
	}
});

test("no notification of Android's drops down over the browser, on any target", async () => {
	for (const [api, family] of [[28, 'phone'], [34, 'tablet'], [37, 'foldable']] as const) {
		const one = settingsEmulator(api, true);
		await applyDeviceSettings(one.emulator, { family } as Parameters<typeof applyDeviceSettings>[1]);
		assert.ok(one.commands.includes('settings put global heads_up_notifications_enabled 0'), `API ${api} ${family}`);
	}
});

test('API 37.0 gets three buttons first, before any other setting; other levels and a 37.0 already so do not', async () => {
	const target = { family: 'phone' } as Parameters<typeof applyDeviceSettings>[1];
	const gestures = settingsEmulator(37, false);
	await applyDeviceSettings(gestures.emulator, target);
	assert.equal(gestures.commands[0], `cmd overlay enable-exclusive --category ${THREE_BUTTONS_OVERLAY}`);
	assert.equal(gestures.commands[1], 'wm dismiss-keyguard');
	const already = settingsEmulator(37, true);
	await applyDeviceSettings(already.emulator, target);
	assert.ok(!already.commands.some((c) => c.includes('enable-exclusive')));
	const other = settingsEmulator(36, false);
	await applyDeviceSettings(other.emulator, target);
	assert.ok(!other.commands.some((c) => c.includes('enable-exclusive')));
});

test('Opera is told before its first start not to offer its night mode, by its own preference, and never to turn it on', async () => {
	const run = async (answer: (line: string) => string) => {
		const commands: string[] = [];
		const written: [string, string][] = [];
		await declineNightMode(
			{
				sh: async (args: string[]) => (commands.push(args.join(' ')), answer(args.join(' '))),
				write: async (path: string, text: string) => void written.push([path, text])
			},
			'com.opera.browser'
		);
		return { commands, written };
	};
	const prefs = '/data/data/com.opera.browser/shared_prefs';
	const fresh = await run((line) => {
		if (line === `su 0 ls ${prefs}`) throw Error('No such file or directory');
		return line.startsWith('su 0 stat') ? '10154:10154\n' : '';
	});
	assert.deepEqual(fresh.written, [['/data/local/tmp/opera-night-mode.xml', NO_NIGHT_MODE_OFFER]]);
	assert.deepEqual([...NO_NIGHT_MODE_OFFER.matchAll(/name="(\w+)" value="(\w+)"/g)].map((x) => x.slice(1)), [['onboarding_show', 'false']]);
	assert.deepEqual(fresh.commands.slice(1), [
		'su 0 stat -c %u:%g /data/data/com.opera.browser',
		`su 0 mkdir -p ${prefs}`,
		`su 0 cp /data/local/tmp/opera-night-mode.xml ${prefs}/night_mode.xml`,
		`su 0 chown -R 10154:10154 ${prefs}`,
		`su 0 chmod 771 ${prefs}`,
		`su 0 chmod 660 ${prefs}/night_mode.xml`,
		`su 0 restorecon -R ${prefs}`
	]);
	// Opera has one already (an emulator used before): left as it is.
	const used = await run(() => 'night_mode.xml\nother.xml\n');
	assert.deepEqual([used.commands, used.written], [[`su 0 ls ${prefs}`], []]);
	// Its password manager is off the same way, in its page engine's preferences.
	const passwords: string[] = [];
	const files: [string, string][] = [];
	const answer = (line: string) => (line.startsWith('su 0 stat') ? '10154:10154\n' : '');
	await declinePasswords(
		{ sh: async (args: string[]) => (passwords.push(args.join(' ')), answer(args.join(' '))), write: async (path: string, text: string) => void files.push([path, text]) },
		'com.opera.browser'
	);
	const engine = '/data/data/com.opera.browser/app_opera';
	assert.deepEqual(files, [['/data/local/tmp/opera-preferences.json', NO_PASSWORDS]]);
	assert.equal((JSON.parse(NO_PASSWORDS) as Record<string, unknown>).credentials_enable_service, false);
	assert.deepEqual(passwords.slice(2), [
		`su 0 mkdir -p ${engine}`,
		`su 0 cp /data/local/tmp/opera-preferences.json ${engine}/prefs.json`,
		`su 0 chown -R 10154:10154 ${engine}`,
		`su 0 chmod 771 ${engine}`,
		`su 0 chmod 660 ${engine}/prefs.json`,
		`su 0 restorecon -R ${engine}`
	]);
	// An image without root: the offer is closed when it comes, and provisioning goes on.
	const rootless = await run(() => {
		throw Error('/system/bin/sh: su: inaccessible or not found');
	});
	assert.deepEqual(rootless.written, []);
});
