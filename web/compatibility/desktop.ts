import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { open } from './browser.ts';
import { cancel, check, inspectPage, invalid, openPin, pin, submit } from './checks.ts';
import { markTarget, restored } from './device.ts';
import {
	closeSheet,
	depth,
	forget,
	hasCamera,
	layer,
	openSheet,
	pending,
	playsVideo
} from './page.ts';
import { pages } from './pages.ts';
import { record } from './record.ts';
import { Report, RESULTS } from './report.ts';
import { DIALOG, flows, layers } from './scenarios.ts';
import { serve, url } from './server.ts';
import { pictureName } from './visual.ts';
import type { AxeResults } from 'axe-core';
import { audit, runSteps, until } from './steps.ts';

type Browser = Awaited<ReturnType<typeof open>>;
/** What the page keeps for the scenarios: set up by the server's script, and by axe once added. */
type CiWindow = Window & {
	__ciTrace?: string[];
	__ciInputs?: unknown[];
	axe?: { run(context: Document, options: object): Promise<AxeResults> };
};
/** Where `inspectPage` found a control, and what it saw wrong there if anything. */
type Control = Extract<ReturnType<typeof inspectPage>, { x: number }> & { violation?: string };
/** A problem axe found, as kept in the results. */
type Issue = { rule: string; impact?: string | null; nodes: string[] };

// Every page, layer and flow in one desktop browser. Usage: node desktop.ts <browser>
const [name = 'chrome'] = process.argv.slice(2);
const only = process.env.ONLY && new RegExp(process.env.ONLY);
const site = await serve();
// A protocol error with nobody waiting for it belongs to the scenario at hand, not to the process.
process.on('unhandledRejection', (error) =>
	site.errors.push('Driver: ' + (error as Error).message)
);
// An older release, unpacked by run.sh with the driver of its time.
const old = process.env.OLD_BROWSER && {
	browser: process.env.OLD_BROWSER,
	driver: process.env.OLD_DRIVER!
};
const stopRecording = process.env.RECORD ? record('desktop') : undefined;
// Before the browser, which may not start: the report then says so.
// Brave, Vivaldi and Opera are driven as the Chrome they are built on, under their own names.
const report = new Report(process.env.TARGET ?? name, { browser: process.env.LABEL ?? name });
if (process.env.PICTURES) mkdirSync(RESULTS + '/pages', { recursive: true });
/** A browser that does not start is a failure to list like any other, not the end of the report. */
async function start(
	what: string,
	options?: Parameters<typeof open>[1]
): Promise<Browser | undefined> {
	let started: Browser | undefined;
	await report.scenario('start ' + what, async () => {
		started = await open(name, { old, ...options });
	});
	return started;
}
async function finish() {
	await stopRecording?.();
	report.finish();
	site.close();
	// A driver left over from a failed start would keep this process, and its job, for hours.
	process.exit();
}
let browser = await start('the browser');
if (!browser) await finish();
report.data.version = process.env.LABEL_VERSION ?? browser!.version;
const chromium = name === 'chrome' || name === 'msedge';
const safari = name === 'safari';
const PHONE = [390, 844],
	LANDSCAPE = [844, 390],
	TABLET = [820, safari ? 900 : 1180],
	DESKTOP = [1280, 800];
// Safari has only windows, no narrower than a tablet: the width sweep and the iPhones cover the rest.
const boxes = safari ? [TABLET, DESKTOP] : [PHONE, LANDSCAPE, TABLET, DESKTOP];
const NARROW = 'Safari cannot make a window this narrow';

