// Real Edge and Firefox, headless, against a tiny local site whose pages define their own minimal
// `window.__ci`. Run on a machine with both installed: node --test src/devices/desktop/device.browser.test.ts
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { DeviceDied, Unsupported, type CallOptions, type Device } from '../device.ts';
import type { CdpTarget } from './cdp.ts';
import { launch, policyCheck, type DesktopDevice, type DesktopTarget } from './device.ts';
import { typeIntoMarked, type InputWindow } from './input.ts';
import { serve, type TestSite } from './fixtures/site.ts';
import { childDrivers, killTree, listProcesses, processAt } from './processes.ts';

type State = {
	path: string;
	width: number;
	height: number;
	ratio: number;
	dark: boolean;
	reduced: boolean;
	forced: boolean;
	coarse: boolean;
	zone: string;
	font: number;
	tiny: number;
	clicks: number;
	trusted: number;
	keys: string;
	value: string;
	stored: string | null;
};

/** The test pages' own functions, beyond PageCore. */
function call<T>(
	device: Device,
	name: string,
	args: unknown[] = [],
	options?: CallOptions
): Promise<T> {
	return (device.call as unknown as (n: string, a: unknown[], o?: CallOptions) => Promise<T>)(
		name,
		args,
		options
	);
}
const state = (device: Device) => call<State>(device, 'state');

function isPng(image: Buffer) {
	return image.subarray(1, 4).toString() === 'PNG';
}

const cacheDir = resolve('results/wdio-cache');

/**
 * Where each system keeps the browser: a person's machine without it skips its tests. On CI nothing is
 * skipped: without Edge its start fails, and a missing Firefox is downloaded by WebdriverIO.
 */
const INSTALLED: Record<'msedge' | 'firefox', Partial<Record<NodeJS.Platform, string[]>>> = {
	msedge: {
		win32: [
			'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
			'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
		],
		linux: ['/usr/bin/microsoft-edge', '/usr/bin/microsoft-edge-stable'],
		darwin: ['/Applications/Microsoft Edge.app']
	},
	firefox: {
		win32: ['C:\\Program Files\\Mozilla Firefox\\firefox.exe'],
		linux: ['/usr/bin/firefox'],
		darwin: ['/Applications/Firefox.app']
	}
};
const missing = (browser: 'msedge' | 'firefox') =>
	!process.env.CI &&
	!(INSTALLED[browser][process.platform] ?? []).some((path) => existsSync(path));

