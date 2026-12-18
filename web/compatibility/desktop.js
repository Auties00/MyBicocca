import { markTarget, restored } from './device.js';
import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { serve, url, routes, catalog } from './server.js';
import {
	inspectPage,
	check,
	widths,
	openPin,
	pin,
	submit,
	invalid,
	cancel,
	dialog
} from './checks.js';
const [name = 'chrome', shard, count] = process.argv.slice(2);
const engine = { chrome: chromium, msedge: chromium, chromium, firefox, webkit }[name];
const channel = ['chrome', 'msedge'].includes(name) ? name : undefined;
const browser = await engine.launch({ channel });
console.log(name, browser.version());
const site = await serve();
mkdirSync('results', { recursive: true });
const errors = [];
let page;
async function start(language = 'it', mode = 'light', dpr = 1) {
	if (page) await page.context().close();
	const context = await browser.newContext({
		locale: language,
		timezoneId: 'Europe/Rome',
		colorScheme: mode,
		reducedMotion: mode === 'dark' ? 'reduce' : 'no-preference',
		deviceScaleFactor: dpr,
		viewport: { width: 1280, height: 800 }
	});
	await context.addInitScript(
		({ language, demo }) => {
			if (location.port !== String(demo)) return;
			localStorage.setItem('mybicocca:language', language);
			localStorage.setItem('PARAGLIDE_LOCALE', language);
			const RealDate = Date,
				offset = Date.parse('2026-10-27T10:15:00+01:00') - Date.now();
			window.Date = class extends RealDate {
				constructor(...args) {
					super(...(args.length ? args : [RealDate.now() + offset]));
				}
				static now() {
					return RealDate.now() + offset;
				}
			};
		},
		{ language, demo: site.demo }
	);
	if (!shard) await context.tracing.start({ screenshots: true, snapshots: true });
	await newPage(context);
}
async function newPage(context) {
	page = await context.newPage();
	const current = page;
	// WebKit reports a deferred ResizeObserver delivery during a resize as
	// an ErrorEvent. A repeating loop or any other exception must still fail.
	let lastDeferred = -Infinity;
	page.on('pageerror', (e) => {
		if (e.message === 'ResizeObserver loop completed with undelivered notifications.') {
			const now = performance.now();
			const repeated = now - lastDeferred < 100;
			lastDeferred = now;
			if (!repeated) {
				console.warn(current.url(), e.message);
				return;
			}
		}
		errors.push(current.url() + ' ' + e.message);
	});
	page.on('console', (m) => {
		if (m.type() === 'error') console.error(m.text().slice(0, 350));
	});
	page.setDefaultTimeout(20000);
}
async function inspect(selector) {
	check(await page.evaluate(inspectPage, selector));
	if (errors.length) throw Error(errors.join('\n'));
}
async function visit(route) {
	console.log(route);
	// Keep the profile, but isolate each route's pending client-side navigation.
	const previous = page;
	await newPage(previous.context());
	await page.setViewportSize(previous.viewportSize());
	await previous.close();
	await page.goto(url(site.demo, route), { waitUntil: 'load' });
	await page.locator('main h1').first().waitFor();
	await page.waitForFunction(() => !document.querySelector('.sk, .maplibregl-map:not(.ready)'));
	if (
		!(route === 'settings' && new URL(page.url()).pathname === '/settings/appearance') &&
		new URL(page.url()).pathname !== new URL(url(site.demo, route)).pathname
	)
		throw Error('Redirect to ' + page.url());
	await inspect();
}
async function settle() {
	await page.evaluate(
		() =>
			new Promise((resolve) =>
				requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))
			)
	);
}
async function modal() {
	await page.locator(openPin).click();
	await page.locator(pin).first().waitFor();
	await page.waitForTimeout(350);
	await inspect(submit);
	await inspect(cancel);
}
async function verifyActions() {
	// Validate the full-screen marker detector against real rendered buttons on each engine.
	const hit = await markTarget(
		(fn, arg) => page.evaluate(fn, arg),
		submit,
		() => page.screenshot({ scale: 'css' })
	);
	await page.mouse.click(hit.x, hit.y);
	await page.locator(invalid).first().waitFor();
	await inspect(cancel);
	await page.locator(cancel).click();
	await page.locator(dialog).waitFor({ state: 'hidden' });
}
async function axe(label) {
	await page.addScriptTag({ path: createRequire(import.meta.url).resolve('axe-core/axe.min.js') });
	const issues = await page.evaluate(async () =>
		(
			await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag21a'] } })
		).violations.map((v) => ({ rule: v.id, impact: v.impact, nodes: v.nodes.map((n) => n.target) }))
	);
	writeFileSync('results/' + label + '.json', JSON.stringify(issues, null, 2));
	if (issues.some((i) => i.impact === 'critical')) throw Error(JSON.stringify(issues));
}
// Reproduce a keyboard shrinking and panning only the visual viewport.
// Mobile jobs exercise the OS keyboard independently.
async function keyboardViewport() {
	await page.setViewportSize({ width: 360, height: 560 });
	await settle();
	try {
		for (const [height, top] of [
			[304, 0],
			[304, 72],
			[191, 0]
		]) {
			await page.evaluate(
				([height, offset]) => {
					Object.defineProperties(visualViewport, {
						height: { configurable: true, value: height },
						offsetTop: { configurable: true, value: offset }
					});
					visualViewport.dispatchEvent(new Event(offset ? 'scroll' : 'resize'));
				},
				[height, top]
			);
			await settle();
			for (const target of [pin, cancel, submit]) await inspect(target);
		}
	} finally {
		await page.evaluate(() => {
			delete visualViewport.height;
			delete visualViewport.offsetTop;
			visualViewport.dispatchEvent(new Event('resize'));
		});
	}
}
// The viewer shows its own message when pdf.js cannot run. Require a page drawn from the file.
async function pdf() {
	await visit(routes.find((route) => route.includes('/file?')));
	await page.waitForFunction(() => document.querySelector('.pages canvas')?.width > 0);
}
// Safari and Firefox fail the chunks still loading when their page is left. The app must not take
// that for a new deploy and reload, which would cancel the student's navigation.
async function leaving() {
	const context = await browser.newContext({ serviceWorkers: 'block' });
	try {
		const tab = await context.newPage();
		let stall = false;
		await tab.route('**/_app/immutable/**', async (route) => {
			if (stall) await delay(1500);
			await route.continue().catch(() => {});
		});
		await tab.goto(url(site.demo, 'services'));
		await tab.locator('main h1').first().waitFor();
		stall = true;
		await tab.locator('a[href*="/elearning"]').first().click();
		await delay(200);
		const target = url(site.prod, 'login');
		await tab.evaluate((href) => {
			setTimeout(() => location.assign(href), 0);
		}, target);
		// Long enough for the stalled chunks to fail and for a reload to show.
		await delay(5000);
		if (tab.url() !== target) throw Error('Leaving the page was undone: ' + tab.url());
	} finally {
		await context.close();
	}
}
async function sweep() {
	const sizes = widths(Number(shard), Number(count));
	console.log('Widths', sizes[0], sizes.at(-1));
	// Exercise each width with the dialog already open, including breakpoint transitions.
	await visit('settings/security');
	await modal();
	if (Number(shard) === 0) await keyboardViewport();
	for (const width of sizes) {
		await page.setViewportSize({ width, height: 900 });
		await settle();
		await inspect(submit);
		await inspect(cancel);
	}
	await verifyActions();
	if (Number(shard) === 0) {
		await leaving();
		await pdf();
	}
	if (Number(shard) === 0 && name === 'chromium') {
		// Isolate the APIs that prevented older mobile browsers from loading the demo.
		await start();
		await page.context().addInitScript(() => {
			delete Array.prototype.toSorted;
			delete Array.prototype.toReversed;
			delete Array.prototype.at;
			delete Map.groupBy;
			delete Array.prototype.findLast;
			delete Array.prototype.findLastIndex;
			delete Intl.DurationFormat;
			delete AbortSignal.any;
			delete AbortSignal.timeout;
			delete Crypto.prototype.randomUUID;
			delete Response.json;
			delete Promise.withResolvers;
			delete Promise.try;
			delete URL.parse;
		});
		await visit('settings/security');
		await visit('elearning');
		await visit('elearning/5101/content');
		await pdf();
	}
}
async function navigation() {
	await page.setViewportSize({ width: 390, height: 844 });
	await visit('services');
	const tabs = '[data-shell-tabbar] a';
	await page.locator(tabs).first().waitFor();
	await page.mouse.move(160, 450);
	for (const distance of [1200, -1200]) {
		await page.mouse.wheel(0, distance);
		await page.waitForTimeout(500);
		await inspect(tabs);
	}
	await page.locator('.trail > button').first().click();
	const field = 'dialog[open] [role=combobox]';
	await page.locator(field).fill('Basi di Dati');
	await page.waitForTimeout(450);
	await inspect(field);
	await page.keyboard.press('Escape');
	if (await page.locator(field).isVisible()) await page.keyboard.press('Escape');
	await page.locator(field).waitFor({ state: 'hidden' });
	await inspect(tabs);
	await page.setViewportSize({ width: 1280, height: 800 });
}
async function offline() {
	// A cold offline reload should work after the production worker has taken control.
	await page.waitForFunction(() => !!navigator.serviceWorker.controller, undefined, {
		timeout: 45000
	});
	await page.context().setOffline(true);
	try {
		await page.reload({ waitUntil: 'domcontentloaded' });
		await page.locator('input[name=username]').waitFor();
		await page.locator('button[type=submit]:disabled').waitFor();
		await inspect();
	} finally {
		await page.context().setOffline(false);
	}
	await page.waitForFunction(() => navigator.onLine);
}
// An isolated app window exercises Chromium's actual standalone display mode
// without installing a persistent shortcut or changing the user's browser profile.
async function standalone() {
	const context = await chromium.launchPersistentContext('', {
		channel,
		args: ['--app=' + url(site.demo, 'settings/security')],
		viewport: { width: 390, height: 844 }
	});
	try {
		const app =
			context.pages().find((tab) => tab.url().startsWith(url(site.demo, ''))) ?? context.pages()[0];
		await app.waitForURL(url(site.demo, 'settings/security'));
		if (!(await app.evaluate(() => matchMedia('(display-mode: standalone)').matches)))
			throw Error('App window did not enter standalone mode');
		await app.locator(openPin).click();
		await app.locator(submit).waitFor();
		await app.evaluate(() => document.fonts.ready.then(() => true));
		const options = { animations: 'disabled', caret: 'hide', scale: 'css' };
		await app.waitForTimeout(350);
		const before = await app.locator(dialog).screenshot(options);
		await app.setViewportSize({ width: 844, height: 390 });
		await app.waitForTimeout(350);
		check(await app.evaluate(inspectPage, submit));
		await app.setViewportSize({ width: 390, height: 844 });
		await app.waitForTimeout(350);
		check(await app.evaluate(inspectPage, cancel));
		const after = await app.locator(dialog).screenshot(options);
		if (!restored(before, after)) {
			writeFileSync('results/before.png', before);
			writeFileSync('results/after.png', after);
			throw Error('Dialog did not return to its portrait appearance');
		}
		await app.locator(cancel).click();
		await app.locator(dialog).waitFor({ state: 'hidden' });
	} finally {
		await context.close();
	}
}
async function run() {
	await start();
	if (shard !== undefined) return sweep();
	await page.goto(url(site.prod, 'login'));
	await page.locator('input[name=username]').fill('demo');
	await page.keyboard.press('Enter');
	await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'password');
	await inspect('input[name=password]');
	await axe('login');
	if (name === 'chrome' || name === 'msedge') {
		await offline();
		await standalone();
	}
	for (const setup of catalog.setup) {
		await visit(setup.route);
		for (const step of setup.steps) await page.locator(step.click).first().click();
	}
	for (const route of routes) {
		await visit(route);
		for (const [width, height] of [
			[390, 844],
			[820, 1180],
			[1280, 800]
		]) {
			await page.setViewportSize({ width, height });
			await settle();
			await inspect();
		}
	}
	await navigation();
	for (const [language, mode, dpr] of [
		['it', 'light', 1],
		['en', 'dark', 2]
	]) {
		await start(language, mode, dpr);
		await visit('settings/security');
		await modal();
		await axe('dialog-' + language);
		for (const [width, height] of [
			[320, 568],
			[360, 640],
			[390, 844],
			[430, 932],
			[344, 882],
			[768, 912],
			[820, 1180],
			[1024, 1366],
			[1366, 768],
			[1920, 1080],
			[3440, 1440],
			[3840, 2160]
		]) {
			for (const [w, h] of width < 1200
				? [
						[width, height],
						[height, width]
					]
				: [[width, height]]) {
				await page.setViewportSize({ width: w, height: h });
				await settle();
				await inspect(submit);
				await inspect(cancel);
			}
		}
		await page.setViewportSize({ width: 390, height: 844 });
		for (const percent of [80, 100, 125, 150, 200, 100]) {
			// Desktop zoom changes the effective CSS viewport. CSS zoom distorts fixed dialogs instead.
			await page.setViewportSize({
				width: Math.floor(128000 / percent),
				height: Math.floor(80000 / percent)
			});
			await settle();
			await inspect(submit);
		}
		await verifyActions();
	}
}
try {
	await run();
} catch (error) {
	await page?.screenshot({ path: 'results/failure.png', timeout: 5000 }).catch(() => {});
	if (page && !shard)
		await page
			.context()
			.tracing.stop({ path: 'results/trace.zip' })
			.catch(() => {});
	throw error;
} finally {
	site.close();
	await browser.close();
}
