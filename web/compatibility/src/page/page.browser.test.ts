// The page's bundles in real browsers, against small fixtures served the way the site serves the app:
// `__ciSetup`, the setup bundle and the page bundle injected at the top of every document, errors
// collected at ERROR_PATH, axe-core at AXE_PATH. Every call goes through `window.__ci.<name>`, as
// Device.call does.
//
// PAGE_BROWSERS picks the browsers (comma-separated WebDriver names); the default is the installed
// Edge and Firefox, whose drivers WebdriverIO fetches to match. `msedge,firefox,chrome` runs all three.
// The fixtures are drawn in the machine's own fonts, and two browsers of one machine may take different
// ones: a test that needs a box narrower or wider than a word measures the word first.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { remote } from 'webdriverio';
import { createBirpc } from 'birpc';
import { WebSocketServer, type WebSocket } from 'ws';
import { bundle } from '../site/bundle.ts';
import { walkDialog } from '../suite/focusWalk.ts';
import { RAISED } from '../suite/keyboardStuck.ts';
import { uiStrings } from '../site/strings.ts';
import { look } from '../devices/native.ts';
import { MARKERS, type Rect } from './contract.ts';
import type { PageApi } from './index.ts';
import {
	AXE_PATH,
	ERROR_PATH,
	BARE_TOO,
	DESKTOP_SITE_ZOOMED,
	NARROW_STRIP,
	PROBE_DOC_PARAM,
	PROBE_PATH,
	UI_STRINGS_PATH,
	type ErrorReport,
	type SetupOptions
} from './options.ts';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const WEB = join(import.meta.dirname, '../../..');
/** The part of a component of the app that styles it, as a plain style sheet. */
const styleOf = async (component: string) =>
	/<style>([^]*)<\/style>/.exec(await readFile(join(WEB, 'apps/consumer/src/lib', component), 'utf8'))![1]!.replace(/:global\((.*?)\)/g, '$1');
/** Tuesday, 27 October 2026 at 10:15 in Rome. */
const FIXED = Date.parse('2026-10-27T10:15:00+01:00');


/** The test site: fixtures with the bundles injected, errors collected, axe served. */
async function serve() {
	const [page, setup] = await Promise.all([bundle('page'), bundle('setup')]);
	const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
	const strings = JSON.stringify(await uiStrings());
	const site = {
		options: {} as Partial<SetupOptions>,
		errors: [] as ErrorReport[],
		port: 0,
		server: undefined as unknown as Server,
		/** Probe connections, newest last, with the origin each came from. */
		probes: [] as { socket: WebSocket; origin: string | undefined; doc: string | null }[],
		/** How the probe server treats a connection right after accepting it. */
		probeMode: 'keep' as 'keep' | 'refuse' | 'drop',
		/** Whether UI_STRINGS_PATH is served. */
		strings: true
	};
	const script = (code: string) => '<script>' + code.replace(/<\/script/gi, '<\\/script') + '</script>';
	site.server = createServer(async (req, res) => {
		const path = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
		if (path === ERROR_PATH && req.method === 'POST') {
			let body = '';
			for await (const part of req) body += part;
			site.errors.push(JSON.parse(body) as ErrorReport);
			return res.writeHead(204).end();
		}
		if (path === AXE_PATH) return res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(axe);
		if (path === UI_STRINGS_PATH)
			return site.strings
				? res.writeHead(200, { 'Content-Type': 'application/json' }).end(strings)
				: res.writeHead(404).end();
		// The university stand-in, as the setup's reroute reaches it: what arrived, echoed.
		if (path.startsWith('/relay/')) {
			let body = '';
			for await (const part of req) body += part;
			return res
				.writeHead(200, { 'Content-Type': 'application/json' })
				.end(JSON.stringify({ method: req.method, url: req.url, body, test: req.headers['x-test'] ?? null }));
		}
		const name = /^\/fixtures\/([\w-]+\.html)$/.exec(path)?.[1];
		if (!name) return res.writeHead(404).end();
		const html = await readFile(join(FIXTURES, name), 'utf8');
		// `?twice`: the page bundle injected twice, as a server's double injection would.
		const twice = (req.url ?? '').includes('twice');
		// `?nosetup`: no options, as in a document the server did not serve.
		const options = (req.url ?? '').includes('nosetup') ? '' : script('window.__ciSetup = ' + JSON.stringify(site.options));
		const injected =
			options +
			script(setup) +
			script(page) +
			(twice ? script(page) : '');
		res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
		const whole = html.replace('<head>', () => '<head>' + injected);
		// `?halves`: what follows the heading comes later, as over a slow network.
		if ((req.url ?? '').includes('halves')) {
			const cut = whole.indexOf('</h1>') + '</h1>'.length;
			res.write(whole.slice(0, cut));
			await delay(700);
			return res.end(whole.slice(cut));
		}
		return res.end(whole);
	});
	site.server.listen(0, '127.0.0.1');
	await once(site.server, 'listening');
	site.port = (site.server.address() as AddressInfo).port;
	// The probe's server half as the site runs it: loopback origins only.
	const probes = new WebSocketServer({
		server: site.server,
		path: PROBE_PATH,
		verifyClient: ({ origin }: { origin?: string }) => origin === `http://127.0.0.1:${site.port}`
	});
	probes.on('connection', (socket, req) => {
		site.probes.push({
			socket,
			origin: req.headers.origin,
			doc: new URL(req.url ?? '', 'http://127.0.0.1').searchParams.get(PROBE_DOC_PARAM)
		});
		// As the site refuses a document id it no longer takes, or a connection lost at once.
		if (site.probeMode === 'refuse') socket.close(4001, 'refused');
		if (site.probeMode === 'drop') socket.close(1011, 'dropped');
	});
	return site;
}

/** Where each marker colour is drawn in a PNG, in its pixels: the middle of each colour's pixels. */
function markersIn(png: Buffer) {
	const { width, height, data } = PNG.sync.read(png);
	const colours = MARKERS.map((hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)));
	const found = colours.map(() => ({ x: 0, y: 0, count: 0 }));
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++) {
			const i = 4 * (y * width + x);
			colours.forEach(([r, g, b], k) => {
				if (Math.abs(data[i] - r) < 6 && Math.abs(data[i + 1] - g) < 6 && Math.abs(data[i + 2] - b) < 6) {
					found[k].x += x;
					found[k].y += y;
					found[k].count++;
				}
			});
		}
	return found.map((f) => (f.count ? { x: f.x / f.count, y: f.y / f.count, count: f.count } : null));
}

const browsers = (process.env.PAGE_BROWSERS ?? 'msedge,firefox').split(',').map((b) => b.trim()).filter(Boolean);

