// The parts of the device that run without an emulator: the marker search off the main thread
// (with its timings), leases stopping work already started, quoting for the device shell, the
// manifest check for Trichrome builds, and film names after a restart.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import type { Device } from '../device.ts';
import { findMarkers } from '../native.ts';
import { inputText, installArgs, quote } from './adb.ts';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { joinFilms, partOf } from './films.ts';
import { Abandoned, checkLease, guarded, lease, sameLease } from './lease.ts';
import { cropOff, drawingOff, findMarkersOff, markersGoneOff, stopMarkers } from './markers.ts';
import { BROWSER_PAGE_TEXT, ONE_WINDOW, orientationOf, unsupported } from './device.ts';
import { CheckedTarget } from '../../config/schema.ts';
import { unreadFlags } from './index.ts';
import { Claims, ProbeChannel, openedDocument, successor } from './page.ts';
import { ProbeError, type Probe } from '../../site/contract.ts';
import { chromiumFlags, type AndroidTarget } from './browsers.ts';
import { staticLibraries } from './provision.ts';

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
	assert.deepEqual(await findMarkersOff(Buffer.from(png)), findMarkers(png));
	assert.deepEqual(await findMarkersOff(Buffer.from(png), { at: { x: 410, y: 1190 }, radius: 120 }), { found: { x: 400, y: 1200 } });
	assert.equal(await markersGoneOff(Buffer.from(png), { at: { x: 400, y: 1200 }, radius: 140 }), false);
	// A copy elsewhere says nothing about whether this control's markers are gone.
	assert.equal(await markersGoneOff(screen(1080, 2340, [[400, 300]]), { at: { x: 400, y: 1800 }, radius: 140 }), true);
});

test('the event loop keeps running while a screenshot is searched', async () => {
	const png = screen(1440, 3200, []);
	await findMarkersOff(Buffer.from(png)); // the worker started
	let last = performance.now(),
		gap = 0;
	const timer = setInterval(() => {
		const now = performance.now();
		gap = Math.max(gap, now - last);
		last = now;
	}, 5);
	const start = performance.now();
	await findMarkersOff(png);
	const took = performance.now() - start;
	clearInterval(timer);
	// On the main thread the search would hold the loop for all of it; here timers still fire.
	assert.ok(gap < 120, `the longest stall was ${gap.toFixed(0)} ms of ${took.toFixed(0)} ms`);
});

test('timings of the marker search (main thread, for the report)', (t) => {
	const timings: string[] = [];
	for (const [w, h] of [
		[1080, 2340],
		[1440, 3200]
	]) {
		const png = screen(w, h, [[w / 2, h / 2]]);
		const time = (work: () => void) => {
			const start = performance.now();
			for (let i = 0; i < 3; i++) work();
			return ((performance.now() - start) / 3).toFixed(0);
		};
		const decode = time(() => PNG.sync.read(png));
		const near = time(() => findMarkers(png, { at: { x: w / 2, y: h / 2 }, radius: 150 }));
		const whole = time(() => findMarkers(png));
		timings.push(`${w}×${h}: decode ${decode} ms, near search ${near} ms, whole screen ${whole} ms`);
	}
	t.diagnostic(timings.join('; '));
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

test('a film recorded in parts (a restart in the middle) is joined into the one file, parts deleted', async () => {
	const ffmpeg = createRequire(import.meta.url)('ffmpeg-static') as string;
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
		kind: 'android', runner: 'ubuntu-latest', id: 'android-test', browser: 'chrome', chrome: 'pinned', api: '35',
		family: 'phone', image: 'playstore', device: 'pixel_5', screens: [{ text: 1, dark: false, turned: false }]
	}) as AndroidTarget;
	const all = chromiumFlags('chrome');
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

test('the WebView test app says it cannot open a second window', () => {
	assert.match(ONE_WINDOW, /cannot open a second window: multiple windows are not enabled/);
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