async function evidence(label: string) {
	const file = RESULTS + '/' + label.replace(/[^\w.-]+/g, '_');
	const state = await browser!
		.evaluate(inspectPage)
		.catch((error: Error) => ({ error: 'No page: ' + error.message }));
	const { trace, inputs } = await browser!
		.evaluate(() => ({
			trace: (window as CiWindow).__ciTrace,
			inputs: (window as CiWindow).__ciInputs
		}))
		.catch((): { trace?: string[]; inputs?: unknown[] } => ({}));
	writeFileSync(
		file + '.json',
		JSON.stringify(
			{ ...state, trace, inputs, errors: site.errors, requests: site.requests.slice(-60) },
			null,
			'\t'
		)
	);
	await browser!.screenshot(file + '.png');
}
async function scenario(label: string, run: () => Promise<string | void>) {
	if (only && !only.test(label)) return;
	site.errors.length = 0;
	site.network = 'ok';
	await report.scenario(
		label,
		async () => {
			const skipped = await run();
			if (site.errors.length) throw Error('Exceptions: ' + site.errors.join(' | '));
			return skipped;
		},
		evidence
	);
}
async function size([width, height]: number[], scale?: number) {
	await browser!.size(width, height, scale);
	if (safari) return;
	await until(async () => (await browser!.evaluate(() => innerWidth)) === width, 'width ' + width);
}
async function visit(route: string, port = site.demo) {
	await browser!.goto(url(port, '__ci/blank'));
	await browser!.evaluate(forget);
	await browser!.goto(url(port, route));
	await until(() => browser!.evaluate(pending), route, 30000);
	const wanted = new URL(url(port, route)).pathname;
	const path = await browser!.path();
	if (path !== wanted && !(route === 'settings' && path === '/settings/appearance'))
		throw Error('Redirect to ' + path);
	await delay(200);
}
/** A layout answers a resize over a few frames, more on a loaded machine: what stays wrong is wrong. */
async function inspect(selector: string) {
	let state;
	for (const end = Date.now() + 4000; Date.now() < end; await delay(80)) {
		state = (await browser!.evaluate(inspectPage, selector)) as Control;
		if (!state.violation) return state;
	}
	return check(state!);
}
const axeSource = readFileSync(
	createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
	'utf8'
);
/** Fails on what stops someone: critical and serious problems. The rest is kept in the results. */
async function axe(label: string) {
	await browser!.evaluate(
		(source: string) => void ((window as CiWindow).axe ?? (0, eval)(source)),
		axeSource
	);
	const issues: Issue[] = await browser!.evaluate(async () => {
		const { violations } = await (window as CiWindow).axe!.run(document, {
			runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] }
		});
		return violations.map((v) => ({
			rule: v.id,
			impact: v.impact,
			nodes: v.nodes.slice(0, 5).map((n) => n.target.join(' '))
		}));
	});
	writeFileSync(
		RESULTS + '/axe-' + label.replace(/[^\w.-]+/g, '_') + '.json',
		JSON.stringify(issues, null, '\t')
	);
	// Fainter ink for other months' days and dishes that cannot be ordered is a choice of the design:
	// contrast is listed in the report for a person to judge.
	// Before `inert` existed, what is hidden with it stays in the keyboard's way. Known, and minor.
	const inert = await browser!.evaluate(() => 'inert' in HTMLElement.prototype);
	const faint = issues.filter((i) => i.rule === 'color-contrast');
	if (faint.length) report.note(label + ': low contrast on ' + faint[0].nodes.join(', '));
	const bad = issues.filter(
		(i) =>
			['critical', 'serious'].includes(i.impact!) &&
			i.rule !== 'color-contrast' &&
			(inert || i.rule !== 'aria-hidden-focus')
	);
	if (bad.length)
		throw Error(
			'axe: ' + bad.map((i) => `${i.rule} (${i.impact}) ${i.nodes.join(', ')}`).join(' | ')
		);
}
async function openLayer(spec: (typeof layers)[number]) {
	await visit(spec.route);
	await runSteps(browser!, spec.open);
	await until(async () => !!(await browser!.evaluate(layer)), 'a layer');
	if (spec.fill) await runSteps(browser!, [spec.fill]);
	await delay(450);
}

await scenario('login', async () => {
	await size(DESKTOP);
	await browser!.goto(url(site.prod, 'login'));
	await until(() => browser!.evaluate(pending), 'the login');
	await browser!.type('input[name=username]', 'demo');
	await browser!.key('Enter');
	await until(
		() => browser!.evaluate(() => document.activeElement?.getAttribute('name') === 'password'),
		'the password to take the focus'
	);
	await axe('login');
	for (const box of boxes) {
		await size(box);
		await delay(150);
		await audit(browser!, box.join('x'));
	}
});
await scenario('login without a network', async () => {
	await browser!.goto(url(site.prod, 'login'));
	await until(
		() => browser!.evaluate(() => !!navigator.serviceWorker?.controller),
		'the service worker',
		45000
	);
	site.network = 'offline';
	await browser!.goto(url(site.prod, 'login'));
	await until(() => browser!.evaluate(pending), 'the login from the cache');
	await audit(browser!, 'offline');
});
for (const route of pages)
	await scenario('page ' + route, async () => {
		await size(boxes[0]);
		await visit(route);
		const problems: string[] = [];
		for (const box of boxes) {
			await size(box);
			await delay(200);
			if (process.env.PICTURES && (box === boxes[0] || box === DESKTOP))
				await browser!.screenshot(RESULTS + '/pages/' + pictureName(route, box));
			await audit(browser!, box.join('x')).catch((error) => problems.push(error.message));
			if (!(await browser!.evaluate(openSheet))) continue;
			await delay(700);
			await audit(browser!, box.join('x') + ' sheet').catch((e) => problems.push(e.message));
			await browser!.evaluate(closeSheet);
			await delay(400);
		}
		await axe(route).catch((error) => problems.push(error.message));
		if (problems.length) throw Error(problems.join(' || '));
	});
