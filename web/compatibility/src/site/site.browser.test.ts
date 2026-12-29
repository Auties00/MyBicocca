// The site with the page's real bundles in real browsers (headless Edge and Firefox through
// WebdriverIO): the injections run, errors the page throws reach `errors`, the probe calls the page's
// real `api`, a page the service worker keeps gets the settings of now, and a redeploy updates the
// worker. On a person's machine each browser's tests skip, with the reason, where it cannot be started
// (and those that need the real bundles with SITE_BUNDLE_STAND_IN=1); on CI that is a failure.
import assert from 'node:assert/strict';
import { after, before, describe, it, type TestContext } from 'node:test';
import { remote } from 'webdriverio';
import { ProbeError, type Site } from './contract.ts';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveWith } from './server.ts';
import { Recording } from './stream.ts';
import { bundles, makeBuilds, STAND_IN, VERSION } from './sampleBuilds.ts';

const builds = makeBuilds();
// A recording long enough that ffmpeg is still making it while a page asks for it: a request the site
// holds open for seconds, for the navigation that cuts it short.
const folder = mkdtempSync(join(tmpdir(), 'site-browser-'));
const recording = new Recording(join(folder, 'recording'), 3000);
let site: Site;

before(async () => {
	site = await serveWith({ probe: true }, { builds, bundle: await bundles(), recording });
});
after(async () => {
	await site.close();
	builds.remove();
	rmSync(folder, { recursive: true, force: true });
});

/**
 * The runner image's own driver, for WebdriverIO to use rather than download one: the test files run
 * at once, and two downloads to one place broke each other (`spawn ETXTBSY`, CI run 51314842555).
 */
function installed(variable: string, name: string) {
	const folder = process.env[variable];
	const binary = folder && join(folder, name + (process.platform === 'win32' ? '.exe' : ''));
	return binary && existsSync(binary) ? { binary } : {};
}

/**
 * The browsers, headless. Without the back/forward cache, a page left keeps nothing loading: its
 * requests are cut, as on browsers that do not keep such pages.
 */
const BROWSERS = [
	{
		name: 'Edge',
		capabilities: {
			browserName: 'MicrosoftEdge',
			'wdio:edgedriverOptions': installed('EDGEWEBDRIVER', 'msedgedriver'),
			'ms:edgeOptions': {
				args: ['--headless=new', '--no-first-run', '--disable-features=BackForwardCache']
			}
		}
	},
	{
		name: 'Firefox',
		capabilities: {
			browserName: 'firefox',
			'wdio:geckodriverOptions': installed('GECKOWEBDRIVER', 'geckodriver'),
			'moz:firefoxOptions': {
				args: ['-headless'],
				prefs: { 'browser.sessionhistory.max_total_viewers': 0 }
			}
		}
	}
] as const;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(test: () => boolean | Promise<boolean>, what: () => string, timeout = 15_000) {
	const end = Date.now() + timeout;
	while (!(await test())) {
		if (Date.now() > end) throw Error('Timed out waiting for ' + what());
		await pause(100);
	}
}

/** Waits until the page is controlled by its service worker, registered by the app on `?worker`. */
async function controlled(b: WebdriverIO.Browser) {
	await until(
		() => b.execute(() => !!navigator.serviceWorker.controller),
		() => 'the service worker to control the page'
	);
}