for (const browser of ['msedge', 'firefox'] as const)
	describe(
		browser,
		{
			concurrency: false,
			timeout: 600_000
		},
		() => {
			// As a test of its own: `node --test` leaves a skipped `describe` out of its count.
			if (missing(browser))
				return void it('takes the device tests', { skip: `${browser} is not installed here` });

			let site: TestSite;
			let device: DesktopDevice;
			const target: DesktopTarget = {
				kind: 'desktop',
				runner: process.platform === 'win32' ? 'windows-2025' : process.platform === 'darwin' ? 'macos-26' : 'ubuntu-24.04',
				id: `local-${browser}`,
				reportOnly: false,
				browser,
				channel: 'stable',
				scale: 1
			};

			/** This machine's launch: headless, with the drivers kept between runs. */
			const local = () => ({ blank: site.url('/blank'), headless: true, cacheDir });

			before(async () => {
				site = await serve();
				device = await launch(target, local());
			});
			after(async () => {
				await device?.close();
				await site?.close();
			});

			it('says what it is', () => {
				assert.equal(device.info.platform, 'desktop');
				assert.equal(device.info.browser, browser);
				assert.match(device.info.browserVersion, /^\d+\./);
				assert.ok(device.window?.emulated);
			});

			it('calls the page, and asks the next document only when told to', async () => {
				await device.open(site.url('/page'));
				assert.equal(await device.call('url', []), site.url('/page'));
				// The page leaves for /next by itself while a call waits for an answer.
				await device.open(site.url('/leaving'));
				await assert.rejects(call(device, 'slow', [10_000]), /unloaded/);
				assert.equal(await device.call('url', [], { again: true }), site.url('/next'));
				await device.open(site.url('/leaving'));
				assert.equal(await call(device, 'slow', [10_000], { again: true }), '/next');
				await assert.rejects(
					call(device, 'slow', [3000], { timeout: 1000 }),
					/did not answer in 1000 ms/
				);
			});

			it('presses, fills and types with native input', async () => {
				await device.open(site.url('/page'));
				await device.press({ css: 'button', text: 'Vai' });
				await device.fill({ css: 'input' }, 'ciao');
				await device.key!('Enter');
				const after = await state(device);
				assert.equal(after.clicks, 1);
				assert.ok(after.trusted >= 2, 'the clicks are the browser’s own');
				assert.equal(after.value, 'ciao');
				assert.match(after.keys, /c,i,a,o,Enter,submit$/);
				await assert.rejects(device.press({ css: 'button', text: 'Nessuno' }), /missing/);
				const point = await device.locate({ css: '#go' });
				assert.ok(point.x > 0 && point.y > 0);
			});

			it('presses once a page that glides has come to rest, and one that never does as it is', async () => {
				await device.open(site.url('/gliding'));
				await device.press({ css: 'button' });
				assert.equal((await state(device)).clicks, 1);
				await device.open(site.url('/gliding-on'));
				await assert.rejects(device.press({ css: 'button' }), /its click reached .*, not the control .*the page had moved \d+ ms before the press$/);
				assert.equal((await state(device)).clicks, 0);
			});

			it('sizes the viewport smaller than a window can be, with its pixel ratio', async () => {
				await device.open(site.url('/page'));
				await device.window!.resize(390, 844, 2);
				let now = await state(device);
				assert.deepEqual([now.width, now.height, now.ratio], [390, 844, 2]);
				const picture = PNG.sync.read(await device.screenshot('viewport'));
				assert.deepEqual([picture.width, picture.height], [780, 1688]);
				await device.window!.resize(200, 80);
				now = await state(device);
				assert.deepEqual([now.width, now.height], [200, 80]);
			});

			it('applies settings and resets them', async () => {
				await device.open(site.url('/page'));
				await device.apply!({ colorScheme: 'dark', reducedMotion: true, timeZone: 'Asia/Tokyo' });
				let now = await state(device);
				assert.equal(now.path, '/page', 'still on the same page');
				assert.deepEqual([now.dark, now.reduced, now.zone], [true, true, 'Asia/Tokyo']);
				await device.apply!({ textScale: 1.5, pointer: 'coarse' });
				now = await state(device);
				assert.deepEqual([now.font, now.coarse, now.dark], [24, true, true]);
				await device.apply!({ textScale: 1, fontSize: 20 });
				now = await state(device);
				assert.equal(now.font, 20);
				await device.apply!({ zoom: 200 });
				await device.window!.resize(800, 600);
				now = await state(device);
				assert.deepEqual([now.width, now.height, now.ratio], [400, 300, 2]);
				await device.reset();
				await device.open(site.url('/page'));
				now = await state(device);
				assert.deepEqual(
					[now.dark, now.reduced, now.zone, now.font, now.coarse],
					[false, false, 'Europe/Rome', 16, false]
				);
			});

			it('refuses what a desktop browser cannot do as Unsupported, a skip', async () => {
				await assert.rejects(device.apply!({ desktopSite: false }), Unsupported);
			});

			it('takes each setting the way this browser can: at once, or by relaunching', async () => {
				await device.reset();
				await device.open(site.url('/page'));
				const launches = device.launches;
				const firefox = browser === 'firefox';
				await device.apply!({ colorScheme: 'dark', timeZone: 'Asia/Tokyo' });
				assert.equal(device.launches, launches, 'emulated, not relaunched');
				// Chromium emulates touch; Firefox 162's BiDi overrides no pointer: its prefs, at start.
				await device.apply!({ pointer: 'coarse' });
				assert.equal(device.launches, launches + (firefox ? 1 : 0));
				assert.equal((await state(device)).coarse, true);
				// Chromium sets the default size through CDP; Firefox reads it from its prefs at start.
				await device.apply!({ fontSize: 22 });
				assert.equal(device.launches, launches + (firefox ? 2 : 0));
				assert.equal((await state(device)).font, 22);
				const before = (await state(device)).tiny;
				await device.apply!({ minimumFontSize: 14 });
				assert.equal(device.launches, launches + (firefox ? 3 : 1), 'relaunched');
				const now = await state(device);
				assert.equal(now.path, '/page', 'on the same page');
				assert.ok(
					now.tiny > before,
					`a 6px text grows with a minimum size: ${before} → ${now.tiny}`
				);
				assert.deepEqual([now.dark, now.font], [true, 22], 'the other settings kept');
				await device.reset();
				await device.open(site.url('/page'));
				const reset = await state(device);
				assert.deepEqual([reset.font, reset.tiny <= before, reset.dark], [16, true, false]);
			});

			it('takes pictures of the viewport and of the screen', async () => {
				await device.open(site.url('/page'));
				await device.window!.resize(500, 400);
				const viewport = await device.screenshot('viewport');
				const screen = await device.screenshot('screen');
				assert.ok(isPng(viewport) && isPng(screen));
				assert.equal(PNG.sync.read(viewport).width, 500);
			});

			it('leases a device that throws once abandoned', async () => {
				const lease = device.lease();
				await lease.open(site.url('/page'));
				assert.equal(await lease.call('url', []), site.url('/page'));
				lease.abandon();
				await assert.rejects(lease.call('url', []), /abandoned/);
				await assert.rejects(lease.window!.resize(400, 400), /abandoned/);
				await assert.rejects(lease.reset(), /abandoned/);
				assert.equal(lease.window!.emulated, true);
				assert.equal(await device.call('url', []), site.url('/page'));
			});

			it('stops an abandoned lease’s call at once, holding nothing', async () => {
				await device.open(site.url('/page'));
				const lease = device.lease();
				const running = call(lease, 'slow', [60_000], { timeout: 120_000 });
				await delay(1000);
				const abandoned = Date.now();
				lease.abandon();
				await assert.rejects(running);
				assert.ok(Date.now() - abandoned < 10_000, 'the call ended with the lease');
				const started = Date.now();
				assert.equal(await device.call('url', []), site.url('/page'));
				assert.ok(Date.now() - started < 5000, 'the browser answers the next scenario at once');
			});

			it('names and closes windows other than the page’s', async () => {
				await device.reset();
				await device.open(site.url('/page'));
				assert.deepEqual(await device.popups!.windows(), []);
				await device.press({ css: '#open' });
				let others: string[] = [];
				for (let i = 0; i < 20 && !others.length; i++) {
					await delay(250);
					others = await device.popups!.windows();
				}
				assert.equal(others.length, 1);
				assert.match(others[0]!, /\/blank/);
				const answered = await device.popups!.answer();
				assert.equal(answered.length, 1);
				assert.deepEqual(await device.popups!.windows(), []);
				assert.equal(await device.call('url', []), site.url('/page'));
			});

			it('prints the page as PDF', async () => {
				await device.open(site.url('/page'));
				const pdf = await device.print!();
				assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
			});

			if (browser === 'msedge') {
				it('ends the driver of a start that fails', async (t) => {
					const drivers = async () => childDrivers(await listProcesses()).map((p) => p.pid);
					const before = new Set(await drivers());
					// Kept out of the log, where they would read as a browser that did not start.
					const warned = t.mock.method(console, 'warn', () => {});
					await assert.rejects(
						launch(
							{ ...target, id: `${target.id}-broken` },
							{
								...local(),
								installed: { binary: 'C:\\no-such-folder\\msedge.exe' }
							}
						),
						/session not created/
					);
					assert.deepEqual(
						warned.mock.calls.map((call) => String(call.arguments[0]).split(':')[0]),
						[1, 2, 3].map((attempt) => `msedge did not start, attempt ${attempt}`)
					);
					assert.deepEqual(
						(await drivers()).filter((pid) => !before.has(pid)),
						[]
					);
				});

				it('opens a page only once its scripts can run, also when the driver answers before', async () => {
					// The suite's own `Page.navigate` answers at the page's change, as chromedriver now and
					// then does; sent through the driver, it would wait for the page after it.
					const own = device as unknown as {
						live(): WebdriverIO.Browser;
						devtools(): Promise<CdpTarget>;
					};
					const [s, target] = [own.live(), await own.devtools()];
					const before = Object.getOwnPropertyDescriptor(s, 'navigateTo');
					const early = async (url: string) =>
						void (await target.send('Page.navigate', { url }, 10_000));
					Object.defineProperty(s, 'navigateTo', { configurable: true, value: early });
					try {
						await device.open(site.url('/late'));
						assert.equal(await device.call('url', []), site.url('/late'));
					} finally {
						if (before) Object.defineProperty(s, 'navigateTo', before);
						else delete (s as { navigateTo?: unknown }).navigateTo;
					}
				});

				it('slows the CPU', async () => {
					await device.open(site.url('/page'));
					// The fastest of three runs each way: other work on the machine only ever slows a run.
					const fastest = async () => {
						const runs: number[] = [];
						for (let i = 0; i < 3; i++) runs.push(await call<number>(device, 'spin'));
						return Math.min(...runs);
					};
					const normal = await fastest();
					await device.cpu!(6);
					// The renderer takes the new rate within a moment.
					await delay(1000);
					const slow = await fastest();
					await device.cpu!(1);
					assert.ok(slow > normal * 2, `${slow} ms slowed, ${normal} ms normal`);
				});

				it('reads its own pages', async () => {
					await device.open(site.url('/page'));
					const version = await device.inspect!('edge://version');
					assert.ok(version.includes(device.info.browserVersion), version.slice(0, 300));
					const policy = await device.inspect!('edge://policy');
					assert.ok(policy.length > 20, policy);
					assert.equal(await device.call('url', []), site.url('/page'), 'the page’s tab is back');
				});

				it('opens an installed app window, leased with the lease that asked', async () => {
					const lease = device.lease();
					const app = await lease.install!(site.url('/page'));
					assert.equal(await app.call('url', []), site.url('/page'));
					lease.abandon();
					await assert.rejects(app.call('url', []), /abandoned/);
					await device.reset();
					assert.equal(await device.call('url', []), site.url('/blank'));
				});

				it('says a page that stopped answering is a dead browser, not a slow call', async () => {
					await device.open(site.url('/page'));
					await assert.rejects(call(device, 'freeze', [], { timeout: 2000 }), DeviceDied);
					await device.restart();
					assert.equal(await device.call('url', []), site.url('/blank'));
				});
			}

			it('renders at the system scaling the target asks for, and checks it at start', async () => {
				const scaled = await launch({ ...target, id: `${target.id}-125`, scale: 1.25 }, local());
				try {
					await scaled.open(site.url('/page'));
					assert.equal((await state(scaled)).ratio, 1.25);
					assert.match(scaled.info.screen, /at 125%.*at 1\.25/);
				} finally {
					await scaled.close();
				}
			});

			it('checks the policies on its own, failing only that check where none are active (here)', async () => {
				const launches = device.launches;
				await device.restart();
				assert.equal(
					device.launches,
					launches + 1,
					'a start reads no policies, and does not fail on them'
				);
				const check = policyCheck(device)!;
				await assert.rejects(
					check(),
					/does not show these policies active: .*PasswordManagerEnabled/
				);
				await device.open(site.url('/page'));
				assert.equal(await device.call('url', []), site.url('/page'), 'the browser goes on');
			});

			it('fails a call at once while a dialog is open, naming it, and goes on once it is answered', async () => {
				// What the restarts before left to report (Edge's first-run tabs on a fresh profile) is
				// answered first: the answer below names the dialog alone.
				await device.popups!.answer();
				await device.open(site.url('/page'));
				await device.press({ css: '#alert' });
				await delay(1000);
				const started = Date.now();
				await assert.rejects(device.call('url', []), (error: Error) => {
					assert.equal(error.name, 'DialogOpen');
					assert.match(error.message, /dialog is open.*Ciao/);
					return true;
				});
				assert.ok(Date.now() - started < 15_000, 'not after a timeout');
				assert.equal(await device.alive(), true, 'the browser is alive');
				assert.deepEqual(await device.popups!.answer(), ['dialog "Ciao"']);
				assert.equal(await device.call('url', []), site.url('/page'));
			});

			it('describes its screen once, however often it is relaunched', async () => {
				const first = device.info.screen;
				assert.equal(first.match(/, screen /g)?.length, 1, first);
				await device.reopen(site.url('/page'));
				await device.reopen(site.url('/page'));
				assert.equal(device.info.screen, first);
			});

			it('reloads as the reload button does: offline, the service worker answers', async () => {
				await device.open(site.url('/sw-page'));
				let controlled = false;
				for (let i = 0; i < 50 && !controlled; i++) {
					await delay(200);
					controlled = await call<boolean>(device, 'controlled', [], { again: true });
				}
				assert.ok(controlled, 'the worker controls the page');
				site.offline = true;
				try {
					await device.reload();
					assert.equal(await device.call('url', [], { again: true }), site.url('/sw-page'));
					assert.equal(await call<boolean>(device, 'controlled'), true);
				} finally {
					site.offline = false;
				}
			});

			it('gives the tab the page opened last, found by what came after the press, as its own window', async () => {
				await device.reset();
				await device.open(site.url('/page'));
				await device.press({ css: '#open' });
				const first = await device.opened!();
				assert.equal(await first.call('url', []), site.url('/blank'));
				assert.match(first.info.screen, /opened tab/);
				assert.doesNotMatch(first.info.screen, /installed app/);
				// A second tab: the newest is the one the last press opened, whatever its handle.
				await device.press({ css: '#open2' });
				const second = await device.opened!();
				assert.equal(await second.call('url', []), site.url('/next'));
				assert.deepEqual(await device.popups!.windows(), [], 'its own windows are no popups');
				assert.deepEqual(await device.popups!.answer(), [], 'and are not closed as popups');
				assert.equal(await first.alive(), true);
				await device.reset();
				assert.deepEqual(
					[await first.alive(), await second.alive()],
					[false, false],
					'reset closes them'
				);
				await assert.rejects(first.call('url', []));
			});

			it('presses what closes its own tab, and goes on in the page that opened it', async () => {
				await device.open(site.url('/opener'));
				await device.press({ css: 'button' });
				const tab = await device.opened!();
				await tab.press({ css: 'button' });
				for (const end = Date.now() + 5000; (await tab.alive()) && Date.now() < end; ) await new Promise((done) => setTimeout(done, 100));
				assert.equal(await tab.alive(), false);
				await device.press({ css: 'button' });
				assert.equal((await state(device)).clicks, 2);
				await device.reset();
			});

			it('types into a control in a frame with Element Send Keys (as for Safari)', async () => {
				await device.open(site.url('/framed'));
				await call(device, 'markFramed');
				// The desktop device is its windows' InputWindow; Safari types this way on its own.
				assert.equal(await typeIntoMarked(device as unknown as InputWindow, 'ciao'), true);
				assert.equal(await call(device, 'framedValue'), 'ciao');
				assert.equal(await device.call('url', []), site.url('/framed'), 'back in the page');
			});

			it('reopens with the same profile', async () => {
				await device.open(site.url('/page'));
				await call(device, 'store', ['kept']);
				await device.reopen(site.url('/page'));
				assert.equal((await state(device)).stored, 'kept');
			});

			it('replaces its tab: the old one closed, the browser and its storage still there', async () => {
				await device.reset();
				await device.open(site.url('/page'));
				await call(device, 'store', ['kept']);
				const pid = await device.browserPid();
				await device.replaceTab!(site.url('/blank'));
				assert.equal(await device.call('url', []), site.url('/blank'));
				assert.deepEqual(await device.popups!.windows(), [], 'the old tab is closed');
				assert.equal(await device.browserPid(), pid, 'the same browser');
				await device.open(site.url('/page'));
				assert.equal((await state(device)).stored, 'kept');
			});

			it('says it died when its browser is killed, and restarts', async () => {
				await device.open(site.url('/page'));
				await call(device, 'store', ['kept']);
				assert.equal((await state(device)).stored, 'kept');
				const pid = await device.browserPid();
				assert.ok(pid, 'the browser’s process is known');
				const list = await listProcesses();
				killTree(processAt(pid, list), () => true, list);
				for (const until = Date.now() + 15_000; await device.alive(); ) {
					assert.ok(Date.now() < until, 'the browser still answers 15 s after it was killed');
					await delay(200);
				}
				await assert.rejects(device.call('url', []), DeviceDied);
				assert.equal(await device.alive(), false);
				await device.restart();
				assert.equal(await device.alive(), true);
				assert.equal(await device.call('url', []), site.url('/blank'));
				assert.equal((await state(device)).stored, null, 'a fresh profile');
			});
		}
	);