for (const spec of layers)
	for (const box of safari ? [TABLET, DESKTOP] : [PHONE, LANDSCAPE, DESKTOP]) {
		if ((spec.wide && box !== DESKTOP) || (spec.phone && box !== PHONE)) continue;
		await scenario('layer ' + spec.name + ' ' + box.join('x'), async () => {
			await size(box);
			// Opera for Linux ships without an H.264 decoder (its users add one by hand) and says it
			// plays it all the same: its lessons fail as they would for its users, which is Opera's.
			if (spec.needs === 'video' && process.env.LABEL === 'opera')
				return 'Opera for Linux has no H.264 decoder';
			if (spec.needs === 'video' && !(await browser!.evaluate(playsVideo)))
				return 'This browser cannot play the lessons';
			if (spec.needs === 'camera' && !(await browser!.evaluate(hasCamera))) return 'No camera here';
			await openLayer(spec);
			await audit(browser!, 'open');
			if (box !== LANDSCAPE) await axe('layer-' + spec.name + '-' + box[0]);
			const open = await browser!.evaluate(depth);
			await browser!.key('Escape');
			// The first one empties a search box.
			if (spec.fill) await browser!.key('Escape');
			await until(async () => (await browser!.evaluate(depth)) < open, 'Escape to close it', 4000);
		});
	}
for (const flow of flows)
	for (const box of safari ? [DESKTOP] : [PHONE, DESKTOP])
		await scenario('flow ' + flow.name + ' ' + box[0], async () => {
			await size(box);
			await visit(flow.route, flow.prod ? site.prod : site.demo);
			await runSteps(browser!, flow.steps);
		});