for (const browserName of browsers)
	describe('in ' + browserName, () => {
		let site: Awaited<ReturnType<typeof serve>>;
		let browser: WebdriverIO.Browser;

		before(async () => {
			site = await serve();
			browser = await remote({
				logLevel: 'error',
				capabilities: {
					browserName,
					// Drawn in software: a machine whose display sleeps gives the GPU path no frames.
					'goog:chromeOptions': { args: ['--headless=new', '--force-device-scale-factor=1', '--disable-gpu'] },
					'ms:edgeOptions': { args: ['--headless=new', '--force-device-scale-factor=1', '--disable-gpu'] },
					'moz:firefoxOptions': { args: ['-headless'], prefs: { 'layout.css.devPixelsPerPx': '1.0' } }
				}
			});
			await browser.setWindowSize(1024, 900);
			// The width sweep takes minutes on a slow browser, as Device.call allows it.
			await browser.setTimeout({ script: 300000 });
		});
		after(async () => {
			await browser?.deleteSession().catch(() => {});
			site?.server.close();
		});

		/** A function of `window.__ci`, by name, as Device.call reaches it. */
		const call = <K extends keyof PageApi>(name: K, ...args: Parameters<PageApi[K]>) =>
			browser.execute(
				'return window.__ci[arguments[0]].apply(null, arguments[1])',
				name,
				args
			) as Promise<Awaited<ReturnType<PageApi[K]>>>;

		async function open(fixture: string, options: Partial<SetupOptions> = {}, query = '') {
			site.options = options;
			site.errors.length = 0;
			await browser.url(`http://127.0.0.1:${site.port}/fixtures/${fixture}.html${query}`);
		}

		/** What a fixture wrote into its `#out` once it was done. */
		async function out(): Promise<Record<string, unknown>> {
			const element = browser.$('#out');
			await browser.waitUntil(async () => (await element.getText()) !== '', { timeout: 15000 });
			return JSON.parse(await element.getText()) as Record<string, unknown>;
		}

		async function screenshot() {
			return Buffer.from(await browser.takeScreenshot(), 'base64');
		}

		/** Asserts the three marks are drawn in order, top to bottom, inside `rect` and around `x`. */
		function assertMarks(png: Buffer, rect: Rect, x: number, scale: number) {
			const marks = markersIn(png);
			marks.forEach((mark, i) => {
				assert.ok(mark, `marker ${MARKERS[i]} drawn`);
				assert.ok(Math.abs(mark.x / scale - x) <= 2, `marker ${i} at x ${mark.x / scale}, not ${x}`);
				assert.ok(
					mark.y / scale >= rect.y && mark.y / scale <= rect.y + rect.height,
					`marker ${i} at y ${mark.y / scale}, outside ${rect.y}-${rect.y + rect.height}`
				);
			});
			assert.ok(marks[0]!.y < marks[1]!.y && marks[1]!.y < marks[2]!.y, 'top to bottom');
		}

		test("a catalogue row's button of other editions stands 12 px and more from the middle of the programme's link above it", async () => {
			await open('checks');
			const styles = await Promise.all([
				...['tokens.css', 'base.css'].map((file) => readFile(join(WEB, 'packages/styles/src', file), 'utf8')),
				...['ui/Pieces.svelte', 'features/elearning/components/catalog/SearchResults.svelte'].map(styleOf)
			]);
			const near: string[] = [];
			for (const text of [100, 112.5, 130, 200]) {
				const found = await browser.execute(
					async (html: string) => {
						const frame = document.createElement('iframe');
						frame.style.cssText = 'position: fixed; inset: 0 auto auto 0; border: 0; width: 320px; height: 300px';
						frame.srcdoc = html;
						await new Promise((loaded) => {
							frame.onload = loaded;
							document.body.append(frame);
						});
						const box = (css: string) => frame.contentDocument!.querySelector(css)!.getBoundingClientRect();
						const [link, button] = [box('.programme'), box('.editions-toggle')];
						frame.remove();
						return { below: button.top - (link.top + link.height / 2), under: button.left < link.right && button.bottom > link.bottom, high: button.height };
					},
					`<!doctype html><html style="font-size: ${text}%"><style>${styles.join('\n')}</style><body>
					<div class="texts" style="width: 150px"><span class="facts apart"><span class="pieces"><span class="run">
					<span class="piece"><span><a class="programme" href="#p">Informatica</a></span> </span>
					<span class="piece"><button type="button" class="editions-toggle">+1 altra edizione</button> </span></span></span></span></div>`
				);
				if (!found.under || found.below < 12 || found.high < 24) near.push(`text at ${text}%: ${JSON.stringify(found)}`);
			}
			assert.deepEqual(near, []);
		});

		test('the quiz’s bar shows its saving sign and its time whole beside a long name', async () => {
			await open('short');
			const styles = await Promise.all([
				...['tokens.css', 'base.css'].map((file) => readFile(join(WEB, 'packages/styles/src', file), 'utf8')),
				...['AttemptBar', 'SaveStatus', 'Timer'].map((name) => styleOf(`features/quiz/components/${name}.svelte`))
			]);
			const icon = '<svg viewBox="0 0 256 256" width="1.2em" height="1.2em"><path d="M0 0h256v256H0z"/></svg>';
			const long = 'Algoritmi e strutture dati: esercitazione sulla programmazione dinamica';
			const wrong: string[] = [];
			for (const state of ['saving', 'pending', 'offline', 'error'])
				for (const width of [320, 390])
					for (const text of [100, 200]) {
						const found = await browser.execute(
							async (html: string, width: number) => {
								const frame = document.createElement('iframe');
								frame.style.cssText = `position: fixed; inset: 0 auto auto 0; border: 0; width: ${width}px; height: 300px`;
								frame.srcdoc = html;
								await new Promise((loaded) => {
									frame.onload = loaded;
									document.body.append(frame);
								});
								const page = frame.contentDocument!;
								const box = (css: string) => page.querySelector(css)!.getBoundingClientRect();
								const [bar, name, sign, timer, clock] = ['.bar', '.name', '.save svg', '.timer', '.clock'].map(box) as DOMRect[];
								const padding = parseFloat(frame.contentWindow!.getComputedStyle(page.querySelector('.timer')!).paddingRight);
								frame.remove();
								return {
									sign: [sign!.width, sign!.height],
									beside: name!.right <= sign!.left && sign!.right <= timer!.left && timer!.right <= bar!.right,
									time: clock!.right <= timer!.right - padding + 0.5
								};
							},
							`<!doctype html><html style="font-size: ${text}%"><style>${styles.join('\n')}</style><body>
							<header class="bar"><button style="flex: none; width: 40px; height: 40px"></button>
							<div class="titles"><p class="course">${long}</p><p class="name">${long}</p></div>
							<span class="save ${state}" role="status">${icon}<span class="text">Non salvato</span>${state === 'error' ? '<button class="retry">Riprova</button>' : ''}</span>
							<span class="timer calm" role="timer">${icon}<span class="clock">29:46</span></span></header>`,
							width
						);
						if (found.sign.some((side) => Math.abs(side - 18) > 0.5) || !found.beside || !found.time)
							wrong.push(`${state}, ${width} px, text at ${text}%: ${JSON.stringify(found)}`);
					}
			assert.deepEqual(wrong, []);
		});

		test('seek finds the control a person would press', async () => {
			await open('controls');
			assert.equal(await call('seek', { css: 'button', text: 'save' }), 'found');
			// Of the two "Save" buttons, the visible one: its twin sits in a bar faded out.
			assert.equal(await call('exists', '#save[data-ci-target]'), true);
			assert.equal(await call('exists', '#twin[data-ci-target]'), false);
			assert.equal(await call('seek', { css: '#off' }), 'disabled');
			assert.equal(await call('exists', '[data-ci-target]'), false, 'an older mark is cleared');
			assert.equal(await call('seek', { css: '#nothing' }), 'missing');
			// A field the design draws itself is pressed through its label.
			assert.equal(await call('seek', { css: '#pick' }), 'found');
			assert.equal(await call('exists', '#pick-label[data-ci-target]'), true);
			// One out of reach is scrolled to.
			assert.equal(await call('seek', { css: '#far' }), 'found');
			const far = await call('target');
			assert.ok(far);
			assert.ok(far.rect.y >= 0 && far.rect.y + far.rect.height <= far.viewport.innerHeight, 'scrolled into view');
			// So is one whose middle is inside the window by less than a pixel.
			await browser.execute(() => {
				document.body.style.minHeight = '300vh';
				scrollTo(0, 0);
				const edge = Object.assign(document.createElement('button'), { id: 'edge', textContent: 'Edge' });
				edge.style.cssText = `position:absolute;box-sizing:border-box;z-index:9;left:0;height:40px;margin:0;top:${innerHeight - 20.4}px`;
				document.documentElement.append(edge);
			});
			assert.equal(await call('seek', { css: '#edge' }), 'found');
			const edge = await call('target');
			assert.ok(edge && edge.rect.y + edge.rect.height / 2 + 1 < edge.viewport.innerHeight, 'its middle in the window: ' + JSON.stringify(edge));
			await browser.execute(() => {
				document.getElementById('edge')!.remove();
				document.body.style.minHeight = '';
				scrollTo(0, 0);
			});
		});

		test('pressArm says where a click went that is not the marked control: the page moved under the finger', async () => {
			await open('controls');
			assert.equal(await call('seek', { css: '#save' }), 'found');
			// On the control: nothing to say.
			await call('pressArm');
			await browser.execute(() => document.querySelector<HTMLElement>('#save')!.click());
			assert.equal((await call('pressSeen'))?.away, null);
			// Where the finger came down: on the control, or on a layer laid over it (iOS 26's lost first tap is
			// made again only for the former, devices/ios/firstTap.ts).
			const down = (css: string) =>
				browser.execute((css) => {
					const at = document.querySelector<HTMLElement>('#save')!.getBoundingClientRect();
					const point = { bubbles: true, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2 };
					document.querySelector(css)!.dispatchEvent(new PointerEvent('pointerdown', point));
				}, css);
			await call('pressArm');
			await down('#save');
			assert.equal((await call('pressSeen'))?.downOnControl, true);
			await browser.execute(() => document.body.append(Object.assign(document.createElement('div'), { id: 'over-save', className: 'backdrop' })));
			await call('pressArm');
			await down('#over-save');
			assert.equal((await call('pressSeen'))?.downOnControl, false);
			await browser.execute(() => document.querySelector('#over-save')!.remove());
			// On a paragraph where the control stood a moment before (Firefox 122, CI run 51915312630).
			await call('pressArm');
			await browser.execute(() => {
				const text = Object.assign(document.createElement('p'), { id: 'moved-under', textContent: 'Accedi direttamente su UniMiB' });
				document.body.append(text);
				text.click();
			});
			const seen = await call('pressSeen');
			assert.match(seen?.away ?? '', /^p "Accedi direttamente su UniMiB"/, JSON.stringify(seen));
			assert.match(seen?.click ?? '', /^p /);
			// How long the page had stood still when the press was armed, and a scroll after it: moved under the finger.
			await browser.execute(() => {
				document.body.style.minHeight = '300vh';
				scrollTo(0, 40);
			});
			await browser.pause(700);
			const rested = await call('sinceScroll');
			assert.ok(rested !== null && rested >= 500, 'no scroll for the pause: ' + rested);
			await call('pressArm');
			await browser.execute(() => scrollTo(0, 0));
			await browser.pause(200);
			const since = await call('sinceScroll');
			assert.ok(since !== null && since < rested, 'the scroll after it is the last: ' + since);
			const moved = await call('pressSeen');
			assert.ok((moved?.stillFor ?? 0) >= 500, 'still for the pause before the press: ' + JSON.stringify(moved));
			assert.ok(moved?.movedAfter !== null && (moved?.movedAfter ?? -1) >= 0, 'the scroll after it is seen: ' + JSON.stringify(moved));
			await browser.execute(() => {
				document.body.style.minHeight = '';
				scrollTo(0, 0);
			});
			// The app's own clicks inside a good press: a button that clicks a hidden file input, judged by the first.
			await browser.execute(() => {
				const box = Object.assign(document.createElement('div'), { id: 'own-clicks' });
				box.innerHTML =
					'<button id="attach" style="height:40px">Allega</button><input id="file" type="file" hidden>' +
					'<label id="agree" style="display:block;height:40px"><input id="agree-box" type="checkbox"> Accetto</label>' +
					'<div id="press-card" style="padding:30px;background:#eee"><button id="in-card" style="height:40px">Apri</button></div>';
				document.body.append(box);
				document.getElementById('attach')!.addEventListener('click', () => (document.getElementById('file') as HTMLInputElement).click());
			});
			assert.equal(await call('seek', { css: '#attach' }), 'found');
			await call('pressArm');
			await browser.execute(() => document.getElementById('attach')!.click());
			assert.equal((await call('pressSeen'))?.away, null, 'the file input the button clicks is the app\'s, not the finger\'s');
			// A label that is the control: the browser clicks its box after it.
			assert.equal(await call('seek', { css: '#agree' }), 'found');
			await call('pressArm');
			await browser.execute(() => document.getElementById('agree')!.click());
			assert.equal((await call('pressSeen'))?.away, null, 'the label pressed, its box clicked by the browser');
			// A finger on the card that holds the button, beside the button: the page moved to a gap. And on main.
			assert.equal(await call('seek', { css: '#in-card' }), 'found');
			for (const css of ['#press-card', 'main, body']) {
				await call('pressArm');
				await browser.execute((sel: string) => {
					const around = document.querySelector(sel)!;
					const button = document.getElementById('in-card')!.getBoundingClientRect();
					around.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: button.left + 2, clientY: button.top - 10 }));
				}, css);
				const beside = await call('pressSeen');
				assert.match(beside?.away ?? '', css === '#press-card' ? /^div/ : /^(main|body)/, `a click on ${css} beside the button: ${JSON.stringify(beside)}`);
			}
			// The same box, clicked where the button is drawn: the button's.
			await call('pressArm');
			await browser.execute(() => {
				const button = document.getElementById('in-card')!.getBoundingClientRect();
				document.getElementById('press-card')!.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: button.left + 5, clientY: button.top + 5 }));
			});
			assert.equal((await call('pressSeen'))?.away, null, 'the card clicked at a point of the button');
			// Armed before the seek, as the desktop once did: the control marked after the arm is the one judged.
			assert.equal(await call('seek', { css: '#attach' }), 'found');
			await call('pressArm');
			assert.equal(await call('seek', { css: '#in-card' }), 'found');
			await browser.execute(() => document.getElementById('in-card')!.click());
			assert.equal((await call('pressSeen'))?.away, null, 'the control marked when the click came');
			// No control marked any more: nothing to judge by.
			await call('seek', { css: '#nothing-like-this' });
			await call('pressArm');
			await browser.execute(() => document.getElementById('moved-under')!.click());
			assert.equal((await call('pressSeen'))?.away, null);
		});

		test('pressSeen tells a mouseup before the finger\u2019s lift, and whether anything of the page changed since', async () => {
			await open('controls');
			const doc = await call('pressArm');
			// As Safari gave it with no click after (three presses in CI): down, the mouse's down and up, then the lift.
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
				button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
				button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
				button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
			});
			let seen = await call('pressSeen');
			assert.deepEqual([seen?.doc, seen?.mouseBeforeUp, seen?.changedSinceMouseUp, seen?.click], [doc, true, false, null]);
			// Anything of the page that changes after: a node, an attribute, a text, a scroll.
			for (const change of ['node', 'attribute', 'text', 'scroll'] as const) {
				await call('pressArm');
				await browser.execute(() => {
					const button = document.querySelector('#save')!;
					button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
					button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
					button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
				});
				assert.equal((await call('pressSeen'))?.changedSinceMouseUp, false, change + ': nothing yet');
				await browser.execute((what: string) => {
					const button = document.querySelector('#save')!;
					if (what === 'node') document.body.append(document.createElement('span'));
					if (what === 'attribute') button.setAttribute('data-busy', '');
					if (what === 'text') {
						const text = [...button.childNodes].find((n) => n.nodeType === Node.TEXT_NODE) as Text | undefined;
						if (text) text.data += ' ';
						else button.textContent += ' ';
					}
					if (what === 'scroll') {
						document.body.style.minHeight = '300vh';
						scrollBy(0, 40);
					}
				}, change);
				await browser.pause(100);
				seen = await call('pressSeen');
				assert.equal(seen?.changedSinceMouseUp, true, change);
				assert.match(seen?.change ?? '', { node: /^body.*: span put in$/, attribute: /Save.*: its data-busy$/, text: /Save.*: (its text|#text put in)/, scroll: /style$|^a scroll$/ }[change], change);
			}
			// What changed before the mouseup, in its very task, is none; the change named is the one after it.
			await call('pressArm');
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				button.setAttribute('data-before', '');
				button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
				button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
				button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
			});
			seen = await call('pressSeen');
			assert.deepEqual([seen?.changedSinceMouseUp, seen?.change], [false, undefined]);
			await browser.execute(() => document.querySelector('#save')!.setAttribute('data-after', ''));
			await browser.pause(100);
			assert.match((await call('pressSeen'))?.change ?? '', /: its data-after$/);
			// A file the page starts to load ahead is none; a style sheet is.
			for (const rel of ['modulepreload', 'stylesheet']) {
				await call('pressArm');
				await browser.execute((rel: string) => {
					const button = document.querySelector('#save')!;
					button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
					button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
					button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
					document.head.append(Object.assign(document.createElement('link'), { rel, href: 'data:text/javascript,' }));
				}, rel);
				await browser.pause(100);
				assert.equal((await call('pressSeen'))?.changedSinceMouseUp, rel === 'stylesheet', rel);
			}
			// Put in and taken out at once, as the app measures its text size after each touch: nothing of it is left.
			for (const at of ['head', 'body', 'moved', 'own'] as const) {
				await call('pressArm');
				await browser.execute(() => {
					const button = document.querySelector('#save')!;
					button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
					button.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
					button.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
				});
				await browser.execute((where: string) => {
					// The page's own element, moved and then taken out: the page lost it.
					const own = where === 'own' ? document.querySelector('#save')! : null;
					const probe = own ?? document.createElement('div');
					if (own) Object.assign(window, { taken: own });
					const parent = where === 'head' ? document.head : document.body;
					parent.appendChild(probe);
					probe.getBoundingClientRect();
					parent.removeChild(probe);
					// One that stays counts, wherever it stood in between.
					if (where === 'moved') document.head.appendChild(probe);
				}, at);
				await browser.pause(100);
				assert.equal((await call('pressSeen'))?.changedSinceMouseUp, at === 'moved' || at === 'own', at);
				await browser.execute(() => void document.body.append(...[(window as { taken?: Element }).taken ?? []].flat()));
			}
			// The usual order, the mouse's events after the lift: no such sign.
			await call('pressArm');
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				for (const type of ['pointerdown', 'pointerup']) button.dispatchEvent(new PointerEvent(type, { bubbles: true }));
				for (const type of ['mousedown', 'mouseup']) button.dispatchEvent(new MouseEvent(type, { bubbles: true }));
			});
			seen = await call('pressSeen');
			assert.deepEqual([seen?.mouseBeforeUp, seen?.changedSinceMouseUp], [false, undefined]);
		});

		test('pressArm counts what a press brings, a click that comes late too, a frame\u2019s as well', async () => {
			await open('controls');
			const doc = await call('pressArm');
			const armed = await call('pressSeen');
			assert.deepEqual(
				{ ...armed, held: 0, stillFor: 0 },
				{ doc, down: null, downOnControl: null, up: null, cancelled: false, click: null, away: null, stillFor: 0, movedAfter: null, twoPlaces: null, prevented: false, mouseBeforeUp: false, heldFor: null, mouse: false, held: 0 }
			);
			assert.equal(typeof armed?.held, 'number', 'how long the thread was held, measured');
			// The finger down and up, the click not yet: as Firefox gives it, after the next step could scroll.
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				for (const type of ['pointerdown', 'pointerup']) button.dispatchEvent(new PointerEvent(type, { bubbles: true }));
			});
			let seen = await call('pressSeen');
			assert.match(seen?.down ?? '', /Save/);
			assert.match(seen?.up ?? '', /Save/);
			assert.equal(seen?.click, null, 'no click yet');
			assert.equal(typeof seen?.heldFor, 'number', 'how long the finger was down, measured');
			assert.equal(seen?.mouse, false, 'no mouse event yet');
			await browser.execute(() => document.querySelector('#save')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })));
			assert.equal((await call('pressSeen'))?.mouse, true);
			await browser.execute(() => document.querySelector<HTMLElement>('#save')!.click());
			seen = await call('pressSeen');
			assert.match(seen?.click ?? '', /Save/, 'the late click counted');
			// A press the browser cancelled; one whose touch the page kept from clicking.
			await call('pressArm');
			await browser.execute(() => document.querySelector('#save')!.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true })));
			assert.equal((await call('pressSeen'))?.cancelled, true);
			await call('pressArm');
			await browser.execute(() => {
				const button = document.querySelector('#save')!;
				button.addEventListener('touchend', (event) => event.preventDefault(), { once: true });
				button.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));
			});
			assert.equal((await call('pressSeen'))?.prevented, true);
			// A real click through the driver.
			await call('pressArm');
			await browser.$('#save').click();
			assert.match((await call('pressSeen'))?.click ?? '', /Save/);
			// The app's own listener on the window, in the capture phase, that stops the click (a tap beside
			// an open menu, the turned phone's cover): registered after the bundle's, it cannot keep it from us.
			await browser.execute(() =>
				addEventListener('click', (event) => event.stopImmediatePropagation(), { capture: true, once: true })
			);
			await call('pressArm');
			await browser.$('#save').click();
			assert.match((await call('pressSeen'))?.click ?? '', /Save/, 'heard before the app stopped it');
			// A button in a same-origin frame with no scripts of its own (a mirrored sign-in page).
			await open('frames');
			await call('pressArm');
			await browser.execute(() => {
				const frame = document.querySelector<HTMLIFrameElement>('#mirror')!;
				frame.contentDocument!.querySelector<HTMLElement>('#inner')!.click();
			});
			assert.match((await call('pressSeen'))?.click ?? '', /Accedi/, 'the frame\u2019s click counted');
			// A page given back by Back, from the back/forward cache where the browser keeps it: its old count
			// is armed anew and hears the click, under the id it had (a page loaded again has a new one).
			await open('controls');
			const before = await call('pressArm');
			await browser.execute(() => {
				addEventListener('pageshow', (event) => ((window as Window & { __restored?: boolean }).__restored = event.persisted));
			});
			await open('clean');
			await browser.back();
			await browser.waitUntil(async () => (await browser.getUrl()).includes('/controls.html'), { timeout: 10000 });
			const restored = await browser.execute(() => (window as Window & { __restored?: boolean }).__restored === true);
			const again = await call('pressArm');
			assert.equal(again === before, restored, restored ? 'restored: the same id' : 'loaded again: a new id');
			await browser.$('#save').click();
			const after = await call('pressSeen');
			assert.equal(after?.doc, again);
			assert.match(after?.click ?? '', /Save/, `the click counted on the page ${restored ? 'restored' : 'loaded again'}`);
		});

		test('addresses keeps a path the page left by itself, from `keep` to `drop` only', async () => {
			await open('controls');
			const stand = (path: string) => browser.execute((to) => history.replaceState({}, '', to), path).then(() => delay(500));
			await stand('/before');
			assert.deepEqual(await call('addresses', 'keep'), ['/before']);
			await stand('/email');
			await stand('/bookings');
			assert.deepEqual(await call('addresses', 'read'), ['/before', '/email', '/bookings']);
			assert.deepEqual(await call('addresses', 'drop'), []);
			await stand('/later');
			await stand('/last');
			assert.deepEqual(await call('addresses', 'read'), ['/last'], 'nothing is kept once dropped');
		});

		test('historyMoves tells the app\u2019s own history.back from a Back of the browser\u2019s', async () => {
			await open('controls');
			await browser.execute(() => {
				history.pushState({}, '', '#one');
				history.pushState({}, '', '#two');
			});
			const before = await call('historyMoves');
			// The app going back itself, as a dialog closing by Back does.
			await browser.execute(() => history.back());
			await browser.waitUntil(async () => (await call('historyMoves')).own > before.own, { timeout: 5000 });
			assert.equal((await call('historyMoves')).outside, before.outside, 'not the browser\u2019s Back');
			// A popstate with no call of the app's before it, as the browser's Back gives (geckodriver's own
			// back() waits for a load that a same-document entry never makes: the event is given instead).
			await new Promise((resolve) => setTimeout(resolve, 1100));
			await browser.execute(() => dispatchEvent(new PopStateEvent('popstate', { state: null })));
			assert.equal((await call('historyMoves')).outside, before.outside + 1);
			assert.equal((await call('historyMoves')).own, before.own + 1);
		});

		test('seek finds a title a fixed dialog\u2019s own scrolling took above the window, and scrolls it back', async () => {
			await open('fixed-scroll');
			assert.equal(await call('seek', { css: '#sheet-title', text: 'Confirm the PIN' }), 'found');
			const title = await call('target');
			assert.ok(title);
			assert.ok(title.rect.y >= 0, `scrolled back into the dialog: at y ${title.rect.y}`);
			// A box that scrolls inside a fixed bar parked above the window brings nothing of it in reach.
			assert.equal(await call('seek', { css: '#parked-title' }), 'missing');
		});

		test('seek, target, written, paint and erase reach a same-origin frame, its box in the page\u2019s viewport', async () => {
			await open('frames');
			const user = { css: 'input[name=j_username]' };
			assert.equal(await call('seek', { ...user, within: 'page' }), 'missing', 'not in the page itself');
			assert.equal(await call('seek', { ...user, within: '#nothing' }), 'missing', 'nor in a frame not named');
			assert.equal(await call('seek', { ...user, within: '#mirror' }), 'found', 'in the frame named');
			assert.equal(await call('seek', user), 'found', 'and by default, the page having none');
			const found = await call('target');
			assert.ok(found);
			await browser.execute(() => {
				dispatchEvent(new Event('resize'));
				document.body.dispatchEvent(new Event('resize', { bubbles: true }));
			});
			assert.equal((await call('target'))?.resizes, found.resizes + 1, 'a change of the window\u2019s size is counted');
			// The frame's box, border (5) and padding (7), then the field's own place in the frame.
			const expected = await browser.execute(() => {
				const frame = document.getElementById('mirror') as HTMLIFrameElement;
				const outer = frame.getBoundingClientRect();
				const inner = frame.contentDocument!.querySelector('input[name=j_username]')!.getBoundingClientRect();
				return { x: outer.left + 12 + inner.left, y: outer.top + 12 + inner.top, width: inner.width };
			});
			assert.equal(Math.round(found.rect.x), Math.round(expected.x));
			assert.equal(Math.round(found.rect.x), 40 + 5 + 7 + 20, 'left of the page by the frame and its form');
			assert.equal(Math.round(found.rect.y), Math.round(expected.y));
			assert.equal(Math.round(found.rect.width), Math.round(expected.width));

			// A control in both: the page's own is the one a person sees first.
			assert.equal(await call('seek', { css: '#both' }), 'found');
			assert.equal(await call('exists', '#both[data-ci-target]'), true);
			const inFrame = () =>
				browser.execute(() => {
					const doc = (document.getElementById('mirror') as HTMLIFrameElement).contentDocument!;
					return { target: doc.querySelectorAll('[data-ci-target]').length, marks: doc.querySelectorAll('[data-ci-marker]').length };
				});
			assert.equal((await inFrame()).target, 0, 'the frame\u2019s twin left unmarked');

			// What a field in the frame holds, and the marks drawn there and taken away.
			await browser.execute(() => {
				const doc = (document.getElementById('mirror') as HTMLIFrameElement).contentDocument!;
				doc.querySelector<HTMLInputElement>('input[name=j_password]')!.value = 'segreta';
			});
			assert.equal(await call('written', 'input[name=j_password]'), 'segreta');
			assert.equal(await call('inSignIn', 'input[name=j_password]'), true, 'a sign-in form in the frame');
			assert.equal(await call('inSignIn', 'input[name=nowhere]'), false);
			await browser.execute(() => {
				const form = Object.assign(document.createElement('form'), { id: 'search-only' });
				form.append(Object.assign(document.createElement('input'), { name: 'q' }));
				document.body.append(form);
			});
			assert.equal(await call('inSignIn', '#search-only input[name=q]'), false, 'a form without a password');
			await browser.execute(() => document.getElementById('search-only')!.remove());
			assert.equal(await call('seek', { css: '#inner' }), 'found');
			await call('paint');
			assert.ok((await inFrame()).marks > 0, 'marks drawn in the frame');
			await call('erase');
			assert.deepEqual(await inFrame(), { target: 1, marks: 0 });
			assert.equal(await call('seek', { css: '.error', within: 'page' }), 'missing', 'a frame\u2019s text is not the page\u2019s');
		});

		test('seek: busy for a control busy with what it started, and while a view transition runs', async () => {
			await open('frames');
			assert.equal(await call('seek', { css: '#busy' }), 'busy');
			assert.equal(await call('seek', { css: '#page-button' }), 'found');
			// A sheet sliding away: not gone before it has closed, though nothing in it can be pressed.
			await browser.execute(() => {
				const sheet = Object.assign(document.createElement('dialog'), { id: 'leaving', innerHTML: '<button>Close</button>' });
				document.body.append(sheet);
				sheet.showModal();
				sheet.setAttribute('inert', '');
			});
			assert.equal(await call('seek', { css: 'dialog[open]' }), 'busy');
			assert.equal(await call('seek', { css: 'dialog[open] button' }), 'missing');
			await browser.execute(() => document.querySelector<HTMLDialogElement>('#leaving')!.close());
			assert.equal(await call('seek', { css: 'dialog[open]' }), 'missing');
			await browser.execute(() => document.querySelector('#leaving')!.remove());
			const supported = await browser.execute(() => 'startViewTransition' in document);
			if (!supported) return;
			await browser.execute(() => {
				(document as Document & { startViewTransition(f: () => void): unknown }).startViewTransition(() => {
					document.body.dataset.changed = '1';
				});
			});
			await browser.waitUntil(async () => (await call('seek', { css: '#page-button' })) === 'busy', {
				timeout: 1000,
				timeoutMsg: 'busy as the transition runs'
			});
			assert.equal(await call('target'), null, 'nothing marked under a transition');
			await browser.waitUntil(async () => (await call('seek', { css: '#page-button' })) === 'found', {
				timeout: 5000,
				timeoutMsg: 'found once it is over'
			});
		});

		test('setup sends the production build\u2019s calls to Moodle\u2019s web service to the stand-in, and only those', async () => {
			await open('clean', { build: 'prod' });
			const answers = await browser.execute(async () => {
				const read = (r: Response) => r.json() as Promise<Record<string, unknown>>;
				const service = 'https://elearning.unimib.it/webservice/';
				return {
					form: await read(
						await fetch(service + 'rest/server.php?wsfunction=core_webservice_get_site_info', {
							method: 'POST',
							body: new URLSearchParams({ wstoken: 'abc' })
						})
					),
					request: await read(
						await fetch(
							new Request(service + 'upload.php', { method: 'POST', body: 'file=1', headers: { 'x-test': 'yes' } })
						)
					),
					get: await read(await fetch(new Request(service + 'pluginfile.php/1/a.pdf'))),
					other: (await fetch('/fixtures/clean.html')).status
				};
			});
			assert.deepEqual(answers.form, {
				method: 'POST',
				url: '/relay/elearning.unimib.it/webservice/rest/server.php?wsfunction=core_webservice_get_site_info',
				body: 'wstoken=abc',
				test: null
			});
			assert.deepEqual(answers.request, {
				method: 'POST',
				url: '/relay/elearning.unimib.it/webservice/upload.php',
				body: 'file=1',
				test: 'yes'
			});
			assert.deepEqual(answers.get, { method: 'GET', url: '/relay/elearning.unimib.it/webservice/pluginfile.php/1/a.pdf', body: '', test: null });
			assert.equal(answers.other, 200, 'the page\u2019s own requests left alone');
			assert.deepEqual(site.errors, []);

			// The demo build has fixtures for Moodle: its fetch is the browser's own.
			await open('clean', { build: 'demo' });
			assert.match(await browser.execute(() => String(window.fetch)), /\[native code\]/);
		});

		test('setup keeps window.open from opening anything when asked, else from another host only', async () => {
			const windows = await browser.getWindowHandles();
			const opens = (address: string) => browser.execute((at) => window.open(at, '_blank') !== null, address);
			await open('clean', { noWindows: true });
			assert.equal(await opens('/fixtures/clean.html'), false);
			// Not an address stopped and reported: where nothing opens, nothing is asked of its host.
			assert.equal(await opens('https://away.invalid/'), false);
			await delay(500);
			assert.deepEqual(await browser.getWindowHandles(), windows, 'no window opened');
			assert.equal(site.errors.length, 0, JSON.stringify(site.errors));

			await open('clean');
			assert.equal(await opens('https://away.invalid/'), false);
			await browser.waitUntil(async () => site.errors.length > 0, { timeout: 10000 });
			assert.deepEqual(site.errors.map((e) => [e.kind, e.message, e.stack]), [['outside', 'https://away.invalid/', 'window.open']]);
			assert.deepEqual(await browser.getWindowHandles(), windows, 'no window opened');
			assert.equal(await opens('/fixtures/clean.html'), true);
			const opened = (await browser.getWindowHandles()).filter((handle) => !windows.includes(handle));
			assert.equal(opened.length, 1, 'a window of the browser');
			await browser.switchToWindow(opened[0]!);
			await browser.waitUntil(async () => (await browser.getUrl()).endsWith('/fixtures/clean.html'), { timeout: 10000 });
			await browser.closeWindow();
			await browser.switchToWindow(windows[0]!);
			assert.equal(site.errors.length, 1, 'nothing more reported');
		});

		test('setup lays a link over the page for a press that leaves it, and the press takes it away', async () => {
			await open('clean', { leave: { to: '#left' } });
			const middle = () => browser.execute(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.matches('a[data-ci-leave]') ?? false);
			assert.equal(await middle(), true, 'over the page');
			assert.equal(await browser.$('a[data-ci-leave]').getAttribute('rel'), 'external', "not the app's router's to follow");
			await browser.$('a[data-ci-leave]').click();
			assert.equal(await browser.execute(() => location.hash), '#left');
			await delay(100);
			assert.equal(await browser.execute(() => document.querySelector('a[data-ci-leave]')), null);
			assert.deepEqual(site.errors, []);
		});

		test('setup lets every beforeunload listener run, and none ask', async () => {
			// Each way a page can ask before it is left, on a beforeunload as the browser gives it.
			const ways = {
				listener: () => addEventListener('beforeunload', (e) => {
					e.preventDefault();
					e.returnValue = 'x';
				}),
				window: () => (window.onbeforeunload = () => 'x'),
				body: () => ((document.body as HTMLBodyElement).onbeforeunload = () => 'x'),
				attribute: () => document.body.setAttribute('onbeforeunload', "return 'x'")
			};
			for (const [way, ask] of Object.entries(ways)) {
				await open('clean');
				const asked = await browser.execute((source: string) => {
					(new Function('return ' + source)() as () => void)();
					let ran = 0;
					addEventListener('beforeunload', () => ran++);
					const event = document.createEvent('BeforeUnloadEvent');
					event.initEvent('beforeunload', false, true);
					dispatchEvent(event);
					return { prevented: event.defaultPrevented, ran };
				}, ask.toString());
				assert.deepEqual(asked, { prevented: false, ran: 1 }, way);
			}
			assert.deepEqual(site.errors.filter((e) => e.kind === 'setup'), []);
		});

		test('inReach: the sheet\'s foot button and title in the two recorded layouts of calendar-menu-beside, and neither under one menu over both', async () => {
			await open('clean');
			// The layouts as recorded (CSS px of the window): Android 10 Firefox at 200 % text, 320 x 575, the menu over the
			// title (first wave); the 17.5 iPhone SE with large text, 375 x 538, the menu over the foot's button (the rented Mac).
			type Box = number[];
			const lay = (menu: Box, title: Box, button: Box) =>
				browser.execute(
					(menu: Box, title: Box, button: Box) => {
						document.getElementById('sheet')?.remove();
						document.getElementById('menu')?.remove();
						const at = (e: HTMLElement, box: Box) => {
							const [l, t, r, b] = box as [number, number, number, number];
							e.style.cssText = `position:fixed;margin:0;padding:0;border:0;left:${l}px;top:${t}px;width:${r - l}px;height:${b - t}px`;
						};
						const sheet = Object.assign(document.createElement('dialog'), { id: 'sheet' });
						sheet.style.cssText = 'position:fixed;inset:0;margin:0;padding:0;border:0;width:100%;height:100%;background:transparent';
						const h2 = Object.assign(document.createElement('h2'), { textContent: 'Calendari' });
						const foot = document.createElement('footer');
						const go = Object.assign(document.createElement('button'), { textContent: 'Segui un corso di studi' });
						at(h2, title);
						at(go, button);
						foot.append(go);
						sheet.append(h2, foot);
						document.body.append(sheet);
						sheet.show();
						const list = Object.assign(document.createElement('div'), { id: 'menu' });
						list.setAttribute('popover', 'manual');
						at(list, menu);
						list.style.background = '#fff';
						document.body.append(list);
						list.showPopover();
					},
					menu,
					title,
					button
				);
			const button = 'dialog[open] footer button';
			const title = 'dialog[open] h2';
			const reach = async () => [await call('inReach', button), await call('inReach', title)];
			// The middle a press aims at, outside the menu: the free one is pressed where the menu is not.
			const outside = (css: string) =>
				browser.execute((css: string) => {
					const r = document.querySelector(css)!.getBoundingClientRect();
					const m = document.getElementById('menu')!.getBoundingClientRect();
					const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
					return x < m.left || x > m.right || y < m.top || y > m.bottom;
				}, css);
			await lay([5, 37, 295, 293], [16, 48, 140, 80], [16, 483, 304, 558]);
			assert.deepEqual(await reach(), [true, false], 'Android at 200 %: the button free, the title under the menu');
			assert.equal(await outside(button), true);
			await lay([81, 325, 354, 528], [16, 50, 160, 87], [16, 474, 359, 522]);
			assert.deepEqual(await reach(), [false, true], 'the iPhone SE: the button under the menu, the title free');
			assert.equal(await outside(title), true);
			// Chrome on the foldable, CI run 52878852159: the menu over the button's upper third, its middle free.
			await lay([345, 214, 563, 410], [44, 25, 124, 60], [386, 404, 578, 450]);
			assert.deepEqual(await reach(), [false, true], 'the button partly under the menu: a press of it fails at its marks');
			await lay([5, 30, 370, 530], [16, 50, 160, 87], [16, 474, 359, 522]);
			assert.deepEqual(await reach(), [false, false], 'one menu over both: neither, and the step fails');
			await browser.execute(() => (document.getElementById('menu')?.remove(), document.getElementById('sheet')?.remove()));
		});

		test('target, paint and erase', async () => {
			await open('controls');
			assert.equal(await call('target'), null, 'nothing marked yet');
			await call('seek', { css: '#save' });
			const found = await call('target');
			assert.ok(found);
			assert.equal(Math.round(found.rect.width), 160);
			assert.equal(Math.round(found.rect.height), 48);
			const scale = found.viewport.devicePixelRatio;
			await call('paint');
			assertMarks(await screenshot(), found.rect, found.rect.x + found.rect.width / 2, scale);
			await call('erase');
			await call('erase');
			assert.equal(await call('exists', '[data-ci-marker]'), false);
			assert.equal(await browser.$('#save').getAttribute('style'), 'color: rgb(1, 2, 3)', 'its own style back');
			assert.ok(markersIn(await screenshot()).every((m) => m === null), 'no mark left on screen');
		});

		test('paint in a layer of its own draws the same marks, and a real cover over any of them still hides it', async () => {
			await open('controls');
			assert.equal(await call('seek', { css: '#save' }), 'found');
			const found = await call('target');
			assert.ok(found);
			const plain = await call('paint');
			const seen = markersIn(await screenshot());
			assert.deepEqual(await call('paint', false, true), plain, 'the same places');
			const fresh = markersIn(await screenshot());
			fresh.forEach((mark, i) => assert.ok(mark && seen[i] && Math.abs(mark.x - seen[i].x) <= 1 && Math.abs(mark.y - seen[i].y) <= 1, `mark ${i} where it was`));
			await call('erase');
			assert.equal(await call('exists', '[data-ci-marker]'), false);
			// A bar of the page's over the top, the middle or the foot mark, as over the control: hidden in the fresh layer too.
			for (const [i, down] of plain.entries()) {
				await browser.execute((y: number) => {
					const bar = Object.assign(document.createElement('div'), { id: 'mark-cover' });
					bar.style.cssText = `position:fixed;left:0;right:0;top:${y - 6}px;height:12px;background:#800;z-index:2147483647`;
					document.body.append(bar);
				}, down);
				await call('paint', false, true);
				assert.equal(markersIn(await screenshot())[i], null, `mark ${i} under the bar`);
				await call('erase');
				await browser.execute(() => document.getElementById('mark-cover')?.remove());
			}
		});

		test('paint draws its line with the marks where asked, down the window’s side, and erase takes it away', async () => {
			await open('controls');
			assert.equal(await call('seek', { css: '#save' }), 'found');
			const plain = await call('paint');
			assert.equal(look(await screenshot()).current, true, 'the marks say so');
			await call('erase');
			const untouched = await browser.execute(() => document.body.outerHTML);
			assert.deepEqual(await call('paint', false, false, true), plain, 'the marks in the same places');
			const found = await call('target');
			assert.ok(found);
			assertMarks(await screenshot(), found.rect, found.rect.x + found.rect.width / 2, found.viewport.devicePixelRatio);
			// The control hidden whole by a bar of the page's: the line alone says that the picture is of now.
			await browser.execute((r: { y: number; height: number }) => {
				const bar = Object.assign(document.createElement('div'), { id: 'mark-cover' });
				bar.style.cssText = `position:fixed;left:0;right:0;top:${r.y - 4}px;height:${r.height + 8}px;background:#800;z-index:2147483647`;
				document.body.append(bar);
			}, found.rect);
			const hidden = look(await screenshot());
			assert.ok('missing' in hidden.markers && hidden.current, JSON.stringify(hidden));
			await browser.execute(() => document.getElementById('mark-cover')?.remove());
			await call('erase');
			assert.equal(await call('marksLeft'), 0);
			assert.equal(look(await screenshot()).current, false);
			assert.equal(await browser.execute(() => document.body.outerHTML), untouched);
		});

		test('panFrom gives a place whose touches the page leaves to the browser', async () => {
			await open('controls');
			const { width, height } = (await call('viewport')).visual;
			const as = (agent: string, laid: number) =>
				browser.execute(
					(agent, laid) => {
						Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => agent });
						Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 5 });
						Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => laid });
					},
					agent,
					laid
				);
			// A page the app laid out wider than the phone shows, 569 px of which 450: a fault, and nothing to pan.
			await as('Mozilla/5.0 (Android 12; Mobile; rv:152.0) Gecko/152.0 Firefox/152.0', 569);
			assert.equal(await call('panFrom'), null);
			const desktop = 'Mozilla/5.0 (X11; Linux x86_64; rv:152.0) Gecko/20100101 Firefox/152.0';
			await as(desktop, 1000);
			assert.equal(await call('panFrom'), null, 'a width Firefox does not lay its desktop site out at');
			await as(desktop, 980);
			assert.deepEqual(await call('panFrom'), { x: width / 2, y: height / 2 });
			// The page's own in the middle: beside it. All of it its own: none.
			const own = (inset: string) =>
				browser.execute((inset: string) => {
					document.getElementById('own')?.remove();
					const box = Object.assign(document.createElement('div'), { id: 'own' });
					box.style.cssText = `position:fixed;inset:${inset};touch-action:pan-y`;
					document.body.append(box);
				}, inset);
			await own('0 40%');
			assert.deepEqual(await call('panFrom'), { x: width / 4, y: height / 2 });
			await own('0');
			assert.equal(await call('panFrom'), null);
		});

		test('marksLeft counts the marks until they are erased; repaintOver leaves the page as it was, inside a dialog too', async () => {
			await open('controls');
			const page = () => browser.execute(() => document.body.outerHTML);
			assert.equal(await call('seek', { css: '#save' }), 'found');
			await call('paint');
			assert.equal(await call('marksLeft'), 4, 'the box and its three marks');
			await call('erase');
			assert.equal(await call('marksLeft'), 0);
			const untouched = await page();
			await call('repaintOver');
			assert.equal(await page(), untouched, 'no element of the page touched, none left behind');
			assert.equal(await call('marksLeft'), 0);
			// In an open dialog the box goes into the dialog, where the control is, and away again.
			await browser.execute(() => {
				const dialog = document.createElement('dialog');
				dialog.id = 'repaint-dialog';
				dialog.innerHTML = '<button id="in-dialog" type="button">Connetti</button>';
				document.body.append(dialog);
				dialog.showModal();
			});
			assert.equal(await call('seek', { css: '#in-dialog' }), 'found');
			const inDialog = await browser.execute(() => document.getElementById('repaint-dialog')!.outerHTML);
			await call('repaintOver');
			assert.equal(await browser.execute(() => document.getElementById('repaint-dialog')!.outerHTML), inDialog);
			// While it stands it lies over all of the control and of its layer: the window, or a moved dialog's own box
			// (fixed is relative to its padding box).
			for (const transform of ['none', 'translate(13px, 40px)']) {
				await browser.execute((moved) => {
					const dialog = document.getElementById('repaint-dialog')!;
					dialog.style.transform = moved as string;
					const w = window as unknown as { laid?: number[] };
					w.laid = undefined;
					new MutationObserver((records, observer) => {
						const box = records.flatMap((r) => [...r.addedNodes])[0] as HTMLElement | undefined;
						if (!box) return;
						observer.disconnect();
						const [b, c, d] = [box, document.getElementById('in-dialog')!, dialog].map((e) => e.getBoundingClientRect());
						const root = document.documentElement;
						const inside = { left: d.left + dialog.clientLeft, top: d.top + dialog.clientTop };
						const pad = { ...inside, right: inside.left + dialog.clientWidth, bottom: inside.top + dialog.clientHeight };
						const layer = dialog.style.transform === 'none' ? { left: 0, top: 0, right: root.clientWidth, bottom: root.clientHeight } : pad;
						// How far the box falls short of the control and of the layer, each side: none.
						w.laid = [b.left - c.left, b.top - c.top, c.right - b.right, c.bottom - b.bottom].map((n) => Math.max(0, n)).concat(
							[b.left - layer.left, b.top - layer.top, layer.right - b.right, layer.bottom - b.bottom].map((n) => Math.abs(n))
						);
					}).observe(dialog, { childList: true });
				}, transform);
				await call('repaintOver');
				const laid = await browser.execute(() => (window as unknown as { laid?: number[] }).laid);
				assert.ok(laid?.every((d) => Math.abs(d) < 1), `${transform}: ${laid}`);
			}
			await browser.execute(() => document.getElementById('repaint-dialog')!.remove());
		});

		test('fillWindow lays one colour over the whole window and leaves nothing behind', async () => {
			await open('controls');
			const page = () => browser.execute(() => document.body.outerHTML);
			const untouched = await page();
			await call('fillWindow', '#00ff00');
			const { data, width, height } = PNG.sync.read(await screenshot());
			const green = (x: number, y: number) => data.subarray((y * width + x) * 4, (y * width + x) * 4 + 3).join() === '0,255,0';
			for (const [x, y] of [[2, 2], [width >> 1, height >> 1], [2, height - 3]]) assert.ok(green(x, y), `${x},${y}`);
			await call('fillWindow', null);
			assert.equal(await page(), untouched);
		});

		test('paint puts a field’s marks in its parent, over the field', async () => {
			await open('controls');
			assert.equal(await call('seek', { css: '#name' }), 'found');
			const field = await call('target');
			assert.ok(field);
			await call('paint');
			assert.equal(await call('exists', '#field > [data-ci-marker]'), true);
			assertMarks(await screenshot(), field.rect, field.rect.x + field.rect.width / 2, field.viewport.devicePixelRatio);
			await call('erase');
			assert.equal(await browser.$('#field').getAttribute('style'), null, 'no style attribute left behind');
		});

		test('a tall control under a fixed part of the page is marked in its free stretch, if that is at least 28 px', async () => {
			await open('controls');
			const place = (free: number) =>
				browser.execute((free: number) => {
					document.getElementById('tall-card')?.remove();
					document.getElementById('tall-cover')?.remove();
					const card = Object.assign(document.createElement('button'), { id: 'tall-card', textContent: 'Basi di Dati' });
					card.style.cssText = 'position:fixed;left:40px;top:40px;width:80px;height:200px;margin:0';
					// A round button and a bar fixed over all of the card but its top `free` px.
					const cover = Object.assign(document.createElement('div'), { id: 'tall-cover' });
					cover.style.cssText = `position:fixed;left:20px;top:${40 + free}px;width:200px;height:${200 - free + 20}px;background:#800;z-index:5`;
					document.body.append(card, cover);
				}, free);
			await place(60);
			assert.equal(await call('seek', { css: '#tall-card' }), 'found');
			const downs = await call('paint');
			for (const down of downs) assert.ok(down >= 40 && down <= 100, `a mark at ${down} px, outside the free 40-100`);
			assert.equal(await call('aimed'), null, 'the page agrees a press in the free stretch meets the card');
			assert.ok(markersIn(await screenshot()).every((m) => m !== null), 'the screen shows the whole set');
			await call('erase');
			// A bar that comes over the point to be pressed after the marks were drawn is met there: the press goes
			// where the middle mark was, not into a stretch that is free by then. With 140 px free, a bar over the
			// middle leaves free stretches of more than 28 px on both sides of it.
			await place(140);
			assert.equal(await call('seek', { css: '#tall-card' }), 'found');
			const wide = await call('paint');
			await call('erase');
			const middle = wide[1]!;
			await browser.execute((y: number) => {
				const bar = Object.assign(document.createElement('div'), { id: 'tall-bar' });
				bar.style.cssText = `position:fixed;left:0;right:0;top:${y - 15}px;height:30px;background:#080;z-index:6`;
				document.body.append(bar);
			}, middle);
			const said = String(await call('aimed'));
			assert.ok(said.startsWith('div'), 'the bar over the drawn point takes the press: ' + said);
			// The point, the column and the box come with it, and what lies there top down, the bar first.
			assert.match(said, /^div "" \(point \d+,\d+; the control .*; column 0\.5, the control's box \d+,\d+,\d+,\d+; there: div "" \(pe auto\) > /);
			await browser.execute(() => document.getElementById('tall-bar')?.remove());
			// Free for 16 px only: less than a finger. The marks stay where they were, and the screen shows the card covered.
			await place(16);
			assert.equal(await call('seek', { css: '#tall-card' }), 'found');
			await call('paint');
			assert.ok(markersIn(await screenshot()).some((m) => m === null), 'a mark under the cover');
			await call('erase');
		});

		test('paint marks a control in the band of the window the screen showed, and one covered there stays covered', async () => {
			await open('band');
			// The page shows from 0 to 140 px only (iOS 15's keys, whose part the page places wrong):
			// the marks go in the part of the control above 140, where the screen shows them whole.
			assert.equal(await call('seek', { css: '#half' }), 'found');
			const downs = await call('paint', [0, 140]);
			assert.equal(downs.length, 3);
			for (const down of downs) assert.ok(down >= 100 && down <= 140, `a mark at ${down} px, outside 100-140`);
			const marks = markersIn(await screenshot());
			marks.forEach((mark, i) => assert.ok(mark && Math.abs(mark.y - downs[i]!) <= 1, `mark ${i} drawn where paint says`));
			assert.equal(await call('aimed'), null, 'the page agrees a press there meets the control');
			await call('erase');
			// Without the band, a mark falls under the keys: the screen shows no whole set.
			await call('paint');
			assert.ok(markersIn(await screenshot()).some((mark) => mark === null), 'a mark hidden under the keys');
			await call('erase');
			// Covered inside the band by a bar of the page: still covered, whatever the band.
			assert.equal(await call('seek', { css: '#covered' }), 'found');
			await call('paint', [0, 600]);
			assert.ok(markersIn(await screenshot()).every((mark) => mark === null), 'no mark shows over the bar');
			assert.ok((await call('aimed'))?.startsWith('div'), 'the page says the bar takes the press');
			await call('erase');
		});

		test('paint marks a control of a modal dialog on it, whatever part of the window the page’s own box covers', async () => {
			await open('short-body');
			assert.equal(await call('seek', { css: '#low' }), 'found');
			const low = await call('target');
			assert.ok(low);
			assert.ok(low.viewport.scrollY > 0, 'the page behind is scrolled, its box ending above the control');
			await call('paint');
			assertMarks(await screenshot(), low.rect, low.rect.x + low.rect.width / 2, low.viewport.devicePixelRatio);
			assert.equal(await call('aimed'), null, 'the page agrees a press there meets the control');
			await call('erase');
		});

		test('seek scrolls to a control its sheet cuts off, though what holds it is met beside it', async () => {
			await open('cut-sheet');
			assert.equal(await call('seek', { css: '#low' }), 'found');
			const low = await call('target');
			assert.ok(low);
			const bottom = (low.viewport.innerHeight + 280) / 2;
			assert.ok(low.rect.y + low.rect.height <= bottom + 0.5, `the button ends at ${low.rect.y + low.rect.height}, the sheet at ${bottom}`);
			await call('paint');
			assertMarks(await screenshot(), low.rect, low.rect.x + low.rect.width / 2, low.viewport.devicePixelRatio);
			await call('erase');
		});

		test('paint marks a tall card around the middle of what shows', async () => {
			await open('controls');
			await call('seek', { css: '#card' });
			const card = await call('target');
			assert.ok(card);
			await call('paint');
			const marks = markersIn(await screenshot());
			const middle = card.rect.y + card.rect.height / 2;
			for (const mark of marks) assert.ok(mark && Math.abs(mark.y - middle) <= 30, 'near the middle');
			await call('erase');
		});

		test('the audit finds a covered control and an overflow', async () => {
			await open('audit');
			const problems = await call('audit');
			assert.ok(problems.some((p) => p.startsWith('Horizontal page overflow 3000 > ')), problems.join(' | '));
			assert.ok(
				problems.some((p) => /^Covered: button "Hidden behind" by div\.overlay/.test(p)),
				problems.join(' | ')
			);
			await open('clean');
			assert.deepEqual(await call('audit'), []);
		});

		test('the audit finds a word whose last letters stand on another line', async () => {
			await open('clean');
			/**
			 * The word in a box as wide as `share` of it, between two others, which stay whole: the box is never
			 * narrower than they are ("Linguaggi" is wider than half a blank in Linux's DejaVu Sans, and was the
			 * word found split). `lines`: over how many lines the word lies, as the browser drew it.
			 */
			let lines = 0;
			const problems = async (share: number, word = 'Programmazione') => {
				lines = await browser.execute((share: number, word: string) => {
					document.querySelector('.told')?.remove();
					const p = document.createElement('p');
					p.className = 'told';
					p.style.cssText = 'overflow-wrap:break-word;font:20px sans-serif;width:max-content';
					document.querySelector('main')!.append(p);
					const wide = (text: string) => ((p.textContent = text), p.getBoundingClientRect().width);
					p.style.width = Math.max(wide(word) * share, wide('Linguaggi') + 1) + 'px';
					p.textContent = `Linguaggi di ${word} 2`;
					const range = document.createRange();
					range.setStart(p.firstChild!, 'Linguaggi di '.length);
					range.setEnd(p.firstChild!, 'Linguaggi di '.length + word.length);
					return new Set([...range.getClientRects()].filter((r) => r.width > 2).map((r) => Math.round(r.top))).size;
				}, share, word);
				return (await call('audit')).filter((p) => p.startsWith('A word split'));
			};
			assert.deepEqual(await problems(1.02), [], 'whole');
			assert.equal(lines, 1);
			for (const share of [0.9, 0.5]) {
				const found = await problems(share);
				assert.equal(found.length, 1, `${share}: ${found.join(' | ')}`);
				assert.match(found[0]!, /^A word split over lines: p\.told/);
				assert.ok(lines > 1, 'the browser drew it so');
			}
			assert.deepEqual(await problems(0.5, '________________'), [], 'a blank to fill in');
			assert.ok(lines > 1, 'the blank goes on in the next line');
			// Safari 15 (no `overflow: clip`) gives some whole words a box on the next line too.
			await browser.execute(() => {
				const w = window as unknown as Record<string, unknown>;
				const { supports } = CSS;
				const { getClientRects } = Range.prototype;
				CSS.supports = (...a: string[]) => a[1] !== 'clip' && (supports as (...a: string[]) => boolean).apply(CSS, a);
				Range.prototype.getClientRects = function () {
					const boxes = [...getClientRects.call(this)];
					const r = boxes[0];
					const text = this.toString();
					if (r && text.length > 1) boxes.push(new DOMRect(r.x, r.bottom + 2, 3, r.height));
					// And its first and its last letter one on the line before, the last letter's an empty one.
					const width = { P: 3, e: 0 }[text];
					if (r && width !== undefined) boxes.unshift(new DOMRect(r.x + 90, r.top - r.height - 2, width, r.height));
					return boxes as unknown as DOMRectList;
				};
				w.asItWas = () => {
					CSS.supports = supports;
					Range.prototype.getClientRects = getClientRects;
				};
			});
			assert.deepEqual(await problems(1.02), [], 'whole, with a box too many');
			assert.equal((await problems(0.9)).length, 1, 'its last letters below');
			await browser.execute(() => (window as unknown as { asItWas(): void }).asItWas());
			await browser.execute(() => document.querySelector('.told')?.remove());
		});

		test('a control at the foot of the page is lifted clear of the bottom edge where the page scrolls, not where it cannot', async () => {
			await open('bars');
			const placed = await browser.execute(() => {
				const tall = Object.assign(document.createElement('div'), { id: 'lift-page' });
				tall.style.cssText = `position:relative;height:${innerHeight * 3}px`;
				const button = Object.assign(document.createElement('button'), { id: 'lift-me', textContent: 'Scollega tag' });
				button.style.cssText = `position:absolute;left:10px;top:${scrollY + innerHeight - 20}px;height:36px;margin:0`;
				tall.append(button);
				document.body.append(tall);
				// A fixed bar at the foot: nothing around it scrolls.
				const bar = Object.assign(document.createElement('div'), { id: 'lift-fixed' });
				bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:40px;z-index:5';
				bar.innerHTML = '<button id="lift-stuck" style="height:36px;margin:0">Fermo</button>';
				document.body.append(bar);
				button.setAttribute('data-ci-target', '');
				return { bottom: button.getBoundingClientRect().bottom, view: innerHeight };
			});
			assert.ok(placed.bottom > placed.view, 'the button runs past the bottom: ' + JSON.stringify(placed));
			const by = await call('liftFromBottom', 48);
			const after = await browser.execute(() => document.getElementById('lift-me')!.getBoundingClientRect().bottom);
			assert.ok(by > 0 && after <= placed.view - 48 + 1, `lifted by ${by}, its foot at ${after} of ${placed.view}`);
			// Already clear: nothing moves.
			assert.equal(await call('liftFromBottom', 48), 0);
			// In a fixed bar nothing can scroll it: it stays, and the press fails as before.
			await browser.execute(() => {
				document.getElementById('lift-me')!.removeAttribute('data-ci-target');
				document.getElementById('lift-stuck')!.setAttribute('data-ci-target', '');
			});
			const stuckBefore = await browser.execute(() => document.getElementById('lift-stuck')!.getBoundingClientRect().bottom);
			assert.equal(await call('liftFromBottom', 48), 0);
			assert.equal(await browser.execute(() => document.getElementById('lift-stuck')!.getBoundingClientRect().bottom), stuckBefore);
		});

		test('a control in the full-screen element is marked on itself, not clipped by the page behind it', async () => {
			await open('bars');
			await browser.execute(() => {
				// The page behind: a box that clips, 80 px high at the top, holding the player.
				const behind = Object.assign(document.createElement('div'), { id: 'fs-behind' });
				behind.style.cssText = 'position:relative;height:80px;overflow:hidden';
				const stage = Object.assign(document.createElement('div'), { id: 'fs-stage' });
				stage.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;overflow:hidden;background:#123;z-index:9';
				stage.innerHTML = '<button id="fs-exit" style="position:absolute;right:12px;bottom:8px;width:40px;height:40px;margin:0">x</button>';
				behind.append(stage);
				document.body.append(behind);
				// What the browser says while the stage is shown in full screen (a real one needs a person's gesture).
				Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => document.getElementById('fs-stage') });
			});
			try {
				assert.equal(await call('seek', { css: '#fs-exit' }), 'found');
				const downs = await call('paint');
				const box = await browser.execute(() => document.getElementById('fs-exit')!.getBoundingClientRect().toJSON() as DOMRect);
				for (const down of downs) assert.ok(down >= box.top && down <= box.bottom, `a mark at ${down} px, off the button at ${box.top}-${box.bottom}`);
				assert.ok(markersIn(await screenshot()).every((m) => m !== null), 'all three marks on screen');
				await call('erase');
				assert.equal(await call('aimed'), null, 'the page agrees a press there meets the button');
			} finally {
				await browser.execute(() => {
					delete (document as { fullscreenElement?: unknown }).fullscreenElement;
					document.getElementById('fs-behind')?.remove();
				});
			}
		});

		test('the bare clip of the lessons\' encoding decodes where the browser says it plays the lessons, and no player is said to have given up', async () => {
			await open('bars');
			assert.equal(await call('playerFailed'), null);
			const clip = await call('decodesClip');
			// Firefox on Linux plays H.264 through the system's FFmpeg: the target jobs install it (devices/desktop/
			// provision.ts), the machine these tests run on may have none. Then both must say so, and not with a
			// decode error, which alone counts as the device's (suite/videoHere.ts). Edge brings its own decoder.
			const plays = await call('playsVideo');
			if (browserName !== 'firefox') assert.ok(plays);
			assert.deepEqual([clip.decoded, clip.code], plays ? [true, null] : [false, 4], JSON.stringify(clip));
			// The player's error view, as Player.svelte draws it, with a media error of its own element.
			const failed = await browser.execute(() => {
				const box = document.createElement('div');
				box.innerHTML = '<video></video><div class="overlay error" role="alert"><p>Impossibile caricare il video.</p><button>Riprova</button></div>';
				document.body.append(box);
				return true;
			});
			assert.ok(failed);
			const shown = await call('playerFailed');
			assert.equal(shown?.text, 'Impossibile caricare il video. Riprova');
			assert.equal(shown?.code, null);
		});

		test('the audit says a page laid out wider than the screen shows at the scale it asked, not one a little zoomed', async () => {
			await open('clean');
			// The visible part as a phone reports it: a stand-in, the window's own being the whole window. `as`: the
			// browser as the page sees it (its user agent, touch points), the width laid out and the viewport's width.
			type As = { agent?: string; touch?: number; laid?: number; width?: string; ratio?: number };
			const fake = (scale: number, asked: number, short: number, as: As = {}) =>
				browser.execute(
					(scale, asked, short, as: As) => {
						if (as.agent) Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => as.agent });
						if (as.touch !== undefined) Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => as.touch });
						if (as.ratio) Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => as.ratio });
						if (as.laid) Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, get: () => as.laid });
						let meta = document.querySelector('meta[name="viewport"]');
						if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'viewport' })));
						meta.setAttribute('content', `width=${as.width ?? 'device-width'}, initial-scale=${asked}`);
						const laid = document.documentElement.clientWidth;
						const width = ((laid - short) * asked) / scale;
						const real = window.visualViewport!;
						Object.defineProperty(window, 'visualViewport', {
							configurable: true,
							value: {
								width,
								height: real.height,
								scale,
								offsetLeft: 0,
								offsetTop: 0,
								pageLeft: scrollX,
								pageTop: scrollY,
								addEventListener: () => {},
								removeEventListener: () => {}
							}
						});
					},
					scale,
					asked,
					short,
					as
				);
			const wider = async () => (await call('audit')).filter((p) => p.startsWith('The page is laid out'));
			await fake(0.975, 0.975, 76);
			assert.match((await wider()).join(' | '), /^The page is laid out 76 px wider than the screen shows: \d+ px at scale 0\.975, \d+ shown at the scale asked \(0\.975\)$/);
			await fake(1.015, 1, 0);
			assert.deepEqual(await wider(), [], 'zoomed a little past the scale asked, all of it shown');
			await fake(0.862, 0.843, 0);
			assert.deepEqual(await wider(), [], 'Firefox a little off the scale asked, all of it shown');
			await fake(1.5, 1, 300);
			assert.deepEqual(await wider(), [], 'a page the person zoomed');
			// The fault the check was made for, planted again: the page laid out 569 wide at 0.975, 450 shown
			// (31-phone-firefox-1 and 29-phone-chrome-1), also where the browser asks as a desktop.
			const firefoxDesktop = 'Mozilla/5.0 (X11; Linux x86_64; rv:152.0) Gecko/20100101 Firefox/152.0';
			const planted = /^The page is laid out 119 px wider than the screen shows: 569 px at scale 0\.975, 450 shown at the scale asked \(0\.975\)$/;
			await fake(0.975, 0.975, 119, { laid: 569, width: '569' });
			assert.match((await wider()).join(' | '), planted);
			await fake(0.975, 0.975, 119, { laid: 569, width: '569', agent: firefoxDesktop, touch: 5 });
			assert.match((await wider()).join(' | '), planted, 'the desktop agent alone skips nothing');
			// The desktop site Firefox for Android asks for on an unfolded foldable, zoomed to a field to scale 1: 846 of
			// its 980 px shown (android-35-foldable-firefox-3). Said as a note, not as a problem.
			const site = { laid: 980, agent: firefoxDesktop, touch: 5 };
			await fake(1, 1, 134, site);
			assert.deepEqual(await wider(), [], 'the desktop site zoomed by the browser');
			const zoomed = (await call('audit')).filter((p) => p.startsWith(DESKTOP_SITE_ZOOMED));
			assert.deepEqual(zoomed, [`${DESKTOP_SITE_ZOOMED}134 px a pan away, 980 px at scale 1.000, 846 shown at the scale asked (1)`]);
			// Zoomed by the system's text size, that site is wider or narrower than 980 px: 85 % and 115 % on a phone, 85 % on
			// an unfolded foldable (android-28-phone-firefox-1 and -3, android-35-foldable-firefox-2).
			for (const [laid, short, ratio] of [[1143, 723, 60 / 35], [871, 487, 60 / 16], [1150, 322, 60 / 27]]) {
				await fake(1, 1, short, { ...site, laid, ratio });
				assert.deepEqual(await wider(), [], `the desktop site ${laid} px wide`);
				// Another width at that pixel ratio, or that width at another one, is none Firefox lays out.
				await fake(1, 1, short, { ...site, laid: laid + 12, ratio });
				assert.equal((await wider()).length, 1, `${laid + 12} px`);
			}
			// A tablet's at text 300 %: all of it on the screen at a scale a little under the one asked, nothing to say; zoomed
			// to a field, the note. The same numbers of another browser with part of it out of sight: the fault.
			await fake(0.612, 0.625, 7, { ...site, laid: 327, ratio: 6 });
			assert.deepEqual((await call('audit')).filter((p) => /laid out|^The desktop site/.test(p)), []);
			await fake(0.625, 0.625, 60, { ...site, laid: 327, ratio: 6 });
			assert.deepEqual(await wider(), [], 'the desktop site at text 300 %, zoomed');
			await fake(0.625, 0.625, 60, { ...site, laid: 312, ratio: 60 / 7 });
			assert.deepEqual(await wider(), [], 'the same on a screen of 440 dpi');
			await fake(0.625, 0.625, 60, { laid: 327, ratio: 6, touch: 5, agent: 'Mozilla/5.0 (Android 11; Mobile; rv:152.0) Gecko/152.0 Firefox/152.0' });
			assert.match((await wider()).join(' | '), /^The page is laid out 60 px wider than the screen shows: 327 px/);
			await fake(1, 1, 134, { ratio: 1, agent: firefoxDesktop });
			// The same numbers anywhere else are still the fault: no touch screen, a phone's agent, another width.
			for (const as of [{ ...site, touch: 0 }, { ...site, agent: 'Mozilla/5.0 (Android 15; Mobile; rv:152.0) Gecko/152.0 Firefox/152.0' }, { ...site, laid: 1000 }, { ...site, laid: 1143 }, { ...site, laid: 1960 }])
				assert.match((await (await fake(1, 1, 134, as), wider())).join(' | '), /^The page is laid out \d+ px wider than the screen shows/, JSON.stringify(as));
			// Skipped there, an open dialog and its buttons are judged against what the screen shows: whole inside, nothing
			// said; reaching past its right side, the dialog and its button are.
			const place = (left: number) =>
				browser.execute((left: number) => {
					document.getElementById('far')?.remove();
					const dialog = Object.assign(document.createElement('dialog'), { id: 'far' });
					dialog.style.cssText = `position:fixed;margin:0;left:${left}px;top:40px;width:200px;height:100px;padding:0`;
					const close = Object.assign(document.createElement('button'), { textContent: 'Chiudi' });
					close.style.marginLeft = '150px';
					dialog.append(close);
					document.body.append(dialog);
					dialog.show();
				}, left);
			const off = async () => (await call('audit')).filter((p) => / off what the screen shows: /.test(p));
			await place(100);
			await fake(1, 1, 134, site);
			assert.deepEqual(await off(), [], 'a dialog whole inside');
			await place(760);
			await fake(1, 1, 134, site);
			const outside = await off();
			assert.ok(outside.some((p) => /^A dialog off what the screen shows: /.test(p)), outside.join(' | '));
			assert.ok(outside.some((p) => /^A button off what the screen shows: .*Chiudi/.test(p)), outside.join(' | '));
			// An open popover (a menu) a pan away is said the same way; one whole inside is not.
			const menu = (left: number) =>
				browser.execute((left: number) => {
					document.getElementById('far')?.remove();
					document.getElementById('menu-far')?.remove();
					const pop = Object.assign(document.createElement('div'), { id: 'menu-far' });
					pop.setAttribute('popover', '');
					pop.style.cssText = `position:fixed;margin:0;inset:auto;left:${left}px;top:40px;width:200px;height:100px;padding:0`;
					pop.append(Object.assign(document.createElement('button'), { textContent: 'Rinomina' }));
					document.body.append(pop);
					pop.showPopover();
				}, left);
			await menu(100);
			await fake(1, 1, 134, site);
			assert.deepEqual(await off(), [], 'a menu whole inside');
			await menu(760);
			await fake(1, 1, 134, site);
			const away = await off();
			assert.ok(away.some((p) => /^A popover off what the screen shows: /.test(p)), away.join(' | '));
		});

		test('the audit reaches a stepped card by its strip, not one covered whole or to a sliver', async () => {
			await open('stacked');
			const problems = await call('audit');
			const covered = (label: string) => problems.some((p) => p.startsWith(`Covered: button.card "${label}"`));
			assert.equal(covered('Earlier'), false, problems.join(' | '));
			assert.equal(covered('Later'), false, problems.join(' | '));
			assert.equal(covered('Led'), false, problems.join(' | '));
			assert.equal(covered('Hidden'), true, problems.join(' | '));
			assert.equal(covered('Sliver'), true, problems.join(' | '));
			assert.deepEqual(
				problems.filter((p) => /Pile|Over it/.test(p)).map((p) => /"(.+?)"/.exec(p)![1]),
				['Pile sliver'],
				problems.join(' | ')
			);
			// Narrower than a finger: its whole width must be free, and the line says that the rule was used.
			const narrow = problems.filter((p) => p.startsWith(NARROW_STRIP));
			assert.deepEqual(narrow, [`${NARROW_STRIP}button.card "Thin", 7 px wide`]);
			assert.equal(covered('Thin'), false, problems.join(' | '));
			assert.equal(covered('Thin sliver'), true, problems.join(' | '));
			assert.equal(covered('Thin half'), true, problems.join(' | '));
			assert.equal(await call('exists', '.card span'), false, 'no probe left in a card');
		});

		test('the audit reaches a head that sticks inside a scrolled box, not one covered there', async () => {
			await open('sticky');
			const problems = await call('audit');
			assert.equal(problems.some((p) => p.includes('"Monday"')), false, problems.join(' | '));
			assert.ok(problems.some((p) => p.startsWith('Covered: button "Buried day"')), problems.join(' | '));
		});

		test('the audit scrolls a control from under a button floating in the middle, not one that stays there', async () => {
			await open('floating');
			const problems = await call('audit');
			const covered = (label: string) => problems.some((p) => p.startsWith('Covered: button') && p.includes(`"${label}"`));
			assert.equal(covered('Star'), false, problems.join(' | '));
			assert.equal(covered('Under a later card'), false, problems.join(' | '));
			assert.equal(covered('Round'), false, problems.join(' | '));
			assert.equal(covered('Round and half covered'), true, problems.join(' | '));
			assert.equal(covered('Pill at the edge'), false, problems.join(' | '));
			assert.equal(covered('Never clear'), true, problems.join(' | '));
			assert.equal(covered('Covered whole'), true, problems.join(' | '));
			assert.equal(await browser.execute(() => scrollY), 0, 'scrolled back');
		});

		test('the audit scrolls the box a control stands in from under a floating button, where the page does not scroll', async () => {
			// The calendar's day in a low window: a box of hours, and a button floating over its middle.
			const covered = async (end: number) => {
				await open('clean');
				await browser.execute((end: number) => {
					document.body.style.margin = '0';
					document.body.innerHTML = `<div id="hours" style="position:fixed;inset:0;overflow-y:auto">
						<div style="position:relative;height:calc(100vh + ${end}px)"><button style="position:absolute;left:0;bottom:${end}px;width:200px;height:24px">Last of the day</button></div></div>
						<button style="position:fixed;left:0;top:calc(50vh - 30px);width:200px;height:60px">Over it</button>
						<button style="position:fixed;left:0;bottom:0;width:200px;height:calc(50vh - 40px)">Below it</button>`;
				}, end);
				assert.ok(await browser.execute(() => document.documentElement.scrollHeight <= innerHeight), 'the page does not scroll');
				return (await call('audit')).filter((p) => p.startsWith('Covered: button "Last of the day"'));
			};
			// Room below it, so that it comes above the button; and none: it stays under the lower one.
			const height = await browser.execute(() => innerHeight);
			assert.deepEqual(await covered(height), [], 'scrolled above the button');
			assert.equal((await covered(8)).length, 1, 'no room to bring it out: covered');
		});

		test('the audit reaches a stepped card by its strip in a box under a header, a button floating over its middle', async () => {
			// The calendar's week in a page zoomed to 200 %, cards narrower than a finger: the later one lies `step` px down over the first one.
			const covered = async (step: number) => {
				await open('clean');
				await browser.execute((step: number) => {
					document.body.style.margin = '0';
					document.body.innerHTML = `<div style="position:relative;z-index:1;height:80px;background:#fff">Header</div>
						<div style="height:calc(100vh - 80px);overflow-y:auto"><div style="position:relative;height:300vh">
						<button style="position:absolute;left:40px;top:calc(50vh - 140px);width:12px;min-width:0;height:120px;padding:0;overflow:hidden">First card</button>
						<button style="position:absolute;left:40px;top:calc(50vh - 140px + ${step}px);width:12px;min-width:0;height:120px;padding:0;overflow:hidden">Later card</button></div></div>
						<button style="position:fixed;left:0;top:calc(50vh - 20px);width:300px;height:100px">Over it</button>`;
				}, step);
				return (await call('audit')).filter((p) => p.startsWith('Covered: button "First card"'));
			};
			assert.deepEqual(await covered(40), [], 'its upper strip is free above the button');
			assert.equal((await covered(8)).length, 1, 'too low a strip for a finger');
		});

		test('the audit finds a sheet\u2019s button under a message that stays, and none once it is clear', async () => {
			await open('clean');
			// In the dialog: outside of it a modal dialog makes the message inert, and a press goes through.
			await browser.execute(() => {
				const box = 'position: fixed; inset: auto; left: 0; bottom: 0; margin: 0; width: 100%; max-width: none; border: 0; padding: 0;';
				document.body.insertAdjacentHTML(
					'beforeend',
					`<dialog class="sheet" style="${box} height: 200px"><button style="position: absolute; bottom: 0; left: 0; width: 100%; height: 48px">Confirm</button>
					<div class="toaster" popover="manual" style="${box} height: 60px">Saved <button>Undo</button></div></dialog>`
				);
				document.querySelector<HTMLDialogElement>('dialog.sheet')!.showModal();
				document.querySelector<HTMLElement>('.toaster')!.showPopover();
			});
			const covered = async () => (await call('audit')).filter((p) => p.startsWith('Covered'));
			const found = await covered();
			assert.equal(found.length, 1, found.join(' | '));
			assert.match(found[0]!, /^Covered: button "Confirm" by (div\.toaster|button "Undo")/);
			// Above the button, as the app shows its messages.
			await browser.execute(() => (document.querySelector<HTMLElement>('.toaster')!.style.bottom = '56px'));
			assert.deepEqual(await covered(), []);
			await browser.execute(() => {
				const message = document.querySelector<HTMLElement>('.toaster')!;
				message.style.bottom = '0';
				message.hidePopover();
			});
			assert.deepEqual(await covered(), []);
		});

		test('the audit finds what is fixed to the page instead of the window', async () => {
			await open('adrift');
			const adrift = async (...asked: Parameters<PageApi['audit']>) => (await call('audit', ...asked)).filter((p) => p.startsWith('Fixed to the page'));
			const problems = await adrift();
			assert.equal(problems.length, 1, problems.join(' | '));
			assert.match(problems[0]!, /button\.held "Book"/);
			assert.ok(!problems[0]!.endsWith(BARE_TOO), problems[0]);
			// One look at the window, which scrolls nothing (suite/safariShift.ts).
			const seen = await browser.execute(() => [innerWidth, innerHeight, scrollY, document.querySelector('.held')!.getBoundingClientRect().top]);
			const { width, inner, shown, top } = await call('windowShown', '.held');
			assert.deepEqual([width, inner, top], [seen[0], seen[1], seen[3]]);
			assert.ok(Math.abs(inner - shown) < 20, `${shown} of ${inner}`);
			assert.equal(await browser.execute(() => scrollY), seen[2]);
			// With the bare box for Safari on iOS 26.0: caught by the body, it is the page's fault still; only where
			// nothing at all is held did the box move too. Without it the audit never speaks of one.
			const caught = (what: 'body' | 'documentElement') =>
				browser.execute((what) => {
					for (const e of [document.body, document.documentElement]) e.style.transform = e === document[what] ? 'translateY(0)' : '';
				}, what);
			await caught('body');
			const byBody = await adrift(null, true);
			assert.ok(byBody.length && byBody.every((p) => !p.endsWith(BARE_TOO)), byBody.join(' | '));
			await caught('documentElement');
			const byAll = await adrift(null, true);
			assert.ok(byAll.some((p) => p.endsWith(BARE_TOO)), byAll.join(' | '));
			const usual = await adrift();
			assert.ok(usual.length && usual.every((p) => !p.endsWith(BARE_TOO)), usual.join(' | '));
			await browser.execute(() => document.documentElement.removeAttribute('style'));
			// On a page no longer than its window as well.
			await browser.execute(() => document.querySelector('.text')?.remove());
			assert.equal((await adrift()).length, 1);
			assert.equal((await adrift(null, true)).length, 1);
			await browser.execute(() => document.querySelector('.held')?.remove());
			assert.deepEqual(await adrift(), []);
			assert.equal(await call('exists', 'html i'), false, 'no probe left');
		});

		test('the audit wants the tab bar\u2019s names whole, all of them or none', async () => {
			await open('clean');
			const problems = async (width: number, change = '') => {
				await browser.execute(
					(width: number, change: string) => {
						document.querySelector('[data-shell-tabbar]')?.remove();
						const bar = document.createElement('nav');
						bar.setAttribute('data-shell-tabbar', '');
						bar.style.cssText = `position:absolute;top:0;left:0;display:grid;grid-template-columns:repeat(2,${width}px)`;
						const label =
							'display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:16px sans-serif;max-width:100%';
						bar.innerHTML = ['Calendario', 'Mappa']
							.map(
								(t) =>
									`<a href="#${t}" style="min-width:0;min-height:44px"><span style="${label}">${t}</span></a>`
							)
							.join('');
						for (const name of bar.querySelectorAll('span'))
							if (change.startsWith('all ') || name.textContent === 'Mappa')
								name.style.cssText += ';' + change.replace(/^all /, '');
						if (change.startsWith('bar ')) bar.style.cssText += ';' + change.slice(4);
						document.body.prepend(bar);
					},
					width,
					change
				);
				return (await call('audit')).filter((p) => /tab/i.test(p));
			};
			// Tabs with room for the shorter name alone, in the font this browser draws them in.
			const [longer, shorter] = await browser.execute(() =>
				['Calendario', 'Mappa'].map((text) => {
					const name = Object.assign(document.createElement('span'), { textContent: text });
					name.style.cssText = 'position:absolute;white-space:nowrap;font:16px sans-serif';
					document.body.append(name);
					const { width } = name.getBoundingClientRect();
					name.remove();
					return width;
				})
			) as [number, number];
			assert.ok(longer < 120 && shorter + 4 < longer, `${longer}, ${shorter}`);
			const narrow = Math.ceil(shorter) + 1;
			assert.deepEqual(await problems(120), [], 'whole');
			const cut = await problems(narrow);
			assert.equal(cut.length, 1, cut.join(' | '));
			assert.match(cut[0]!, /^A tab\u2019s name cut short: a "Calendario"/);
			assert.deepEqual(await problems(narrow, 'all opacity:0'), [], 'none drawn, all read out');
			const out = await problems(120, 'bar width:200px');
			assert.equal(out.length, 1, out.join(' | '));
			assert.match(out[0]!, /^A tab out of its bar: a "Mappa"/);
			assert.match(
				(await problems(120, 'opacity:0')).join(),
				/^Tabs with a name beside tabs without: a "Mappa"$/
			);
			assert.match(
				(await problems(narrow, 'all visibility:hidden')).join(),
				/^A tab without a name: a "Calendario",A tab without a name: a "Mappa"$/
			);
		});

		test('the audit measures the tab bar\u2019s names in their box when a translator wrapped them', async () => {
			await open('clean');
			const cut = async (width: number) => {
				await browser.execute((width: number) => {
					document.querySelector('[data-shell-tabbar]')?.remove();
					const bar = document.createElement('nav');
					bar.setAttribute('data-shell-tabbar', '');
					bar.style.cssText = `position:absolute;top:0;left:0;display:grid;grid-template-columns:${width}px`;
					bar.innerHTML =
						'<a href="#c" style="min-width:0;min-height:44px"><span style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:16px sans-serif">' +
						'<font style="vertical-align:inherit"><font style="vertical-align:inherit">Calendariocale</font></font></span></a>';
					document.body.prepend(bar);
				}, width);
				return (await call('audit')).filter((p) => /tab/i.test(p));
			};
			assert.deepEqual(await cut(200), [], 'whole');
			assert.deepEqual(await cut(60), ['A tab\u2019s name cut short: a "Calendariocale"']);
		});

		test('the audit finds an open menu that lies under the sheet it was opened in', async () => {
			await open('clean');
			/** The menu stands inside the sheet or at the end of the page, as the app put it; what is opened last lies on top. */
			const under = async (menuIn: 'dialog' | 'body', openerIn: 'dialog' | 'body', last: 'menu' | 'sheet') => {
				await browser.execute(
					(menuIn: string, openerIn: string, last: string) => {
						document.querySelectorAll('dialog, .menu-test').forEach((e) => e.remove());
						const dialog = document.createElement('dialog');
						dialog.style.cssText = 'width:300px;height:300px';
						document.body.append(dialog);
						const menu = document.createElement('div');
						menu.className = 'menu-test';
						menu.id = 'menu-test';
						menu.popover = 'manual';
						menu.innerHTML = '<button style="width:100px;height:60px">Rinomina</button>';
						document.querySelector(menuIn)!.append(menu);
						const button = document.createElement('button');
						button.className = 'menu-test';
						button.setAttribute('aria-controls', menu.id);
						button.textContent = 'Menu';
						document.querySelector(openerIn)!.append(button);
						if (last === 'sheet') menu.showPopover();
						dialog.showModal();
						if (last === 'menu') menu.showPopover();
					},
					menuIn,
					openerIn,
					last
				);
				return (await call('audit')).filter((p) => p.startsWith('An open menu'));
			};
			assert.deepEqual(await under('dialog', 'dialog', 'menu'), [], 'on top');
			assert.match(
				(await under('body', 'dialog', 'sheet')).join(' | '),
				/^An open menu under something else: div\.menu-test "Rinomina" under dialog "Menu"$/
			);
			assert.deepEqual(await under('body', 'body', 'sheet'), [], 'the menu the sheet was opened from');
			await browser.execute(() => document.querySelectorAll('dialog, .menu-test').forEach((e) => e.remove()));
		});

		test('the audit finds a button off the side of its sheet, though it can be scrolled to', async () => {
			await open('clean');
			const problems = async (columns: string, row = '') => {
				await browser.execute(
					(columns: string, row: string) => {
						document.querySelector('dialog')?.remove();
						const dialog = document.createElement('dialog');
						dialog.style.cssText = 'box-sizing:border-box;width:200px;padding:0;border:0;overflow:hidden';
						// Beside a row that is swept, something else too wide: else the sheet is not looked at.
						dialog.innerHTML =
							'<div class="body" style="overflow:auto;max-height:200px">' +
							(row && '<i style="display:block;width:230px;height:1px"></i>') +
							`<div style="${row}">` +
							`<div style="display:grid;grid-template-columns:${columns}"><button style="justify-self:start;min-width:0;width:44px;height:44px">Vai</button>` +
							'<button style="min-width:0;width:44px;height:44px">Menu</button></div></div></div>';
						document.body.append(dialog);
						dialog.showModal();
					},
					columns,
					row
				);
				return (await call('audit')).filter((p) => /sheet/.test(p));
			};
			assert.deepEqual(await problems('1fr auto'), [], 'inside');
			const off = await problems('190px auto');
			assert.equal(off.length, 1, off.join(' | '));
			assert.match(off[0]!, /^A button off the side of its sheet: button "Menu" \(190 to 234 of /);
			assert.deepEqual(await problems('190px auto', 'overflow-x:auto'), [], 'in a row that is swept aside');
			await browser.execute(() => document.querySelector('dialog')?.remove());
		});

		test('a sheet that is not raised keeps its list from being the end of the page, one that is does not', async () => {
			await open('ends');
			// The map on a tablet on its side: its bars let go, so the page scrolls, the bar at its end.
			await browser.execute(() => {
				const list = document.querySelector<HTMLElement>('.list')!;
				list.style.overflow = 'hidden';
				const sheet = document.createElement('div');
				sheet.className = 'sheet';
				sheet.style.height = '100%';
				list.style.height = 'calc(100% - 50px)';
				sheet.innerHTML = '<button class="handle" aria-expanded="false" style="width:60px;height:44px" aria-label="Raise"></button>';
				list.replaceWith(sheet);
				sheet.append(list);
				sheet.insertAdjacentHTML('afterend', '<p style="position:absolute;top:0;margin:0">No map can be drawn here</p>');
				document.querySelector('main')!.style.paddingBottom = '0';
			});
			const under = async () => (await call('audit')).filter((p) => p.startsWith('The end of the page'));
			const raised = (is: boolean) => browser.execute((is) => document.querySelector('.handle')!.setAttribute('aria-expanded', String(is)), is);
			assert.deepEqual(await under(), [], 'the last row waits for the sheet to be raised');
			// The row the sheet happens to end at, whole and under the bar: the map half raised in Firefox.
			await browser.execute(() => document.querySelectorAll<HTMLElement>('.list li').forEach((li) => (li.style.height = '20px')));
			await browser.execute(() => {
				document.querySelector<HTMLElement>('.sheet')!.style.position = 'relative';
				document.querySelector<HTMLElement>('.list')!.style.cssText = 'overflow:hidden;position:absolute;inset:auto 0 0;height:100px';
			});
			assert.deepEqual(await under(), [], 'nor is the row the sheet is cut at the end');
			await browser.execute(() => {
				for (const li of document.querySelectorAll<HTMLElement>('.list li')) li.style.height = '';
				document.querySelector<HTMLElement>('.list')!.style.cssText = 'overflow:hidden;height:calc(100% - 50px)';
			});
			assert.equal(await call('sheetRaised'), false, 'not raised');
			await raised(true);
			await browser.execute(() => (document.querySelector<HTMLElement>('.sheet')!.style.transform = 'translateY(40px)'));
			assert.equal(await call('sheetRaised'), false, 'on its way up');
			await browser.execute(() => {
				const main = document.querySelector('main')!;
				main.style.overflow = 'hidden';
				main.scrollTop = 40;
			});
			assert.equal(await call('sheetRaised'), false, 'on its way up, the box round it scrolled');
			await browser.execute(() => {
				const main = document.querySelector('main')!;
				main.scrollTop = 0;
				main.style.overflow = '';
			});
			await browser.execute(() => (document.querySelector<HTMLElement>('.sheet')!.style.transform = ''));
			assert.equal(await call('sheetRaised'), true);
			assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'raised, and nothing scrolls to it');
			// One that shows all it has, under the bar, is said.
			await raised(false);
			await browser.execute(() => {
				document.querySelector<HTMLElement>('.list')!.style.overflow = 'visible';
				document.querySelector<HTMLElement>('.list')!.style.height = 'auto';
			});
			assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'in sight under the bar');
		});

		test('the audit looks at the buttons of the map without scrolling the box round its lowered sheet', async () => {
			await open('ends');
			await browser.execute(() => {
				document.querySelector('main')!.innerHTML =
					'<div class="view" style="position:relative;overflow:hidden;height:300px"><button class="zoom" style="position:absolute;top:220px;width:60px;height:44px">Zoom</button>' +
					'<div class="sheet" style="position:absolute;top:270px;width:100%;height:300px"><button class="handle" aria-expanded="false" style="width:60px;height:30px" aria-label="Raise"></button>' +
					'<a href="#row" class="row" style="position:absolute;top:200px">Row</a></div></div>';
				const box = document.querySelector<HTMLElement>('.view')!;
				box.addEventListener('scroll', () => (box.dataset.scrolled = 'yes'));
			});
			const scrolled = () => browser.execute(async () => {
				await new Promise((done) => setTimeout(done, 300));
				const box = document.querySelector<HTMLElement>('.view')!;
				return [box.scrollTop > 0, box.dataset.scrolled ?? 'no'];
			});
			await call('audit');
			await call('center', '.zoom');
			const [at] = await scrolled();
			assert.equal(at, false, 'the box is where it was');
			// A row of the sheet itself is still brought into sight as the browser does it: the app then raises the sheet.
			await call('center', '.row');
			assert.deepEqual(await scrolled(), [true, 'yes']);
		});

		test('on iOS the audit never asks for a place past the ends of the page, and still sees its end', async () => {
			await open('ends');
			// What it asks the browser for, and the browser taken for one of iOS where `ios` says so.
			const asked = (ios: boolean) =>
				browser.execute(async (ios) => {
					const tops: number[] = [];
					const { scrollTo } = window;
					const { supports } = CSS;
					window.scrollTo = ((to: ScrollToOptions) => {
						tops.push(to.top!);
						Reflect.apply(scrollTo, window, [to]);
					}) as typeof window.scrollTo;
					CSS.supports = ((...of: [string, string]) => (of[0] === '-webkit-touch-callout' ? ios : Reflect.apply(supports, CSS, of))) as typeof CSS.supports;
					try {
						const problems: string[] = await (window as unknown as { __ci: { audit(): Promise<string[]> } }).__ci.audit();
						const last = document.documentElement.scrollHeight - document.documentElement.clientHeight;
						return { most: Math.max(...tops), least: Math.min(...tops), last, end: problems.filter((p) => p.startsWith('The end of the page')) };
					} finally {
						Object.assign(window, { scrollTo });
						CSS.supports = supports;
					}
				}, ios);
			// Safari's bars folded: 100 px more show, and `clientHeight` knows nothing of it.
			const fold = () => browser.execute(() => {
				const high = innerHeight + 100;
				Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => high });
				Object.defineProperty(visualViewport!, 'height', { configurable: true, get: () => high });
			});
			// A page longer than its window, its last words under the bar: seen only from its very end.
			await browser.execute(() => {
				document.querySelector('main')!.style.cssText = 'height: auto; padding-bottom: 0';
			});
			const long = await asked(true);
			assert.ok(long.last > 0, 'the page is longer than its window');
			assert.equal(long.most, long.last, 'to its end and no further');
			assert.equal(long.least, 0);
			assert.match(long.end.join(' | '), /^The end of the page stays under the tab bar: li "Six"/);
			await fold();
			assert.equal((await asked(true)).most, long.last - 100, 'to the end there is with the bars folded');
			await open('ends');
			// One that all fits has no other place than its top.
			await browser.execute(() => {
				const main = document.querySelector('main')!;
				main.style.cssText = 'height: 40px';
				main.innerHTML = '<p>Six</p>';
			});
			const short = await asked(true);
			assert.deepEqual([short.most, short.least, short.last], [0, 0, 0]);
			// Nor with the bars folded, where its end reckons to 100 px above its top.
			await fold();
			const folded = await asked(true);
			assert.deepEqual([folded.most, folded.least], [0, 0], 'no place above the top');
			// The others stop by themselves, and are asked as before: none of them takes itself for iOS.
			assert.ok((await asked(false)).most > 0);
			assert.equal(await browser.execute(() => CSS.supports('-webkit-touch-callout', 'none')), false);
		});

		test('the audit finds what sticks to a box that does not scroll, and not where only paint is contained', async () => {
			await open('held');
			const names = () =>
				browser.execute(() =>
					['.hidden .name', '.cured .name', '.cured'].map((css) =>
						Math.round(document.querySelector(css)!.getBoundingClientRect().top)
					)
				);
			// The card starts at 100: its name is due 6 px under that, then under the days at 106.
			assert.deepEqual(await names(), [206, 106, 100]);
			await browser.execute(() => scrollTo(0, 150));
			assert.deepEqual(await names(), [56, 106, -50]);
			const stuck = (await call('audit')).filter((p) => p.startsWith('Sticks to a box'));
			assert.equal(stuck.length, 1, stuck.join(' | '));
			assert.match(stuck[0]!, /span\.name "Algorithms"/);
		});

		test('the audit finds the end of a page under the tab bar, not a list that scrolls above it', async () => {
			await open('ends');
			const under = async () => (await call('audit')).filter((p) => p.startsWith('The end of the page'));
			assert.deepEqual(await under(), [], 'the list is scrolled in its box, which ends above the bar');
			await browser.execute(() => (document.querySelector<HTMLElement>('main')!.style.paddingBottom = '0'));
			assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'its box ends under the bar');
			assert.equal(await browser.execute(() => document.querySelector('.list')!.scrollTop), 0, 'and is put back');
			await browser.execute(() => {
				document.querySelector('main')!.style.paddingBottom = '';
				document.querySelector<HTMLElement>('.list')!.style.overflow = 'visible';
			});
			assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'a list that does not scroll');
			// The map in a low window, once: cut off, with nothing to scroll it.
			await browser.execute(() => (document.querySelector<HTMLElement>('.list')!.style.overflow = 'hidden'));
			assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: li "Six"/, 'a list cut off');
			await browser.execute(() => {
				const list = document.querySelector<HTMLElement>('.list')!;
				list.style.overflow = '';
				list.style.height = '8px';
			});
			assert.match((await under()).join(' | '), /^The end of the page is cut off by its box: li "Six"/, 'a list squeezed above the bar');
			const lastIn = (css: string) =>
				browser.execute((css) => {
					document.querySelector<HTMLElement>('.list')!.style.height = '';
					document.querySelector('.list li:last-child')!.innerHTML = `<p style="margin: 0; overflow: hidden; ${css}"><span>Six</span></p>`;
				}, css);
			await lastIn('font: 14px/1 sans-serif');
			assert.deepEqual(await under(), [], 'a line no higher than its letters');
			await lastIn('width: 1px; height: 1px');
			assert.deepEqual(await under(), [], 'a text for screen readers');
			// Hours with events placed among them: the lowest is the end, not the one that comes last.
			const hours = (free: number) =>
				browser.execute((free: number) => {
					const event = (at: string, text: string) => `<p style="position: absolute; margin: 0; ${at}; font: 14px/20px sans-serif">${text}</p>`;
					document.querySelector('.list')!.innerHTML =
						`<div style="position: relative; height: 300vh">${event(`bottom: ${free}px`, 'Evening')}${event('top: 0', 'Night')}</div>`;
					document.querySelector('main')!.style.paddingBottom = '0';
				}, free);
			await hours(80);
			assert.deepEqual(await under(), [], 'the last event is the first of the day');
			await hours(0);
			assert.match((await under()).join(' | '), /^The end of the page stays under the tab bar: p "Evening"/);
		});

		test('the audit finds a page that ends before its content', async () => {
			await open('short');
			const ends = async () => (await call('audit')).filter((p) => p.startsWith('The page ends'));
			const problems = await ends();
			assert.equal(problems.length, 1, problems.join(' | '));
			assert.match(problems[0]!, /^The page ends \d+px before its content: p\.last "Services"/);
			// What scrolls in a box of its own is reached there, though it is longer than the page.
			await browser.execute(() => document.querySelector('.last')?.remove());
			assert.deepEqual(await ends(), []);
			// On a page no longer than its window as well.
			await browser.execute(() => {
				document.querySelector('main')!.style.cssText = 'height: 40px';
				document.querySelector('.text')!.remove();
			});
			assert.equal((await ends()).length, 1);
		});

		test('the audit lets a fixed bar stand under the end of its page, but not under the window', async () => {
			await open('short');
			const ends = async () => (await call('audit')).filter((p) => p.startsWith('The page ends'));
			// The end of a page in Firefox on Android once its own bars are gone: the window goes on below it.
			await browser.execute(() => {
				const main = document.querySelector('main')!;
				main.style.cssText = 'height: 40px';
				main.innerHTML =
					'<p style="margin: 0">Paths</p>' +
					'<div class="steps" style="position: fixed; inset: auto 0 10px"><p style="margin: 0"><span class="count">Step 1</span></p></div>';
			});
			assert.deepEqual(await ends(), []);
			await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.bottom = '-40px'));
			assert.match((await ends()).join(' | '), /^The page ends \d+px before its content: span\.count "Step 1"$/, 'under the window');
			// Firefox on Android: a window's height told late, less than the part of the page on the screen.
			await browser.execute(() => {
				const real = innerHeight;
				const own = Object.getOwnPropertyDescriptor(window, 'innerHeight')!;
				Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => real - 38 });
				Object.assign(window, { ownHeight: () => Object.defineProperty(window, 'innerHeight', own) });
				document.querySelector<HTMLElement>('.steps')!.style.bottom = '10px';
			});
			assert.deepEqual(await ends(), [], 'in the window, whose height is told late');
			await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.bottom = '-40px'));
			assert.equal((await ends()).length, 1, 'under the window, whose height is told late');
			await browser.execute(() => void (window as unknown as { ownHeight(): void }).ownHeight());
			// Firefox's desktop site on a tablet: a script scrolls further than a finger comes, and the part on the screen
			// then starts above the window, what is fixed drawn as much too low. Judged where a finger leaves the page.
			const desktopSite = (stays: boolean) =>
				browser.execute((stays: boolean) => {
					const main = document.querySelector<HTMLElement>('main')!;
					main.style.height = innerHeight + 104 + 'px';
					document.querySelector<HTMLElement>('.steps')!.style.bottom = '10px';
					const real = innerHeight;
					const above = () => (stays ? -104 : Math.min(0, document.documentElement.scrollHeight - real - 104 - scrollY));
					Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => real - 66 });
					Object.defineProperty(visualViewport!, 'height', { configurable: true, get: () => real });
					Object.defineProperty(visualViewport!, 'offsetTop', { configurable: true, get: above });
				}, stays);
			await desktopSite(false);
			assert.deepEqual(await ends(), [], 'where a finger leaves the page');
			await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.bottom = '-40px'));
			assert.equal((await ends()).length, 1, 'under the screen, where a finger leaves the page');
			await desktopSite(true);
			assert.equal((await ends()).length, 1, 'too low wherever the page stands');
			await browser.execute(() => {
				const main = document.querySelector<HTMLElement>('main')!;
				main.style.height = '40px';
				Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => document.documentElement.clientHeight });
				for (const name of ['height', 'offsetTop']) delete (visualViewport as unknown as Record<string, unknown>)[name];
			});
			// The same words in the page itself are past its end.
			await browser.execute(() => (document.querySelector<HTMLElement>('.steps')!.style.cssText = 'margin-top: 60px'));
			assert.match((await ends()).join(' | '), /^The page ends \d+px before its content: span\.count "Step 1"$/, 'not fixed');
		});

		test('the audit finds the last words of a page under a fixed bar', async () => {
			await open('short');
			const under = async (room: string, bar = '') => {
				await browser.execute(
					(room: string, bar: string) => {
						const main = document.querySelector('main')!;
						main.style.cssText = `height: auto; padding-bottom: ${room}`;
						main.innerHTML =
							'<div style="height: 150vh">Library</div><p class="end" style="margin: 0">The last path</p>' +
							`<div class="steps" style="position: fixed; inset: auto 0 0; height: 60px; background: #fff; ${bar}"><p style="margin: 0"><span>Step 1</span></p></div>`;
					},
					room,
					bar
				);
				return (await call('audit')).filter((p) => /^The (page ends|end of the page)/.test(p));
			};
			assert.deepEqual(await under('60px'), [], 'clear of the bar');
			assert.deepEqual(await under('10px'), ['The end of the page stays under a fixed bar: p.end "The last path" under div.steps "Step 1"']);
			const hidden = ['The end of the page stays under a fixed bar: p.end "The last path" under div.steps "Step 1"'];
			const wide = await browser.execute(() => {
				const range = document.createRange();
				range.selectNodeContents(document.querySelector('.end')!);
				return range.getBoundingClientRect().width;
			});
			assert.deepEqual(await under('10px', `left: ${wide * 0.05}px`), hidden, 'a letter left free by a round end');
			assert.deepEqual(await under('52px'), hidden, 'the lower part of the line');
			assert.deepEqual(await under('10px', `left: ${wide * 0.4}px`), [], 'a round button over a part of the line');
			assert.deepEqual(await under('10px', 'pointer-events: none; visibility: hidden'), [], 'a bar that is not drawn');
			// The page's own box throws right after: what was found stays.
			await browser.execute(() =>
				Object.defineProperty(document.querySelector('main')!, 'getBoundingClientRect', {
					value: () => {
						throw TypeError('no box');
					}
				})
			);
			assert.deepEqual(await under('10px'), hidden, 'beside what cannot be read');
			assert.ok((await call('audit')).some((p) => /^The audit could not read .*: TypeError: no box$/.test(p)));
		});

		test('the audit finds a fixed heading and its lines that lie under another fixed part for good', async () => {
			await open('headed');
			const covered = async () => (await call('audit')).filter((p) => p.includes('that cannot be scrolled clear'));
			assert.deepEqual(await covered(), [
				'A heading that cannot be scrolled clear: h2 "Wednesday 30 September" under button.add "Add"',
				'Part of a line by a heading that cannot be scrolled clear: p.count "2 appointments" under nav.tabs "Calendar"'
			]);
			await browser.execute(() => document.querySelector<HTMLElement>('.add')?.style.setProperty('width', '20px'));
			await browser.execute(() => document.querySelector<HTMLElement>('.count')?.style.setProperty('visibility', 'hidden'));
			assert.deepEqual(await covered(), []);
		});

		test('the audit finds a small day that answers in a part of its square only', async () => {
			await open('squares');
			const dead = async () => (await call('audit')).filter((p) => p.startsWith('A day answers'));
			assert.deepEqual(await dead(), ['A day answers in a part of its square only: button.low "2", 46x13 of 46x48']);
			await browser.execute(() => document.querySelector('.low')?.classList.remove('low'));
			assert.deepEqual(await dead(), []);
		});

		test('the audit finds a colour the browser threw away', async () => {
			await open('lost-colours');
			const lost = async () => (await call('audit')).filter((p) => p.startsWith('A colour'));
			assert.deepEqual(await lost(), [
				'A colour the browser threw away: background: tint(40% 20) on p.fill "Fill"',
				'A colour the browser threw away: background-color: tint(90% 20) on ::before of p.mark "Mark"',
				'A colour the browser threw away: box-shadow: 0 0 4px tint(40% 20) on p.shade "Shade"'
			]);
			// The page is left as it was, and nothing on it moves.
			const after = await browser.execute(() => ({
				styled: document.querySelectorAll('[style]:not([style=""])').length,
				sheets: document.querySelectorAll('style').length,
				moving: document.getAnimations().length,
				shadow: getComputedStyle(document.querySelector('.shade')!).boxShadow
			}));
			assert.deepEqual(after, { styled: 0, sheets: 1, moving: 0, shadow: 'none' });
			await browser.execute(() => {
				for (const e of document.querySelectorAll('.fill, .mark, .shade')) e.remove();
			});
			assert.deepEqual(await lost(), []);
		});

		test('the audit passes over a formula without a style of its own', async () => {
			await open('lost-colours');
			const box = await browser.execute(() => {
				// In Chrome 90 a formula's elements have no `style`: this one stands for them, before the first fill.
				document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<math class="fill"><mi>x</mi><mo>+</mo><mn>1</mn></math>');
				const formula = document.querySelector('math')!;
				Object.defineProperty(formula, 'style', { value: undefined });
				const { width, height } = formula.getBoundingClientRect();
				return { width, height };
			});
			assert.ok(box.width > 1 && box.height > 1, 'the formula is drawn: ' + JSON.stringify(box));
			const problems = await call('audit');
			assert.equal(problems.filter((p) => p.startsWith('A colour')).length, 3, problems.join(' | '));
			assert.ok(problems.includes('A colour the browser threw away: background: tint(40% 20) on p.fill "Fill"'));
			assert.deepEqual(problems.filter((p) => p.startsWith('The audit could not read')), []);
		});

		test('the audit tells what it could not read, beside all it found', async () => {
			await open('lost-colours');
			// One of the three, and two buttons of the page, throw at every look: the others are still told.
			await browser.execute(() => {
				const button = Object.assign(document.createElement('button'), { textContent: 'Broken' });
				const mark = document.querySelector('.mark')!;
				mark.after(button);
				for (const e of [mark, button])
					Object.defineProperty(e, 'getBoundingClientRect', {
						value: () => {
							throw TypeError('no box');
						}
					});
				const lone = Object.assign(document.createElement('button'), { textContent: 'Lone' });
				button.after(lone);
				Object.defineProperty(lone, 'closest', {
					value: () => {
						throw TypeError('nothing around it');
					}
				});
			});
			const problems = await call('audit');
			assert.deepEqual(problems.filter((p) => p.startsWith('A colour')), [
				'A colour the browser threw away: background: tint(40% 20) on p.fill "Fill"',
				'A colour the browser threw away: box-shadow: 0 0 4px tint(40% 20) on p.shade "Shade"'
			]);
			const unread = problems.filter((p) => p.startsWith('The audit could not read'));
			assert.equal(unread.length, 2, problems.join(' | '));
			assert.match(unread[0]!, /^The audit could not read button "Broken" and \d+ more: TypeError: no box$/);
			assert.match(unread[1]!, /^The audit could not read button "Lone" and \d+ more: TypeError: nothing around it$/);
		});

		test('setup fixes the clock and the language, and takes WebGL away', async () => {
			await open('setup', { now: FIXED, language: 'en-GB', noWebGL: true, seedLanguage: true });
			const seen = await out();
			assert.match(String(seen.dateSource), /^function Date\(\) \{\s*\[native code\]\s*\}$/);
			assert.equal(seen.formatStable, true, 'format is the same function each time it is read');
			assert.equal(seen.seeded, 'en,en', 'the app\u2019s stored preference seeded, as the app\u2019s locale');
			assert.equal(seen.dateCall, 'string', 'Date() without new gives text');
			assert.match(String(seen.dateText), /2026/);
			assert.ok(Math.abs(Number(seen.now) - FIXED) < 60000, 'Date.now from the fixed time');
			assert.ok(Math.abs(Number(seen.newDate) - FIXED) < 60000, 'new Date() from the fixed time');
			assert.equal(seen.epoch, 0, 'a date given stays that date');
			assert.equal(seen.parts, 1);
			assert.equal(seen.instance, true);
			assert.equal(seen.year, '2026', 'Intl formats the fixed now');
			assert.equal(seen.language, 'en-GB');
			assert.equal(seen.languages, 'en-GB,en');
			assert.equal(seen.webgl, false);
			assert.equal(seen.canvas2d, true);
			assert.equal(seen.localStorage, 'v', 'storage works when not blocked');
			assert.deepEqual(site.errors, []);
		});

		test('setup seeds the preference only when asked, and never over the student\u2019s own', async () => {
			const seeded = async (options: Partial<SetupOptions>) => {
				await open('setup', options);
				return (await out()).seeded;
			};
			// What an earlier test seeded is forgotten first, as before each scenario.
			await open('clean');
			await call('forget');
			assert.equal(await seeded({ language: 'en' }), ',', 'not asked');
			assert.equal(await seeded({ language: 'it-IT', seedLanguage: true }), 'it,it', 'a region tag as the app\u2019s locale');
			assert.equal(await seeded({ language: 'en-GB', seedLanguage: true }), 'en,en', 'its own earlier seed replaced');
			assert.equal(await seeded({ language: 'it' }), 'en,en', 'left as it is when not asked');
			// The student picks English in Settings: the app writes its key.
			assert.equal(await call('store', 'mybicocca:language', 'en'), true);
			await call('store', 'PARAGLIDE_LOCALE', 'en');
			assert.equal(await seeded({ language: 'it', seedLanguage: true }), 'en,en', 'the student\u2019s choice is kept');
			await call('forget');
			assert.equal(await seeded({ language: 'fr', seedLanguage: true }), ',', 'none of the app\u2019s locales');
			assert.ok((await call('trace')).trace.some((t) => t.includes('fr is none of the app')));
			await call('forget');
		});

		test('the page\u2019s log tells the app\u2019s own field, focused to raise a keyboard, from the page\u2019s fields', async () => {
			await open('controls');
			const focus = (own: boolean) =>
				browser.execute((mine: boolean) => {
					const field = document.createElement('input');
					if (mine) field.setAttribute('aria-hidden', 'true');
					else field.setAttribute('aria-label', 'Cerca');
					document.body.append(field);
					field.focus();
					field.remove();
				}, own);
			const told = async () => (await call('trace')).inputs.filter((line) => RAISED.test(line)).length;
			await focus(false);
			assert.equal(await told(), 0);
			await focus(true);
			assert.equal(await told(), 1);
		});

		test('setup changes nothing in a document the server gave no options', async () => {
			await open('errors', {}, '?nosetup');
			await delay(1500);
			assert.deepEqual(site.errors, [], 'nothing reported');
			assert.deepEqual(await call('trace'), { trace: [], inputs: [] }, 'no trace or input log');
			assert.equal(await call('exists', 'h1'), true, 'the page bundle still answers');
		});

		test('setup blocks storage', async () => {
			await open('setup', { blockStorage: true });
			const seen = await out();
			assert.equal(seen.localStorage, 'threw SecurityError');
			assert.equal(seen.sessionStorage, 'threw SecurityError');
			assert.equal(seen.indexedDB, 'threw SecurityError');
			assert.equal(seen.cookie, '');
			// The page's own reset finds nothing to forget rather than failing.
			await call('forget');
			assert.equal(await call('store', 'k', 'v'), false);
			assert.deepEqual(site.errors, []);
		});

		test('setup loses storage just before the Nth transaction', async () => {
			for (const n of [1, 3]) {
				await open('lose', { loseStorage: n });
				const seen = await out();
				assert.deepEqual(
					seen.transactions,
					[1, 2, 3, 4, 5].map((i) => (i < n ? 'ok' : 'InvalidStateError')),
					'the connection closed before transaction ' + n
				);
				assert.ok((await call('trace')).trace.some((t) => t.includes('lost on purpose before transaction ' + n)));
			}
			await open('lose');
			assert.deepEqual((await out()).transactions, ['ok', 'ok', 'ok', 'ok', 'ok']);
			assert.deepEqual(site.errors, []);
		});

		test('setup reports exceptions, rejections and console.error', async () => {
			await open('errors', { generation: 7 });
			await browser.waitUntil(async () => site.errors.length >= 3, { timeout: 10000 });
			await delay(300);
			const kinds = site.errors.map((e) => e.kind).sort();
			assert.deepEqual(kinds, ['console', 'exception', 'rejection']);
			for (const e of site.errors) {
				assert.equal(e.page, '/fixtures/errors.html');
				assert.equal(e.generation, 7, 'the scenario the report belongs to');
			}
			assert.match(site.errors.find((e) => e.kind === 'console')!.message, /logged TypeError: a logged error/);
			assert.match(site.errors.find((e) => e.kind === 'rejection')!.message, /RangeError: nobody caught this/);
			assert.match(site.errors.find((e) => e.kind === 'exception')!.message, /thrown at load/);
		});

		test('error and empty states, hover-only controls and Italian words', async () => {
			await open('checks');
			await browser.execute(() => document.body.append(Object.assign(document.createElement('span'), { className: 'empty', textContent: '29' })));
			const states = await call('states');
			assert.equal(states.errors.length, 1);
			assert.match(states.errors[0], /Could not load the exams/);
			assert.deepEqual(states.empties, ['No exams planned.']);
			const hover = await call('hoverOnly');
			assert.ok(hover.some((h) => h.includes('"Delete"')), hover.join(' | '));
			// A rule for screens without hover counts only where the browser says it cannot hover, as a
			// headless one on Linux does.
			const noHover = await browser.execute(() => matchMedia('(hover: none)').matches);
			assert.equal(
				hover.some((h) => h.includes('Hidden on mice')),
				noHover,
				`(hover: none) ${noHover ? 'matches' : 'does not match'}: ${hover.join(' | ')}`
			);
			const english = await call('englishUi');
			assert.equal(english.lang, 'en');
			// An interface string left in Italian, from the app's catalogue.
			assert.ok(english.italian.some((w) => w.startsWith('"Prenota" in button')), english.italian.join(' | '));
			// University data in Italian, and a string marked translate=no, are not the interface's.
			assert.ok(!english.italian.some((w) => /Analisi|ottobre|lunedì|Annulla/.test(w)), english.italian.join(' | '));
			// Nor is content marked with another language (Italian, or one the app does not know); what
			// is marked with the page's own, by its primary subtag in any case, is looked at like the rest.
			assert.deepEqual(
				english.italian.filter((w) => w.startsWith('"Prenota"')).sort(),
				[
					'"Prenota" in button "Prenota"',
					'"Prenota" in p.notes "Prenota"',
					'"Prenota" in p.regional "Prenota"',
					'"Prenota" in span.reinstated "Prenota"'
				],
				english.italian.join(' | ')
			);
			// A title piece the page shows as content is content; the rest of the title is looked at.
			await browser.execute(() => (document.title = 'Prenota · Checks'));
			assert.ok(!(await call('englishUi')).italian.some((w) => w.includes('the title')));
			await browser.execute(() => {
				for (const content of document.querySelectorAll('main [lang]')) content.remove();
				document.title = 'Prenota · Checks';
			});
			assert.ok((await call('englishUi')).italian.includes('"Prenota" in the title'));
			// Without the strings to compare against it fails rather than passing.
			site.strings = false;
			try {
				await open('checks');
				await assert.rejects(call('englishUi'), /interface strings could not be read/);
			} finally {
				site.strings = true;
			}
			await open('checks');
			const paint = await call('paintFailures', 2000);
			assert.ok(paint.images.some((i) => i.includes('/missing.png')), paint.images.join(' | '));
			// A web font that is not there fails; a face of local() fonts this system lacks gives way.
			assert.deepEqual(paint.fonts, ['CI Missing Web Font normal normal']);
		});

		test('the lines a picture must show: through what paints nothing, not under what covers them', async () => {
			const lines = async (which: string) => {
				await open('drawn', {}, `?case=${which}`);
				const got = await call('textBoxes', 24);
				return { texts: got.boxes.map((b) => b.text), main: got.boxes.filter((b) => b.main).map((b) => b.text), below: got.below, covered: got.covered };
			};
			// A line hidden on purpose, for screen readers only, is none the picture must show; one a box cuts short still is.
			const heading = await lines('hidden-heading');
			assert.ok(!heading.texts.includes('A heading only read aloud'), heading.texts.join(' | '));
			// A screen reader's words beside a line (an sr-only span, clipped to a pixel), which Chrome's hit test does not miss.
			assert.ok(!heading.texts.includes(', words only read aloud'), heading.texts.join(' | '));
			assert.ok(heading.main.includes('A line shown') && heading.main.includes('A line its box cuts short'), heading.texts.join(' | '));
			// What the browser does not show is left out and counted: a closed details' words, the clamped lines of a
			// preview; a label cut to an ellipsis counts as far as its box shows it. An open details' words count.
			await open('drawn', {}, '?case=cut');
			const cut = await call('textBoxes', 24);
			const texts = cut.boxes.map((b) => b.text);
			assert.ok(!texts.includes('Words of a closed details'), texts.join(' | '));
			assert.ok(texts.includes('About the forum') && texts.includes('Words of an open details'), texts.join(' | '));
			// The preview's lines as far as its two lines show them: none below them (Chrome lays the clamped ones out over the second).
			const preview = cut.boxes.filter((b) => b.text.startsWith('First line of a preview'));
			const twoLines = preview.length ? Math.min(...preview.map((b) => b.top)) + 48 + 1 : 0;
			assert.ok(preview.length >= 2 && preview.every((b) => b.top + b.height <= twoLines), 'the preview as its two lines show it: ' + JSON.stringify(preview));
			// A box one line high: its other lines lie wholly outside it, left out and counted.
			assert.ok(texts.includes('A box one line high') && !texts.includes('Its second line hidden') && !texts.includes('Its third line hidden'), texts.join(' | '));
			const label = cut.boxes.find((b) => b.text.startsWith('A label far longer'));
			assert.ok(label && label.width <= 120.5, 'the label as far as its box shows it: ' + JSON.stringify(label));
			// Safari gives a closed details' words rects, and they are counted as left out; Chrome lays out none.
			assert.ok(cut.leftOut.closed <= 1 && cut.leftOut.clipped >= 2, JSON.stringify(cut.leftOut));
			// So does a clip-path: a line below the cut is none the picture must show, one it shortens counts as far as it shows.
			await open('drawn', {}, '?case=inset');
			const inset = await call('textBoxes', 24);
			assert.deepEqual(inset.boxes.map((b) => b.text).sort(), ['A line above the cut', 'A line the cut shortens'], JSON.stringify(inset));
			const shortened = inset.boxes.find((b) => b.text === 'A line the cut shortens');
			assert.ok(shortened && shortened.height < 11, JSON.stringify(shortened));
			assert.equal(inset.leftOut.clipped, 1);
			// Parts closed until found: the browser skips their words, or gives them no box where it does not know the word
			// (Firefox before 139, Safari before 26.2). Left out and counted, and the chosen part's words judged.
			await open('drawn', {}, '?case=parts');
			const knows = await browser.execute(() => getComputedStyle(document.querySelector('li')!).display !== 'none');
			const parts = await call('textBoxes', 24);
			assert.deepEqual(parts.boxes.map((b) => b.text).sort(), ['Closed', 'Words of the chosen part'], JSON.stringify(parts.leftOut));
			assert.equal(parts.leftOut.untilFound, knows ? 5 : 0);
			// Nor do they reach a screen reader's or a keyboard's user: no part of theirs takes the focus.
			assert.equal(await browser.execute(() => (document.querySelector<HTMLElement>('#folded button')!.focus(), document.activeElement === document.body)), true);
			// What ought to show and does not is still a line the picture must show, and is found blank there: a part whose
			// button says it is open, a list whose open part is missing or empty, words skipped by a style and no word of the app.
			await open('drawn', {}, '?case=parts-broken');
			const broken = (await call('textBoxes', 24)).boxes.map((b) => b.text);
			const skipped = ['Under a button saying open', 'First of a list, none open', 'Second of a list, none open', 'Beside an open part, empty'];
			for (const words of [...(knows ? skipped : []), 'Skipped by a style alone', 'A row that shows']) assert.ok(broken.includes(words), words + ' in ' + broken.join(' | '));
			// A box round a line clips only what it holds: a box fallen to nothing one way is a fault and its words count
			// (judged, and blank), a fixed line beyond the box and a modal dialog opened from inside it count whole.
			await open('drawn', {}, '?case=escaped');
			const escaped = (await call('textBoxes', 24)).boxes.map((b) => b.text);
			for (const words of ['Words of a box fallen to nothing', 'Words of a fixed line beyond its box']) assert.ok(escaped.includes(words.slice(0, 30)), words + ' in ' + escaped.join(' | '));
			await browser.execute(() => (document.getElementById('inside') as HTMLDialogElement).showModal());
			const opened = (await call('textBoxes', 24)).boxes.map((b) => b.text);
			assert.ok(opened.includes('Words of a dialog opened from a small box'.slice(0, 30)), opened.join(' | '));
			// A see-through label or link stretched over a row or a card lets its text count.
			assert.ok((await lines('label')).main.includes('Row under a label'));
			const link = await lines('link');
			assert.ok(link.main.includes('Card under a link') && link.main.includes('Open'), link.texts.join(' | '));
			// A sheet, a ::before that paints and a picture cover it.
			for (const [which, text] of [
				['sheet', 'Row under a sheet'],
				['before', 'Row under a white before'],
				['image', 'Row under an image']
			]) {
				const got = await lines(which);
				assert.ok(!got.texts.includes(text), `${which}: ${text} counted`);
				// And named as covered, with what covers it and how high that is.
				const cover = got.covered.find((c) => c.text === text);
				assert.ok(cover && cover.by && cover.high > 0, `${which}: ${JSON.stringify(got.covered)}`);
			}
			// A sheet with words of its own over the line: the cover named is the sheet, as high as it, not its words.
			const words = await lines('sheet-words');
			const sheet = words.covered.find((c) => c.text === 'Row under a sheet with words');
			assert.ok(sheet && /div\b/.test(sheet.by) && sheet.high >= 100, JSON.stringify(words.covered));
			// The page's own text below the view is counted there; a heading clipped to a pixel is not.
			const below = await lines('below');
			assert.deepEqual([below.main.length, below.below], [0, 2]);
			assert.equal((await lines('hidden-below')).below, 0);
			// The Profile's pane over the page is its own part, the page under its backdrop not; any other dialog is not.
			const pane = await lines('pane');
			assert.ok(pane.main.includes('The pane over the page') && pane.main.includes('Its own text'), pane.texts.join(' | '));
			assert.ok(!pane.texts.includes('Calendar under the pane'), 'the page under the backdrop counted');
			assert.deepEqual((await lines('error')).main, [], 'another dialog over the page passed for the page');
			const shown = await lines('open-dialog');
			assert.ok(shown.texts.includes('The pane over the page') && !shown.main.includes('The pane over the page'), shown.texts.join(' | '));
			assert.ok(shown.main.includes('Row beside a dialog'), shown.texts.join(' | '));
		});

		test('the placing marks show where the page is, over a modal dialog too, and go with erase', async () => {
			await open('drawn', {}, '?case=sheet');
			const ratio = await browser.execute(() => devicePixelRatio);
			const check = async (what: string) => {
				const at = await call('placeMarks');
				const seen = markersIn(await screenshot());
				assert.equal(at.length, 3);
				at.forEach((p, i) => {
					const mark = seen[i];
					assert.ok(mark, `${what}: marker ${MARKERS[i]} drawn`);
					assert.ok(Math.abs(mark.x / ratio - p.x) <= 1 && Math.abs(mark.y / ratio - p.y) <= 1, `${what}: marker ${i} at ${mark.x / ratio},${mark.y / ratio}, not ${p.x},${p.y}`);
				});
				await call('erase');
				assert.ok(markersIn(await screenshot()).every((m) => m === null), `${what}: no mark left on screen`);
				// Nothing of them left in the page for what comes next: no element, no popover open.
				const left = await browser.execute(() => [document.querySelectorAll('[data-ci-marker]').length, document.querySelectorAll('[popover]').length]);
				assert.deepEqual(left, [0, 0], `${what}: marks left in the page`);
			};
			await check('the page');
			// A modal dialog over the whole window, opened after the page: the marks still show over it.
			await browser.execute(() => {
				const d = document.createElement('dialog');
				d.style.cssText = 'width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:#fff';
				d.textContent = 'A sheet over everything';
				document.body.appendChild(d);
				d.showModal();
			});
			await check('a modal dialog');
			// Without popovers of the browser's own (Safari before 17, where the app's polyfill gives a showPopover
			// whose popovers stand under a modal dialog) the marks go in the modal dialog: a sheet over the lower
			// part of the window, moved into place by a transform (so it holds what is fixed in it) and clipping
			// what lies outside it, as the app's sheets on iOS 15.5 (paint trial, elearning/5101/content?folder=510113).
			await browser.execute(() => {
				document.querySelector('dialog')?.remove();
				(HTMLElement.prototype as { showPopover?: unknown }).showPopover = function (this: HTMLElement) {
					this.style.zIndex = '2147483647';
				};
				const supports = CSS.supports.bind(CSS);
				CSS.supports = ((...args: [string, string?]) => (args[0] === 'selector(:popover-open)' ? false : supports(...(args as [string])))) as typeof CSS.supports;
				const d = document.createElement('dialog');
				d.style.cssText = 'position:fixed;inset:auto 0 0 0;width:100vw;height:60vh;max-width:none;max-height:none;margin:0;padding:0;border:0;overflow:hidden;transform:translateY(0);background:#222;color:#fff';
				d.textContent = 'A sheet over the lower part';
				document.body.appendChild(d);
				d.showModal();
			});
			await check('a sheet without popovers');
		});

		test('axe loads on demand and runs WCAG 2.2', async () => {
			await open('checks');
			const result = await call('axe');
			const rules = result.violations.map((v) => v.rule);
			assert.ok(rules.includes('button-name'), rules.join(', '));
			assert.equal(result.dark, (await call('appearance')).dark, 'the theme the system gives');
			assert.equal(typeof result.inert, 'boolean');
		});

		test('the focus moves into a layer, stays inside, and returns to its opener', async () => {
			await open('checks');
			assert.equal(await call('seek', { css: '#opener' }), 'found');
			assert.equal(await call('markOpener'), true);
			await browser.$('[data-ci-target]').click();
			await browser.waitUntil(async () => (await call('layer')) === 'dialog');
			let focus = await call('focusState');
			assert.equal(focus.layer, 'dialog');
			assert.equal(focus.inside, true, 'focus moved in');
			assert.equal(focus.stops, 2);
			for (let i = 0; i < focus.stops; i++) {
				await browser.keys('Tab');
				focus = await call('focusState');
				assert.equal(focus.inside, true, 'Tab stays inside');
			}
			assert.equal(focus.ring.visible, true, focus.ring.how);
			await browser.keys('Escape');
			await browser.waitUntil(async () => (await call('layer')) === null);
			focus = await call('focusState');
			assert.equal(focus.opener, true, 'back on the opener: ' + focus.active);
		});

		test('the keyboard walk around a dialog: round inside both ways, every stop reached, never out', async () => {
			const walk = async (which: string) => {
				await open('walk');
				await browser.$(`#open-${which}`).click();
				await browser.waitUntil(async () => (await call('layer')) === 'dialog');
				// Shift+Tab as the desktop device sends it (devices/desktop/input.ts `chord`): Shift held down.
				const shiftTab = async () => {
					await browser.performActions([
						{
							type: 'key',
							id: 'keyboard',
							actions: [
								{ type: 'keyDown', value: '\uE008' },
								{ type: 'keyDown', value: '\uE004' },
								{ type: 'keyUp', value: '\uE004' },
								{ type: 'keyUp', value: '\uE008' }
							]
						}
					]);
					await browser.releaseActions();
				};
				const walker = {
					key: (key: 'Tab' | 'Shift+Tab') => (key === 'Tab' ? browser.keys('Tab') : shiftTab()),
					focus: () => call('focusState')
				};
				const walked = await walkDialog(walker, await call('focusState'));
				// A dialog Tab leaves takes the focus into the browser's own interface, where WebDriver's
				// keys, clicks and new documents never fetch it: switching to the window again does (the
				// desktop reset does the same between scenarios). Left there, every later test's page had
				// no focus (Firefox: from this test to the end of the run). Chrome 160 and later take it
				// back only by DevTools' bringToFront, as the desktop reset asks them too.
				if (!walked.inside) {
					await browser.switchToWindow(await browser.getWindowHandle());
					if (browserName !== 'firefox') await browser.sendCommandAndGetResult('Page.bringToFront', {});
				}
				return walked;
			};
			const good = await walk('good');
			assert.deepEqual(good.problems, [], 'the good dialog');
			assert.equal(good.inside, true, 'the good dialog ends inside');
			const early = await walk('early');
			assert.match(early.problems.join(' | '), /^Tab left the dialog for .*, in the page behind it, from button[^,|]*Terzo/, 'the dialog Tab leaves for the page behind');
			const unreachable = await walk('unreachable');
			assert.deepEqual(unreachable.problems.length, 1, unreachable.problems.join(' | '));
			assert.match(unreachable.problems[0]!, /^Tab went round the dialog without reaching: button "Nascosto"$/, 'the dialog with a control Tab never reaches');
			const leaky = await walk('leaky');
			assert.match(leaky.problems.join(' | '), /^Tab left the dialog for the browser's interface, from button[^,|]*Ultimo/, 'the modal dialog Tab leaves for the browser');
			assert.equal(leaky.inside, false, 'nothing more is pressed into the browser');
			// Traps that keep Tab inside the wrong way.
			assert.deepEqual((await walk('order')).problems, ['Tab went from button "A" to button "C", not to button "B"', 'Shift+Tab went from button "D" to button "B", not to button "C"'], 'a wrong order both ways');
			assert.deepEqual((await walk('back-order')).problems, ['Shift+Tab went from button "D" to button "B", not to button "C"'], 'a wrong order with Shift+Tab only');
			assert.match((await walk('first-last')).problems.join(' | '), /^Tab went from dialog[^|]* to button "D", not to button "A"/, 'a first Tab to the last stop');
			assert.match((await walk('shift-leak')).problems.join(' | '), /^Shift\+Tab left the dialog for the browser's interface, from button "B"/, 'Shift+Tab out from the second stop');
			assert.match((await walk('resting')).problems.join(' | '), /^Tab left the focus on span[^|]*, no stop of the dialog, from button "D"/, 'the focus resting on no stop');
			// The page has its focus back for the tests after this one, on a new document as well.
			await open('walk');
			assert.equal(await browser.execute(() => document.hasFocus()), true, 'the page has the focus again after the walks');
		});

		test('still waits out an animation that ends, and not one that never does', async () => {
			await open('checks');
			await browser.execute(() => {
				document.getElementById('opener')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600 });
				document.getElementById('unnamed')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, iterations: Infinity });
			});
			const started = Date.now();
			assert.equal(await call('still'), true);
			const waited = Date.now() - started;
			assert.ok(waited >= 300 && waited < 2500, `waited ${waited} ms`);
			const running = await browser.execute(() => document.getAnimations().filter((a) => a.playState === 'running').length);
			assert.equal(running, 1, 'only the endless one runs on');
		});

		test('still names what is moving when its time runs out, and catches a transition started a frame late', async () => {
			await open('checks');
			await browser.execute(() => {
				document.getElementById('opener')!.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 5000 });
			});
			const started = Date.now();
			const late = await call('still', 300);
			assert.ok(Date.now() - started < 2000, 'not waited out');
			assert.equal(typeof late, 'string');
			assert.match(late as string, /^still moving after 300 ms: an animation on button/);
			await browser.execute(() => document.getAnimations().forEach((a) => a.cancel()));
			// A transition the next frame starts: two frames go by before the page is looked at.
			const result = await browser.execute(async () => {
				const opener = document.getElementById('opener')!;
				opener.style.transition = 'opacity 400ms';
				// Its style as it is now, so that the change in the next frame transitions from it.
				void getComputedStyle(opener).opacity;
				requestAnimationFrame(() => (opener.style.opacity = '0.5'));
				const start = performance.now();
				const rest = await (window as unknown as { __ci: PageApi }).__ci.still();
				const waited = performance.now() - start;
				return rest === true && waited >= 300 ? true : `${String(rest)} after ${Math.round(waited)} ms`;
			});
			assert.equal(result, true);
		});

		test('axe measures rows content-visibility skips at their real size, and leaves them as they were', async () => {
			await open('checks');
			await browser.execute(() => {
				const list = document.createElement('div');
				list.id = 'skipped';
				list.style.marginTop = '3000px';
				for (let i = 0; i < 4; i++) {
					const row = document.createElement('div');
					row.className = 'row';
					row.style.cssText = 'content-visibility: auto; contain-intrinsic-size: auto 10px';
					row.innerHTML = '<button style="display:block;width:200px;height:60px">Row ' + i + '</button>';
					list.append(row);
				}
				document.body.append(list);
			});
			const result = await call('axe', '#skipped');
			assert.deepEqual(result.violations.filter((v) => v.rule === 'target-size'), [], 'no row overlaps another');
			const after = await browser.execute(() =>
				[...document.querySelectorAll<HTMLElement>('#skipped .row')].map((row) => row.style.getPropertyValue('content-visibility'))
			);
			assert.deepEqual(after, ['auto', 'auto', 'auto', 'auto']);
		});

		/** Scrolls so the element's top is `top` px down the viewport, and says how much of it the bar leaves visible. */
		const under = (css: string, top: number) =>
			browser.execute(
				(css, top) => {
					const e = document.querySelector(css)!;
					scrollBy(0, e.getBoundingClientRect().top - top);
					const box = e.getBoundingClientRect();
					const bar = document.querySelector('header')!.getBoundingClientRect();
					return { visible: box.bottom - Math.max(box.top, bar.bottom), scroll: scrollY };
				},
				css,
				top
			);

		test('axe judges a target under a sticky bar again scrolled clear of it: of good size, it passes', async () => {
			await open('bars');
			const { visible, scroll } = await under('#good', 40);
			assert.ok(visible > 0 && visible < 24, `the bar leaves ${visible}px of the link visible, too little as it is scrolled`);
			const result = await call('axe', '#good-row');
			assert.deepEqual(result.violations.filter((v) => v.rule === 'target-size'), []);
			assert.equal(await browser.execute(() => scrollY), scroll, 'the page scrolled back as it was');
		});

		test('axe judges a target under a sticky bar again scrolled clear of it: too small there, it fails', async () => {
			await open('bars');
			const { visible } = await under('#small', 70);
			assert.ok(visible > 0 && visible < 16, `the bar covers part of the link (${visible}px visible)`);
			const sized = (await call('axe', '#smalls')).violations.find((v) => v.rule === 'target-size');
			assert.ok(sized?.nodes.some((n) => n.target === '#small'), JSON.stringify(sized));
			// Why axe judged it so, for the report: its check, with figures, at most 300 characters.
			const why = sized!.nodes.find((n) => n.target === '#small')!.why;
			assert.match(why, /target-(size|offset)/);
			assert.ok(why.length <= 300, why);
		});

		test('axe judges a target right below a sticky bar again scrolled clear of it, but not one beside another of the page, nor one in a bar of its own', async () => {
			await open('bars');
			await browser.execute(() => {
				const link = (id: string) => `<a id="${id}" href="#${id}" style="display:block;width:200px;height:20px;line-height:20px">${id}</a>`;
				const rows = document.createElement('div');
				rows.innerHTML = `<p id="lone-row" style="margin:400px 0">${link('lone')}</p><p id="pair-row" style="margin:400px 0">${link('first')}${link('second')}</p><nav id="second-bar" style="position:sticky;top:80px;z-index:1;margin-top:400px">${link('stuck')}</nav>`;
				document.body.append(...rows.children, Object.assign(document.createElement('div'), { className: 'gap' }));
			});
			for (const [id, row, small] of [['lone', '#lone-row', false], ['first', '#pair-row', true], ['stuck', '#second-bar', true]] as const) {
				const { visible } = await under('#' + id, 80);
				assert.ok(Math.abs(visible - 20) < 1, `the whole link is below the bar (${visible}px)`);
				const sized = (await call('axe', row)).violations.find((v) => v.rule === 'target-size');
				assert.equal(sized?.nodes.some((n) => n.target === '#' + id) ?? false, small, id + ': ' + JSON.stringify(sized));
			}
		});

		test('axe takes nothing outside a modal sheet for covering its button, and a finding of the sheet\'s own stays', async () => {
			await open('bars');
			await browser.execute(() => {
				// The fixture's pinned row (fixed at the foot) is taken away: the sheet's foot is the sheet's alone.
				document.getElementById('pinned-row')?.remove();
				const sheet = document.createElement('dialog');
				sheet.id = 'covered-sheet';
				sheet.style.cssText = 'position:fixed;inset:auto 0 0;width:auto;max-width:none;margin:0;border:0;padding:0';
				// A small button of the sheet 2 px above a link of the sheet: too small and too close, the sheet's own
				// finding, which stays. Last, at the foot, a full-width "Apri corso" with the sheet's own "Maps" 2 px
				// above it, as in the app's lesson sheet.
				sheet.innerHTML =
					'<div style="position:relative;height:66px"><button id="neighbour" style="position:absolute;left:0;top:0;width:20px;height:12px;margin:0;padding:0;font-size:8px">n</button>' +
					'<a id="below-neighbour" href="#d" style="position:absolute;left:0;right:0;top:14px;display:block;height:52px">Mappa</a></div>' +
					'<a id="maps" href="#m" style="display:block;height:52px;margin-bottom:2px">Maps</a>' +
					'<a id="over-bar" href="#c" style="display:block;height:52px">Apri corso</a>';
				document.body.append(sheet);
				sheet.showModal();
				// A bar from outside the sheet drawn over the foot of "Apri corso": shown after the sheet, it stands over
				// it in the top layer, inert as all outside a modal dialog is, so a press there meets the button, as
				// Safari 15.5 lets the tab bar behind a sheet count as over its button ("axe layer event").
				const over = document.getElementById('over-bar')!.getBoundingClientRect();
				const bar = Object.assign(document.createElement('div'), { id: 'outside-bar' });
				bar.innerHTML = '<a href="#t" style="display:block;height:100%">Tab</a>';
				bar.setAttribute('popover', 'manual');
				bar.style.cssText = `position:fixed;margin:0;inset:auto;left:0;right:0;top:${over.top + 12}px;height:40px;background:#eee`;
				document.body.append(bar);
				(bar as HTMLElement & { showPopover(): void }).showPopover();
			});
			const reached = await browser.execute(() => {
				const box = document.getElementById('over-bar')!.getBoundingClientRect();
				return document.getElementById('over-bar')!.contains(document.elementFromPoint(box.left + box.width / 2, box.bottom - 8));
			});
			assert.ok(reached, 'a press on the bar over the button meets the button: the bar is inert');
			const sized = (await call('axe', '#covered-sheet')).violations.find((v) => v.rule === 'target-size');
			const targets = sized?.nodes.map((n) => n.target) ?? [];
			assert.ok(!targets.includes('#over-bar'), 'the bar from outside covers nothing, and Maps above is far enough from the whole button: ' + JSON.stringify(sized));
			assert.ok(!targets.includes('#maps'), 'Maps itself stands: ' + JSON.stringify(sized));
			assert.ok(targets.includes('#neighbour'), "the sheet's own small button next to its link stays: " + JSON.stringify(sized));
		});

		test('axe says why, the dialog on top first, also with long selectors and a browser that cannot tell :modal', async () => {
			await open('bars');
			await browser.execute(() => {
				const sheet = document.createElement('dialog');
				sheet.id = 'why-sheet';
				// Selectors as long as the app's: deep, with long classes.
				let inner = '<a id="why-a" class="small" href="#a">a</a><a id="why-b" class="small" href="#b">b</a>';
				for (let i = 0; i < 6; i++) inner = `<div class="a-rather-long-class-name-of-the-app-${i}">${inner}</div>`;
				sheet.innerHTML = inner;
				document.body.append(sheet);
				sheet.showModal();
				// Safari before 15.6 does not know :modal.
				const matches = Element.prototype.matches;
				(Element.prototype as { matches: (selector: string) => boolean }).matches = function (this: Element, selector: string) {
					if (selector === ':modal') throw new SyntaxError("':modal' is not a valid selector");
					return matches.call(this, selector);
				};
			});
			const sized = (await call('axe', '#why-sheet')).violations.find((v) => v.rule === 'target-size');
			const node = sized?.nodes.find((n) => n.target.includes('why-a'));
			assert.ok(node, JSON.stringify(sized));
			assert.match(node!.why, /^dialog on top modal not known to this browser, holding it; /);
			assert.match(node!.why, /target-(size|offset)/);
			assert.ok(node!.why.length <= 300, node!.why);
		});

		test('axe judges a card longer than the window, under a bar wherever it is, by the part a person can press', async () => {
			await open('bars');
			const { scroll } = await under('#card', 70);
			const sized = async (scope: string) => (await call('axe', scope)).violations.find((v) => v.rule === 'target-size');
			assert.equal(await sized('#card-pile'), undefined, 'its 24 px show whole a little lower');
			assert.equal(await browser.execute(() => scrollY), scroll, 'the page scrolled back as it was');
			for (const thin of ['short', 'sliver']) {
				await under('#' + thin, 70);
				const found = await sized(`#${thin}-pile`);
				assert.ok(found?.nodes.some((n) => n.target === '#' + thin), thin + ': ' + JSON.stringify(found));
			}
		});

		test("axe judges a card in a box that scrolls by itself by the part a person can scroll clear of the box's head", async () => {
			await open('bars');
			const place = (css: string) =>
				browser.execute((css) => {
					const box = document.querySelector(css)!.closest('.box')!;
					box.scrollIntoView({ block: 'center' });
					box.scrollTop = 40;
					return { window: scrollY, box: box.scrollTop, under: document.querySelector(css)!.getBoundingClientRect().top - box.getBoundingClientRect().top };
				}, css);
			const sized = async (scope: string) => (await call('axe', scope)).violations.find((v) => v.rule === 'target-size');
			const before = await place('#boxed');
			assert.equal(before.under, 40, "the card's top, 24 px of it to press, is under the head");
			assert.equal(await sized('#boxed-pile'), undefined, 'its 24 px show whole with the box scrolled back');
			const after = await browser.execute(() => ({ window: scrollY, box: document.querySelector('#boxed')!.closest('.box')!.scrollTop }));
			assert.deepEqual(after, { window: before.window, box: before.box }, 'the box and the page scrolled back as they were');
			await place('#boxed-sliver');
			const found = await sized('#boxed-sliver-pile');
			assert.ok(found?.nodes.some((n) => n.target === '#boxed-sliver'), '12 px stay too little: ' + JSON.stringify(found));
		});

		test('axe fails a target under a fixed bar wherever the page is scrolled', async () => {
			await open('bars');
			const sized = (await call('axe', '#pinned-row')).violations.find((v) => v.rule === 'target-size');
			assert.ok(sized?.nodes.some((n) => n.target === '#pinned'), JSON.stringify(sized));
		});

		test('axe takes what lies behind a modal sheet for no neighbour, and what is in it for one', async () => {
			await open('bars');
			await browser.execute(() => {
				const sheet = document.createElement('dialog');
				sheet.id = 'sheet';
				sheet.style.cssText = 'position:fixed;inset:auto 0 0;width:auto;max-width:none;margin:0;border:0;padding:0';
				// The last row's link stands 10 px into the banner behind, as a sheet's last row over a tab bar;
				// the pair is clear of all that is behind.
				sheet.innerHTML =
					'<a id="pair" class="small" href="#pair">a</a><a class="small" href="#other">b</a>' +
					'<a id="last" href="#last" style="display:block;width:120px;height:20px;margin:140px 0 30px">Last</a>';
				document.body.append(sheet);
				sheet.showModal();
				// Safari 15.5 lists what is behind a modal dialog too, so axe does not see that it is modal.
				document.elementsFromPoint = (x, y) =>
					[...document.querySelectorAll('*')].reverse().filter((e) => {
						const box = e.getBoundingClientRect();
						return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
					});
			});
			const sized = (await call('axe', '#sheet')).violations.find((v) => v.rule === 'target-size');
			const targets = sized?.nodes.map((n) => n.target) ?? [];
			assert.ok(!targets.includes('#last'), 'the banner behind is no neighbour: ' + targets.join(', '));
			assert.ok(targets.includes('#pair'), 'two small links side by side in the sheet: ' + targets.join(', '));
		});

		test('a dialog opened from a menu that closed may return the focus to the menu\u2019s button alone', async () => {
			await open('checks');
			assert.equal(await call('seek', { css: '#menu-button' }), 'found');
			await browser.$('[data-ci-target]').click();
			assert.equal(await call('markTrigger', 0), true);
			await browser.waitUntil(async () => (await call('layer')) === 'popover');
			assert.equal(await call('seek', { css: '#menu-open' }), 'found');
			assert.equal(await call('markOpener'), true);
			assert.equal(await call('exists', '#menu-button[data-ci-trigger]'), true, 'the button that opened the menu is its trigger');
			await browser.$('[data-ci-target]').click();
			await browser.waitUntil(async () => (await call('layer')) === 'dialog');
			await browser.keys('Escape');
			await browser.waitUntil(async () => (await call('layer')) === null);
			let focus = await call('focusState');
			assert.equal(focus.opener, false, 'the menu item is hidden');
			assert.equal(focus.trigger, true, 'back on the menu\u2019s button: ' + focus.active);
			// Anywhere else is neither.
			await browser.$('#boxed').click();
			focus = await call('focusState');
			assert.equal(focus.trigger, false);
			assert.equal(focus.opener, false);
		});

		test('of two controls of one name, the opener is the one that was pressed', async () => {
			await open('checks');
			await browser.execute(() => {
				for (const id of ['first', 'second', 'neighbour']) {
					const button = document.createElement('button');
					button.id = id;
					button.className = 'twin';
					button.textContent = id === 'neighbour' ? 'Neighbour' : 'Twin';
					document.body.prepend(button);
				}
			});
			assert.equal(await call('seek', { css: '#first' }), 'found');
			assert.equal(await call('markOpener'), true);
			assert.equal(await call('openerPressed'), null, 'the same one pressed: nothing to say');
			assert.equal(await call('seek', { css: '#second' }), 'found');
			assert.match((await call('openerPressed'))!, /^Another button\.twin "Twin" was pressed/);
			await browser.execute(() => document.querySelector<HTMLElement>('#second')!.focus());
			assert.equal((await call('focusState')).opener, true, 'back on the one pressed');
			await browser.execute(() => document.querySelector<HTMLElement>('#first')!.focus());
			assert.equal((await call('focusState')).opener, false, 'the other one is not the opener');
			// A finger that came down beside the one meant opened the neighbour's menu: the focus goes back there.
			await browser.execute(() => document.querySelector<HTMLElement>('#neighbour')!.focus());
			assert.equal((await call('focusState')).opener, false, 'what was hit instead is not the opener');
			assert.equal(await call('seek', { css: '#neighbour' }), 'found');
			assert.equal(await call('openerPressed'), null, 'one of another name never takes its place');
			assert.equal((await call('focusState')).opener, false);
		});

		test('a control pressed that opened no layer under the opener is no trigger', async () => {
			await open('checks');
			assert.equal(await call('seek', { css: '#menu-button' }), 'found');
			assert.equal(await call('markTrigger', 0), true);
			assert.equal(await call('seek', { css: '#opener' }), 'found');
			assert.equal(await call('markOpener'), true);
			assert.equal(await call('exists', '[data-ci-trigger]'), false, 'the opener sits in no layer');
		});

		test('a ring drawn by the field\u2019s box counts, a hairline it always has does not', async () => {
			await open('checks');
			await browser.$('#boxed').click();
			const boxed = await call('focusState');
			assert.equal(boxed.ring.visible, true, boxed.ring.how);
			assert.match(boxed.ring.how, /outline 2px solid .* on div\.box/);
			await browser.$('#bare').click();
			const bare = await call('focusState');
			assert.equal(bare.ring.visible, false, 'no ring: ' + bare.ring.how);
		});

		// Safari's date field matches :focus alone while one of its parts has the focus; here the field is made to.
		test('a date field that is not :focus-visible has a ring where the focus puts one, and only there', async () => {
			await open('checks');
			await browser.execute(() => {
				const style = document.createElement('style');
				style.textContent =
					'.date{margin:8px;padding:4px}.date input{outline:none}' +
					'#by-box:focus-within,#text-box:focus-within{outline:2px solid #06c}#by-shadow:focus-within{box-shadow:0 0 0 2px #06c}#by-itself input:focus{outline:2px solid #06c}' +
					'#always{outline:2px solid #888;box-shadow:inset 0 0 0 1px #888}#recoloured{outline:2px solid #888}#recoloured:focus-within{outline-color:#999;border-color:#06c}' +
					'#own-always input{outline:2px solid #888}' +
					// The frame is there all the time, and the focus rule takes a ring away.
					'#own-kept input{outline:2px solid #888}.date input:focus{outline:none}#shadow-kept{box-shadow:0 0 0 2px #888}.date:focus-within{box-shadow:none}';
				document.body.prepend(style);
				for (const id of ['by-box', 'by-shadow', 'by-itself', 'none', 'always', 'recoloured', 'own-always', 'own-kept', 'shadow-kept', 'text-box']) {
					const box = Object.assign(document.createElement('div'), { id, className: 'date' });
					const input = Object.assign(document.createElement('input'), { type: id === 'text-box' ? 'text' : 'date' });
					Object.assign(input, { matches: (selector: string) => !selector.includes(':focus-visible') && Element.prototype.matches.call(input, selector) });
					box.append(input);
					document.body.prepend(box);
				}
			});
			const ring = async (id: string) => {
				await browser.execute((id: string) => document.querySelector<HTMLElement>(`#${id} input`)!.focus(), id);
				return (await call('focusState')).ring;
			};
			for (const [id, how] of [['by-box', /outline 2px solid .* on div/], ['by-shadow', /box-shadow .* on div/], ['by-itself', /outline 2px solid .* on input/]] as const) {
				const shown = await ring(id);
				assert.equal(shown.visible, true, `${id}: ${shown.how}`);
				assert.match(shown.how, how, id);
			}
			for (const id of ['none', 'always', 'recoloured', 'own-always', 'own-kept', 'shadow-kept', 'text-box']) {
				const shown = await ring(id);
				assert.equal(shown.visible, false, `${id}: ${shown.how}`);
			}
		});

		test('the focus in the field of a saved password is told from the one in a PIN\u2019s', async () => {
			await open('checks');
			const saved = (type: string, autocomplete: string) =>
				browser.execute(
					(type: string, autocomplete: string) => {
						const input = document.createElement('input');
						input.type = type;
						input.setAttribute('autocomplete', autocomplete);
						document.body.prepend(input);
						input.focus();
					},
					type,
					autocomplete
				).then(async () => (await call('focusState')).password);
			assert.equal(await saved('password', 'current-password'), true);
			assert.equal(await saved('password', 'new-password'), false);
			assert.equal(await saved('password', 'one-time-code'), false, 'a PIN');
			assert.equal(await saved('password', 'off'), false);
			assert.equal(await saved('text', 'current-password'), false, 'shown in the clear');
		});

		test('the focus back on the field of a label counts as back on the opener', async () => {
			await open('checks');
			assert.equal(await call('seek', { css: '#lock-art' }), 'found');
			assert.equal(await call('markOpener'), true);
			assert.equal(await call('exists', '#lock-art[data-ci-opener]'), true, 'the picture is the opener');
			await browser.$('[data-ci-target]').click();
			await browser.waitUntil(async () => (await call('layer')) === 'dialog');
			await browser.keys('Escape');
			await browser.waitUntil(async () => (await call('layer')) === null);
			const focus = await call('focusState');
			assert.match(focus.active ?? '', /^input/, 'the checkbox has the focus');
			assert.equal(focus.opener, true);
			// Elsewhere it is not.
			await browser.$('#boxed').click();
			assert.equal((await call('focusState')).opener, false);
		});

		test('the translation stand-in rewrites the text and what comes later', async () => {
			await open('clean');
			const count = await call('translate', {});
			assert.ok(count > 3);
			assert.ok((await browser.$('h1').getText()).length > 'A page with nothing wrong'.length * 1.3);
			assert.equal(await call('exists', 'html.translated-ltr h1 font font'), true);
		});

		test('the width sweep sees a broken page and passes a sound one', async () => {
			await open('clean');
			const broken = await call('sweep', { route: '/fixtures/wide.html', from: 480, to: 520 });
			assert.ok('bad' in broken, JSON.stringify(broken));
			assert.equal(broken.widths, 41);
			assert.equal(broken.bad[0][0], 480);
			assert.ok([498, 499].includes(broken.bad[broken.bad.length - 1][0]), JSON.stringify(broken.bad));
			const sound = await call('sweep', { route: '/fixtures/clean.html', from: 320, to: 400 });
			assert.deepEqual(sound, { bad: [], widths: 81 });
			const rows = await call('sweep', { route: '/fixtures/rows.html', from: 320, to: 400 });
			assert.ok('bad' in rows, JSON.stringify(rows));
			// A row's name beside a word of state, 270 px: every fourth width, until there is room for it in the
			// font this browser draws it in.
			const word = await browser.execute(() => {
				const name = Object.assign(document.createElement('span'), { textContent: 'Programming' });
				name.style.cssText = 'position:absolute;font:16px sans-serif';
				document.body.append(name);
				const { width } = name.getBoundingClientRect();
				name.remove();
				return width;
			});
			const split = Array.from({ length: 21 }, (_, i) => 320 + 4 * i).filter((width) => width - 270 < word - 0.05);
			assert.ok(split.length > 0 && split.length < 21, `some widths and not all: the word is ${word} px`);
			assert.deepEqual(rows.bad, split.map((width) => [width, 'a word of "Programming" split over lines']));
		});

		test('the width sweep sees a column nothing stands in, and no hole in a bar or a set of cards', async () => {
			await open('clean');
			const found = await call('sweep', { route: '/fixtures/columns.html', from: 580, to: 720 });
			assert.ok('bad' in found, JSON.stringify(found));
			assert.deepEqual([found.bad[0]?.[0], found.bad.at(-1)?.[0], found.bad.length], [600, 696, 25]);
			assert.match(found.bad[0][1], /^nothing stands in column 2 of div\.split "IndexList" \(400px empty of 200 \+ 400\)$/);
		});

		test('the width sweep sees a main part under its least width, and one that is not there', async () => {
			await open('clean');
			const job = { route: '/fixtures/columns.html', from: 700, to: 720 };
			const narrow = await call('sweep', { ...job, least: { css: '.split .list', from: 704, width: 510 } });
			assert.ok('bad' in narrow, JSON.stringify(narrow));
			assert.deepEqual(narrow.bad.map(([width]) => width), [704, 705, 706, 707, 708]);
			assert.match(narrow.bad[0][1], /^\.split \.list is under 510px wide \(504px\)$/);
			const lost = await call('sweep', { ...job, least: { css: '.nowhere', from: 720, width: 1 } });
			assert.deepEqual(lost, { bad: [[720, 'lost .nowhere']], widths: 21 });
		});

		test('the width sweep waits for the whole page before its first width', async () => {
			await open('clean');
			const late = await call('sweep', { route: '/fixtures/late-wide.html?halves', from: 480, to: 520 });
			assert.ok('bad' in late, JSON.stringify(late));
			assert.equal(late.bad[0]?.[0], 480, JSON.stringify(late));
		});

		test('seek scrolls a control out from under an open menu, and leaves in the middle one no place clears', async () => {
			await open('sticky');
			const lay = (menu: string, fixed: boolean) =>
				browser.execute(
					(menu: string, fixed: boolean) => {
						document.getElementById('row')?.remove();
						document.getElementById('menu')?.remove();
						const row = Object.assign(document.createElement('button'), { id: 'row', textContent: 'Materiale' });
						row.style.cssText = fixed ? 'position: fixed; top: 45vh; left: 20px' : 'position: absolute; top: 150vh; left: 20px';
						const list = Object.assign(document.createElement('div'), { id: 'menu' });
						list.style.cssText = 'position: fixed; left: 0; right: 0; z-index: 9; background: #fff; ' + menu;
						document.body.append(row, list);
						scrollTo(0, 0);
					},
					menu,
					fixed
				);
			const at = () =>
				browser.execute(() => {
					const { top, bottom, left } = document.getElementById('row')!.getBoundingClientRect();
					return { top, clear: document.elementFromPoint(left + 9, (top + bottom) / 2)?.id === 'row', scrolled: scrollY };
				});
			await lay('top: 40vh; height: 20vh', false);
			assert.equal(await call('seek', { css: '#row' }), 'found');
			const beside = await at();
			assert.ok(beside.clear && beside.top >= 56, 'above the menu, clear of the bar: ' + JSON.stringify(beside));
			await lay('top: 0; height: 100vh', false);
			assert.equal(await call('seek', { css: '#row' }), 'found');
			const under = await at();
			await browser.execute(() => document.getElementById('row')!.scrollIntoView({ block: 'center' }));
			assert.ok(!under.clear && Math.abs(under.top - (await at()).top) < 2, 'under one over all of the window, in the middle: ' + JSON.stringify(under));
			await lay('top: 40vh; height: 20vh', true);
			await call('seek', { css: '#row' });
			assert.deepEqual([(await at()).clear, (await at()).scrolled], [false, 0], 'one the page does not carry stays, and so does the page');
		});

		test('onePlace puts together a page Firefox draws in one place and tells of in another, and no page with a keyboard or enlarged', async () => {
			await open('sticky');
			const stands = (pageTop: number, height = 0, width = 0) =>
				browser.execute(
					(pageTop: number, height: number, width: number) => {
						scrollTo(0, 93);
						const v = window.visualViewport!;
						Object.defineProperties(v, {
							pageTop: { configurable: true, get: () => pageTop },
							height: { configurable: true, get: () => innerHeight - height },
							width: { configurable: true, get: () => innerWidth - width }
						});
					},
					pageTop,
					height,
					width
				);
			const place = () => browser.execute(() => Math.round(scrollY));
			await stands(173);
			assert.deepEqual([await call('onePlace'), await place()], browserName === 'firefox' ? [{ scrollY: 93, pageTop: 173 }, 173] : [null, 93]);
			for (const [what, ...part] of [['the keyboard up', 173, 300], ['enlarged', 173, 0, 200], ['one place', 93]] as [string, number, number?, number?][]) {
				await stands(...part);
				assert.deepEqual([await call('onePlace'), await place()], [null, 93], what);
			}
		});

		test('onePlaceStill waits until Firefox has corrected a scroll to the page\'s end, and nowhere else', async () => {
			await open('sticky');
			// The end as a script reaches it, and the browser's own correction a moment later.
			const scrolled = (back: number, top?: number) =>
				browser.execute(
					(back: number, top?: number) => {
						scrollTo(0, top ?? document.documentElement.scrollHeight);
						const from = Math.round(scrollY);
						setTimeout(() => scrollTo(0, from - back), 200);
						return from;
					},
					back,
					top
				);
			const from = await scrolled(57);
			const went = await call('onePlaceStill');
			if (browserName !== 'firefox') assert.equal(went, null);
			else {
				assert.deepEqual([went?.from, went?.to, went?.still], [from, from - 57, true]);
				assert.ok(went!.ms > 0 && went!.ms < 2000, `${went!.ms} ms`);
			}
			await browser.pause(300);
			await scrolled(0);
			assert.equal(await call('onePlaceStill'), null, 'the end, and it stays');
			await scrolled(0, 20);
			assert.equal(await call('onePlaceStill'), null, 'not at the end');
		});

		test('keysSeen counts the keys the page has had, whoever stops them', async () => {
			await open('controls');
			const before = await call('keysSeen');
			await browser.execute(() => addEventListener('keydown', (e) => e.stopImmediatePropagation(), true));
			await browser.keys(['Tab']);
			await browser.keys(['Tab']);
			assert.equal((await call('keysSeen')) - before, 2);
			// One a frame has is the page's too, or an Escape it had would be pressed again.
			await open('frames');
			await browser.waitUntil(() => browser.execute(() => !!document.querySelector('iframe')?.contentWindow?.document.querySelector('button, input')));
			const outside = await call('keysSeen');
			await browser.execute(() => {
				const view = document.querySelector('iframe')!.contentWindow! as Window & typeof globalThis;
				view.document.querySelector('button, input')!.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
			});
			assert.equal((await call('keysSeen')) - outside, 1, 'in a frame');
		});

		test('source gives the page as HTML', async () => {
			await open('controls');
			const html = await call('source');
			assert.match(html, /^<html lang="en">/);
			assert.match(html, /<button id="save"/);
			assert.match(html, /<\/html>$/);
		});

		test('the probe serves api over birpc from the top document only', async () => {
			site.probes.length = 0;
			await open('probe', { probe: true });
			await browser.waitUntil(async () => site.probes.length > 0, { timeout: 10000 });
			// The frame has loaded with the same option: still one connection.
			await browser.waitUntil(async () => (await call('exists', '#inner')) && (await browser.$('#inner').isDisplayed()));
			await delay(1500);
			assert.equal(site.probes.length, 1, 'no connection from the frame');
			const { socket, origin } = site.probes[0];
			assert.equal(origin, `http://127.0.0.1:${site.port}`);
			const rpc = createBirpc<PageApi, Record<string, never>>({}, {
				post: (data: string) => socket.send(data),
				on: (fn) => socket.on('message', (data) => fn(String(data))),
				serialize: JSON.stringify,
				deserialize: JSON.parse,
				timeout: 30000
			});
			assert.match(await rpc.url(), /\/fixtures\/probe\.html$/);
			assert.equal(await rpc.seek({ css: '#save' }), 'found');
			const found = await rpc.target();
			assert.ok(found && found.rect.width > 0);
			await rpc.paint();
			assert.equal(await rpc.exists('[data-ci-marker]'), true);
			await rpc.erase();
			// A thrown error crosses with its name, message and stack.
			await rpc.seek({ css: '#nothing' });
			const error = (await rpc.paint().then(
				() => assert.fail('paint without a mark resolved'),
				(e: unknown) => e
			)) as { name?: string; message?: string; stack?: string };
			assert.equal(error.name, 'Error');
			assert.match(error.message ?? '', /Nothing is marked/);
			assert.match(error.stack ?? '', /paint/);
			// Nothing but api's own functions answers.
			for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty'])
				await assert.rejects(
					rpc.$call(name as keyof PageApi),
					(e: { message?: string }) => /function ".+" not found/.test(e.message ?? ''),
					name
				);
			// A message that is not JSON is dropped, and nothing is reported as the app's error.
			for (const bad of ['not json {', 'null', '42', '"text"', '[]', '{"t":"q"}', '{"t":"s","i":7}']) socket.send(bad);
			assert.equal(await rpc.exists('#save'), true, 'still answering');
			assert.ok((await rpc.trace()).trace.some((t) => t.includes('no known shape')));
			await delay(300);
			assert.deepEqual(site.errors, []);
			// A socket that drops while the document stays is opened again.
			socket.close();
			await browser.waitUntil(async () => site.probes.length === 2, { timeout: 10000 });
			assert.match(site.probes[0].doc ?? '', /^[0-9a-f]{32}$/);
			assert.equal(site.probes[1].doc, site.probes[0].doc, 'a reconnect carries the same document id');
			// Another document, another id.
			await open('probe', { probe: true });
			await browser.waitUntil(async () => site.probes.length === 3, { timeout: 10000 });
			assert.match(site.probes[2].doc ?? '', /^[0-9a-f]{32}$/);
			assert.notEqual(site.probes[2].doc, site.probes[0].doc, 'a new document has a new id');
		});

		test('the probe stops when the site refuses it, and after three reconnects', async () => {
			try {
				site.probes.length = 0;
				site.probeMode = 'refuse';
				await open('probe', { probe: true });
				await browser.waitUntil(async () => site.probes.length > 0, { timeout: 10000 });
				await delay(2500);
				assert.equal(site.probes.length, 1, 'no reconnect after 4001');
				site.probes.length = 0;
				site.probeMode = 'drop';
				await open('probe', { probe: true });
				await browser.waitUntil(async () => site.probes.length > 0, { timeout: 10000 });
				// 0.5 + 1.5 + 4 s of pauses, then no more: longer than the longest pause, nothing comes.
				await browser.waitUntil(async () => site.probes.length === 4, { timeout: 12000 });
				await delay(4500);
				assert.equal(site.probes.length, 4, 'one connection and three reconnects, accepted or not');
				assert.ok(site.probes.every((p) => p.doc === site.probes[0].doc));
			} finally {
				site.probeMode = 'keep';
			}
		});

		test('the probe connects once when the page bundle is injected twice', async () => {
			site.probes.length = 0;
			await open('probe', { probe: true }, '?twice');
			await browser.waitUntil(async () => site.probes.length > 0, { timeout: 10000 });
			await delay(1500);
			assert.equal(site.probes.length, 1);
		});

		test('axe leaves the page\u2019s builtins as they were, and lists only exact entries', async () => {
			const builtins = () => browser.execute('return window.builtins()') as Promise<Record<string, boolean>>;
			await open('axe-realm');
			const before = await builtins();
			assert.equal(before.hasOwn, false, 'the fixture took Object.hasOwn away');
			// An entry as the stored list has them (the app has none left that it needs).
			const entries = [
				{
					rule: 'color-contrast',
					theme: 'dark' as const,
					selector: 'li.dish-unavailable > button.dish-name > strong',
					reason: 'The name of a dish that cannot be ordered.'
				}
			];
			const dark = await call('axe', undefined, entries);
			assert.deepEqual(await builtins(), before, 'axe\u2019s polyfills taken back out');
			assert.equal(dark.dark, true);
			const listed = dark.listed.find((i) => i.rule === 'color-contrast');
			assert.ok(listed?.nodes.some((n) => n.html.includes('Pasta')), JSON.stringify(dark.listed));
			const failed = dark.violations.find((i) => i.rule === 'color-contrast');
			assert.ok(failed?.nodes.some((n) => n.html.includes('not on the list')), JSON.stringify(dark.violations));
			assert.ok(!failed?.nodes.some((n) => n.html.includes('Pasta')));
			assert.ok(failed?.nodes.some((n) => n.html.includes('Prezzo')), 'only the exact elements meant are listed');
			// The entry is for the dark theme: shown light, the same element fails.
			await open('axe-realm', {}, '?light');
			const light = await call('axe', undefined, entries);
			assert.equal(light.dark, false);
			assert.deepEqual(light.listed, []);
			assert.ok(light.violations.find((i) => i.rule === 'color-contrast')?.nodes.some((n) => n.html.includes('Pasta')));
			assert.deepEqual(await builtins(), before);
		});

		test('layout shift: not measured, none, and only what came after a reset', async () => {
			await open('shift');
			if (browserName === 'firefox') {
				const none = await call('layoutShift');
				assert.equal(none.supported, false);
				assert.equal(none.measured, false, 'nothing measured where shifts are not reported');
				return;
			}
			await browser.waitUntil(async () => (await call('layoutShift')).measured, { timeout: 10000 });
			await delay(2500);
			const still = await call('layoutShift');
			assert.equal(still.measured, true);
			assert.equal(still.value, 0, 'a page that does not move');
			await open('shift', {}, '?shift');
			await call('layoutShiftReset');
			await delay(3000);
			const moved = await call('layoutShift');
			assert.equal(moved.measured, true);
			assert.ok(moved.value > 0.1, 'a banner coming in moves the page: ' + JSON.stringify(moved));
			assert.ok(moved.largest, 'names what moved');
			await call('layoutShiftReset');
			assert.equal((await call('layoutShift')).value, 0, 'shifts before the reset are left out');
			assert.ok((await call('layoutShift', { since: 0 })).value > 0.1, 'the whole document still has them');
		});

		test('paint marks a control cut by the window\u2019s edge within what shows', async () => {
			await open('controls');
			assert.equal(await call('seek', { css: '#cut' }), 'found');
			const cut = await call('target');
			assert.ok(cut);
			const edge = cut.viewport.visual.offsetTop + cut.viewport.visual.height;
			assert.ok(cut.rect.y + cut.rect.height > edge, 'its middle reachable, so not scrolled');
			await call('paint');
			const scale = cut.viewport.devicePixelRatio;
			const marks = markersIn(await screenshot());
			marks.forEach((mark, i) => assert.ok(mark && mark.y / scale < edge, `marker ${i} drawn above the edge`));
			assert.ok(marks[0]!.y < marks[1]!.y && marks[1]!.y < marks[2]!.y);
			await call('erase');
		});

		test('iconSize: the first icon shown and the size of its chip, or none', async () => {
			await open('checks');
			await browser.execute(() => {
				const main = document.querySelector('main') ?? document.body.appendChild(document.createElement('main'));
				main.insertAdjacentHTML(
					'afterbegin',
					'<ul id="hidden-list" style="display:none"><li><span class="chip sm"><svg width="16" height="16"></svg></span></li></ul>' +
						'<div><span class="chip md"><svg style="width:20px;height:20px"></svg></span></div>' +
						'<div><span class="chip"><svg id="no-size" style="width:24px;height:24px"></svg></span></div>'
				);
			});
			const first = await call('iconSize', 'main .chip svg');
			assert.equal(first?.chip, 'md', 'the hidden sm chip is passed over');
			assert.equal(first?.width, 20);
			assert.equal((await call('iconSize', '#no-size'))?.chip, null, 'a chip without a size');
			assert.equal(await call('iconSize', '#hidden-list svg'), null, 'none shows');
		});

		test('textSize: the median height main\u2019s text is drawn at, a visually hidden heading left out', async () => {
			await open('checks');
			await browser.execute(() => {
				document.body.innerHTML =
					'<main><h1 style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);font-size:40px">Servizi</h1>' +
					'<p style="font-size:1rem">Esami e appelli</p><p style="font-size:1rem">Tasse</p><span style="font-size:0.75rem">nota</span></main>';
				document.documentElement.style.fontSize = '16px';
			});
			const small = await call('textSize');
			assert.ok(small !== null && small >= 14 && small <= 24, `the paragraphs' line, not the hidden 40 px heading: ${small}`);
			await browser.execute(() => (document.documentElement.style.fontSize = '24px'));
			const large = await call('textSize');
			assert.ok(large !== null && large > small! * 1.3, `text set in rem follows the root size: ${small} to ${large}`);
			await browser.execute(() => (document.body.innerHTML = '<main><div style="width:10px;height:10px"></div></main>'));
			assert.equal(await call('textSize'), null, 'no text to measure');
		});

		test('smallTexts: the text set under a size, hidden from screen readers or not, pictures left out', async () => {
			await open('checks');
			await browser.execute(() => {
				document.documentElement.style.fontSize = '16px';
				document.body.innerHTML =
					'<main><p style="font-size:0.6875rem">Undici</p><p style="font-size:0.625rem">Dieci <b>grassetto</b></p>' +
					'<span aria-hidden="true" style="font-size:9px">Nove</span><p style="font-size:9px;visibility:hidden">Nascosto</p>' +
					'<div class="preview" data-palette="x" style="font-size:8px">28,4</div></main>';
			});
			assert.deepEqual(await call('smallTexts', 11), ['10.0px p "Dieci grassetto"', '10.0px b "grassetto"', '9.0px span "Nove"']);
		});

		test('a low window: a control cut by its bottom edge is scrolled until its middle is in it', async () => {
			await browser.setWindowSize(1024, 420);
			try {
				await open('checks');
				await browser.execute(() => {
					const art = Object.assign(document.createElement('button'), { id: 'art', textContent: 'PIN' });
					// Its top shows, its middle is below the window, as the PIN switch's picture on a 300 px window.
					art.style.cssText = `position:absolute;left:20px;top:${innerHeight - 60}px;width:300px;height:200px`;
					const room = document.createElement('div');
					room.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${innerHeight + 1500}px`;
					document.body.append(room, art);
					scrollTo(0, 0);
				});
				assert.equal(await call('seek', { css: '#art' }), 'found');
				const t = (await call('target'))!;
				const middle = t.rect.y + t.rect.height / 2;
				assert.ok(middle > 0 && middle < t.viewport.innerHeight, `its middle in the window: ${JSON.stringify(t.rect)} in ${t.viewport.innerHeight}`);
				assert.equal(await call('aimed'), null);
			} finally {
				await browser.setWindowSize(1024, 900);
			}
		});

		test('a control taller than the room the window leaves is taken around its middle, never pressed outside it', async () => {
			await open('checks');
			await browser.execute(() => {
				const tall = Object.assign(document.createElement('button'), { id: 'tall', textContent: 'Lunga' });
				tall.style.cssText = `position:absolute;left:20px;top:${innerHeight - 100}px;width:300px;height:${innerHeight * 2}px`;
				const room = document.createElement('div');
				room.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${innerHeight * 4}px`;
				document.body.append(room, tall);
				scrollTo(0, 0);
			});
			assert.equal(await call('seek', { css: '#tall' }), 'found');
			const t = (await call('target'))!;
			const middle = t.rect.y + t.rect.height / 2;
			assert.ok(middle > 0 && middle < t.viewport.innerHeight, `its middle in the window: ${JSON.stringify(t.rect)}`);
			await call('paint');
			const scale = t.viewport.devicePixelRatio;
			const marks = markersIn(await screenshot());
			marks.forEach((mark, i) => assert.ok(mark && mark.y / scale > 0 && mark.y / scale < t.viewport.innerHeight, `marker ${i} in the window`));
			await call('erase');
			assert.equal(await call('aimed'), null);
		});

		test('a control a few pixels of whose edge are under a bar is scrolled clear: its mark there would be cut', async () => {
			await open('bars');
			const place = (top: number) =>
				browser.execute((top) => {
					scrollBy(0, document.querySelector('#good')!.getBoundingClientRect().top - top);
					return document.querySelector('#good')!.getBoundingClientRect().top;
				}, top);
			// The bar is 80 px high; the upper mark's middle is 4 px in, and 6 px high.
			await place(77);
			assert.equal(await call('seek', { css: '#good' }), 'found');
			assert.ok((await call('target'))!.rect.y >= 80, 'clear of the bar');
			const stands = await place(80);
			assert.equal(await call('seek', { css: '#good' }), 'found');
			assert.equal((await call('target'))!.rect.y, stands, 'one right below the bar stays where it is');
		});

		test('a control whose lower edge is under a floating bar is scrolled clear, not taken where it is', async () => {
			await open('checks');
			await browser.execute(() => {
				const bar = document.createElement('nav');
				bar.id = 'floating';
				bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;height:80px;background:#334;z-index:10';
				const button = Object.assign(document.createElement('button'), { id: 'edge', textContent: 'Accetta' });
				// Its middle just above the bar, its lower half under it; the page long enough to scroll it up.
				button.style.cssText = `position:absolute;left:20px;top:${innerHeight - 120}px;height:60px;width:200px`;
				const room = Object.assign(document.createElement('div'));
				room.style.cssText = `position:absolute;left:0;top:0;width:1px;height:${innerHeight + 1500}px`;
				document.body.append(room, button, bar);
				scrollTo(0, 0);
			});
			assert.equal(await call('seek', { css: '#edge' }), 'found');
			const shown = await call('target');
			assert.ok(shown);
			const barTop = shown.viewport.visual.height - 80;
			assert.ok(shown.rect.y + shown.rect.height < barTop, `scrolled clear of the bar: ${JSON.stringify(shown.rect)}`);
			assert.equal(await call('aimed'), null, 'the page agrees a press there meets it');
			// Its last 3 px under the bar: the middle of the lowest mark is free, its foot is not.
			await call('erase');
			await browser.execute(() => {
				document.getElementById('edge')!.style.top = `${innerHeight - 137}px`;
				scrollTo(0, 0);
			});
			assert.equal(await call('seek', { css: '#edge' }), 'found');
			const foot = await call('target');
			assert.ok(foot && foot.rect.y + foot.rect.height < barTop, `scrolled clear of the bar: ${JSON.stringify(foot?.rect)}`);
		});

		test('focusObscured names the bar that hides the focused control in full, and only then', async () => {
			await open('checks');
			await browser.execute(() => {
				const bar = Object.assign(document.createElement('nav'), { id: 'obscuring-bar' });
				bar.style.cssText = 'position:fixed;left:0;right:0;top:0;height:80px;background:#334;z-index:10';
				const under = Object.assign(document.createElement('button'), { id: 'under', textContent: 'Sotto' });
				under.style.cssText = 'position:absolute;left:20px;top:20px;height:40px;width:120px';
				const partly = Object.assign(document.createElement('button'), { id: 'partly', textContent: 'In parte' });
				partly.style.cssText = 'position:absolute;left:200px;top:60px;height:40px;width:120px';
				document.body.append(under, partly, bar);
				scrollTo(0, 0);
			});
			assert.equal(await call('focusObscured'), null, 'nothing has the focus');
			await browser.execute(() => document.querySelector<HTMLElement>('#under')!.focus({ preventScroll: true }));
			assert.match(String(await call('focusObscured')), /^button "Sotto" under nav/);
			await browser.execute(() => document.querySelector<HTMLElement>('#partly')!.focus({ preventScroll: true }));
			assert.equal(await call('focusObscured'), null, 'half of it shows below the bar');
		});

		test('pageGrip: a finger that is to scroll the page starts above a box that scrolls and beside no bar', async () => {
			const grip = async (top: number, bar: number) => {
				await open('clean');
				await browser.execute((top: number, bar: number) => {
					document.body.style.margin = '0';
					document.body.innerHTML = `<div style="height:150vh"><div style="height:${top}vh">Days</div>
						<div style="height:${100 - top}vh;overflow-y:auto"><div style="height:200vh">Hours</div></div></div>
						<nav style="position:fixed;left:0;right:0;bottom:0;height:${bar}vh">Bar</nav>`;
				}, top, bar);
				return call('pageGrip', 0.7);
			};
			assert.equal(await grip(90, 10), 0.7, 'nothing in the way');
			const above = await grip(52, 10);
			assert.ok(above !== null && above > 0.4 && above < 0.52, `above the hours: ${above}`);
			assert.equal(await grip(42, 10), 0.4, 'the highest place');
			const over = await grip(90, 35);
			assert.ok(over !== null && over > 0.55 && over < 0.65, `above the bar: ${over}`);
			assert.equal(await grip(20, 10), null, 'the hours nearly all of it');
		});

		test('focusOn puts the focus on a control where it stands, and says when it cannot', async () => {
			await open('checks');
			await browser.execute(() => {
				const far = Object.assign(document.createElement('button'), { id: 'far', textContent: 'Lontano' });
				far.style.cssText = 'position:absolute;left:0;top:4000px';
				const off = Object.assign(document.createElement('button'), { id: 'off', textContent: 'Spento', disabled: true });
				document.body.append(far, off);
				scrollTo(0, 0);
			});
			assert.equal(await call('focusOn', '#far'), true);
			const after = await browser.execute(() => [document.activeElement?.id, scrollY]);
			assert.deepEqual(after, ['far', 0]);
			assert.equal(await call('focusOn', '#off'), false, 'a disabled control');
			assert.equal(await call('focusOn', '#nowhere'), false, 'no such control');
		});

		test('focusTooltip says whether the focused control\u2019s tooltip stands next to it', async () => {
			await open('checks');
			await browser.execute(() => {
				const button = Object.assign(document.createElement('button'), { id: 'told', textContent: 'x' });
				button.setAttribute('aria-label', 'Chiudi');
				button.style.cssText = 'position:fixed;left:200px;top:200px;height:40px;width:40px';
				const tip = Object.assign(document.createElement('div'), { id: 'told-tip', textContent: 'Chiudi Esc' });
				tip.setAttribute('role', 'tooltip');
				tip.style.cssText = 'position:fixed;left:180px;top:248px;height:30px;width:80px;pointer-events:none';
				document.body.append(button, tip);
			});
			const place = (left: number, top: number) =>
				browser.execute((x, y) => {
					const tip = document.querySelector<HTMLElement>('#told-tip')!;
					tip.style.left = `${x}px`;
					tip.style.top = `${y}px`;
				}, left, top);
			assert.equal(await call('focusTooltip'), null, 'nothing has the focus');
			await browser.execute(() => document.querySelector<HTMLElement>('#told')!.focus());
			assert.equal((await call('focusTooltip'))?.next, true, '8 px below it');
			await place(248, 205);
			assert.equal((await call('focusTooltip'))?.next, true, '8 px beside it');
			await place(0, 0);
			const corner = await call('focusTooltip');
			assert.equal(corner?.next, false, 'in the corner');
			assert.match(corner!.how, /^"Chiudi Esc" at 0, 0 for button "Chiudi" at 200, 200$/);
			await place(190, 210);
			assert.equal((await call('focusTooltip'))?.next, false, 'over the control');
			await browser.execute(() => (document.querySelector('#told-tip')!.textContent = 'Altro'));
			assert.equal(await call('focusTooltip'), null, 'another control\u2019s tooltip');
			await browser.execute(() => Object.assign(document.querySelector<HTMLElement>('#told-tip')!, { hidden: true, textContent: 'Chiudi' }));
			assert.equal(await call('focusTooltip'), null, 'one that is not drawn');
		});

		test('turnMessage: the message alone, under an open modal dialog, missing, and with a control showing through', async () => {
			await open('checks');
			const none = await call('turnMessage');
			assert.equal(none.marked, false);
			assert.equal(none.message, false);
			await browser.execute(() => {
				document.documentElement.setAttribute('data-phone-turned', '');
				const message = document.createElement('div');
				message.className = 'message';
				message.setAttribute('data-turn-message', '');
				message.setAttribute('role', 'alertdialog');
				message.textContent = 'Ruota il telefono';
				message.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#fff';
				document.body.append(message);
				for (const e of document.body.children) if (e !== message) (e as HTMLElement).style.visibility = 'hidden';
			});
			const alone = await call('turnMessage');
			assert.equal(alone.marked, true);
			assert.equal(alone.role, 'alertdialog');
			assert.equal(alone.words, 'Ruota il telefono');
			assert.equal(alone.fills, true);
			assert.deepEqual(alone.through, []);
			assert.deepEqual(alone.reachable, []);
			await browser.execute(() => {
				const dialog = document.createElement('dialog');
				dialog.id = 'turned-sheet';
				dialog.innerHTML = '<input id="kept" value="2468">';
				document.body.append(dialog);
				dialog.showModal();
				document.querySelector<HTMLInputElement>('#kept')!.focus();
				dialog.style.visibility = 'hidden';
				const hidden = document.createElement('span');
				hidden.setAttribute('data-turn-message', '');
				hidden.textContent = 'Ruota il telefono';
				dialog.append(hidden);
			});
			const modal = await call('turnMessage');
			assert.equal(modal.message, true, 'the visible message, not the one for screen readers in the dialog');
			assert.deepEqual(modal.through, [], 'what is inert under the modal dialog does not show through: ' + modal.through.join(', '));
			assert.equal((await call('fieldKept', '#kept'))?.value, '2468', 'the value kept');
			await browser.execute(() => {
				// The fixture has a closed dialog of its own before it.
				document.querySelector<HTMLDialogElement>('#turned-sheet')!.close();
				const button = Object.assign(document.createElement('button'), { id: 'through', textContent: 'Avanti' });
				button.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:30vh;z-index:2147483647;visibility:visible';
				document.body.append(button);
			});
			const through = await call('turnMessage');
			const hitThere = await browser.execute(() => {
				const e = document.elementFromPoint(innerWidth / 10, innerHeight / 10);
				return e ? `${e.localName}#${e.id} ${getComputedStyle(e).visibility}` : 'nothing';
			});
			assert.ok(through.through.some((e) => e.includes('Avanti')), `a control over the message shows through: ${JSON.stringify(through)}; hit at 10 %: ${hitThere}`);
			assert.ok(through.reachable.some((e) => e.includes('Avanti')), 'and can be reached');
			assert.equal(await call('fieldKept', '#missing'), null);
		});

		test('toastOver names a toast that keeps a finger from the marked control, and only that', async () => {
			await open('checks');
			await browser.execute(() => {
				const add = (id: string, text: string, css: string) => {
					const b = Object.assign(document.createElement('button'), { id, textContent: text });
					b.style.cssText = 'position:fixed;height:40px;width:160px;' + css;
					document.body.append(b);
				};
				add('tag', 'Collega tag', 'left:20px;bottom:20px');
				add('corner', 'Angolo', 'left:310px;bottom:60px');
				add('twin-free', 'Gemello', 'left:20px;top:20px');
				add('twin-under', 'Gemello', 'left:200px;bottom:20px');
				const toaster = Object.assign(document.createElement('section'), { className: 'toaster' });
				toaster.innerHTML = '<ol style="margin:0;padding:0"><li class="toast success">Tag <b>scollegato.</b> <button aria-label="Chiudi">x</button></li></ol>';
				toaster.style.cssText = 'position:fixed;left:0;width:420px;bottom:16px;height:56px;z-index:10;background:#fff';
				document.body.append(toaster);
			});
			assert.equal(await call('seek', { css: '#tag' }), 'found');
			assert.equal(await call('toastOver'), 'Tag scollegato. x', 'a toast over the whole control');
			assert.equal(await call('seek', { css: '.toaster button[aria-label=Chiudi]' }), 'found');
			assert.equal(await call('toastOver'), null, "the toast's own button is pressed at once");
			assert.equal(await call('seek', { css: '#corner' }), 'found');
			assert.equal(await call('toastOver'), null, 'a toast over a corner leaves a column to press');
			assert.equal(await call('seek', { css: 'button', text: 'Gemello' }), 'found');
			assert.equal(await call('toastOver'), null, 'the free one of two matches is the one marked');
			await browser.execute(() => (document.querySelector<HTMLElement>('.toast')!.style.opacity = '0'));
			assert.equal(await call('seek', { css: '#tag' }), 'found');
			assert.equal(await call('toastOver'), null, 'a toast faded out');
			await browser.execute(() => document.querySelector('.toaster')!.remove());
			assert.equal(await call('toastOver'), null, 'no toast');
		});

		test('keepToast keeps a message up from the moment it comes, also where the focus is taken from it, until letToastGo', async () => {
			await open('checks');
			// As the app's: gone 600 ms after nothing in it has the focus any more.
			const shows = (text: string) =>
				browser.execute((text) => {
					const toaster = Object.assign(document.createElement('section'), { className: 'toaster' });
					toaster.innerHTML = '<ol><li class="toast"><p class="message"></p><button aria-label="Ignora">x</button></li></ol>';
					toaster.querySelector('p')!.textContent = text;
					let timer = setTimeout(() => toaster.remove(), 600);
					toaster.addEventListener('focusin', () => clearTimeout(timer));
					toaster.addEventListener('focusout', () => (timer = setTimeout(() => toaster.remove(), 600)));
					document.body.append(toaster);
				}, text);
			const there = () => browser.execute(() => !!document.querySelector('.toaster'));
			const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
			assert.equal(await call('letToastGo'), null, 'nothing was kept');
			await call('keepToast', 'Giulia aggiunto');
			await shows('Tag scollegato');
			await wait(1500);
			assert.equal(await there(), false, 'another message goes by itself');
			await shows('Calendario di Giulia aggiunto');
			await wait(500);
			await browser.execute(() => (document.activeElement as HTMLElement).blur());
			await wait(1500);
			assert.equal(await there(), true, 'kept, and given back the focus it lost');
			const kept = await call('letToastGo');
			assert.equal(kept?.said, 'Calendario di Giulia aggiuntox');
			assert.ok(kept.ms >= 1500, String(kept.ms));
			await wait(1500);
			assert.equal(await there(), false, 'its time runs on once it is let go');
			await call('keepToast', 'Giulia aggiunto');
			await shows('Calendario di Giulia aggiunto');
			await wait(500);
			await call('letToastGo', true);
			await wait(1500);
			assert.equal(await browser.execute(() => document.activeElement?.getAttribute('aria-label')), 'Ignora', 'kept for its own button');
			await browser.execute(() => document.querySelector('.toaster')!.remove());
		});

		test('drawn waits for the page\u2019s next frames, and says where none came', async () => {
			await open('checks');
			assert.equal(await call('drawn'), true);
			// The frames of a busy machine, 700 ms late; then none at all.
			const at = await browser.execute(() => {
				const own = window.requestAnimationFrame.bind(window);
				Object.assign(window, { ownFrames: own, late: false });
				window.requestAnimationFrame = (then) => window.setTimeout(() => own(then), 700);
				window.requestAnimationFrame(() => Object.assign(window, { late: true }));
				return (window as unknown as { late: boolean }).late;
			});
			assert.equal(at, false);
			assert.equal(await call('drawn'), true);
			assert.equal(await browser.execute(() => (window as unknown as { late: boolean }).late), true, 'what the page put off to its next frame has run');
			// The clock stands still too: a timer that ends before the clock has come so far is no frame.
			await browser.execute(() => {
				const now = performance.now();
				window.requestAnimationFrame = () => 0;
				Object.assign(performance, { now: () => now });
			});
			assert.equal(await call('drawn', 300), false);
			await browser.execute(() => delete (performance as Partial<Performance>).now);
			await browser.execute(() => (window.requestAnimationFrame = (window as unknown as { ownFrames: typeof requestAnimationFrame }).ownFrames));
		});

		test('attach gives a file field a file and says so to the page, and nothing to another field', async () => {
			await open('checks');
			await browser.execute(() => {
				const form = Object.assign(document.createElement('form'), { id: 'files' });
				form.innerHTML = '<input type="file" hidden><input type="text"><input type="file" class="off" disabled>';
				form.addEventListener('change', (event) => {
					const [file] = (event.target as HTMLInputElement).files ?? [];
					void file.text().then((text) => (form.title = `${file.name} ${file.type} ${text}`));
				});
				document.body.append(form);
			});
			assert.equal(await call('attach', '#files input', 'relazione.pdf', 'application/pdf', '%PDF'), true);
			await browser.waitUntil(() => browser.execute(() => document.querySelector<HTMLElement>('#files')!.title === 'relazione.pdf application/pdf %PDF'));
			for (const css of ['#files input[type=text]', '#files .off', '#files .missing']) assert.equal(await call('attach', css, 'a', 'b', 'c'), false, css);
			await browser.execute(() => document.querySelector('#files')!.remove());
		});

		test('holdToast gives a message\u2019s own button the focus, and nothing else', async () => {
			await open('checks');
			await browser.execute(() => {
				const toaster = Object.assign(document.createElement('section'), { className: 'toaster' });
				toaster.innerHTML = '<ol><li class="toast">Tag <b>aggiunto</b> <button class="let-go" aria-label="Ignora"></button></li></ol>';
				document.body.append(toaster, Object.assign(document.createElement('button'), { className: 'let-go', id: 'elsewhere' }));
			});
			const focused = () => browser.execute(() => document.activeElement?.getAttribute('aria-label') ?? null);
			assert.equal(await call('holdToast', '#elsewhere'), null, 'a control of the page');
			assert.equal(await call('holdToast', '.toaster .missing'), null, 'no such control');
			assert.equal(await focused(), null);
			assert.equal(await call('holdToast', '.let-go'), 'Tag aggiunto');
			assert.equal(await focused(), 'Ignora');
			await browser.execute(() => {
				document.querySelector<HTMLElement>('.toaster .let-go')!.blur();
				document.querySelector<HTMLButtonElement>('.toaster .let-go')!.disabled = true;
			});
			assert.equal(await call('holdToast', '.let-go'), null, 'a button that takes no focus');
			await browser.execute(() => {
				document.querySelector('.toaster')!.remove();
				document.querySelector('#elsewhere')!.remove();
			});
		});

		test('aimed gives the figures when the visible part the browser reports runs past the window', async () => {
			await open('checks');
			await browser.execute(() => {
				const button = Object.assign(document.createElement('button'), { id: 'low', textContent: 'Accedi' });
				// Half below the window's bottom edge, where nothing takes a press.
				button.style.cssText = `position:fixed;left:20px;top:${innerHeight - 30}px;height:60px;width:200px`;
				document.body.append(button);
			});
			assert.equal(await call('seek', { css: '#low' }), 'found');
			assert.equal(await call('aimed'), null, 'pressed in the half the window shows');
			// As Firefox on Android once reported it, the keyboard just gone: the visible part from 10 px
			// above the window's bottom edge down past it (android-34-phone-firefox-2).
			const sized = await browser.execute(() => {
				const kept = Object.getOwnPropertyDescriptor(globalThis, 'visualViewport');
				Object.assign(globalThis, { ciKeptViewport: kept });
				const reported = { offsetLeft: 0, offsetTop: innerHeight - 10, pageLeft: 0, pageTop: innerHeight - 10, width: innerWidth, height: 300, scale: 1 };
				Object.defineProperty(globalThis, 'visualViewport', { configurable: true, value: reported });
				return { width: innerWidth, height: innerHeight };
			});
			try {
				const said = String(await call('aimed'));
				const { width, height } = sized;
				assert.equal(
					said,
					`nothing (outside the window: point 120,${height + 10}; the control ${height - 30} to ${height + 30}; ` +
						`the window ${width}x${height}; the visible part ${width}x300 at 0,${height - 10} (page top ${height - 10}); scrolled 0)`
				);
			} finally {
				await browser.execute(() => {
					const kept = (globalThis as { ciKeptViewport?: PropertyDescriptor }).ciKeptViewport;
					if (kept) Object.defineProperty(globalThis, 'visualViewport', kept);
					else delete (globalThis as { visualViewport?: unknown }).visualViewport;
				});
			}
		});

		test('text spacing (WCAG 1.4.12): text in a box of fixed height is cut off, and the style comes away again', async () => {
			await open('checks');
			await browser.execute(() => {
				const box = Object.assign(document.createElement('div'), { id: 'spacing-case' });
				// One word, one line high exactly: line height 1.5 makes it 30 px in a 20 px box.
				const cut = Object.assign(document.createElement('div'), { id: 'cut', textContent: 'Orario' });
				cut.style.cssText = 'height:20px;overflow:hidden;font-size:20px;line-height:20px;width:300px';
				const host = Object.assign(document.createElement('div'), { id: 'shadow-host' });
				host.attachShadow({ mode: 'open' }).innerHTML = '<p style="font-size:20px">Esami</p>';
				box.append(cut, host);
				document.body.append(box);
			});
			const cutOff = (problems: string[]) => problems.some((p) => p.startsWith('Cut off text: div') && p.includes('Orario'));
			assert.ok(!cutOff(await call('audit', '#spacing-case')), 'the word fits its box without the style');
			const put = await call('textSpacing', true);
			assert.equal(put.off, null, 'every text has the four values');
			assert.ok(put.roots >= 2, `the page and the shadow root: ${put.roots}`);
			const inShadow = await browser.execute(() => {
				const p = document.querySelector('#shadow-host')!.shadowRoot!.querySelector('p')!;
				const s = getComputedStyle(p);
				return [s.letterSpacing, s.wordSpacing, s.lineHeight, s.marginBottom].map((v) => Math.round(parseFloat(v) * 100) / 100);
			});
			assert.deepEqual(inShadow, [2.4, 3.2, 30, 40], 'the style reaches inside the shadow root');
			assert.equal((await call('textSpacing', true)).roots, put.roots, 'put in once per root, asked twice');
			const problems = await call('audit', '#spacing-case');
			assert.ok(cutOff(problems), `the box of fixed height cuts its text: ${problems.join(' | ')}`);
			await call('textSpacing', false);
			const left = await browser.execute(
				() =>
					document.querySelectorAll('style[data-ci-spacing]').length +
					document.querySelector('#shadow-host')!.shadowRoot!.querySelectorAll('style[data-ci-spacing]').length
			);
			assert.equal(left, 0, 'taken away from the page and the shadow root');
			assert.ok(!cutOff(await call('audit', '#spacing-case')), 'the word fits again');
		});

		test('a scrollWidth alone cuts no text: it is looked at where it stands', async () => {
			await open('checks');
			const audited = (width: string, told: number | undefined, inner: string) =>
				browser
					.execute(
						(width, told, inner) => {
							document.querySelector('#stands-case')?.remove();
							const box = Object.assign(document.createElement('div'), { id: 'stands-case' });
							const text = Object.assign(document.createElement('div'), { innerHTML: inner });
							text.style.cssText = `overflow:hidden;white-space:nowrap;font-size:20px;line-height:30px;width:${width}`;
							// Safari 17.5's word: wider than the box, whatever stands in it.
							if (told) Object.defineProperty(text, 'scrollWidth', { get: () => text.clientWidth + told });
							box.append(text);
							document.body.append(box);
						},
						width,
						told,
						inner
					)
					.then(() => call('audit', '#stands-case'))
					.then((problems) => problems.some((p) => p.startsWith('Cut off text')));
			assert.ok(!(await audited('300px', 5, 'supporto.')), 'whole, whatever the browser says of its width');
			assert.ok(await audited('60px', undefined, 'supporto.'), 'its last letters are outside the box');
			assert.ok(await audited('60px;transform:scale(0.5);transform-origin:0 0', undefined, 'supporto.'), 'drawn smaller, they still are');
			assert.ok(await audited('60px;transform:rotate(90deg)', undefined, 'supporto.'), 'turned, too');
			assert.ok(await audited('60px;direction:rtl', undefined, 'supporto.'), 'its first letters, where text ends at the left');
			assert.ok(await audited('300px;height:35px;white-space:normal', undefined, 'uno<br>due'), 'a last line half gone, by its height');
			assert.ok(await audited('60px', undefined, 'di <b>supporto</b>'), 'so are those of an element in it');
			assert.ok(await audited('60px', undefined, 'di <i><b style="display:inline-block">supporto</b></i>'), 'however deep');
			assert.ok(await audited('60px', undefined, 'di <q style="quotes:\'supporto\' \'\'">di</q>'), 'and words of the style sheet');
			assert.ok(await audited('60px', undefined, 'a <span style="display:inline-block;width:80px;height:9px"></span>'), 'and an element without a letter');
		});

		test('a text in a box that is just opening is looked at once it stands open', async () => {
			await open('checks');
			const opening = (to: string) =>
				browser
					.execute((to) => {
						document.querySelector('#opening-case')?.remove();
						const box = Object.assign(document.createElement('div'), { id: 'opening-case' });
						const text = Object.assign(document.createElement('div'), { textContent: 'Presenza' });
						text.style.cssText = 'overflow:hidden;white-space:nowrap;font-size:20px;line-height:30px;width:20px';
						box.append(text);
						document.body.append(box);
						text.animate([{ width: '20px' }, { width: to }], { duration: 1200, fill: 'forwards' });
					}, to)
					.then(() => call('audit', '#opening-case'))
					.then((problems) => problems.some((p) => p.startsWith('Cut off text')));
			assert.ok(!(await opening('300px')), 'whole at rest');
			assert.ok(await opening('50px'), 'cut off at rest');
		});

		test('text spacing (WCAG 1.4.12): cut text is lost where nothing opens it and it stands whole nowhere, only noted in a link', async () => {
			await open('checks');
			await browser.execute(() => {
				const box = Object.assign(document.createElement('div'), { id: 'cut-case' });
				// Each text on one line ending in an ellipsis, as wide as it is and 4 px more: whole until
				// letter and word spacing widen it.
				const line = (id: string, text: string) => {
					const span = Object.assign(document.createElement('span'), { id, textContent: text });
					span.style.cssText = 'display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:16px;width:max-content';
					return span;
				};
				const row = document.createElement('label');
				row.append(line('in-label', 'Attivo di default, cancella il codice'), Object.assign(document.createElement('input'), { type: 'checkbox' }));
				const toggle = Object.assign(document.createElement('button'), { type: 'button' });
				toggle.setAttribute('role', 'switch');
				toggle.setAttribute('aria-checked', 'false');
				toggle.append(line('in-switch', 'Notifiche delle scadenze'));
				const submit = Object.assign(document.createElement('button'), { type: 'submit' });
				submit.append(line('in-submit', 'Collega le prenotazioni'));
				const link = Object.assign(document.createElement('a'), { href: '#course' });
				link.append(line('in-link', 'Algoritmi e Strutture Dati'));
				const notice = Object.assign(document.createElement('p'), { id: 'notice' });
				notice.append(line('in-notice', 'Il pagamento scade il 23 novembre'));
				// A top bar's title cut to one line, whose words stand whole in the page's heading.
				const bar = line('in-bar', 'Probabilità e Statistica');
				const heading = Object.assign(document.createElement('h2'), { textContent: 'Probabilità e Statistica' });
				// Cut before the style already: in a notice it says nothing whole at any spacing; in a link
				// that opens the thing, it is the design's.
				const before = line('cut-before', 'Un testo lungo tagliato comunque');
				const linked = Object.assign(document.createElement('a'), { href: '#long' });
				linked.append(line('cut-before-link', 'Un titolo lungo tagliato apposta'));
				// Copies that excuse nothing: hidden for screen readers only, behind an inert page, cut themselves.
				const srOnly = Object.assign(document.createElement('div'), { textContent: 'Sede di Monza' });
				srOnly.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';
				const inert = Object.assign(document.createElement('div'), { textContent: 'Sede di Milano' });
				inert.inert = true;
				box.append(row, toggle, submit, link, notice, bar, heading, before, linked);
				box.append(line('by-sr-only', 'Sede di Monza'), srOnly, line('by-inert', 'Sede di Milano'), inert);
				box.append(line('cut-twice-1', 'Sede di Bergamo, edificio U7'), line('cut-twice-2', 'Sede di Bergamo, edificio U7'));
				// The same twice with the words in a span inside the cut one: the span is cut by what holds it.
				for (const id of ['cut-inner-1', 'cut-inner-2']) {
					const outer = line(id, '');
					outer.append(Object.assign(document.createElement('span'), { textContent: 'Sede di Lecco, aula 3' }));
					box.append(outer);
				}
				// A clamped heading that holds its link, as a course card's title: the link opens the course.
				const cardTitle = line('card-title', '');
				cardTitle.append(Object.assign(document.createElement('a'), { href: '#card', textContent: 'Reti di Calcolatori' }));
				box.append(cardTitle);
				document.body.append(box);
				for (const span of box.querySelectorAll<HTMLElement>('span[id]')) span.style.width = span.getBoundingClientRect().width + 4 + 'px';
				for (const id of ['#cut-before', '#cut-before-link']) document.querySelector<HTMLElement>(id)!.style.width = '60px';
			});
			const put = await call('textSpacing', true);
			const named = (list: string[], text: string) => list.some((entry) => entry.includes(text));
			for (const text of ['Attivo di default', 'Notifiche delle scadenze', 'Collega le prenotazioni', 'Il pagamento scade'])
				assert.ok(named(put.lost, text), `${text}: ${put.lost.join(' | ')}`);
			assert.ok(named(put.lost, 'Un testo lungo tagliato comunque" (cut already without the spacing)'), `cut before, in a notice: ${put.lost.join(' | ')}`);
			for (const text of ['Sede di Monza', 'Sede di Milano'])
				assert.ok(named(put.lost, text), `${text}: its whole copy is not shown: ${put.lost.join(' | ')}`);
			assert.equal(put.lost.filter((entry) => entry.includes('edificio U7')).length, 2, 'two cut copies excuse neither');
			assert.ok(named(put.lost, 'Sede di Lecco, aula 3'), `two copies cut by what holds them: ${put.lost.join(' | ')}`);
			assert.ok(!named(put.lost, 'Reti di Calcolatori'), 'a heading opened by the link it holds');
			assert.ok(named(put.noted, 'Reti di Calcolatori'), `noted with its link: ${put.noted.join(' | ')}`);
			assert.ok(!named(put.lost, 'Algoritmi'), 'a link opens the course, where its whole name stands');
			assert.ok(named(put.noted, 'Algoritmi e Strutture Dati'), `noted in the link: ${put.noted.join(' | ')}`);
			assert.ok(!named([...put.lost, ...put.noted], 'Probabilità'), 'whole in the heading on the same page');
			assert.ok(!named([...put.lost, ...put.noted], 'Un titolo lungo'), 'cut before, in a link: the design\u2019s');
			assert.deepEqual((await call('textSpacing', true)).lost, [], 'asked again: nothing new to say');
			await call('textSpacing', false);
			assert.equal(await browser.execute(() => document.querySelectorAll('[data-ci-cut]').length), 0, 'the marks taken away too');
			// Room to spare: the same texts, wide enough with the spacing too, lose nothing.
			await browser.execute(() => {
				for (const span of document.querySelectorAll<HTMLElement>('#cut-case span[id]')) span.style.width = '600px';
			});
			const roomy = await call('textSpacing', true);
			assert.deepEqual([roomy.lost, roomy.noted], [[], []]);
			await call('textSpacing', false);
		});

		test('paint marks the column of a card a floating button leaves free; aimed says who takes the tap', async () => {
			await open('checks');
			await browser.execute(() => {
				const card = Object.assign(document.createElement('button'), { id: 'card', textContent: 'Basi di Dati' });
				card.style.cssText = 'position:fixed;left:20px;top:100px;width:300px;height:100px';
				// Over the card's middle column, as "Vedi calendari" is over the calendar's first event.
				const fab = Object.assign(document.createElement('div'), { id: 'fab' });
				fab.style.cssText = 'position:fixed;left:140px;top:90px;width:60px;height:120px;background:#a00;z-index:5';
				document.body.append(card, fab);
			});
			assert.equal(await call('seek', { css: '#card' }), 'found');
			await call('paint');
			const column = await browser.execute(() => document.querySelector('#card')!.getAttribute('data-ci-column'));
			assert.equal(column, '0.25', 'the first free column, a quarter in');
			const scale = (await call('target'))!.viewport.devicePixelRatio;
			const marks = markersIn(await screenshot());
			marks.forEach((mark, i) => assert.ok(mark && mark.x / scale < 140, `marker ${i} drawn left of the button: ${JSON.stringify(mark)}`));
			await call('erase');
			assert.equal(await call('aimed'), null);
			// Covered all across: no column is free, and the page names what takes the tap.
			await browser.execute(() => {
				const fab = document.querySelector<HTMLElement>('#fab')!;
				fab.style.left = '0px';
				fab.style.width = '400px';
			});
			assert.equal(await call('seek', { css: '#card' }), 'found', 'shown, so found: covered is for the press to say');
			await call('paint');
			await call('erase');
			assert.match(String(await call('aimed')), /^div/, 'the covering element, named');
		});

		test('a choice its label draws: the picture beside its control does not take the press, and the ring of an unseen control is none', async () => {
			await open('checks');
			await browser.execute(() => {
				const style = document.createElement('style');
				style.textContent =
					'.pick{position:relative;isolation:isolate;display:block;width:200px;height:80px}' +
					'.pick input{position:absolute;inset:0;z-index:1;width:100%;height:100%;margin:0;opacity:0;outline:2px solid #06c}' +
					'.pick .art{display:block;height:40px}#ringed:focus-within{outline:2px solid #06c}';
				const pick = (id: string) => `<label class="pick" id="${id}"><input type="radio" name="pick" value="${id}"><span class="art"></span><span class="words">${id}</span></label>`;
				document.body.prepend(style, ...[pick('ringed'), pick('bare')].map((html) => new DOMParser().parseFromString(html, 'text/html').body.firstElementChild!));
			});
			for (const css of ['#bare input', '#bare']) {
				assert.equal(await call('seek', { css }), 'found', css);
				assert.equal(await call('aimed'), null, css);
			}
			for (const css of ['#bare .art', '#bare .words']) {
				assert.equal(await call('seek', { css }), 'found', css);
				assert.match(String(await call('aimed')), /^input/, css);
			}
			const ring = async (id: string) => {
				await browser.execute((id: string) => document.querySelector<HTMLElement>(`#${id} input`)!.focus(), id);
				return (await call('focusState')).ring;
			};
			assert.equal((await ring('bare')).visible, false, 'its outline is as unseen as the control');
			assert.match((await ring('ringed')).how, /on label/, 'the card draws it');
		});

		test('layers: depth, lowest, closer and where the dialog\u2019s parts are', async () => {
			await open('checks');
			assert.equal(await call('depth'), 0);
			assert.equal(await call('lowest'), null);
			assert.equal(await call('closer'), null);
			await call('seek', { css: '#opener' });
			await browser.$('[data-ci-target]').click();
			await browser.waitUntil(async () => (await call('depth')) === 1);
			assert.equal(await call('lowest'), '[data-ci-lowest]');
			assert.equal(await call('exists', '#close[data-ci-lowest]'), true, 'the button nearest the bottom');
			assert.ok(await call('saying', '[data-ci-lowest]'));
			assert.equal(await call('saying', '#none'), null);
			assert.equal(await call('closer'), '[data-ci-closer]');
			assert.equal(await call('exists', '#close[data-ci-closer]'), true);
			const places = await call('dialogPlaces');
			assert.equal(await call('dialogPlaces'), places, 'a still dialog is in the same place');
			assert.ok((JSON.parse(places) as unknown[][])[0].length >= 3, 'the dialog, its heading and buttons');
			const stands = await call('standing');
			assert.deepEqual(await call('standing'), stands, 'a still page is in the same place');
			assert.equal(stands.dialog, true);
			assert.ok(stands.over[0].right > stands.over[0].left && stands.over[0].radius >= 0, 'the dialog stands over the page');
			const added = (opacity: string, times = 0) =>
				browser.execute((opacity: string, times: number) => {
					document.getElementById('ci-added')?.remove();
					const bar = document.createElement('div');
					bar.id = 'ci-added';
					bar.style.cssText = `position: fixed; left: 7px; top: 9px; width: 11px; height: 3px; opacity: ${opacity}`;
					bar.append(document.createElement('i'));
					document.body.append(bar);
					// -1: without an end (a script's answer cannot carry Infinity).
					if (times) bar.animate?.([{ transform: 'none' }, { transform: 'translateX(40px)' }], { duration: 60_000, iterations: times < 0 ? Infinity : times });
					return { sees: !!bar.checkVisibility, animates: !!document.getAnimations };
				}, opacity, times);
			if ((await added('0')).sees) assert.deepEqual(await call('standing'), stands, 'what is not drawn does not count');
			await added('1');
			assert.notDeepEqual(await call('standing'), stands, 'what is drawn does');
			if ((await added('1', -1)).animates) assert.deepEqual(await call('standing'), stands, 'nor what never rests, nor what is in it');
			await added('1', 1);
			assert.notDeepEqual(await call('standing'), stands, 'a movement that ends does');
			await browser.execute(() => document.getElementById('ci-added')?.remove());
		});

		test('the audit finds what a program writes for a value it does not have, in all a person reads or hears', async () => {
			await open('words');
			const words = async (scope?: string) => (await call('audit', ...(scope ? [scope] : []))).filter((p) => p.startsWith('A value the app did not have: ')).map((p) => p.slice(30));
			assert.deepEqual(await words(), [], 'none in a page as it should be');
			const plant = (html: string) => browser.execute((html: string) => void (document.getElementById('planted')!.innerHTML = html), html);
			for (const [html, found] of [
				['<p>NaN\u00a0€</p>', /^"NaN" in p "NaN €"/],
				['<p>Voto: undefined/30</p>', /^"undefined" in p/],
				['<p>12 <b>null</b> CFU</p>', /^"null" in b/],
				['<p>Entro il Invalid Date</p>', /^"Invalid Date" in p/],
				['<p>[object Object]</p>', /^"\[object Object\]" in p/],
				['<p>(undefined)</p>', /^"undefined" in p/],
				['<p>30NaN</p>', /^"NaN" in p/],
				['<p class="sr">Pagato: null</p>', /^"null" in p/],
				['<button aria-label="Paga NaN €">Paga</button>', /^"NaN" in the aria-label of button/],
				['<img alt="Foto di undefined" width="40" height="40">', /^"undefined" in the alt of img/],
				['<input value="undefined" aria-label="Nome">', /^"undefined" in the value of input/],
				['<textarea aria-label="Nota">Voto: null</textarea>', /^"null" in the value of textarea/],
				['<b id="by" hidden>null</b><button aria-labelledby="by">Paga</button>', /^"null" in the aria-labelledby of button/],
				['<svg width="40" height="40"><title>undefined</title><rect width="40" height="40" /></svg>', /^"undefined" in title/]
			] as [string, RegExp][]) {
				await plant(html);
				const problems = await words();
				assert.equal(problems.length, 1, `${html}: ${problems.join(' | ') || 'nothing found'}`);
				assert.match(problems[0], found);
			}
			await plant('');
			await browser.execute(() => void (document.title = 'undefined · MyBicocca'));
			assert.match((await words())[0] ?? '', /^"undefined" in the title of the page/);
			assert.equal((await words('main button')).length, 1, 'the title of the page counts whatever is looked at');
		});

		test('mainTexts: what the page shows besides its heading', async () => {
			await open('words');
			const texts = await call('mainTexts');
			assert.ok(texts.includes('Paga') && texts.some((text) => text.startsWith('Annullato')), texts.join(' | '));
			assert.ok(!texts.includes('Tasse') && !texts.includes('NaN €'), 'neither its heading nor what is hidden');
			await browser.execute(() => {
				for (const e of document.querySelectorAll<HTMLElement>('main > :not(h1)')) e.style.setProperty('display', 'none', 'important');
			});
			assert.deepEqual(await call('mainTexts'), [], 'nothing where only the heading is left');
		});

		test('plainTexts: what any print holds as text, with how far down it stands', async () => {
			await open('words');
			const html = `<style>main p { font: 400 16px 'Instrument Sans Variable', sans-serif; margin: 0 }</style><p>Prima <b style="font-weight: 700">forte</b> dopo</p>
				<p style="font-weight: 600">Titolo</p><p style="font-style: italic">Corsivo</p><p style="font-family: Newsreader Variable">Voto</p><p hidden>Nascosto</p><p>Ultima</p>`;
			await browser.execute((html) => void (document.querySelector('main')!.innerHTML = html), html);
			const texts = await call('plainTexts');
			assert.deepEqual(texts.map(({ text }) => text), ['Prima', 'dopo', 'Ultima']);
			await browser.execute(() => {
				const style = document.createElement('style');
				style.textContent = '@media screen, print { .no { display: none } } @media print { @supports (display: grid) { .cancel { display: none } } }';
				document.querySelector('main')!.append(style);
				document.querySelector('main > p:last-of-type')!.innerHTML = 'Ultima<span class="cancel"> Puoi annullarla</span>';
			});
			assert.deepEqual((await call('plainTexts')).map(({ text }) => text), ['Prima', 'dopo', 'Ultima'], 'without what the app hides on paper');
			await browser.execute(() => {
				document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<h1>Piano  di <b>studi</b></h1>');
			});
			assert.equal(await call('mainHeading'), 'Piano di studi');
			await browser.execute(() => {
				document.querySelector('main h1')!.setAttribute('style', 'position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden');
			});
			assert.equal(await call('mainHeading'), '', 'none where it is for screen readers alone');
			assert.ok(texts[2].bottom > texts[0].bottom, JSON.stringify(texts));
		});

		test('contentTexts: what stands below the heading and what is around it, heard or only seen', async () => {
			await open('words');
			const html = `<header><a href="#">Tasse</a><h1>Terza rata</h1><p>Contributo</p></header>
				<article><header><b>PS</b></header><span class="sr">Probabilit\u00e0</span><i role="img" aria-label="Pagata">.</i></article>`;
			await browser.execute((html: string) => void (document.querySelector('main')!.innerHTML = html), html);
			assert.deepEqual(await call('contentTexts', false), ['PS', '.']);
			assert.deepEqual(await call('contentTexts', true), ['PS', 'Probabilit\u00e0', '.', 'Pagata']);
			await browser.execute(() => document.querySelector('article')!.remove());
			assert.deepEqual(await call('contentTexts', true), [], 'none where the head alone is left');
			// A booking in its pane over the bookings: its own words are the page's, never the list's behind it.
			await browser.execute(() => {
				document.querySelector('main')!.insertAdjacentHTML('beforeend', '<ul><li>Fisica</li></ul><dialog open class="wide-side"><header><h2>Analisi</h2></header><div>Aula <b>U4</b></div></dialog>');
			});
			assert.deepEqual(await call('contentTexts', false), ['Aula', 'U4']);
			assert.deepEqual(await call('mainTexts'), ['Analisi', 'Aula', 'U4']);
			await browser.execute(() => document.querySelector('main dialog')!.removeAttribute('open'));
			assert.deepEqual(await call('contentTexts', false), ['Fisica'], 'closed, the list');
		});

		test('lowest: a menu\u2019s last control too, as open for the page and not drawn as any other', async (t) => {
			await open('checks');
			const has = await browser.execute(() => {
				if (!('showPopover' in HTMLElement.prototype)) return false;
				const menu = document.createElement('div');
				menu.popover = 'auto';
				menu.innerHTML = '<button id="first" style="display:block;height:40px;width:120px">Uno</button><button id="last" style="display:block;height:40px;width:120px">Due</button>';
				document.body.append(menu);
				menu.showPopover();
				return true;
			});
			if (!has) return t.skip('This browser has no popover of its own');
			assert.equal(await call('lowest'), '[data-ci-lowest]');
			assert.equal(await call('exists', '#last[data-ci-lowest]'), true, 'the menu\u2019s last');
			assert.equal(await call('closer'), null, 'and a menu has no close button');
			assert.equal(await call('seek', { css: '[data-ci-lowest]' }), 'found');
			await browser.execute(() => {
				document.querySelector('[data-ci-lowest]')!.parentElement!.style.opacity = '0';
			});
			// Firefox goes on reporting the opacity a menu faded in from.
			const unseen = browserName === 'firefox' ? 'found' : 'missing';
			assert.equal(await call('seek', { css: '[data-ci-lowest]' }), unseen, 'a menu that opened invisible');
		});

		test('closer: the close button in sight, rounded or not, over one half scrolled away', async () => {
			await open('checks');
			await browser.execute(() => {
				const dialog = document.createElement('dialog');
				dialog.innerHTML =
					'<div style="height:120px;width:200px;overflow:auto"><button id="cut" aria-label="Chiudi" style="display:block;height:40px;width:40px;border-radius:20px">x</button><div style="height:400px"></div></div>' +
					'<button id="plain" style="height:40px;width:120px;border-radius:20px">Annulla</button>';
				document.body.append(dialog);
				dialog.showModal();
			});
			await call('closer');
			assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'both in sight: the first');
			await browser.execute(() => (document.querySelector('#cut')!.parentElement!.scrollTop = 20));
			await call('closer');
			assert.equal(await call('exists', '#plain[data-ci-closer]'), true, 'the first half away: the other');
			// In a sheet that can go back, Cancel leads to the page before and closes nothing.
			await browser.execute(() => {
				const back = Object.assign(document.createElement('button'), { textContent: 'x' });
				back.setAttribute('aria-label', 'Indietro');
				document.querySelector('#plain')!.before(back);
			});
			await call('closer');
			assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'the close button, scrolled to as it is pressed');
			await browser.execute(() => document.querySelector('[aria-label=Indietro]')!.remove());
		});

		test('closer: on a page the browser zoomed, the one in the part that shows', async () => {
			await open('checks');
			// The part that shows begins at the close button's middle, as a stand-in: the window's own shows all of it.
			const zoom = (scale: number, asked: number) =>
				browser.execute(
					(scale, asked) => {
						let meta = document.querySelector('meta[name="viewport"]');
						if (!meta) document.head.append((meta = Object.assign(document.createElement('meta'), { name: 'viewport' })));
						meta.setAttribute('content', `width=device-width, initial-scale=${asked}`);
						const cut = document.querySelector('#cut')!.getBoundingClientRect();
						const top = (cut.top + cut.bottom) / 2;
						Object.defineProperty(window, 'visualViewport', {
							configurable: true,
							value: {
								width: innerWidth,
								height: innerHeight - top,
								scale,
								offsetLeft: 0,
								offsetTop: top,
								pageLeft: scrollX,
								pageTop: scrollY + top
							}
						});
					},
					scale,
					asked
				);
			await browser.execute(() => {
				const dialog = document.createElement('dialog');
				dialog.innerHTML =
					'<button id="cut" aria-label="Chiudi" style="display:block;height:40px;width:40px">x</button>' +
					'<p style="height:80px">Codice di validazione</p><button id="plain" style="height:40px;width:120px">Annulla</button>';
				document.body.append(dialog);
				dialog.showModal();
			});
			await zoom(1, 1);
			await call('closer');
			assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'at the scale asked, the window shows all: the first');
			await zoom(0.65, 0.45);
			await call('closer');
			assert.equal(await call('exists', '#plain[data-ci-closer]'), true, 'zoomed, the first cut by the top of what shows: the other');
			await zoom(0.46, 0.45);
			await call('closer');
			assert.equal(await call('exists', '#cut[data-ci-closer]'), true, 'within 0.02 of the scale asked: the first again');
		});

		test('the window: reachable, center, a keyboard over the page, go', async () => {
			await open('controls');
			assert.equal(await call('reachable', '#save'), true);
			assert.equal(await call('reachable', '#far'), false, 'far below the window');
			assert.equal(await call('center', '#nothing'), false);
			assert.equal(await call('center', '#far'), true);
			assert.equal(await call('reachable', '#far'), true);
			assert.equal(await call('fakeKeyboard', { height: 200, offsetTop: 0 }), true);
			assert.equal((await call('viewport')).visual.height, 200);
			assert.equal(await call('reachable', '#far'), false, 'under the keyboard');
			await call('fakeKeyboard', null);
			assert.notEqual((await call('viewport')).visual.height, 200);
			assert.equal(await call('reachable', '#far'), true);
			await call('go', '/fixtures/clean.html');
			await browser.waitUntil(async () => /\/fixtures\/clean\.html$/.test(await browser.getUrl()));
			// Loaded again in place: another document, a reload by the browser's word, what the page kept for the entry there.
			await browser.execute(() => {
				history.replaceState({ kept: 7 }, '', '#part');
				Object.assign(window, { old: true });
			});
			await call('loadAgain');
			await browser.waitUntil(() => browser.execute(() => !('old' in window) && document.readyState === 'complete'));
			assert.deepEqual(await browser.execute(() => [location.hash, (history.state as { kept: number }).kept, (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type]), ['#part', 7, 'reload']);
		});

		test('a control under a keyboard that is going waits for it, and is not scrolled to', async () => {
			// The onboarding's next step: a page longer than the window, its button in a bar at the lower edge.
			await open('clean');
			await browser.execute(() => {
				document.body.innerHTML =
					'<main style="height: 250vh"></main><input id="typed"><div style="position: sticky; bottom: 0; height: 60px; background: #fff"><button id="go-on" style="height: 48px">Go on</button></div>';
				scrollTo(0, 0);
			});
			const look = async () => [await call('seek', { css: '#go-on' }), (await browser.execute(() => Math.round(scrollY))) > 0];
			assert.deepEqual(await look(), ['found', false], 'no keyboard');
			await call('fakeKeyboard', { height: 200, offsetTop: 0 });
			assert.deepEqual(await look(), ['busy', false], 'going');
			assert.deepEqual(await look(), ['busy', false], 'still going');
			await call('fakeKeyboard', null);
			assert.deepEqual(await look(), ['found', false], 'gone');
			// One that stays with nobody typing: a person scrolls after all.
			await call('fakeKeyboard', { height: 200, offsetTop: 0 });
			assert.deepEqual(await look(), ['busy', false], 'a second one has its own time');
			await delay(3200);
			assert.deepEqual(await look(), ['found', true], 'it stays');
			// Its time does not count for the next keyboard, though the control was in reach in between.
			await call('fakeKeyboard', null);
			await browser.execute(() => scrollTo(0, 0));
			assert.deepEqual(await look(), ['found', false], 'gone, in reach');
			await call('fakeKeyboard', { height: 200, offsetTop: 0 });
			assert.deepEqual(await look(), ['busy', false], 'a third one waits again');
			// While someone types it stays as well: no wait.
			await call('fakeKeyboard', null);
			await browser.execute(() => {
				(document.querySelector('#typed') as HTMLElement).focus({ preventScroll: true });
				scrollTo(0, 0);
			});
			await look();
			await browser.execute(() => scrollTo(0, 0));
			await call('fakeKeyboard', { height: 200, offsetTop: 0 });
			assert.deepEqual(await look(), ['found', true], 'typing');
			await call('fakeKeyboard', null);
			// A browser that makes the window itself lower for the keyboard.
			await browser.execute(() => {
				(document.activeElement as HTMLElement).blur();
				scrollTo(0, 0);
			});
			const size = await browser.getWindowSize();
			assert.deepEqual(await look(), ['found', false], 'the whole window');
			// The button leaves the window, as under a keyboard: at the page's end, and no longer in a bar.
			await browser.execute(() => ((document.querySelector('#go-on') as HTMLElement).parentElement!.style.position = 'static'));
			await browser.setWindowSize(size.width, size.height - 250);
			assert.deepEqual(await look(), ['busy', false], 'a lower window');
			await browser.setWindowSize(size.width, size.height);
			assert.deepEqual(await look(), ['found', true], 'the whole window again');
		});

		test('the service worker and the map say what became of them', async () => {
			await open('clean');
			const worker = await call('workerState');
			assert.ok(!('controlled' in worker) || worker.controlled === false);
			assert.notEqual(worker.error, '', 'why no worker runs: ' + JSON.stringify(worker));
			await open('map', { noWebGL: true });
			const fallback = await call('map');
			assert.equal(fallback.webgl2, false);
			assert.equal(fallback.draws, 0);
			assert.equal(fallback.drawn, false);
			assert.equal(fallback.fallback, 'The map cannot be drawn on this device.');
			await open('map');
			const drawn = await call('map');
			// Where this browser draws WebGL the fixture draws; elsewhere it shows the fallback.
			if (drawn.draws > 0) {
				assert.equal(drawn.drawn, true);
				assert.equal(drawn.fallback, null);
			} else assert.equal(drawn.fallback, 'The map cannot be drawn on this device.');
		});

		test('a page with the map is finished once the map is ready, or says it cannot be drawn', async () => {
			// The fixture's own end first: its map drawn, or its note.
			await open('map');
			assert.equal(await call('pending'), true);
			await open('map', { noWebGL: true });
			assert.equal(await call('pending'), true, 'the note is there, the map never is ready');
			const canvas = (classes: string) =>
				browser.execute((to: string) => {
					document.querySelector('.failed')?.remove();
					document.getElementById('canvas')!.className = to;
				}, classes);
			// Before the map's code has loaded the container has the app's class alone.
			await canvas('canvas');
			assert.equal(await call('pending'), 'the map is not ready');
			await canvas('canvas maplibregl-map');
			assert.equal(await call('pending'), 'the map is not ready');
			// Ready, the app's classes replace MapLibre's.
			await canvas('canvas ready');
			assert.equal(await call('pending'), true);
		});

		test('a page with a lesson player is finished once its bar or its failure notice is there', async () => {
			await open('clean');
			assert.equal(await call('pending'), true);
			const player = (inside: string) =>
				browser.execute((html: string) => {
					document.querySelector('.stage')?.remove();
					document.body.insertAdjacentHTML('beforeend', `<div class="stage"><video></video>${html}</div>`);
				}, inside);
			await player('<div class="overlay" role="status"></div>');
			assert.equal(await call('pending'), 'the lesson player shows neither its bar nor its failure notice yet');
			assert.equal(await call('pending', false), true, 'a caller that waits for the controls itself');
			await player('<div class="center"></div><div class="controls"><input class="scrub" type="range"></div>');
			assert.equal(await call('pending'), true);
			await player('<div class="overlay error" role="alert"><p class="error-title">Video non disponibile</p></div>');
			assert.equal(await call('pending'), true);
			assert.equal((await call('states')).errors.length, 1, 'the notice is an error of the page');
			assert.deepEqual((await call('states', '.stage > .overlay.error')).errors, [], 'but the one let through');
		});

		test('a page that stays blank says how it came and how far its start got', async () => {
			await open('clean');
			assert.equal(await call('pending'), true);
			await browser.execute(() => {
				const told = ((window as unknown as { told: { status: boolean } }).told = { status: true });
				for (const heading of document.querySelectorAll('h1')) heading.remove();
				for (const file of ['here.js', 'refused.js', 'away.js']) {
					const link = document.createElement('link');
					link.rel = 'modulepreload';
					link.href = '/start/' + file;
					document.head.append(link);
				}
				// Only what the page is told counts, not what this browser does with the links.
				const navigation = performance.getEntriesByType('navigation');
				const file = (name: string, responseStatus?: number) => ({ name: new URL('/start/' + name, location.href).href, responseEnd: 5, responseStatus });
				performance.getEntriesByType = ((type: string) =>
					type !== 'resource' ? navigation : [file('here.js', told.status ? 200 : undefined), file('refused.js', told.status ? 404 : undefined)]) as never;
			});
			const first = String(await call('pending'));
			assert.match(first, /^no heading yet: \d+ ms loaded; navigation navigate; complete; 1 of 3 start files here, not refused\.js \(404\) away\.js; not started$/);
			await browser.execute(() => void ((window as unknown as { told: { status: boolean } }).told.status = false));
			assert.match(String(await call('pending')), /; 2 of 3 start files ended, not away\.js; not started$/, 'a browser that tells no status');
			await browser.execute(() => {
				for (let i = 0; i < 10; i++) {
					dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
					dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
				}
				(window as { __mybicoccaStarted?: boolean }).__mybicoccaStarted = true;
			});
			const second = String(await call('pending'));
			assert.match(second, /^no heading yet: (\d+ ms left, \d+ ms given back as it was left(, |; )){2}navigation .*; started$/);
			assert.ok(second.length < 400, `a wait keeps 400 characters: ${second.length}`);
		});

		test('inspect, layout shift and the rest answer JSON', async () => {
			await open('controls');
			const state = await call('inspect', '#save');
			assert.equal(state.violation, undefined, JSON.stringify(state));
			assert.equal(state.selector, '#save');
			assert.equal((await call('inspect', '#nothing')).violation, 'Missing #nothing');
			// Covered: the point and what lies there, top first, with their boxes.
			await browser.execute(() => {
				const r = document.getElementById('save')!.getBoundingClientRect();
				const cover = document.createElement('div');
				cover.className = 'cover';
				cover.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;z-index:9`;
				document.body.append(cover);
			});
			const covered = await call('inspect', '#save');
			assert.match(covered.violation ?? '', /^Control covered by DIV cover$/);
			assert.equal(covered.point?.length, 2);
			assert.match(covered.under?.[0] ?? '', /^DIV cover \[[\d.-]+,[\d.-]+,[\d.-]+,[\d.-]+\]$/);
			assert.ok((covered.under ?? []).some((e) => e.startsWith('BUTTON')), JSON.stringify(covered.under));
			await browser.execute(() => document.querySelector('.cover')!.remove());
			const shift = await call('layoutShift');
			assert.equal(typeof shift.value, 'number');
			assert.equal(shift.supported, browserName !== 'firefox');
			assert.equal(await call('pending'), true);
			assert.equal(await call('frame'), true);
			assert.match(await call('url'), /\/fixtures\/controls\.html$/);
			assert.equal(typeof (await call('map')).webgl2, 'boolean');
			assert.deepEqual(site.errors.filter((e) => e.kind === 'setup'), []);
		});
	});
