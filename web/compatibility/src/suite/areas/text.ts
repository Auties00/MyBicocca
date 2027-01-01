// Text and zoom that really reach the page: the browser's or system's text size, page zoom (Safari's
// Page Zoom on iOS, browser zoom on desktops), and the desktop's default and minimum font sizes. Each
// first proves the setting changed the page (text grew, or the page got a narrower or wider window),
// then audits the pages at it.
import type { Device, Settings } from '../../devices/device.ts';
import type { Target } from '../../config/schema.ts';
import type { Site } from '../../site/contract.ts';
import { area, scenario, skip } from '../context.ts';
import { DESKTOP, fits, resize } from '../boxes.ts';
import { apply } from '../settings.ts';
import { mayShift, SafariShift, withoutShift } from '../safariShift.ts';
import { audit, fatal, runSteps, settled, sought, untilSaying, visit } from '../steps.ts';
import { NORMAL, TEXT_LIMIT, measureText, notHeldAtLimit, shortOfLimit, unchanged, untouched, widthGrowth, type Text } from '../textLimit.ts';
import { bodyFactor } from '../../devices/ios/versions.ts';
import { messageOf } from '../../errors.ts';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { named, PHONE, type Box } from '../boxes.ts';
import { layerNamed, openLayer, openPin } from '../layers.ts';
import { Env } from '../../config/env.ts';
import { androidTextMax, chrome138 } from '../../config/android.ts';

const ROUTES = ['services', 'calendar?view=week', 'settings/security'];
/** Where text sits tightest, for text spacing besides ROUTES: a table (fees), a course, CoffeecApp's sign-in. */
const SPACED = ['services/fees', 'elearning/5101', 'services/coffeecapp'];

/** The smallest text the app sets at the normal text size, in px: what Apple's guidelines ask for (11 pt). */
const SMALLEST = 11;
/** The main pages, and those that set the smallest text. */
const SMALLEST_ON = [
	'calendar?view=day',
	'calendar?view=week',
	'calendar?view=month',
	'elearning',
	'elearning/5101',
	'elearning/5101/assignments',
	'map',
	'services',
	'services/study-plan',
	'services/study-plan/edit',
	'services/exams',
	'services/results',
	'services/library',
	'services/mensa',
	'services/fees',
	'profile',
	'settings/appearance',
	'settings/about/releases'
];

/**
 * The size the page's text is drawn at on the screen (page `textSize`: the median height of the first
 * line of each text in `main`, in the screen's pixels), once `css` shows. One heading alone could be a
 * visually hidden one, 1 px high whatever the text size (the Services page's).
 */
async function drawnSize(d: Device, css: string) {
	await sought(d, { css });
	const size = await d.call('textSize', []);
	if (size === null) throw Error('The page shows no text in its main part to measure');
	return size;
}

/**
 * Opera on Android goes by no text size but its own page zoom: with the system's text at twice the size the
 * page is the same to the pixel, also after Opera starts again (105, the newest there is, on Android 11, CI
 * run 52878852159). Said of the page only where nothing of it changed; any change is judged as everywhere.
 */
const OPERA_KEEPS = "Opera on Android does not follow the system's text size: nothing of the page changed with it";
const operaOnAndroid = (d: Device) => d.info.platform === 'android' && d.info.browser === 'opera';

/** Said in the report where Chrome's page zoom stands in for the text size, so that nobody reads it as large text. */
const BY_ZOOM = "The page zoom of Chrome 138, not the system's text size: this Chrome leaves that out of the page, and its zoom is what a reader has there";
const byZoom = (c: { target: Target }) => c.target.kind === 'android' && chrome138(c.target);

/**
 * Text measured before and after a setting, on one page: it must grow by `least` times at least. On
 * Android it may stay at the app's own limit instead (a page of less than 320 px, fitted to its screen),
 * if it is exactly there: `note` is told so.
 */