await scenario('dialog at every usual size and zoom', async () => {
	if (safari) return NARROW;
	await size(DESKTOP);
	await visit('settings/security');
	await runSteps(browser!, layers.find((l) => l.name === 'pin-create')!.open);
	await until(
		() => browser!.evaluate((s: string) => !!document.querySelector(s), pin),
		'the dialog'
	);
	await delay(400);
	const usual = [
		[320, 568],
		[360, 640],
		[375, 667],
		[375, 812],
		[390, 844],
		[393, 852],
		[412, 915],
		[430, 932],
		[344, 882],
		[768, 912],
		[600, 960],
		[744, 1133],
		[768, 1024],
		[820, 1180],
		[1024, 1366]
	].flatMap(([w, h]) => [
		[w, h],
		[h, w]
	]);
	usual.push(
		[1280, 720],
		[1366, 768],
		[1440, 900],
		[1920, 1080],
		[2560, 1440],
		[3440, 1440],
		[3840, 2160]
	);
	// The browser's zoom gives the page a smaller or larger window to lay out in.
	for (const zoom of [80, 100, 125, 150, 200])
		usual.push([128000 / zoom, 80000 / zoom].map(Math.floor));
	const problems: string[] = [];
	for (const box of usual) {
		await size(box);
		for (const target of [submit, cancel])
			await inspect(target).catch((e) => problems.push(box.join('x') + ' ' + e.message));
	}
	await size(PHONE);
	// The mark is looked for once, so not before the dialog has come to rest at this size.
	let place: string | undefined;
	await until(async () => {
		const { x, y } = await inspect(submit);
		const last = place;
		place = [x, y].map(Math.round).join();
		await delay(200);
		return place === last;
	}, 'the dialog to come to rest');
	const hit = await markTarget(browser!.evaluate, submit, () => browser!.screenshot());
	if (!hit) throw Error('The button was not drawn');
	await browser!.tap(submit);
	await until(
		() => browser!.evaluate((s: string) => !!document.querySelector(s), invalid),
		'validation'
	);
	if (problems.length) throw Error(problems.join(' | '));
});
await scenario('keyboard covering part of the page', async () => {
	if (safari) return NARROW;
	await size([360, 560]);
	await visit('settings/security');
	await runSteps(browser!, layers.find((l) => l.name === 'pin-create')!.open);
	await until(
		() => browser!.evaluate((s: string) => !!document.querySelector(s), pin),
		'the dialog'
	);
	// Page height, visible height and how far the visible part has moved, from real phones.
	for (const [page, height, top] of [
		[560, 304, 0],
		[560, 304, 72],
		[560, 191, 0],
		[241, 193, 0]
	]) {
		await size([360, page]);
		await browser!.evaluate(
			([height, offsetTop]: number[]) => {
				for (const [key, value] of Object.entries({ height, offsetTop }))
					Object.defineProperty(visualViewport, key, { configurable: true, value });
				visualViewport!.dispatchEvent(new Event('resize'));
			},
			[height, top]
		);
		await delay(250);
		for (const target of [pin, cancel, submit]) await inspect(target);
	}
	// A small phone on its side leaves this much. The field shows, the actions are a scroll away.
	await size([603, 83]);
	await browser!.evaluate(() => {
		delete (visualViewport as { height?: number }).height;
		delete (visualViewport as { offsetTop?: number }).offsetTop;
		visualViewport!.dispatchEvent(new Event('resize'));
	});
	await delay(250);
	await inspect(pin);
	for (const target of [cancel, submit]) {
		await browser!.evaluate(
			(s: string) => document.querySelector(s)!.scrollIntoView({ block: 'center' }),
			target
		);
		await inspect(target);
	}
});
await scenario('dialog after turning the screen twice', async () => {
	if (safari) return NARROW;
	await size(PHONE);
	await visit('settings/security');
	await runSteps(browser!, layers.find((l) => l.name === 'pin-create')!.open);
	await until(
		() => browser!.evaluate((s: string) => !!document.querySelector(s), pin),
		'the dialog'
	);
	await browser!.evaluate(() => (document.activeElement as HTMLElement).blur());
	await delay(500);
	// Pictures only of the size asked for: the window can lag behind what the page already knows.
	const density = await browser!.evaluate(() => devicePixelRatio);
	const picture = async () => {
		let image: Buffer | undefined;
		await until(async () => {
			image = await browser!.screenshot();
			return image.readUInt32BE(16) === PHONE[0] * density;
		}, 'a picture as wide as the page');
		return image!;
	};
	// Where the dialog's parts are, to the hundredth of a pixel, how it fits the window and where
	// everything is scrolled.
	const places = () =>
		browser!.evaluate(() => {
			const dialog = document.querySelector('dialog[open]');
			const parts = [
				...document.querySelectorAll('dialog[open], dialog[open] :is(h2, label, input, button)')
			].map((e) =>
				[...Object.values<number>(e.getBoundingClientRect().toJSON())].map((n) => n.toFixed(2))
			);
			const state = [
				dialog?.getAttribute('style'),
				dialog?.hasAttribute('data-compact'),
				dialog?.hasAttribute('data-tiny'),
				scrollX,
				scrollY,
				...[...(dialog?.querySelectorAll('*') ?? [])].map((e) => e.scrollTop)
			];
			return JSON.stringify([parts, state]);
		});
	// A resize is answered over some frames: the picture is taken once the parts hold still.
	const still = async (): Promise<[Buffer, string]> => {
		let last: string | undefined;
		await until(async () => {
			const now = await places();
			const same = now === last;
			last = now;
			if (!same) await delay(300);
			return same;
		}, 'a still dialog');
		const image = await picture();
		if ((await places()) !== last) return still();
		return [image, last!];
	};
	const [before, placed] = await still();
	await size(LANDSCAPE);
	await delay(300);
	await inspect(submit);
	await size(PHONE);
	await delay(500);
	const [after, moved] = await still();
	if (moved !== placed) throw Error('The dialog moved: ' + placed + ' became ' + moved);
	// The same shapes may land a pixel apart: blocks of 16 only see what came, went or changed colour.
	if (!restored(before, after, 16)) {
		writeFileSync(RESULTS + '/before.png', before);
		writeFileSync(RESULTS + '/after.png', after);
		throw Error('The page did not return to its first appearance');
	}
});
await scenario('turning a tablet on every page', async () => {
	if (safari) return NARROW;
	// Chrome 120 and 124 crashed on this jump: one resize crosses 1024 px and splits the page.
	for (const route of ['services', 'services/fees', 'settings/security', 'elearning', 'map']) {
		await size([800, 1120]);
		await visit(route);
		await size([1210, 640]);
		await delay(250);
		await audit(browser!, route);
	}
});
await scenario('storage lost while the app starts', async () => {
	// Another tab, or the browser, can take it away between any two reads of the first moments.
	const problems: string[] = [];
	try {
		for (const use of process.env.LOSE?.split(',').map(Number) ?? [1, 2, 3, 5, 8]) {
			site.loseStorage = use;
			await visit('services')
				.then(() => audit(browser!, 'services'))
				.catch((error) => problems.push('before use ' + use + ': ' + error.message));
		}
	} finally {
		site.loseStorage = undefined;
	}
	if (problems.length) throw Error(problems.join(' || '));
});
await scenario('slow network', async () => {
	site.network = 'slow';
	await visit('services/exams');
	await audit(browser!, 'slow');
});
await scenario('interrupted network', async () => {
	await visit('services');
	site.network = 'flaky';
	await browser!.evaluate(() =>
		document.querySelector<HTMLElement>('a[href*="/elearning"]')!.click()
	);
	await delay(1500);
	site.network = 'ok';
	await visit('elearning');
	await audit(browser!, 'after the interruption');
});
await scenario('leaving a page while it loads', async () => {
	// Safari and Firefox fail the code still loading. The app must not reload and undo the click.
	await visit('services');
	site.network = 'slow';
	await browser!.evaluate(() =>
		document.querySelector<HTMLElement>('a[href*="/elearning"]')!.click()
	);
	const target = url(site.prod, 'login');
	await browser!.evaluate(
		(href: string) => void setTimeout(() => location.assign(href), 0),
		target
	);
	await delay(5000);
	const at = await browser!.session.getUrl();
	if (at !== target) throw Error('Leaving the page was undone: ' + at);
});
await scenario('pdf', async () => {
	await visit(pages.find((route) => route.includes('/file?'))!);
	await until(
		() =>
			browser!.evaluate(
				() => document.querySelector<HTMLCanvasElement>('.pages canvas')?.width! > 0
			),
		'a page drawn from the file'
	);
});
await browser!.close();

