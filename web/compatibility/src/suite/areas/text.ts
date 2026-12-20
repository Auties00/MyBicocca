// Text and zoom that really reach the page: the browser's or system's text size, page zoom (Safari's
// Page Zoom on iOS, browser zoom on desktops), and the desktop's default and minimum font sizes. Each
// first proves the setting changed the page (text grew, or the page got a narrower or wider window),
// then audits the pages at it.
import type { Device, Settings } from '../../devices/device.ts';
import type { Site } from '../../site/contract.ts';
import { area, scenario } from '../context.ts';
import { DESKTOP, fits, resize } from '../boxes.ts';
import { apply } from '../settings.ts';
import { audit, sought, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

const ROUTES = ['services', 'calendar?view=week', 'settings/security'];

/** The height of the first visible element `css` finds on the page, in CSS pixels. */
async function heightOf(d: Device, css: string) {
	await sought(d, { css });
	const target = await d.call('target', []);
	if (!target) throw Error(`${css} is no longer marked`);
	return target.rect.height;
}

/** Text measured before and after a setting, on one page: it must grow by `least` times at least. */
async function grows(d: Device, site: Site, css: string, settings: Partial<Settings>, least: number, route = 'services') {
	await visit(d, site, route);
	const before = await heightOf(d, css);
	await apply(d, settings);
	await visit(d, site, route);
	const after = await heightOf(d, css);
	if (after < before * least)
		throw Error(`${JSON.stringify(settings)} did not reach the page: ${css} is ${after.toFixed(1)}px high, ${before.toFixed(1)}px before`);
}

async function auditAll(d: Device, site: Site, what: string) {
	const problems: string[] = [];
	for (const route of ROUTES) {
		await visit(d, site, route);
		await audit(d, `${route} at ${what}`).catch((e: unknown) => problems.push(messageOf(e)));
	}
	if (problems.length) throw Error(problems.join(' || '));
}

area(() => {
	// Relative to the configuration's own text size (Android screens start at up to twice the default).
	for (const factor of [1.3, 2])
		scenario(`text size ${factor} times the configuration's`, async (_t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			const textScale = (c.screen?.text ?? 1) * factor;
			// Headings are set in rem: they follow the text size as the body does. Growth is measured
			// against the configuration's own size, and asked to be a third of the factor's at least.
			await grows(d, c.site, 'main h1', { textScale }, 1 + (factor - 1) / 3);
			await auditAll(d, c.site, `text ${Math.round(textScale * 100)}%`);
		});

	for (const zoom of [50, 80, 125, 200, 300])
		scenario(`page zoom ${zoom}%`, async (_t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await visit(d, c.site, 'services');
			const before = (await d.call('viewport', [], { again: true })).innerWidth;
			await apply(d, { zoom });
			await visit(d, c.site, 'services');
			const after = (await d.call('viewport', [], { again: true })).innerWidth;
			const expected = (before * 100) / zoom;
			// The page's window is the screen's divided by the zoom (Safari rounds to its own steps).
			if (Math.abs(after - expected) > expected * 0.15)
				throw Error(`Zoom ${zoom}% did not reach the page: it is ${after}px wide, ${before}px at 100% (about ${Math.round(expected)} expected)`);
			await auditAll(d, c.site, `zoom ${zoom}%`);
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
});