async function grows(d: Device, site: Site, css: string, settings: Partial<Settings>, least: number, route = 'services', note?: (text: string) => void) {
	const measure = async (): Promise<Text> => {
		await visit(d, site, route);
		// Everything read between two reads of the zoom that agree, the page fitted anew in between measured again.
		return measureText({
			high: () => drawnSize(d, css),
			zoom: async () => {
				const v = await d.call('viewport', [], { again: true });
				return v.devicePixelRatio * v.visual.scale;
			},
			window: async () => {
				const { innerWidth, devicePixelRatio } = await d.call('viewport', [], { again: true });
				return { ratio: devicePixelRatio, wide: innerWidth };
			},
			root: () => d.call('rootSize', []),
			widths: () => d.call('lineWidths', [])
		});
	};
	const before = await measure();
	await apply(d, settings);
	const after = await measure();
	if (after.high >= before.high * least) return;
	if (operaOnAndroid(d) && untouched(before, after)) skip(OPERA_KEEPS);
	const zoomed = (t: Text) => (t.zooms ? `, the zoom ${t.zooms.map((z) => z.toFixed(3)).join(' then ')} around it` : '');
	const short = `its text is drawn ${after.high.toFixed(1)} screen px high${zoomed(after)}, ${before.high.toFixed(1)} before${zoomed(before)}`;
	const wrong = note && d.info.platform === 'android' ? notHeldAtLimit(before, after, least) : 'it must grow';
	if (wrong) throw Error(`${JSON.stringify(settings)} did not reach the page: ${short} (${wrong})`);
	note!(`${JSON.stringify(settings)}: ${short}. That is the app's limit, 1rem at ${TEXT_LIMIT * NORMAL} px, checked`);
}

/** Text whose size the setting takes past the app's own limit on iOS: it must end at the limit, exactly. */
async function reachesLimit(d: Device, site: Site, css: string, textScale: number) {
	const measure = async () => {
		await visit(d, site, 'services');
		await sought(d, { css });
		return { root: await d.call('rootSize', []), widths: await d.call('lineWidths', []), high: await d.call('textSize', []) };
	};
	const before = await measure();
	await apply(d, { textScale });
	const after = await measure();
	const grown = widthGrowth(before.widths, after.widths);
	console.log(`text ${textScale.toFixed(2)}: 1rem ${before.root} to ${after.root} px, letters ${grown?.toFixed(3)} times, lines ${before.high} to ${after.high} screen px high`);
	const wrong = shortOfLimit(before.root, after.root, grown);
	if (wrong) throw Error(`text at ${Math.round(textScale * 100)}%: ${wrong}`);
}

async function auditAll(d: Device, site: Site, what: string, shift?: SafariShift) {
	const problems: string[] = [];
	for (const route of ROUTES) {
		await visit(d, site, route);
		await audit(d, `${route} at ${what}`, undefined, shift).catch((e: unknown) => {
			if (fatal(e)) throw e;
			problems.push(messageOf(e));
		});
	}
	if (problems.length) throw Error(problems.join(' || '));
}

/** No button of the calendars' sheet is off its side. */
async function calendarsBeside(d: Device, site: Site) {
	await openLayer(d, site, layerNamed('calendars'));
	const off = (await d.call('audit', [], { timeout: 60_000 })).filter((problem) => problem.startsWith('A button off'));
	if (off.length) throw Error(`the calendars: ${off.join(' || ')}`);
}

/**
 * Every entry of a menu longer than the room under its button can be brought into the window, in the
 * phone's layout: Safari 26.5 let it run out of a zoomed one, its last entries out of reach, as it
 * neither opened upwards nor scrolled.
 */
async function calendarMenu(d: Device, site: Site) {
	await openLayer(d, site, layerNamed('calendars'));
	await runSteps(d, [{ do: 'press', css: 'dialog[open] button[aria-label="Altre azioni per Lezioni"]' }]);
	await untilSaying(d, () => d.call('depth', [], { again: true }), (depth) => depth > 1, "a calendar's menu to open");
	await settled(d);
	const out = (await d.call('audit', [], { timeout: 60_000 })).filter((problem) => /^(Cannot be scrolled|An open menu under)/.test(problem));
	if (out.length) throw Error(`a calendar's menu: ${out.join(' || ')}`);
}

