import { pathToFileURL } from 'node:url';
import { pages } from './pages.js';
import { open } from './browser.js';
import { Report } from './report.js';
import { serve, url } from './server.js';

// Opens every page in a frame and gives the frame each width from 320 to 3840 pixels. The layout
// answers to the frame's size as it does to a window's, in any browser, Safari included, and
// thousands of widths take seconds. Usage: node sweep.js <browser> [shard] [shards]
const FROM = 320,
	TO = 3840;

/* In the page. A first reading can precede what scripts lay out: only what lasts is a failure. */
async function sweepPage({ route, from, to, press }) {
	const frame = document.createElement('iframe');
	frame.style.cssText = `position:absolute;left:0;top:0;border:0;width:${from}px;height:900px`;
	document.body.append(frame);
	frame.src = route;
	const pause = (ms) => new Promise((done) => setTimeout(done, ms));
	const until = async (test, what) => {
		for (const end = Date.now() + 30000; Date.now() < end; await pause(50)) if (test()) return;
		throw Error('Timed out waiting for ' + what);
	};
	const find = (selector) => frame.contentDocument?.querySelector(selector);
	try {
		await until(() => find('h1'), 'a heading');
		await until(() => !find('.sk'), 'the content');
		if (press) {
			await until(() => find(press.open), press.open);
			find(press.open).click();
			await until(() => find(press.layer), press.layer);
			await pause(500);
		}
		const problem = () => {
			const root = frame.contentDocument.documentElement;
			if (root.scrollWidth > root.clientWidth + 1)
				return `overflows by ${root.scrollWidth - root.clientWidth}px`;
			for (const selector of press?.controls ?? []) {
				const box = find(selector)?.getBoundingClientRect();
				if (!box) return 'lost ' + selector;
				if (box.left < -1 || box.right > root.clientWidth + 1 || box.top < -1 || box.bottom > 901)
					return selector + ' is outside';
			}
		};
		const bad = [];
		for (let width = from; width <= to; width++) {
			frame.style.width = width + 'px';
			if (problem()) {
				let last;
				for (let i = 0; i < 12 && (last = problem()); i++) await pause(50);
				if (last) bad.push([width, last]);
			}
			if (width % 40 === 0) await pause(0);
		}
		return { bad, widths: to - from + 1 };
	} catch (error) {
		return { error: String(error?.message ?? error) };
	} finally {
		frame.remove();
	}
}

/** "320-359: overflows by 39px" rather than forty lines. */
export function ranges(bad) {
	const out = [];
	for (const [width, what] of bad) {
		const last = out.at(-1);
		if (last && last.to === width - 1) last.to = width;
		else out.push({ from: width, to: width, what });
	}
	return out.map((r) => (r.from === r.to ? r.from : r.from + '-' + r.to) + ': ' + r.what);
}

const dialog = {
	open: '[name="app-lock"]:not(:checked) + .art',
	layer: 'dialog[open] input[type="password"]',
	controls: ['dialog[open] footer button:first-child', 'dialog[open] footer button:last-child']
};
/** What one of several machines sweeps. */
export const share = (shard, shards) =>
	[{ route: 'settings/security', press: dialog }, ...pages.map((route) => ({ route }))].filter(
		(_, i) => i % shards === shard
	);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [name, shard = 0, shards = 1] = process.argv.slice(2);
	const site = await serve();
	const report = new Report('widths-' + name + '-' + shard, {
		browser: name
	});
	let browser;
	await report.scenario('start the browser', async () => {
		browser = await open(name);
	});
	if (!browser) {
		report.finish();
		site.close();
		process.exit();
	}
	report.data.version = browser.version;
	const only = process.env.ONLY && new RegExp(process.env.ONLY);
	const jobs = share(Number(shard), Number(shards)).filter(
		({ route }) => !only || only.test(route)
	);
	try {
		await report.scenario('the sweep sees a broken page', async () => {
			await browser.goto(url(site.demo, '__ci/blank'));
			const { bad } = await browser.evaluate(sweepPage, {
				route: '/__ci/wide',
				from: 480,
				to: 520
			});
			const [first, last] = [bad?.[0]?.[0], bad?.at(-1)?.[0]];
			if (first !== 480 || last !== 498) throw Error('Saw ' + first + '-' + last + ', not 480-498');
		});
		for (const { route, press } of jobs)
			await report.scenario(route + (press ? ' with a dialog' : ''), async () => {
				site.errors.length = 0;
				await browser.goto(url(site.demo, '__ci/blank'));
				const found = await browser.evaluate(sweepPage, {
					route: '/' + route,
					from: FROM,
					to: TO,
					press
				});
				if (found.error) throw Error(found.error);
				if (found.widths !== TO - FROM + 1) throw Error('Not every width was tried');
				if (found.bad.length) throw Error(ranges(found.bad).join(', '));
				if (site.errors.length) throw Error(site.errors.join(' | '));
			});
	} finally {
		report.finish();
		await browser.close();
		site.close();
		// As in desktop.js: nothing may keep the process once the report is written.
		process.exit();
	}
}
