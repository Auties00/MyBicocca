import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { WebSocket } from 'ws';
import type { ErrorReport } from '../page/options.ts';
import { NOW, type Site } from './contract.ts';
import { PASSWORD, USERNAME } from '../config/scenarios.ts';
import { ERROR_PATH, NO_SOURCE, PROBE_PATH } from '../page/options.ts';
import { defaultBuilds } from './builds.ts';
import { serveWith } from './server.ts';
import { uiStrings } from './strings.ts';
import { bundles, makeBuilds, setupOf, VERSION } from './sampleBuilds.ts';

const builds = makeBuilds();
const bundle = await bundles();
const code = { setup: await bundle('setup'), page: await bundle('page') };
let site: Site;

const html = { accept: 'text/html' };
const get = (build: 'prod' | 'demo', route: string, init?: RequestInit) =>
	fetch(site.url(build, route), init);
const text = async (build: 'prod' | 'demo', route: string, init?: RequestInit) => {
	const answer = await get(build, route, init);
	return { status: answer.status, headers: answer.headers, body: await answer.text() };
};
const setup = async (build: 'prod' | 'demo', on = site) =>
	setupOf(await (await fetch(on.url(build, '__ci/setup.js'))).text());
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** An entry without its `#<generation>` tag. */
const untagged = (entries: string[]) => entries.map((e) => e.replace(/^#\d+ /, ''));

before(async () => {
	site = await serveWith({}, { builds, bundle });
});
after(async () => {
	await site.close();
	builds.remove();
});

describe('documents', () => {
	it('load the settings, then run the setup and page bundles, before the app', async () => {
		for (const route of [
			'',
			'index.html',
			'rooms/U-BERGAMO-0.AU.10',
			'__ci/blank',
			'__ci/plain',
			'__ci/reset',
			'__ci/wide'
		]) {
			const { status, headers, body } = await text('demo', route, { headers: html });
			assert.equal(status, 200, route);
			assert.match(headers.get('content-type') ?? '', /^text\/html/);
			assert.equal(headers.get('cache-control'), 'no-store');
			const tags = [...body.matchAll(/<script( src="[^"]*")?>([\s\S]*?)<\/script>/g)];
			assert.match(tags[0][1], /^ src="\/__ci\/setup\.js\?\d+"$/, route);
			// The code as the bundles made it, once the two escapes are undone.
			const unescaped = (s: string) =>
				s.replace(/<\\\/(script)/gi, '</$1').replaceAll('<\\x21--', '<!--');
			assert.equal(unescaped(tags[1][2]), code.setup, route);
			assert.equal(unescaped(tags[2][2]), code.page, route);
			if (!route.startsWith('__ci')) assert.match(tags[3][0], /globalThis\.__sveltekit_test/);
		}
	});

	// Safari's Back ran the script it held for the page just left in the page come back to.
	it('ask for their settings at an address of their own each time, and get those of now', async () => {
		const address = async () => /<script src="\/([^"]+)"/.exec((await text('demo', 'services', { headers: html })).body)![1];
		site.leave = { after: 40, to: '/x' };
		const left = await address();
		assert.deepEqual(setupOf((await text('demo', left)).body).leave, { after: 40, to: '/x' });
		site.leave = undefined;
		const back = await address();
		assert.notEqual(back, left);
		assert.equal(setupOf((await text('demo', back)).body).leave, undefined);
	});

	it('get settings that fix the demo clock only, as the options give them', async () => {
		const demo = await setup('demo');
		assert.deepEqual(
			{ ...demo, generation: 0 },
			{
				build: 'demo',
				now: NOW,
				language: 'it',
				blockStorage: false,
				noWebGL: false,
				noWindows: false,
				probe: false,
				fixture: 'normal',
				generation: 0
			}
		);
		assert.equal((await setup('prod')).now, false);
		const answer = await get('demo', '__ci/setup.js');
		assert.equal(answer.headers.get('cache-control'), 'no-store');
		assert.match(answer.headers.get('content-type') ?? '', /^text\/javascript/);
		const other = await serveWith({ now: false, language: '', noWebGL: true }, { builds, bundle });
		try {
			const settings = await setup('demo', other);
			assert.equal(settings.now, false);
			assert.equal(settings.language, '');
			assert.equal(settings.noWebGL, true);
		} finally {
			await other.close();
		}
	});

	it('follow the scenario settings, and reset restores the options in a new generation', async () => {
		const generation = (await setup('demo')).generation;
		site.now = 5;
		site.language = 'en';
		site.loseStorage = 300;
		site.silentStorage = true;
		site.leave = { after: 40, to: '/x' };
		site.blockStorage = true;
		site.noWebGL = true;
		site.noWindows = true;
		site.remoteBrowserDown = true;
		site.faults = { 'POST *iscritti': 'offline' };
		site.network = 'slow';
		site.fixture = 'huge';
		assert.deepEqual(await setup('demo'), {
			build: 'demo',
			now: 5,
			language: 'en',
			loseStorage: 300,
			silentStorage: true,
			leave: { after: 40, to: '/x' },
			blockStorage: true,
			noWebGL: true,
			noWindows: true,
			probe: false,
			fixture: 'huge',
			faults: { 'POST *iscritti': 'offline' },
			generation
		});
		await get('demo', 'missing.js');
		assert.ok(site.errors.length > 0);
		site.reset();
		assert.equal(site.network, 'ok');
		assert.equal(site.fixture, 'normal');
		assert.equal(site.now, NOW);
		assert.equal(site.language, 'it');
		assert.equal(site.loseStorage, undefined);
		assert.equal(site.blockStorage, false);
		assert.equal(site.noWebGL, false);
		assert.equal(site.noWindows, false);
		assert.equal(site.remoteBrowserDown, false);
		assert.deepEqual(site.errors, []);
		const after = await setup('demo');
		assert.equal(after.loseStorage, undefined);
		assert.equal(after.silentStorage, undefined);
		assert.equal(after.leave, undefined);
		assert.equal(after.faults, undefined);
		assert.equal(after.generation, generation + 1);
	});

	it('answer HEAD as GET, without a body', async () => {
		for (const route of ['', '__ci/blank', 'assets/style.css', '_app/version.json']) {
			const head = await get('demo', route, { method: 'HEAD', headers: html });
			assert.equal(head.status, 200, route);
			assert.equal(await head.text(), '', route);
		}
		assert.equal((await get('demo', 'nothing.css', { method: 'HEAD' })).status, 404);
	});
});

describe('files', () => {
	it('serves the build, with the host’s caching', async () => {
		const css = await text('prod', 'assets/style.css');
		assert.equal(css.status, 200);
		assert.match(css.headers.get('content-type') ?? '', /^text\/css/);
		assert.equal(css.headers.get('cache-control'), 'no-cache');
		const app = await text('prod', '_app/immutable/entry/app.js');
		assert.match(app.body, /window\.__app = 'prod'/);
		assert.equal(app.headers.get('cache-control'), 'public, max-age=31536000, immutable');
		const tile = await get('prod', 'map-assets/abc123/tiles/0/0/0.pbf');
		assert.equal(tile.headers.get('content-type'), 'application/x-protobuf');
		assert.equal(tile.headers.get('cache-control'), 'public, max-age=31536000, immutable');
	});

	it('answers 404 for missing files that are not pages, and nothing outside the build', async () => {
		site.reset();
		assert.equal((await get('prod', 'nothing.js')).status, 404);
		assert.equal((await get('prod', '%2e%2e/outside.txt')).status, 404);
		assert.equal((await get('prod', '..%2foutside.txt')).status, 404);
		assert.equal((await text('prod', 'secret.txt')).body, 'inside');
	});

	it('answers every route with the shell, as the host’s single-page mode does', async () => {
		// Firefox: a page the service worker controls has its navigations fetched as `empty`.
		const fetched = await text('demo', 'rooms/U-BERGAMO-0.AU.10', {
			headers: { 'sec-fetch-dest': 'empty', accept: 'text/html,application/xhtml+xml,*/*;q=0.8' }
		});
		assert.equal(fetched.status, 200);
		assert.match(fetched.body, /data-build="demo"/);
		// An address without a file extension, whatever it accepts.
		for (const route of ['calendar', 'services/exams/book', 'settings/'])
			assert.equal(
				(await get('demo', route, { headers: { 'sec-fetch-dest': 'empty' } })).status,
				200,
				route
			);
		// Missing files, and the build's and the site's own folders, stay 404.
		for (const route of [
			'missing.js',
			'fonts/missing.woff2',
			'_app/immutable/missing',
			'__ci/missing'
		])
			assert.equal(
				(await get('demo', route, { headers: { 'sec-fetch-dest': 'empty' } })).status,
				404,
				route
			);
		// Under the folders that hold files only, a page asked for is a 404 too, and nothing keeps it.
		for (const route of [
			'_app/immutable/chunks/missing.js',
			'map-assets/abc123/missing',
			'.well-known/apple-app-site-association'
		]) {
			const answer = await get('demo', route, { headers: { ...html, 'sec-fetch-mode': 'navigate' } });
			assert.equal(answer.status, 404, route);
			assert.equal(answer.headers.get('cache-control'), 'no-store', route);
		}
		const posted = await get('demo', 'calendar', { method: 'POST' });
		assert.equal(posted.status, 405);
		assert.equal(posted.headers.get('allow'), 'GET, HEAD');
	});

	it('names files as the host does, whatever the file system', async () => {
		for (const route of [
			'SECRET.TXT',
			'Secret.txt',
			'secret.txt.',
			'secret.txt::$DATA',
			'secret.txt%3A%3A%24DATA',
			'ASSETS/style.css',
			'_APP/immutable/entry/app.js'
		])
			assert.equal((await get('prod', route)).status, 404, route);
		// A page by another case is the shell, not the file.
		const page = await text('prod', 'INDEX.HTML', { headers: html });
		assert.equal(page.status, 200);
		assert.match(page.body, /data-build="prod"/);
	});

	it('serves the app’s interface strings, from the page module, offline too', async () => {
		site.reset();
		site.network = 'offline';
		const answer = await get('demo', '__ci/ui-strings.json');
		assert.equal(answer.status, 200);
		assert.match(answer.headers.get('content-type') ?? '', /^application\/json/);
		assert.deepEqual(await answer.json(), await uiStrings());
		assert.ok(!site.requests.some((r) => r.includes('ui-strings')));
		site.reset();
	});

	it('serves axe-core', async () => {
		const axe = await text('demo', '__ci/axe.js');
		assert.equal(axe.status, 200);
		assert.ok(axe.body.length > 100_000);
	});
});

describe('the network', () => {
	it('is cut offline, except for the suite’s own paths', async () => {
		site.reset();
		site.network = 'offline';
		await assert.rejects(get('demo', ''));
		await assert.rejects(get('demo', 'relay/s3w.si.unimib.it/e3rest/api/login'));
		assert.equal((await get('demo', '__ci/blank')).status, 200);
		assert.equal((await get('demo', '__ci/setup.js')).status, 200);
		assert.equal((await get('demo', '__ci/axe.js')).status, 200);
		assert.deepEqual(site.errors, [], 'cuts are on purpose');
		assert.ok(site.requests.some((r) => / demo cut GET \/$/.test(r)));
		site.reset();
		assert.equal((await get('demo', '')).status, 200);
	});

	it('answers late when slow', async () => {
		site.reset();
		site.network = 'slow';
		const start = performance.now();
		assert.equal((await get('demo', 'assets/style.css')).status, 200);
		assert.ok(performance.now() - start >= 380);
		site.reset();
	});

	it('fails the page’s scripts the first time they are asked for when flaky, and only those', async () => {
		site.reset();
		site.network = 'flaky';
		const script = { headers: { 'sec-fetch-dest': 'script' } };
		await assert.rejects(get('prod', '_app/immutable/entry/app.js', script));
		const again = await get('prod', '_app/immutable/entry/app.js', script);
		assert.deepEqual([again.status, again.headers.get('cache-control')], [200, 'no-cache'], 'given, and asked for again the next time');
		// The service worker precaching (no destination of its own) and other files are left alone.
		const precache = { headers: { 'sec-fetch-dest': 'empty' } };
		assert.equal((await get('demo', '_app/immutable/entry/app.js', precache)).status, 200);
		assert.equal((await get('prod', 'assets/style.css')).status, 200);
		// Without Sec-Fetch-Dest (Safari before 16.4), a .js file is taken for a script.
		await assert.rejects(get('demo', '_app/immutable/entry/app.js'));
		site.reset();
		site.network = 'flaky';
		await assert.rejects(get('prod', '_app/immutable/entry/app.js', script), 'reset forgets');
		site.reset();
	});
});

describe('collection', () => {
	it('notes every request, and same-origin failures as errors, by generation', async () => {
		site.reset();
		await get('prod', 'missing.css');
		await get('prod', 'favicon.ico');
		// Safari's own names for the home screen's icon, the size before "precomposed" (iOS 18.6).
		for (const icon of ['-120x120-precomposed', '-120x120', '-precomposed']) await get('demo', `apple-touch-icon${icon}.png`);
		await get('prod', 'relay/s3w.si.unimib.it/e3rest/api/login');
		assert.equal(site.errors.length, 1);
		assert.match(site.errors[0], /^#\d+ failed request: prod 404 GET \/missing\.css$/);
		const generation = site.errors[0].split(' ')[0];
		assert.ok(site.requests.includes(`${generation} prod 404 GET /missing.css`));
		assert.ok(
			site.requests.includes(`${generation} prod 401 GET /relay/s3w.si.unimib.it/e3rest/api/login`)
		);
		assert.ok(!site.requests.some((r) => r.includes('/__ci/setup.js')));
	});

	it('leaves aborted scripts, styles and fetches to the page, in requests only', async () => {
		site.reset();
		site.network = 'slow';
		const abort = async (route: string, headers: Record<string, string>) => {
			const controller = new AbortController();
			const asked = get('demo', route, { signal: controller.signal, headers });
			setTimeout(() => controller.abort(), 50);
			await assert.rejects(asked);
		};
		// As SvelteKit drops its preloads on a client-side navigation: no document request marks it.
		await abort('assets/style.css', { 'sec-fetch-dest': 'style' });
		await abort('_app/immutable/entry/app.js', { 'sec-fetch-dest': 'script' });
		await abort('map-assets/abc123/tiles/0/0/0.pbf', { 'sec-fetch-dest': 'empty' });
		await abort('assets/style.css', { 'sec-fetch-dest': 'image' });
		await pause(2200);
		assert.deepEqual(site.errors, []);
		assert.equal(site.requests.filter((r) => / demo aborted GET /.test(r)).length, 4);
		site.reset();
	});

	it('counts a page given up on only when no other document follows', async () => {
		site.reset();
		site.network = 'slow';
		const page = (route: string) => {
			const controller = new AbortController();
			const asked = get('demo', route, {
				signal: controller.signal,
				headers: { 'sec-fetch-dest': 'document', accept: 'text/html' }
			});
			setTimeout(() => controller.abort(), 50);
			return assert.rejects(asked);
		};
		// Left for another page: the next document is asked for.
		await page('calendar?left');
		await get('prod', '__ci/blank', { headers: { 'sec-fetch-dest': 'document' } });
		// Never loaded, and nothing after it.
		await page('calendar?never');
		await pause(2200);
		assert.deepEqual(untagged(site.errors), ['aborted request: demo GET /calendar?never']);
		// Neither did one of the suite's own (of its addresses, the network slows only the recording's).
		site.reset();
		site.network = 'slow';
		await page('__ci/stream/never');
		await pause(2200);
		assert.ok(site.requests.some((r) => r.endsWith(' demo aborted GET /__ci/stream/never')), site.requests.slice(-5).join('\n'));
		assert.deepEqual(site.errors, []);
		site.reset();
	});

	it('does not count a page given up on that the app had by its second request for it', async () => {
		const page = (route: string) => {
			const controller = new AbortController();
			const asked = get('demo', route, { signal: controller.signal, headers: { 'sec-fetch-dest': 'document', accept: 'text/html' } });
			return { asked, controller };
		};
		site.reset();
		site.network = 'slow';
		// Asked for before the first is given up on, or after; answered after either way.
		for (const route of ['calendar?second', 'calendar?after']) {
			const first = page(route);
			await pause(50);
			const second = route.endsWith('second') && get('demo', route);
			first.controller.abort();
			await assert.rejects(first.asked);
			assert.equal((await (second || get('demo', route))).status, 200);
		}
		// Another address answered is not this one, nor is this one answered before.
		assert.equal((await get('demo', 'calendar?lost')).status, 200);
		const lost = page('calendar?lost');
		await pause(50);
		lost.controller.abort();
		await assert.rejects(lost.asked);
		assert.equal((await get('demo', 'calendar?other')).status, 200);
		await pause(2200);
		assert.deepEqual(untagged(site.errors), ['aborted request: demo GET /calendar?lost']);
		site.reset();
	});

	it('takes aborts a navigation causes for what they are, not for errors', async () => {
		site.reset();
		site.network = 'slow';
		const controller = new AbortController();
		const script = get('demo', '_app/immutable/entry/app.js?mid', {
			signal: controller.signal,
			headers: { 'sec-fetch-dest': 'script' }
		});
		await pause(100);
		// The browser goes to another page, on the other build: what the last one still loaded is cut.
		const document = get('prod', '__ci/blank', { headers: { 'sec-fetch-dest': 'document' } });
		await pause(50);
		controller.abort();
		await assert.rejects(script);
		await document;
		await pause(50);
		assert.deepEqual(site.errors, []);
		assert.ok(
			site.requests.some((r) =>
				/ demo aborted by navigation GET \/_app\/immutable\/entry\/app\.js\?mid$/.test(r)
			),
			site.requests.slice(-5).join('\n')
		);
		site.reset();
	});

	it('takes an abort for a navigation’s when the new document is asked for just after it', async () => {
		site.reset();
		site.network = 'slow';
		const controller = new AbortController();
		const script = get('demo', '_app/immutable/entry/app.js?first', {
			signal: controller.signal,
			headers: { 'sec-fetch-dest': 'script' }
		});
		await pause(100);
		controller.abort();
		await assert.rejects(script);
		const entry = (outcome: string) =>
			site.requests.some((r) => r.endsWith(` demo ${outcome} GET /_app/immutable/entry/app.js?first`));
		await pause(50);
		assert.ok(entry('aborted'), site.requests.slice(-5).join('\n'));
		await get('prod', '__ci/blank', { headers: { 'sec-fetch-dest': 'document' } });
		assert.ok(entry('aborted by navigation'), site.requests.slice(-5).join('\n'));
		assert.ok(!entry('aborted'));
		site.reset();
	});

	it('keeps what ends after reset out of the next scenario’s errors, marked late', async () => {
		site.reset();
		site.network = 'slow';
		const asked = get('demo', 'missing.js');
		await pause(50);
		site.reset();
		assert.equal((await asked).status, 404);
		await pause(20);
		assert.deepEqual(site.errors, []);
		assert.ok(site.requests.some((r) => /^#\d+ late demo 404 GET \/missing\.js$/.test(r)));
	});

	it('takes error reports from pages', async () => {
		site.reset();
		const report = (body: string, type = 'text/plain;charset=UTF-8') =>
			get('demo', '__ci/error', { method: 'POST', body, headers: { 'content-type': type } });
		const sent: ErrorReport = {
			kind: 'exception',
			page: '/a?b=1',
			message: 'x is not defined',
			stack: 'ReferenceError: x\n at a.js:1',
			at: 1234.4
		};
		assert.equal((await report(JSON.stringify(sent))).status, 204);
		const logged: ErrorReport = { kind: 'console', page: '/', message: 'm'.repeat(2500), at: 5 };
		assert.equal((await report(JSON.stringify(logged), 'application/json')).status, 204);
		assert.equal((await report('not json')).status, 400);
		assert.equal((await report(JSON.stringify({ ...sent, kind: 'other' }))).status, 400);
		assert.equal((await report(JSON.stringify({ ...sent, at: undefined }))).status, 400);
		assert.deepEqual(untagged(site.errors), [
			'exception: x is not defined (/a?b=1, 1234 ms)\nReferenceError: x\n at a.js:1',
			`console: ${'m'.repeat(2000)}… (/, 5 ms)`
		]);
		assert.ok(!site.requests.some((r) => r.includes(ERROR_PATH)));
		site.reset();
		assert.deepEqual(site.errors, []);
	});

	it('keeps apart, with their time, the exceptions whose script the browser does not name', async () => {
		site.reset();
		const report = (body: Partial<ErrorReport>) =>
			get('demo', '__ci/error', { method: 'POST', body: JSON.stringify({ kind: 'exception', page: '/', message: 'Script error.', stack: NO_SOURCE, at: 9, ...body }) });
		const before = Date.now();
		await report({});
		await report({ stack: 'http://127.0.0.1:1/app.js:1:1' });
		await report({ message: 'x is not defined' });
		await report({ kind: 'console' });
		// Told by the page: its report can come long after, on a slow machine.
		await report({ at: 10, thrown: before - 4000 });
		assert.equal(site.errors.length, 5);
		assert.deepEqual(site.sourceless.map((e) => e.entry), [site.errors[0], site.errors[4]]);
		assert.ok(site.sourceless[0].at >= before && site.sourceless[0].at <= Date.now());
		assert.equal(site.sourceless[1].at, before - 4000);
		site.reset();
		assert.deepEqual(site.sourceless, []);
	});

	it('keeps apart what Firefox brought about as it left a page, and takes it for no error', async () => {
		site.reset();
		await get('demo', '__ci/error', { method: 'POST', body: JSON.stringify({ kind: 'left', page: '/elearning', message: 'Error: cut', stack: 'at a.js:1', at: 772 }) });
		assert.deepEqual(site.errors, []);
		assert.deepEqual(untagged(site.left), ['Error: cut (/elearning, 772 ms)']);
		site.reset();
		assert.deepEqual(site.left, []);
	});

	it('drops reports from a document of an earlier scenario', async () => {
		site.reset();
		const { generation } = await setup('demo');
		const report = (generation: number) =>
			get('demo', '__ci/error', {
				method: 'POST',
				body: JSON.stringify({ kind: 'rejection', page: '/', message: 'm', at: 1, generation })
			});
		assert.equal((await report(generation - 1)).status, 204);
		assert.equal((await report(generation)).status, 204);
		assert.deepEqual(site.errors, [`#${generation} rejection: m (/, 1 ms)`]);
		site.reset();
	});

	it('takes error reports while offline', async () => {
		site.reset();
		site.network = 'offline';
		const body: ErrorReport = { kind: 'rejection', page: '/', message: 'gone', at: 1 };
		const answer = await get('demo', '__ci/error', { method: 'POST', body: JSON.stringify(body) });
		assert.equal(answer.status, 204);
		assert.deepEqual(untagged(site.errors), ['rejection: gone (/, 1 ms)']);
		site.reset();
	});

	it('keeps what the service worker says, counting repeats, the newest 200', async () => {
		const worker = await text('demo', 'service-worker.js');
		assert.ok(worker.body.includes("fetch('/__ci/sw?' + what)"), 'notes before the worker');
		assert.ok(worker.body.indexOf('ExtendableEvent') < worker.body.indexOf('const version'));
		assert.ok(worker.body.includes(`postMessage(${JSON.stringify(VERSION)})`), 'its version, for a page that asks');
		assert.equal(worker.headers.get('cache-control'), 'no-store');
		assert.equal((await get('demo', '__ci/sw?install-failed-TypeError%3A%20x')).status, 204);
		assert.match(site.worker.at(-1) ?? '', /^#\d+ \d+ s demo install-failed-TypeError: x$/);
		const length = site.worker.length;
		for (let i = 0; i < 3; i++) await get('demo', '__ci/sw?alive');
		assert.equal(site.worker.length, length + 1);
		assert.match(site.worker.at(-1) ?? '', / demo alive ×3 \(last at \d+ s\)$/);
		for (let i = 0; i < 210; i++) await get('demo', `__ci/sw?note-${i}`);
		assert.equal(site.worker.length, 200);
		assert.match(site.worker.at(-1) ?? '', / demo note-209$/);
	});

	it('hears what the service worker says from now on, however much it said before', async () => {
		site.reset();
		for (let i = 0; i < 230; i++) await get('demo', `__ci/sw?before-${i}`);
		await get('demo', '__ci/sw?install-settled');
		const full = site.worker.length;
		assert.equal(full, 200);
		const since = site.listenToWorker();
		assert.deepEqual(since(), []);
		// The same words as the last note before, and still a note of its own.
		await get('demo', '__ci/sw?install-settled');
		assert.deepEqual(site.worker.slice(full), [], 'the full list has no place past its length');
		assert.equal(since().length, 1);
		assert.match(since()[0], / demo install-settled$/);
		for (let i = 0; i < 3; i++) await get('demo', '__ci/sw?alive');
		assert.match(since().at(-1) ?? '', / demo alive ×3 \(last at \d+ s\)$/);
		assert.equal(since().length, 2);
		// What is said in the next scenario is not this one's.
		site.reset();
		await get('demo', '__ci/sw?activate-settled');
		assert.equal(since().length, 2);
	});

	it('holds the answers asked for until they are let go, the browser gives up, or the next scenario', async () => {
		site.reset();
		site.hold = /version\.json$/;
		assert.equal((await get('demo', '')).status, 200, 'others are answered');
		const waits = async (count: number) => {
			for (let i = 0; i < 100 && site.holding !== count; i++) await delay(20);
			assert.equal(site.holding, count);
		};
		const answer = get('demo', '_app/version.json');
		await waits(1);
		const given = new AbortController();
		const left = fetch(site.url('demo', '_app/version.json'), { signal: given.signal }).catch(() => 'gave up');
		await waits(2);
		given.abort();
		assert.equal(await left, 'gave up');
		await waits(1);
		site.reset();
		assert.equal((await answer).status, 200);
		await waits(0);
	});

	it('keeps the newest 2,000 requests', async () => {
		for (let batch = 0; batch < 41; batch++)
			await Promise.all(
				Array.from({ length: 50 }, (_, i) =>
					get('prod', `assets/style.css?n=${batch * 50 + i}`, { method: 'HEAD' })
				)
			);
		assert.equal(site.requests.length, 2000);
		assert.ok(site.requests.some((r) => r.endsWith('?n=2049')));
		assert.ok(!site.requests.some((r) => r.endsWith('?n=0')));
	});

	it('keeps the newest 1,000 errors, and says how many it dropped', async () => {
		site.reset();
		for (let batch = 0; batch < 21; batch++)
			await Promise.all(
				Array.from({ length: 50 }, (_, i) =>
					get('demo', '__ci/error', {
						method: 'POST',
						body: JSON.stringify({
							kind: 'console',
							page: '/',
							message: `n${batch * 50 + i}`,
							at: 1
						})
					})
				)
			);
		assert.equal(site.errors.length, 1000);
		assert.equal(site.errors[0], '51 earlier errors dropped');
		assert.equal(site.errors.filter((e) => e.includes('console: n')).length, 999);
		assert.ok(!site.errors.some((e) => e.includes('console: n0 ')));
		site.reset();
		assert.deepEqual(site.errors, []);
	});

	it('counts the university’s answers', async () => {
		site.reset();
		const before = site.answers;
		const authorization = 'Basic ' + Buffer.from(`${USERNAME}:${PASSWORD}`).toString('base64');
		const login = await get('prod', 'relay/s3w.si.unimib.it/e3rest/api/login', {
			headers: { authorization }
		});
		assert.equal(login.status, 200);
		// The empty account's lists answer as Esse3 answers an empty one (its careers do not: it has one).
		site.fixture = 'empty';
		const rows = await get(
			'prod',
			'relay/s3w.si.unimib.it/e3rest/api/libretto-service-v2/libretti/710001/righe/',
			{ headers: { authorization } }
		);
		assert.equal(rows.status, 404);
		assert.equal(site.answers, before + 2);
		assert.deepEqual(site.errors, []);
		site.reset();
	});
});

describe("Moodle's sign-in socket", () => {
	/** How the socket at `ticket` answers the upgrade: its HTTP status, or `open`. */
	const connect = (query: string) =>
		new Promise<number | 'open'>((done, fail) => {
			const address = site.url('prod', 'relay/x/moodle-browser/ws' + query).replace(/^http/, 'ws');
			const socket = new WebSocket(address);
			socket.on('open', () => {
				socket.close();
				done('open');
			});
			socket.on('unexpected-response', (_request, response) => done(response.statusCode ?? 0));
			socket.on('error', fail);
		});

	it('refuses a socket without a ticket, or with one it never issued, as the relay does', async () => {
		assert.equal(await connect(''), 400);
		assert.equal(await connect('?ticket='), 400);
		assert.equal(await connect('?ticket=00000000-0000-4000-8000-000000000000'), 404);
	});

	it('opens the socket at the address its session gives, until the scenario ends', async () => {
		const answer = await get('prod', 'relay/x/moodle-browser/session', { method: 'POST' });
		const { wsPath } = (await answer.json()) as { wsPath: string };
		const query = wsPath.slice(wsPath.indexOf('?'));
		assert.equal(await connect(query), 'open');
		site.reset();
		assert.equal(await connect(query), 404, 'a ticket of an earlier scenario');
	});

	it('tells among the requests how each socket began, and with which code, reason or error it ended', async () => {
		site.reset();
		const { wsPath } = (await (await get('prod', 'relay/x/moodle-browser/session', { method: 'POST' })).json()) as { wsPath: string };
		const own = `#${(await setup('prod')).generation} `;
		const sockets = () => untagged(site.requests.filter((request) => request.startsWith(own))).filter((request) => request.endsWith('(a socket)')).map((request) => request.replace(/after \d+ ms/, 'after … ms'));
		const ends = async (how: (socket: WebSocket) => void, lines = 2) => {
			const before = sockets().length;
			const socket = new WebSocket(site.url('prod', wsPath.slice(1)).replace('http', 'ws'));
			socket.once('message', () => how(socket));
			socket.on('error', () => {});
			await once(socket, 'close');
			for (const end = Date.now() + 5000; sockets().length < before + lines && Date.now() < end; ) await delay(10);
		};
		await connect('?ticket=00000000-0000-4000-8000-000000000000');
		await ends((socket) => socket.close(1000, 'client_closed'));
		await ends((socket) => socket.terminate());
		// A frame with bits no extension asked for.
		await ends((socket) => void (socket as unknown as { _socket: { write(data: Buffer): void } })._socket.write(Buffer.from([0xf1, 0x80, 0, 0, 0, 0])), 3);
		const path = 'GET /relay/x/moodle-browser/ws (a socket)';
		assert.deepEqual(sockets(), [
			`prod 404 ${path}`,
			`prod 101 ${path}`,
			`prod closed with 1000 "client_closed" after … ms ${path}`,
			`prod 101 ${path}`,
			`prod closed with 1006 after … ms ${path}`,
			`prod 101 ${path}`,
			`prod failed (Invalid WebSocket frame: RSV2 and RSV3 must be clear) ${path}`,
			`prod closed with 1006 after … ms ${path}`
		]);
	});
});

describe('redeploy', () => {
	it('serves a newer demo build: a new build id in its unhashed files only', async () => {
		const version = async (build: 'prod' | 'demo') =>
			(await (await get(build, '_app/version.json')).json()).version;
		assert.equal(await version('demo'), VERSION);
		const app = (await text('demo', '_app/immutable/entry/app.js')).body;
		await site.redeploy();
		assert.equal(await version('demo'), `${VERSION}-ci1`);
		assert.ok(
			(await text('demo', 'service-worker.js')).body.includes(`const version = "${VERSION}-ci1"`)
		);
		assert.ok(
			(await text('demo', 'service-worker.js')).body.includes(`postMessage("${VERSION}-ci1")`),
			'the new worker says the new version'
		);
		assert.ok((await text('demo', '')).body.includes(`version: "${VERSION}-ci1"`));
		assert.equal((await text('demo', '_app/immutable/entry/app.js')).body, app);
		assert.equal(await version('prod'), VERSION, 'production stays');
		await site.redeploy();
		assert.equal(await version('demo'), `${VERSION}-ci2`);
		assert.deepEqual(site.versions, { prod: VERSION, demo: VERSION }, 'as built, for the report');
	});
});

describe('serve', () => {
	it('fails at once without a build', async () => {
		await assert.rejects(
			serveWith({}, { builds: { prod: builds.prod, demo: builds.prod + '-none' }, bundle }),
			/No demo build/
		);
	});

	it('takes its build folders from the environment, else the web app’s', () => {
		const given = {
			prod: process.env.MYBICOCCA_PROD_BUILD,
			demo: process.env.MYBICOCCA_DEMO_BUILD
		};
		try {
			delete process.env.MYBICOCCA_PROD_BUILD;
			delete process.env.MYBICOCCA_DEMO_BUILD;
			const usual = defaultBuilds();
			assert.match(usual.prod, /consumer[\\/]build$/);
			assert.match(usual.demo, /consumer[\\/]build-demo$/);
			process.env.MYBICOCCA_DEMO_BUILD = 'elsewhere/build-demo-ci';
			assert.equal(defaultBuilds().demo, join(process.cwd(), 'elsewhere', 'build-demo-ci'));
			assert.equal(defaultBuilds().prod, usual.prod);
		} finally {
			for (const [key, value] of Object.entries({
				MYBICOCCA_PROD_BUILD: given.prod,
				MYBICOCCA_DEMO_BUILD: given.demo
			}))
				if (value === undefined) delete process.env[key];
				else process.env[key] = value;
		}
	});

	it('gives addresses on loopback', () => {
		assert.equal(site.url('prod', '/a/b'), `http://127.0.0.1:${site.prod}/a/b`);
		assert.equal(site.url('demo', 'c'), `http://127.0.0.1:${site.demo}/c`);
		assert.notEqual(site.prod, site.demo);
	});

	it('moves a build to another port, its addresses with it, and leaves the other', async () => {
		const other = await serveWith({}, { builds, bundle });
		try {
			const { prod, demo } = other;
			await other.move('demo');
			assert.notEqual(other.demo, demo);
			assert.equal(other.prod, prod);
			assert.equal(other.url('demo', 'c'), `http://127.0.0.1:${other.demo}/c`);
			assert.equal((await fetch(other.url('demo', ''))).status, 200);
		} finally {
			await other.close();
		}
	});

	it('closes at once with a page connected and requests waiting', async () => {
		const other = await serveWith({ probe: true }, { builds, bundle });
		const port = other.demo;
		const socket = new WebSocket(`ws://127.0.0.1:${port}${PROBE_PATH}`, {
			origin: `http://127.0.0.1:${port}`
		});
		socket.on('error', () => {});
		await once(socket, 'open');
		other.network = 'slow';
		const waiting = fetch(other.url('demo', 'assets/style.css')).then(
			() => 'answered',
			() => 'cut'
		);
		const closed = once(socket, 'close');
		await pause(50);
		await other.close();
		// Cut, not answered: close did not wait out the slow network's 400 ms.
		assert.equal(await waiting, 'cut');
		await closed;
	});
});
