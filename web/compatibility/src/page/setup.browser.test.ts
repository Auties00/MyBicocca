// What a document starts with: the setup (setup.ts) and the probe (probe.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createBirpc } from 'birpc';
import type { PageApi } from './index.ts';
import { browser, call, inBrowsers, open, site } from './fixtures/inBrowsers.ts';

/** Tuesday, 27 October 2026 at 10:15 in Rome. */
const FIXED = Date.parse('2026-10-27T10:15:00+01:00');

/** What a fixture wrote into its `#out` once it was done. */
async function out(): Promise<Record<string, unknown>> {
	const element = browser.$('#out');
	await browser.waitUntil(async () => (await element.getText()) !== '', { timeout: 15000 });
	return JSON.parse(await element.getText()) as Record<string, unknown>;
}

inBrowsers(() => {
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

	test('setup fixes the clock and the language, and takes WebGL away', async () => {
		await open('setup', { now: FIXED, language: 'en-GB', noWebGL: true });
		const seen = await out();
		assert.match(String(seen.dateSource), /^function Date\(\) \{\s*\[native code\]\s*\}$/);
		assert.equal(seen.formatStable, true, 'format is the same function each time it is read');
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

	test('the page\u2019s log tells the app\u2019s own field, focused to raise a keyboard, from the page\u2019s fields', async () => {
		await open('controls');
		const focus = (html: string) =>
			browser.execute((html: string) => {
				const box = document.createElement('div');
				box.innerHTML = html;
				document.body.append(box);
				box.querySelector('input')!.focus();
				box.remove();
			}, html);
		// With words, with a name, or in a label: the page's own.
		for (const own of ['<input aria-label="Cerca">', '<input name="q">', '<label>Cerca <input></label>']) {
			await focus(own);
			assert.match((await call('trace')).inputs.join(), /\d+ focusin INPUT/, own);
			assert.equal(await call('keyboardRaised'), false, own);
		}
		await focus('<input aria-hidden="true">');
		assert.equal(await call('keyboardRaised'), true);
		assert.match((await call('trace')).inputs.join('\n'), /^\d+ focusin INPUT +\(\d+ high, scrolled \d+\)$/m, 'as the report shows it');
	});

	test('setup changes nothing in a document the server gave no options', async () => {
		await open('errors', {}, '?nosetup');
		await delay(1500);
		assert.deepEqual(site.errors, [], 'nothing reported');
		assert.deepEqual(await call('trace'), { trace: [], inputs: [] }, 'no trace or input log');
		assert.equal(await call('keyboardRaised'), null, 'nothing to tell it by');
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

	test('the translation stand-in rewrites the text and what comes later', async () => {
		await open('clean');
		const count = await call('translate', {});
		assert.ok(count > 3);
		assert.ok((await browser.$('h1').getText()).length > 'A page with nothing wrong'.length * 1.3);
		assert.equal(await call('exists', 'html.translated-ltr h1 font font'), true);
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
});
