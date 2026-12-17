import { chromium, firefox, webkit } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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
	page = await context.newPage();
	page.on('pageerror', (e) => errors.push(page.url() + ' ' + e.message));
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
	await page.goto(url(site.demo, route), { waitUntil: 'domcontentloaded' });
	await page.locator('main h1').first().waitFor();
	await page.waitForFunction(() => !document.querySelector('.sk'));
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
	await page.locator(submit).click();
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
async function sweep() {
	const sizes = widths(Number(shard), Number(count));
	console.log('Widths', sizes[0], sizes.at(-1));
	// Exercise each width with the dialog already open, including breakpoint transitions.
	await visit('settings/security');
	await modal();
	for (const width of sizes) {
		await page.setViewportSize({ width, height: 900 });
		await settle();
		await inspect(submit);
		await inspect(cancel);
	}
	await verifyActions();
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
	for (const setup of catalog.setup) {
		await visit(setup.route);
		for (const step of setup.steps) await page.locator(step.click).first().click();
	}
	for (const route of routes) await visit(route);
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
