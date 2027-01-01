// The page's bundles in real browsers, for the browser tests beside this folder, against small fixtures served the way the site serves the app:
// `__ciSetup`, the setup bundle and the page bundle injected at the top of every document, errors
// collected at ERROR_PATH, axe-core at AXE_PATH. Every call goes through `window.__ci.<name>`, as
// Device.call does.
//
// PAGE_BROWSERS picks the browsers (comma-separated WebDriver names); the default is the installed
// Edge and Firefox, whose drivers WebdriverIO fetches to match. `msedge,firefox,chrome` runs all three.
// The fixtures are drawn in the machine's own fonts, and two browsers of one machine may take different
// ones: a test that needs a box narrower or wider than a word measures the word first.
import { after, before, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PNG } from 'pngjs';
import { remote } from 'webdriverio';
import { WebSocketServer, type WebSocket } from 'ws';
import { bundle } from '../../site/bundle.ts';
import { uiStrings } from '../../site/strings.ts';
import { MARKERS, type Rect } from '../contract.ts';
import type { PageApi } from '../index.ts';
import { AXE_PATH, ERROR_PATH, PROBE_DOC_PARAM, PROBE_PATH, UI_STRINGS_PATH, type ErrorReport, type SetupOptions } from '../options.ts';

const FIXTURES = join(import.meta.dirname);

export const WEB = join(import.meta.dirname, '../../../..');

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
export function markersIn(png: Buffer) {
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

/** A function of `window.__ci`, by name, as Device.call reaches it. */
export const call = <K extends keyof PageApi>(name: K, ...args: Parameters<PageApi[K]>) =>
	browser.execute(
		'return window.__ci[arguments[0]].apply(null, arguments[1])',
		name,
		args
	) as Promise<Awaited<ReturnType<PageApi[K]>>>;

export async function open(fixture: string, options: Partial<SetupOptions> = {}, query = '') {
	site.options = options;
	site.errors.length = 0;
	await browser.url(`http://127.0.0.1:${site.port}/fixtures/${fixture}.html${query}`);
}

export async function screenshot() {
	return Buffer.from(await browser.takeScreenshot(), 'base64');
}

/** Asserts the three marks are drawn in order, top to bottom, inside `rect` and around `x`. */
export function assertMarks(png: Buffer, rect: Rect, x: number, scale: number) {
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

/** The browser the tests run in now, the site its pages come from, and its name. */
export let site: Awaited<ReturnType<typeof serve>>;
export let browser: WebdriverIO.Browser;
export let browserName: string;

/** The tests in each browser of PAGE_BROWSERS, one after the other: one of each to a file. */
export function inBrowsers(tests: () => void) {
	for (const name of browsers)
		describe('in ' + name, () => {
			before(async () => {
				browserName = name;
				site = await serve();
				browser = await remote({
					logLevel: 'error',
					// The edgedriver package writes its download straight to where it is started from: two files of tests that
					// began together started one still being written (`spawn ETXTBSY`). A folder to each file, then.
					cacheDir: browserName === 'msedge' ? resolve('results/wdio-cache', basename(process.argv[1]!)) : undefined,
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
			tests();
		});
}
