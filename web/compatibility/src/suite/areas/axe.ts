// axe-core (WCAG 2.0 to 2.2, A and AA, target size) on every page at every size, on the sign-in page,
// on every layer open, and on pages in the dark theme, where low contrast the design chose is on a
// stored list (src/page/contrast-allow.json). What fails and what is noted: steps.ts's axeFailures,
// shared with the English dark pages.
import { layers } from '../../config/scenarios.ts';
import { pages } from '../../config/pages.ts';
import { area, scenario, skip } from '../context.ts';
import { boxes, DESKTOP, fits, named, PHONE, resize, type Box } from '../boxes.ts';
import { cameraRefused, layerFits, leftOut, openLayer, opensScanner } from '../layers.ts';
import { apply, storeTheme } from '../settings.ts';
import { axeFailures as axe, settled, visit } from '../steps.ts';

/** Wide enough for what stands beside the calendar in every view. */
const WIDE: Box = [1440, 900];

area((c) => {
	const desktop = c.target.kind !== 'ios' && c.target.kind !== 'android';
	scenario('axe login', async (t, c) => {
		const d = c.device;
		const fails: string[] = [];
		await visit(d, c.site, 'login', { build: 'prod' });
		for (const box of boxes(d)) {
			if (box) await resize(d, box);
			fails.push(...(await axe(d, t, `login at ${named(box)}`)));
		}
		if (fails.length) throw Error(fails.join(' | '));
	});

	for (const route of pages)
		scenario(`axe ${route}`, async (t, c) => {
			const d = c.device;
			const sizes = boxes(d);
			if (sizes[0]) await resize(d, sizes[0]);
			await visit(d, c.site, route);
			const fails: string[] = [];
			for (const box of sizes) {
				if (box) await resize(d, box);
				fails.push(...(await axe(d, t, named(box))));
			}
			if (fails.length) throw Error(fails.join(' | '));
		});

	const sizes: (Box | undefined)[] = desktop ? [PHONE, DESKTOP] : [undefined];
	for (const layer of layers)
		for (const box of sizes) {
			if (!layerFits(layer, c.target, box)) continue;
			scenario(`axe layer ${layer.name}${box ? ' ' + named(box) : ''}`, async (t, c) => {
				const d = c.device;
				if (box && !boxes(d).includes(box)) skip(`This browser's window cannot be ${named(box)}`);
				if (box) await resize(d, box);
				const why = await leftOut(d, c.target, layer, box);
				if (why) skip(why);
				await openLayer(d, c.site, layer);
				if (opensScanner(layer) && (await cameraRefused(d, (line) => t.diagnostic(line)))) await settled(d);
				const fails = await axe(d, t, `${layer.name} open`);
				if (fails.length) throw Error(fails.join(' | '));
			});
		}

	// The calendar docks its panel beside the month from 1296 px and beside the week from 1440, wider than
	// the sizes above: its handle had no value there, and only an iPad on its side showed it.
	if (desktop)
		for (const route of ['calendar?view=month', 'calendar?view=week'])
			scenario(`axe wide ${route}`, async (t, c) => {
				const d = c.device;
				if (!fits(d, WIDE)) skip(`This browser's window cannot be ${named(WIDE)}`);
				const got = await resize(d, WIDE);
				if (got[0] < WIDE[0]) skip(`This screen has room for ${named(got)} only`);
				await visit(d, c.site, route);
				if (!(await d.call('exists', ['.resizer[role=separator]']))) throw Error('The calendar did not dock its panel');
				const fails = await axe(d, t, named(WIDE));
				if (fails.length) throw Error(fails.join(' | '));
			});

	for (const route of ['calendar?view=month', 'calendar?view=week', 'services', 'services/mensa', 'elearning/5101', 'settings/security', 'map'])
		scenario(`axe dark ${route}`, async (t, c) => {
			const d = c.device;
			if (d.apply) await apply(d, { colorScheme: 'dark' });
			// The app's own setting too, where the browser cannot be set: the theme is what is checked.
			// It goes back to the default when the scenario ends.
			await storeTheme(d, c.site, 'dark');
			await visit(d, c.site, route);
			const seen = await d.call('appearance', []);
			if (seen.theme !== 'dark') throw Error(`The page did not show its dark theme: ${JSON.stringify(seen)}`);
			const fails = await axe(d, t, `${route} dark`);
			if (fails.length) throw Error(fails.join(' | '));
		});
});
