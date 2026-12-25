// What the page is told about its user and screen: reduced motion (every layer and flow run with it),
// hover and pointer (a touch screen's coarse pointer without hover on desktops), forced colours, and the
// half-open posture of a foldable. Each first proves the page sees the setting.
import { flows, layers } from '../../config/scenarios.ts';
import { Unsupported } from '../../devices/device.ts';
import { DESKTOP, fits, PHONE, resize } from '../boxes.ts';
import { area, scenario, Skip, skip } from '../context.ts';
import { closeLayer, leftOut, openLayer, openPin } from '../layers.ts';
import { apply, choosesTheme, restoreThemeAfter } from '../settings.ts';
import { audit, fatal, runSteps, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

const ROUTES = ['services', 'calendar?view=week', 'elearning/5101', 'map', 'settings/appearance'];

area((c) => {
	scenario('reduced motion: layers', async (t, c) => {
		const d = c.device;
		// A desktop at its desktop size, as the focus checks are: the layers of the desktop layout open,
		// the phone layout's (the canteen's dish, a side panel there) are the phone sizes' to check.
		const box = c.target.kind !== 'ios' && c.target.kind !== 'android' && fits(d, DESKTOP) ? DESKTOP : undefined;
		if (box) await resize(d, box);
		await apply(d, { reducedMotion: true });
		await visit(d, c.site, 'services');
		const seen = await d.call('appearance', []);
		if (!seen.reducedMotion) throw Error('The page does not see reduced motion');
		const problems: string[] = [];
		for (const layer of layers) {
			// A layer of the other layout is another size's to check, said; so is one the browser cannot
			// open, and the phone layout's where the screen shows the wide one (layers.ts `leftOut`).
			const why = await leftOut(d, c.target, layer, box);
			if (why) {
				t.diagnostic(`${layer.name} not opened: ${why}`);
				continue;
			}
			try {
				await openLayer(d, c.site, layer);
				await audit(d, `${layer.name} open`);
				await closeLayer(d, layer);
			} catch (error) {
				// A flow this device cannot carry out (a tab it cannot follow) is the flows area's skip.
				if (error instanceof Skip || error instanceof Unsupported) {
					t.diagnostic(`${layer.name} not checked: ${messageOf(error)}`);
					continue;
				}
				if (fatal(error)) throw error;
				problems.push(`${layer.name}: ${messageOf(error)}`);
			}
		}
		if (problems.length) throw Error(problems.join(' || '));
	}, { timeout: 30 * 60_000 });

	scenario('reduced motion: flows', async (t, c) => {
		const d = c.device;
		await apply(d, { reducedMotion: true });
		if (flows.some((flow) => choosesTheme(flow.steps))) restoreThemeAfter();
		const problems: string[] = [];
		// On a desktop, the phone layout's flows at a phone's size, as their own scenarios run them; the
		// rest at the desktop's (a window that cannot be a phone's size, Safari's, leaves them out, said).
		const desktop = c.target.kind !== 'ios' && c.target.kind !== 'android';
		let phoneSized = false;
		for (const [i, flow] of flows.entries()) {
			const box = desktop && flow.phone && fits(d, PHONE) ? PHONE : undefined;
			try {
				if (box && !phoneSized) await resize(d, box);
				else if (!box && phoneSized && fits(d, DESKTOP)) await resize(d, DESKTOP);
				phoneSized = !!box;
				c.site.noWindows = flow.noWindows ?? false;
				c.site.remoteBrowserDown = flow.remoteBrowserDown ?? false;
				await visit(d, c.site, flow.route, { build: flow.prod ? 'prod' : 'demo', redirect: flow.redirect });
				const seen = await d.call('appearance', []);
				// A tab still in front of the page (one the last flow opened and left there): the flows after it
				// would all fail on what hides them, judged on nothing. One fault, naming them.
				if (seen.hidden) {
					const rest = flows.slice(i).map((f) => f.name);
					problems.push(`another tab stands in front of the page after ${flows[i - 1]?.name ?? 'the start'}; not judged: ${rest.join(', ')}`);
					break;
				}
				if (!seen.reducedMotion) throw Error('The page does not see reduced motion');
				// Not for this device or window (the other layout, a camera it has or lacks, the phone layout
				// on a screen that shows the wide one): said, as its own scenario skips (layers.ts `leftOut`).
				const why = await leftOut(d, c.target, flow, box, true);
				if (why) {
					t.diagnostic(`${flow.name} not run: ${why}`);
					continue;
				}
				await runSteps(d, flow.steps);
			} catch (error) {
				// A flow this device cannot carry out (a tab it cannot follow) is the flows area's skip.
				if (error instanceof Skip || error instanceof Unsupported) {
					t.diagnostic(`${flow.name} not run: ${messageOf(error)}`);
					continue;
				}
				if (fatal(error)) throw error;
				problems.push(`${flow.name}: ${messageOf(error)}`);
			}
		}
		if (problems.length) throw Error(problems.join(' || '));
	}, { timeout: 30 * 60_000 });

	scenario('a touch screen: coarse pointer, no hover', async (_t, c) => {
		const d = c.device;
		if (d.info.touch) skip('A touch screen already: its pages run with a coarse pointer everywhere');
		await apply(d, { pointer: 'coarse' });
		await visit(d, c.site, 'services');
		const coarse = await d.call('media', ['(pointer: coarse)']);
		const hover = await d.call('media', ['(hover: hover)']);
		if (!coarse || hover) throw Error(`The page sees pointer ${coarse ? 'coarse' : 'fine'} and ${hover ? 'hover' : 'no hover'}`);
		const problems: string[] = [];
		for (const route of ROUTES) {
			await visit(d, c.site, route);
			await audit(d, `${route} by touch`).catch((e: unknown) => problems.push(messageOf(e)));
		}
		await openPin(d, c.site);
		await audit(d, 'the dialog by touch').catch((e: unknown) => problems.push(messageOf(e)));
		if (problems.length) throw Error(problems.join(' || '));
	});

	scenario('a mouse: fine pointer with hover', async (_t, c) => {
		const d = c.device;
		if (!d.info.touch) {
			await visit(d, c.site, 'services');
			if (!(await d.call('media', ['(pointer: fine) and (hover: hover)']))) throw Error('A desktop page does not see a fine pointer with hover');
			return;
		}
		skip('A touch screen: the simulators and emulators give the page no mouse');
	});

	scenario('forced colours', async (_t, c) => {
		const d = c.device;
		await apply(d, { forcedColors: true });
		await visit(d, c.site, 'services');
		if (!(await d.call('appearance', [])).forcedColors) throw Error('The page does not see forced colours');
		const problems: string[] = [];
		for (const route of ROUTES) {
			await visit(d, c.site, route);
			await audit(d, `${route} in forced colours`).catch((e: unknown) => problems.push(messageOf(e)));
		}
		await openPin(d, c.site);
		await audit(d, 'the dialog in forced colours').catch((e: unknown) => problems.push(messageOf(e)));
		if (problems.length) throw Error(problems.join(' || '));
	});

	if (c.target.kind === 'android' && c.target.family === 'foldable')
		scenario('foldable half open', async (_t, c) => {
			const d = c.device;
			if (!d.posture) skip('This emulator has no hinge to fold');
			await d.posture.set('half');
			const problems: string[] = [];
			for (const route of ROUTES) {
				await visit(d, c.site, route);
				await audit(d, `${route} half open`).catch((e: unknown) => problems.push(messageOf(e)));
			}
			await openPin(d, c.site);
			await audit(d, 'the dialog half open').catch((e: unknown) => problems.push(messageOf(e)));
			if (problems.length) throw Error(problems.join(' || '));
		});
});
