import { pathToFileURL } from 'node:url';
import { pages } from './pages.ts';
import { open } from './browser.ts';
import { Report } from './report.ts';
import { serve, url } from './server.ts';

// Opens every page in a frame and gives the frame each width from 320 to 3840 pixels. The layout
// answers to the frame's size as it does to a window's, in any browser, Safari included, and
// thousands of widths take seconds. Usage: node sweep.ts <browser> [shard] [shards]
const FROM = 320,
	TO = 3840;

type Browser = Awaited<ReturnType<typeof open>>;
/** A layer to open before the sweep, and the controls in it that must stay in the frame. */
type Press = { open: string; layer: string; controls: string[] };
/** A width and what was wrong at it. */
type Bad = [width: number, what: string];

/* In the page. A first reading can precede what scripts lay out: only what lasts is a failure. */
async function sweepPage({
	route,
	from,
	to,
	press
}: {
	route: string;
	from: number;
	to: number;
	press?: Press;
}) {
	const frame = document.createElement('iframe');
	frame.style.cssText = `position:absolute;left:0;top:0;border:0;width:${from}px;height:900px`;
	document.body.append(frame);
	frame.src = route;
	const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
	const until = async (test: () => unknown, what: string) => {
		for (const end = Date.now() + 30000; Date.now() < end; await pause(50)) if (test()) return;
		throw Error('Timed out waiting for ' + what);
	};
	const find = (selector: string) => frame.contentDocument?.querySelector<HTMLElement>(selector);
	try {
		await until(() => find('h1'), 'a heading');
		await until(() => !find('.sk'), 'the content');
		if (press) {
			await until(() => find(press.open), press.open);
			find(press.open)!.click();
			await until(() => find(press.layer), press.layer);
			await pause(500);
		}
		// A box narrower than one of its words splits it over lines, a letter a line at worst. Long
		// tokens (addresses, file names) may break; ordinary words may not. The browser says which lines
		// each word lies on.
		const range = frame.contentDocument!.createRange();
		const splits = (e: Element) => {
			const style: CSSStyleDeclaration & { webkitHyphens?: string } =
				frame.contentWindow!.getComputedStyle(e);
			if (
				/nowrap|pre/.test(style.whiteSpace) ||
				[style.hyphens, style.webkitHyphens].includes('auto')
			)
				return false;
			// Long names (packages, addresses) may break anywhere on purpose.
			if (style.overflowWrap === 'anywhere' || style.wordBreak === 'break-all') return false;
			if (style.clipPath !== 'none' || style.visibility !== 'visible') return false;
			// Hidden for the eye by a box a pixel wide that cuts off what it holds; or clamped, where the
			// ellipsis cuts the last word shown and the rest of it lies on a line that is not.
			for (let p: Element | null = e; p; p = p.parentElement) {
				const look = frame.contentWindow!.getComputedStyle(p);
				if (look.overflow !== 'visible' && p.clientWidth < 4) return false;
				if (
					(look.webkitLineClamp && look.webkitLineClamp !== 'none') ||
					look.textOverflow === 'ellipsis'
				)
					return false;
			}
			for (const node of e.childNodes) {
				if (node.nodeType !== 3) continue;
				for (const word of (node as Text).data.matchAll(/[^\s\u00a0/\u2010-\u2015-]+/g)) {
					if (word[0].length < 2 || word[0].length > 16) continue;
					range.setStart(node, word.index);
					range.setEnd(node, word.index + word[0].length);
					// One word may come in more than one box on its line: it is split when a box lies wholly
					// below another.
					const boxes = [...range.getClientRects()].filter((r) => r.width > 2 && r.height > 2);
					const split = boxes.some((a) => boxes.some((b) => b.top >= a.bottom - 1));
					// Safari 15 adds a box on the next line to some whole words: one box holding most of the
					// word means it lies on one line.
					const widest = Math.max(0, ...boxes.map((r) => r.width));
					const whole = boxes.reduce((sum, r) => sum + r.width, 0);
					if (split && widest < whole * 0.8) return true;
				}
			}
			return false;
		};
		const problem = () => {
			const root = frame.contentDocument!.documentElement;
			if (root.scrollWidth > root.clientWidth + 1) {
				// The deepest box that sticks out is the one to look at.
				const wide = [...frame.contentDocument!.querySelectorAll('body *')]
					.filter((e) => e.getBoundingClientRect().right > root.clientWidth + 1)
					.pop();
				const what = wide
					? ` at ${wide.tagName.toLowerCase()}.${[...wide.classList].filter((c) => !c.startsWith('svelte-')).join('.')}`
					: '';
				return `overflows by ${root.scrollWidth - root.clientWidth}px${what}`;
			}
			// Every fourth width: a split word lasts over many, and the map is slow to look at.
			const heading =
				frame.offsetWidth % 4 === 0 &&
				[...frame.contentDocument!.querySelectorAll('main h1, main h2')].find(splits);
			if (heading)
				return 'a word of "' + heading.textContent.trim().slice(0, 30) + '" split over lines';
			for (const selector of press?.controls ?? []) {
				const box = find(selector)?.getBoundingClientRect();
				if (!box) return 'lost ' + selector;
				if (box.left < -1 || box.right > root.clientWidth + 1 || box.top < -1 || box.bottom > 901)
					return selector + ' is outside';
			}
		};
		const bad: Bad[] = [];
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
		return { error: String((error as Error | undefined)?.message ?? error) };
	} finally {
		frame.remove();
	}
}

/** "320-359: overflows by 39px" rather than forty lines. */
export function ranges(bad: Bad[]) {
	const out: { from: number; to: number; what: string }[] = [];
	for (const [width, what] of bad) {
		const last = out.at(-1);
		// Some checks look at every fourth width only.
		if (last && width - last.to <= 4) last.to = width;
		else out.push({ from: width, to: width, what });
	}
	return out.map((r) => (r.from === r.to ? r.from : r.from + '-' + r.to) + ': ' + r.what);
}

const dialog = {
	open: '[name="app-lock"]:not(:checked) + .art',
	layer: 'dialog[open] input[data-autofocus]',
	controls: ['dialog[open] footer button:first-child', 'dialog[open] footer button:last-child']
};
/** What one of several machines sweeps. */
export const share = (shard: number, shards: number): { route: string; press?: Press }[] =>
	[{ route: 'settings/security', press: dialog }, ...pages.map((route) => ({ route }))].filter(
		(_, i) => i % shards === shard
	);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [name, shard = 0, shards = 1] = process.argv.slice(2);
	const site = await serve();
	const report = new Report('widths-' + name + '-' + shard, {
		browser: name
	});
	let browser: Browser | undefined;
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
			await browser!.goto(url(site.demo, '__ci/blank'));
			const { bad } = await browser!.evaluate(sweepPage, {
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
				await browser!.goto(url(site.demo, '__ci/blank'));
				const found = await browser!.evaluate(sweepPage, {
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
		// As in desktop.ts: nothing may keep the process once the report is written.
		process.exit();
	}
}