// Chrome 91 has no way to start an app window under its driver, and Opera opens an ordinary one.
if (chromium && process.env.OLD_VERSION !== '91' && process.env.LABEL !== 'opera')
	browser = await start('an app window', { app: url(site.demo, 'settings/security') });
else browser = undefined;
if (browser) {
	await scenario('installed app window', async () => {
		// Under a driver the window opens blank, but it is the app's: without tabs or an address bar.
		await browser!.goto(url(site.demo, 'settings/security'));
		await until(() => browser!.evaluate(pending), 'the app');
		if (!(await browser!.evaluate(() => matchMedia('(display-mode: standalone)').matches)))
			throw Error('The window is not standalone');
		await runSteps(browser!, layers.find((l) => l.name === 'pin-create')!.open);
		await until(
			() => browser!.evaluate((s: string) => !!document.querySelector(s), submit),
			'the dialog'
		);
		await delay(400);
		await audit(browser!, 'standalone');
	});
	await browser.close();
}
// English, dark, without motion, on denser screens.
browser = await start('the browser without motion', { calm: true });
if (browser) {
	site.language = 'en';
	for (const [i, route] of [
		'calendar?view=week',
		'services',
		'elearning/5101',
		'settings/security',
		'map',
		'services/mensa'
	].entries())
		await scenario('english dark ' + route, async () => {
			await size(i % 2 ? boxes[0] : DESKTOP, [1.5, 2, 3][i % 3]);
			await browser!.goto(url(site.demo, '__ci/blank'));
			await browser!.evaluate(() => localStorage.setItem('mybicocca:theme', '{"mode":"dark"}'));
			await visit(route);
			const state = await browser!.evaluate(() => [
				document.documentElement.lang,
				document.documentElement.dataset.theme,
				matchMedia('(prefers-reduced-motion: reduce)').matches
			]);
			if (!safari && state.join() !== 'en,dark,true') throw Error('Got ' + state.join());
			await audit(browser!, 'english dark');
			await axe('dark-' + route);
		});
	await browser.close();
}
await finish();