area(() => {
	scenario(`no text under ${SMALLEST}px`, async (_t, c) => {
		const d = c.device;
		const scale = c.screen?.text ?? 1;
		// A student who asks for smaller text gets it.
		if (scale < 1) skip(`The text size is ${Math.round(scale * 100)}%`);
		const sizes = [PHONE, DESKTOP].filter((box) => fits(d, box));
		const problems: string[] = [];
		for (const route of SMALLEST_ON) {
			await visit(d, c.site, route, { redirect: route === 'profile' });
			for (const box of sizes.length ? sizes : [undefined]) {
				if (box) await resize(d, box);
				// The page lays its columns out anew for the size: the student card is drawn tiny until then.
				await settled(d);
				const found = await d.call('smallTexts', [SMALLEST]);
				if (found.length) problems.push(`${route} at ${named(box)}: ${found.slice(0, 8).join(', ')}`);
			}
			// The next page begins at the size the window has: an iPad's is dragged by its corner, 743 s of the
			// scenario's 15 minutes when each page began with the phone's (26.5), and more than those on its side.
			sizes.reverse();
		}
		if (problems.length) throw Error(problems.join(' || '));
	}, { timeout: 30 * 60_000 });

	// Icons that say something grow with enlarged text, half as large again at most; the tab bar's, whose
	// labels are limited too, stay. A row's icon is the first row icon shown at each size, whatever the
	// size of its chip (IconChip: 16, 20 or 24 px), and its growth is per pixel it was designed with: a
	// narrow window shows the settings as rows of md chips, a wider one also a list of sm ones beside the
	// pane, and larger text may narrow the window from one to the other (a foldable, an iPad).
	scenario('icons grow with the text', async (t, c) => {
		const d = c.device;
		const desktop = d.info.platform === 'desktop';
		const problems: string[] = [];
		if (byZoom(c)) t.diagnostic(BY_ZOOM);
		// Where the image takes no more than its largest size (Android 11's with the Play Store: 1.3), the
		// steps go up to that size, and the growth asked is the one that size gives.
		const max = c.target.kind === 'android' ? androidTextMax(c.target) : undefined;
		const factors = max === undefined ? [1, 1.5, 2] : [1, 1 + (max - 1) / 2, max];
		if (max !== undefined) t.diagnostic(`The image takes text up to ${Math.round(max * 100)}%: measured at ${factors.map((f) => `${Math.round(f * 100)}%`).join(', ')}, not 100%, 150%, 200%`);
		/** The row's icon on the screen at each size, for each pixel it was designed with. */
		const drawn: number[] = [];
		/** How many times as large as normal the app measures the text, at each size. */
		const measured: number[] = [];
		/** How high the page's text is drawn on the screen at each size: what the app does not measure itself. */
		const texts: (number | null)[] = [];
		const CHIP: Record<string, number> = { sm: 16, md: 20, lg: 24 };
		const chips: string[] = [];
		for (const factor of factors) {
			await apply(d, desktop ? { fontSize: 16 * factor } : { textScale: factor });
			await visit(d, c.site, 'settings');
			if (operaOnAndroid(d)) texts.push(await d.call('textSize', []));
			for (const [what, css, tab, most] of [
				["a row's icon", 'main .chip svg', undefined, 1.5],
				["a tab's icon", '.tabbar .icon svg', 22, 1]
			] as const) {
				const icon = await d.call('iconSize', [css]);
				if (!icon) {
					if (most > 1) problems.push(`${what} does not show at text ${factor} times as large`);
					continue;
				}
				if (!tab && !icon.chip) {
					problems.push(`${what} is in a .chip without a size of IconChip's (sm, md or lg): not one of the app's row icons`);
					continue;
				}
				const size = tab ?? CHIP[icon.chip!];
				if (!tab) chips.push(`${factor}: ${icon.chip}`);
				if (most > 1) {
					drawn.push(icon.drawn / size);
					measured.push(icon.text);
				}
				if (desktop && Math.abs(icon.text - factor) > 0.1)
					problems.push(`text set ${factor} times as large is ${icon.text} times as large to the app`);
				const expected = size * Math.min(Math.max(icon.text, 1), most);
				if (Math.abs(icon.width - expected) > 0.6)
					problems.push(`${what} is ${icon.width.toFixed(1)}px with text ${icon.text} times as large, not ${expected.toFixed(1)}px`);
			}
		}
		t.diagnostic(`The row icon measured, by text size: ${chips.join(', ')} (IconChip's chip)`);
		if (operaOnAndroid(d) && !problems.length && [drawn, measured, texts].every((values) => values.length === 3 && unchanged(values))) skip(OPERA_KEEPS);
		// Whatever the app measured: a wrong measure would make every size above look right.
		if (drawn.length === 3) {
			const growth = drawn[2] / drawn[0];
			const largest = factors[2];
			// Half the growth the largest size gives a row's icon (at most 1.5): 1.25 at twice the text.
			const least = 1 + (Math.min(largest, 1.5) - 1) / 2;
			if (!(growth >= least))
				problems.push(`with text ${largest === 2 ? 'twice' : `${largest} times`} as large a row's icon is drawn ${growth.toFixed(2)} times as large`);
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	// Relative to the configuration's own text size (Android screens start at up to twice the default).
	for (const factor of [1.3, 2])
		scenario(`text size ${factor} times the configuration's`, async (t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			let base = c.screen?.text ?? 1;
			let textScale = base * factor;
			if (byZoom(c)) t.diagnostic(BY_ZOOM);
			// Where the image takes no more than its largest size (Android 11's with the Play Store: 1.3), that
			// size is asked for, from 100% where the screen already stands at it, and the growth asked is the
			// one it gives.
			const max = c.target.kind === 'android' ? androidTextMax(c.target) : undefined;
			if (max !== undefined && textScale > max + 1e-9) {
				const wanted = textScale;
				if (base >= max - 1e-9) {
					await apply(d, { textScale: 1 });
					base = 1;
				}
				textScale = max;
				t.diagnostic(`The image takes text up to ${Math.round(max * 100)}%: ${Math.round(textScale * 100)}% asked from ${Math.round(base * 100)}%, not ${Math.round(wanted * 100)}%`);
			}
			const grown = textScale / base;
			// The page's text is set in rem: it follows the text size. Growth is measured against the
			// configuration's own size, and asked to be a third of the factor's at least. On iOS the app draws
			// it at most twice as large: a size over that must take it to the limit, no less and no more.
			// So does a page fitted to an Android phone's screen, which only its 1rem tells.
			if (d.info.platform === 'ios' && bodyFactor(textScale) >= TEXT_LIMIT) await reachesLimit(d, c.site, 'main h1', textScale);
			else await grows(d, c.site, 'main h1', { textScale }, 1 + (grown - 1) / 3, 'services', (text) => t.diagnostic(text));
			await auditAll(d, c.site, `text ${Math.round(textScale * 100)}%`);
		});

	for (const zoom of [50, 80, 125, 200, 300])
		for (let round = 1; round <= 3; round++) scenario(`page zoom ${zoom}%${round > 1 ? ` ${round}` : ""}`, async (_t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			// At these two the missing strip hid the account's button and moved what is fixed (rented Mac, 27 Dec 2026).
			if (zoom === 50 || zoom === 300) await withoutShift(c.target, d, c.site);
			await visit(d, c.site, 'services');
			const before = (await d.call('viewport', [], { again: true })).innerWidth;
			await apply(d, { zoom });
			await visit(d, c.site, 'services');
			const after = (await d.call('viewport', [], { again: true })).innerWidth;
			const expected = (before * 100) / zoom;
			// The page's window is the screen's divided by the zoom (Safari rounds to its own steps).
			if (Math.abs(after - expected) > expected * 0.15)
				throw Error(`Zoom ${zoom}% did not reach the page: it is ${after}px wide, ${before}px at 100% (about ${Math.round(expected)} expected)`);
			// What one part finds hides nothing of the next: all of it is told, and any of it fails.
			const found: unknown[] = [];
			const told = (e: unknown) => {
				if (fatal(e)) throw e;
				found.push(e);
			};
			const shift = mayShift(c.target) ? new SafariShift(d, c.site, zoom) : undefined;
			await auditAll(d, c.site, `zoom ${zoom}%`, shift).catch(told);
			// The sheet with the most beside each other: a box, a name, two buttons, a level further in.
			if (zoom === 300) await calendarsBeside(d, c.site).catch(told);
			if (zoom >= 200 && after < 600) await calendarMenu(d, c.site).catch(told);
			if (shift) for (const problem of await shift.judge()) found.push(Error(problem));
			if (found.length === 1) throw found[0];
			if (found.length) throw Error(found.map(messageOf).join(' || '));
		});

	for (const fontSize of [20, 24])
		scenario(`default font size ${fontSize}px`, async (_t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await grows(d, c.site, 'main h1', { fontSize }, 1 + (fontSize / 16 - 1) / 3);
			await auditAll(d, c.site, `${fontSize}px text`);
		});

	// The app's type scale (web/packages/styles tokens.css) sets all text below the titles at 1rem
	// (16px) or less: the security page's first paragraph is below both minimums, so it must grow, by
	// a good part of minimum/16 (its line height is relative; it may also wrap onto more lines).
	for (const minimumFontSize of [20, 24])
		scenario(`minimum font size ${minimumFontSize}px`, async (_t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await grows(d, c.site, 'main p', { minimumFontSize }, 1 + (minimumFontSize / 16 - 1) / 2, 'settings/security');
			await auditAll(d, c.site, `a ${minimumFontSize}px minimum`);
		});

	// WCAG 2.2, 1.4.12 Text Spacing: a user's style (page/spacing.ts) on the pages the text sizes visit,
	// those where text sits tightest (SPACED) and the PIN dialog, at a phone's width and a desktop's
	// (phones and tablets: their screen). The layout audit is the measure: text cut off, a word split
	// over lines, the page wider than its window, a control covered or out of reach; and text cut
	// by a clamp or an ellipsis: lost in no opener (a switch's row, a field, a notice) where its
	// words stand whole nowhere else on the page, with the style or without; only noted inside a
	// link or button that opens the thing itself (a calendar's event, a course's card) where the
	// style cut it. A page that fails is pictured with the style on (every page with
	// MYBICOCCA_PICTURE_ALL, for what the audit does not measure: text over text); the style is
	// taken away at the end, after a failure too.
	scenario('text spacing (WCAG 1.4.12)', async (t, c) => {
		const d = c.device;
		const sizes: (Box | undefined)[] = d.window ? [PHONE, DESKTOP].filter((box) => fits(d, box)) : [];
		const folder = join(c.results, 'text-spacing');
		const problems: string[] = [];
		// Every page where asked (a local look: MYBICOCCA_PICTURE_ALL), else those that fail.
		const all = Env.parse(process.env).MYBICOCCA_PICTURE_ALL === '1';
		const check = async (name: string, box: Box | undefined) => {
			const where = `${name} with text spacing at ${named(box)}`;
			const { off, lost, noted } = await d.call('textSpacing', [true]);
			if (off) throw Error(`${where}: the style did not reach the page's text: ${off}`);
			if (noted.length)
				t.diagnostic(`${where}: cut short by the spacing, whole where it opens: ${noted.join('; ')}`);
			if (lost.length)
				problems.push(`${where}: text cut, shown whole nowhere on the page: ${lost.join('; ')}`);
			const failed = await audit(d, where).then(
				() => false,
				(e: unknown) => problems.push(messageOf(e)) > 0
			);
			if (!failed && !lost.length && !all) return;
			// The whole page, a screenful at a time (at most six), then back to its top.
			await mkdir(folder, { recursive: true });
			for (let part = 0; part < 6 && (await d.call('screenful', [part])); part++)
				await writeFile(join(folder, `${name.replace(/[^\w.-]+/g, '_')}-${named(box)}-${part + 1}.png`), await d.screenshot('viewport'));
			await d.call('screenful', [0]);
		};
		try {
			for (const box of sizes.length ? sizes : [undefined]) {
				if (box) await resize(d, box);
				for (const route of [...ROUTES, ...SPACED]) {
					await visit(d, c.site, route);
					await check(route, box);
				}
				await openPin(d, c.site);
				await check('the PIN dialog', box);
			}
		} finally {
			await d.call('textSpacing', [false]).catch((e: unknown) => t.diagnostic(`The style could not be taken away: ${messageOf(e)}`));
		}
		if (problems.length) throw Error(problems.join(' || '));
	});
});