for (const { name, capabilities } of BROWSERS)
	describe(`in ${name}`, { timeout: 180_000 }, () => {
		let browser: WebdriverIO.Browser | undefined;
		let unavailable = '';

		before(async () => {
			try {
				browser = await remote({
					logLevel: 'error',
					capabilities: capabilities as unknown as WebdriverIO.Capabilities
				});
			} catch (error) {
				if (process.env.CI) throw error;
				unavailable = `${name} could not be started here: ` + String(error).split('\n')[0];
			}
		});
		after(async () => {
			await browser?.deleteSession().catch(() => {});
		});

		/** The browser, or undefined after skipping: none, or stand-in bundles where the real ones matter. */
		function edge(t: TestContext, real = false) {
			if (!browser) t.skip(unavailable);
			else if (real && STAND_IN)
				t.skip('stand-in bundles (SITE_BUNDLE_STAND_IN=1): the real ones are needed');
			else return browser;
			return undefined;
		}

		it('stops what a page asks of another host, whichever way, and says its address', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			// `.invalid` is no host anywhere: a way the guard misses still reaches nobody.
			const ways: Record<string, (at: string) => void> = {
				picture: (at) => void (new Image().src = at),
				markup: (at) => document.body.insertAdjacentHTML('beforeend', `<img src="${at}">`),
				background: (at) => void (document.body.style.backgroundImage = `url(${at})`),
				import: (at) => document.head.insertAdjacentHTML('beforeend', `<style>@import url(${at});</style>`),
				font: (at) => {
					document.head.insertAdjacentHTML('beforeend', `<style>@font-face{font-family:away;src:url(${at})}</style>`);
					document.body.insertAdjacentHTML('beforeend', '<p style="font-family:away">away</p>');
				},
				script: (at) => void (document.head.append(Object.assign(document.createElement('script'), { src: at }))),
				frame: (at) => document.body.insertAdjacentHTML('beforeend', `<iframe src="${at}"></iframe>`),
				'picture in a frame': (at) => document.body.insertAdjacentHTML('beforeend', `<iframe srcdoc="<img src='${at}'>"></iframe>`),
				video: (at) => document.body.insertAdjacentHTML('beforeend', `<video src="${at}"></video>`),
				fetch: (at) => void fetch(at).catch(() => {}),
				xhr: (at) => {
					const asked = new XMLHttpRequest();
					asked.open('GET', at);
					asked.send();
				},
				beacon: (at) => void navigator.sendBeacon(at),
				socket: (at) => void new WebSocket(at.replace('https', 'wss')),
				'worker of a blob': (at) =>
					void new Worker(URL.createObjectURL(new Blob([`fetch('${at}').catch(() => {})`], { type: 'text/javascript' }))),
				form: (at) => {
					document.body.insertAdjacentHTML('beforeend', `<form action="${at}" method="post"></form>`);
					document.forms[document.forms.length - 1]!.submit();
				},
				link: (at) => {
					document.body.insertAdjacentHTML('beforeend', `<a href="${at}" target="_blank">away</a>`);
					[...document.links].at(-1)!.click();
				},
				window: (at) => void window.open(at)
			};
			await b.url(site.url('demo', '__ci/blank'));
			for (const [way, ask] of Object.entries(ways)) {
				site.reset();
				await b.url(site.url('demo', '__ci/blank'));
				const address = `https://${way.replaceAll(' ', '-')}.invalid/away`;
				// Firefox also throws where it stops a form.
				await b.execute(ask, address).catch(() => {});
				await until(
					() => site.errors.some((error) => /asked another host, stopped: (https|wss):/.test(error) && error.includes(new URL(address).host)),
					() => `${way}: ${address} among ${JSON.stringify(site.errors)}`
				);
			}
		});

		it('stops what the service worker and a worker it serves ask of another host', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			await b.url(site.url('demo', '/?worker'));
			await controlled(b);
			site.reset();
			await b.execute(() => navigator.serviceWorker.controller!.postMessage('away'));
			await until(
				() => site.errors.some((error) => error.includes('https://service-worker.invalid')),
				() => 'the service worker among ' + JSON.stringify(site.errors)
			);
			await b.execute(() => void new Worker('/kept/worker.js'));
			await until(
				() => site.errors.some((error) => error.includes('https://worker.invalid')),
				() => 'the worker among ' + JSON.stringify(site.errors)
			);
			// Its shell, kept: the policy is kept with it.
			site.network = 'offline';
			await b.url(site.url('demo', '/kept'));
			await b.execute(() => void (new Image().src = 'https://offline.invalid/away'));
			await until(
				() => site.errors.some((error) => error.includes('https://offline.invalid')),
				() => 'the kept page among ' + JSON.stringify(site.errors)
			);
			site.reset();
			// The tests after it start without a worker.
			await b.execute(() => navigator.serviceWorker.getRegistration().then((registration) => registration?.unregister()));
			await b.url(site.url('demo', '__ci/blank'));
		});

		it('shows a plain picture of the site for one of the known hosts', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '__ci/blank'));
			const shown = await b.execute(
				(addresses: string[]) =>
					Promise.all(
						addresses.map(async (address, i) => {
							const image = new Image();
							// Both ways a component sets it.
							if (i % 2) image.setAttribute('src', address);
							else image.src = address;
							await image.decode();
							return [new URL(image.src).pathname, image.naturalWidth, image.naturalHeight];
						})
					),
				[
					'https://static.affluences.media/sites-pictures/sites/a.jpeg',
					'https://unibicocca.compasscloud.it/images/piatti/a_thumb.jpg',
					'https://github.com/a.png?size=80',
					'https://cdnapisec.kaltura.com/p/1/thumbnail/entry_id/a/width/640'
				]
			);
			assert.deepEqual(shown, [
				['/__ci/outside/static.affluences.media/sites-pictures/sites/a.jpeg', 1200, 800],
				['/__ci/outside/unibicocca.compasscloud.it/images/piatti/a_thumb.jpg', 200, 150],
				['/__ci/outside/github.com/a.png', 80, 80],
				['/__ci/outside/cdnapisec.kaltura.com/p/1/thumbnail/entry_id/a/width/640', 640, 360]
			]);
			assert.deepEqual(site.errors, []);
		});

		it('runs the setup and the page bundle in every document', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			for (const url of [site.url('demo', '/'), site.url('prod', '__ci/blank')]) {
				await b.url(url);
				const seen: unknown[] = await b.execute((): unknown[] => [
					typeof window.__ci,
					window.__ciSetup?.build,
					window.__ciSetup?.now,
					Array.isArray(window.__ciTrace),
					window.__ci?.url()
				]);
				const build = url.includes(String(site.demo)) ? 'demo' : 'prod';
				assert.deepEqual(seen, ['object', build, build === 'demo' ? site.now : false, true, url]);
			}
		});

		it('collects what the page throws and logs', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '__ci/blank'));
			// From a script of the page's own: what WebDriver runs throws as a muted "Script error.".
			await b.execute(() => {
				const script = document.createElement('script');
				script.textContent =
					"setTimeout(function () { throw new Error('thrown in the page'); });" +
					"console.error(new Error('logged in the page'));";
				document.head.append(script);
			});
			await until(
				() => site.errors.length >= 2,
				() => 'two reports, with ' + site.errors.join('; ')
			);
			const all = site.errors.join('\n');
			assert.ok(
				site.errors.some((e) =>
					/^#\d+ exception: .*thrown in the page \(\/__ci\/blank, \d+ ms\)/.test(e)
				),
				all
			);
			assert.ok(
				site.errors.some((e) => /^#\d+ console: /.test(e) && e.includes('logged in the page')),
				all
			);
			site.reset();
		});

		it('calls the page’s api over the probe, following navigations', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			const probe = site.probe!;
			let generation = probe.generation;
			const first = site.url('demo', '__ci/reset');
			await b.url(first);
			await probe.next(generation, 15_000);
			assert.equal(await probe.call('url', []), first);
			assert.equal(await probe.call('seek', [{ css: '#nothing-here' }]), 'missing');

			generation = probe.generation;
			const second = site.url('prod', '__ci/blank');
			await b.url(second);
			await probe.next(generation, 15_000);
			assert.equal(await probe.call('url', []), second);
		});

		it('places a dialog within the part Firefox shows of a page it enlarged, in the page elsewhere', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			await b.url(site.url('demo', '__ci/blank'));
			await b.execute(() => {
				const dialog = document.createElement('dialog');
				dialog.innerHTML = '<h2>Scegli un PIN</h2><label>PIN <input></label><button>Annulla</button>';
				document.body.append(dialog);
				dialog.showModal();
			});
			/** The page enlarged, the part of it shown at `top`, and the dialog `below` px under that, as the app puts it. */
			const at = async (top: number, below = 16, width = 200) =>
				JSON.parse(
					await b.execute(
						(top: number, below: number, width: number) => {
							for (const [key, value] of Object.entries({ width, offsetLeft: 70, offsetTop: top }))
								Object.defineProperty(window.visualViewport!, key, { configurable: true, value });
							document
								.querySelector('dialog')!
								.setAttribute(
									'style',
									`--visible-left: 70px; --visible-top: ${top}px; position: fixed; inset: auto; top: ${top + below}px; left: 86px; margin: 0`
								);
							return window.__ci!.dialogPlaces();
						},
						top,
						below,
						width
					)
				) as [unknown[], unknown[], boolean];
			const firefox = name === 'Firefox';
			const [first, second] = [await at(198), await at(72)];
			assert.equal(first[0].length, 5, 'the dialog, its heading, label, field and button');
			assert.equal(first[2], firefox);
			assert[firefox ? 'deepEqual' : 'notDeepEqual'](second[0], first[0], 'the part shown moved and the dialog with it');
			assert.equal(/--visible-/.test(String(first[1][0])), !firefox, 'where that part is, left out of the style');
			assert.notDeepEqual((await at(72, 20))[0], first[0], 'the dialog moved within it');
			// A dialog that doesn't follow the zoom, between `--vv-top` and `--vv-bottom` in whole pixels.
			const between = async (top: number, more = 0, follows = false) =>
				JSON.parse(
					await b.execute(
						(top: number, more: number, follows: boolean) => {
							const parts = { width: 200, height: 300, offsetLeft: 70, offsetTop: top };
							for (const [key, value] of Object.entries(parts))
								Object.defineProperty(window.visualViewport!, key, { configurable: true, value });
							const [above, under] = [top, innerHeight - top - 300].map(Math.round);
							document.documentElement.style.setProperty('--vv-top', above + 'px');
							document.documentElement.style.setProperty('--vv-bottom', under + 'px');
							const dialog = document.querySelector('dialog')!;
							dialog.toggleAttribute('data-zoomed', follows);
							dialog.setAttribute(
								'style',
								`position: fixed; inset: auto; top: ${400 + (above - under) / 2 + more}px; left: 86px; margin: 0`
							);
							return window.__ci!.dialogPlaces();
						},
						top,
						more,
						follows
					)
				) as [unknown[], unknown[], boolean];
			const [told, after] = [await between(101.6), await between(40.47)];
			assert[firefox ? 'deepEqual' : 'notDeepEqual'](after[0], told[0], 'told in whole pixels, it stands where it stood');
			assert.notDeepEqual((await between(40.47, 0.5))[0], told[0], 'half a pixel of its own counts');
			assert.notDeepEqual((await between(40.47, 0, true))[0], told[0], 'one that follows knows the fraction');
			const whole = await b.execute(() => document.documentElement.clientWidth);
			const [here, there] = [await at(198, 16, whole), await at(72, 16, whole)];
			assert.equal(here[2], false, 'a page not enlarged');
			assert.notDeepEqual(there[0], here[0], 'counts where it is in the page');
		});

		it('connects the probe from the top document only, not from its frames', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			const probe = site.probe!;
			const before = probe.generation;
			const top = site.url('demo', '__ci/blank');
			await b.url(top);
			await probe.next(before, 15_000);
			const generation = probe.generation;
			await b.execute(
				() =>
					new Promise<boolean>((done) => {
						const frame = document.createElement('iframe');
						frame.onload = () => done(true);
						frame.src = '/__ci/reset';
						document.body.append(frame);
					})
			);
			await pause(500);
			assert.equal(probe.generation, generation, 'the frame did not connect');
			assert.equal(await probe.call('url', []), top);
		});

		it('drives a second tab beside its opener, and the opener after the tab closes', async (t) => {
			const b = edge(t, true);
			if (!b) return;
			const probe = site.probe!;
			const opener = site.url('demo', '__ci/blank');
			let generation = probe.generation;
			await b.url(opener);
			await probe.next(generation, 15_000);
			const openerId = probe.newest!;
			const handle = await b.getWindowHandle();
			generation = probe.generation;
			const second = site.url('prod', '__ci/reset');
			await b.newWindow(second);
			const tabHandle = (await b.getWindowHandles()).find((h) => h !== handle)!;
			await b.switchToWindow(tabHandle);
			await probe.next(generation, 15_000);
			const tabId = probe.newest!;
			assert.notEqual(tabId, openerId);
			await until(
				() => {
					const urls = new Map(probe.documents().map((d) => [d.id, d.url]));
					return urls.get(openerId) === opener && urls.get(tabId) === second;
				},
				() => 'both documents: ' + JSON.stringify(probe.documents())
			);
			assert.equal(await probe.call('url', [], 10_000, openerId), opener);
			assert.equal(await probe.call('url', [], 10_000, tabId), second);
			assert.equal(await probe.call('url', []), second, 'the newest by default');
			await b.closeWindow();
			await b.switchToWindow(handle);
			await until(
				() => !probe.documents().some((d) => d.id === tabId),
				() => 'the tab to leave: ' + JSON.stringify(probe.documents())
			);
			await assert.rejects(probe.call('url', [], 5000, tabId), (error: unknown) => {
				assert.ok(error instanceof ProbeError && error.kind === 'unloaded', String(error));
				return true;
			});
			assert.equal(probe.newest, openerId);
			assert.equal(await probe.call('url', []), opener);
		});

		it('does not count what a navigation cut short as errors', async (t) => {
			const b = edge(t);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '__ci/blank'));
			await b.execute(() => {
				fetch('/__ci/stream/x36xhzz.m3u8').catch(() => {});
			});
			await pause(300);
			await b.url(site.url('demo', '__ci/reset'));
			// Labelled by navigation where the new document was asked for first; Firefox may cut the old
			// page's requests before it asks. Neither is an error.
			await until(
				() =>
					site.requests.some((r) =>
						/ demo aborted( by navigation)? GET \/__ci\/stream\/x36xhzz\.m3u8$/.test(r)
					),
				() => 'the cut request: ' + site.requests.slice(-5).join('; ')
			);
			assert.deepEqual(site.errors, []);
			site.reset();
		});

		it('takes a script a navigation cut short mid-load as no error', async (t) => {
			const b = edge(t);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '__ci/blank'));
			site.network = 'slow';
			await b.execute(() => {
				const script = document.createElement('script');
				script.src = '/_app/immutable/entry/app.js?mid';
				document.head.append(script);
				setTimeout(() => (location.href = '/__ci/reset'), 100);
			});
			await until(
				() =>
					site.requests.some((r) =>
						/ demo aborted by navigation GET \/_app\/immutable\/entry\/app\.js\?mid$/.test(r)
					),
				() => 'the script cut by the navigation: ' + site.requests.slice(-5).join('; ')
			);
			assert.deepEqual(site.errors, []);
			site.reset();
		});

		it('takes a script the page gave up on without leaving as no error', async (t) => {
			const b = edge(t);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '__ci/blank'));
			site.network = 'slow';
			// No document follows, as when SvelteKit drops its preloads on a client-side navigation.
			await b.execute(() => {
				const script = document.createElement('script');
				script.src = '/_app/immutable/entry/app.js?dropped';
				document.head.append(script);
				setTimeout(() => window.stop(), 100);
			});
			await until(
				() =>
					site.requests.some((r) =>
						/ demo aborted GET \/_app\/immutable\/entry\/app\.js\?dropped$/.test(r)
					),
				() => 'the dropped script: ' + site.requests.slice(-5).join('; ')
			);
			await pause(2200);
			assert.deepEqual(site.errors, []);
			site.reset();
		});

		it('notes what the service worker does, and installs the update a redeploy serves', async (t) => {
			const b = edge(t);
			if (!b) return;
			site.reset();
			const settled = (said: () => string[]) =>
				said().some((note) => / demo install-settled( ×\d+.*)?$/.test(note));
			const first = site.listenToWorker();
			await b.url(site.url('demo', '?worker'));
			await controlled(b);
			await until(
				() => settled(first),
				() => 'the install to settle: ' + site.worker.join('; ')
			);
			const updated = site.listenToWorker();
			await site.redeploy();
			await b.execute(() =>
				navigator.serviceWorker.getRegistration().then((registration) => registration?.update())
			);
			await until(
				() => settled(updated),
				() => 'the update to install: ' + site.worker.join('; ')
			);
			const deployed = (await (await fetch(site.url('demo', '_app/version.json'))).json()) as {
				version: string;
			};
			assert.notEqual(deployed.version, VERSION);
			await until(
				() =>
					b
						.execute(() => caches.keys().then((names) => names.join(',')))
						.then((names) => names.includes(`shell-${deployed.version}`)),
				() => 'the new deploy’s cache'
			);
		});

		it('answers routes the service worker fetches for its page with the shell', async (t) => {
			const b = edge(t);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '?worker'));
			await controlled(b);
			// In Firefox the worker's fetch of a navigation says `Sec-Fetch-Dest: empty`.
			await b.url(site.url('demo', 'rooms/U-BERGAMO-0.AU.10'));
			assert.equal(await b.execute(() => document.querySelector('header')?.textContent), 'demo');
			assert.ok(
				site.requests.some((r) => / demo 200 GET \/rooms\/U-BERGAMO-0\.AU\.10$/.test(r)),
				site.requests.slice(-5).join('\n')
			);
			assert.deepEqual(site.errors, []);
		});

		it('gives a page the service worker kept the settings of now, offline', async (t) => {
			const b = edge(t);
			if (!b) return;
			site.reset();
			await b.url(site.url('demo', '?worker'));
			await controlled(b);
			site.language = 'en';
			site.now = 1_000_000;
			site.blockStorage = true;
			site.network = 'offline';
			// Reloaded as a person does: geckodriver's refresh command bypasses the service worker.
			await b.execute(() => {
				setTimeout(() => location.reload());
			});
			await until(
				() => b.execute(() => window.__ciSetup?.language === 'en').catch(() => false),
				() => 'the reloaded page'
			);
			const seen: unknown[] = await b.execute((): unknown[] => [
				window.__ciSetup?.language,
				window.__ciSetup?.now,
				window.__ciSetup?.blockStorage,
				document.querySelector('header')?.textContent
			]);
			assert.deepEqual(seen, ['en', 1_000_000, true, 'demo']);
			assert.ok(
				site.requests.some((r) => / demo cut GET \/\?worker$/.test(r)),
				'the page came from the worker’s cache'
			);
			site.reset();
		});
	});
