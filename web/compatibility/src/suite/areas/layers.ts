// Every layer (dialog, sheet, menu, popover, viewer) at every configuration: opened as a student
// opens it, audited with the bars folded, its lowest control proven drawn where it can be pressed (not
// under a browser bar), and closed again as the device's user closes it. On desktops at a phone, a
// phone turned and a desktop window (Safari: a tablet and a desktop window); on phones and tablets in
// their screen configuration.
import { layers } from '../../config/scenarios.ts';
import { area, scenario, skip } from '../context.ts';
import { boxes, DESKTOP, LANDSCAPE, named, PHONE, resize, SHORT_TABLET, type Box } from '../boxes.ts';
import { besideItsAnchor, closeLayer, layerFits, leftOut, openLayer } from '../layers.ts';
import { audit, onceFree } from '../steps.ts';

area((c) => {
	// Decided before the device starts: the kind of target says which sizes exist.
	const desktop = c.target.kind !== 'ios' && c.target.kind !== 'android';
	const safari = desktop && c.target.browser === 'safari';
	const sizes: (Box | undefined)[] = desktop ? (safari ? [SHORT_TABLET, DESKTOP] : [PHONE, LANDSCAPE, DESKTOP]) : [undefined];
	for (const layer of layers)
		for (const box of sizes) {
			// Layers for another layout are not this configuration's to open.
			if (!layerFits(layer, c.target, box)) continue;
			scenario(`layer ${layer.name}${box ? ' ' + named(box) : ''}`, async (t, c) => {
				const d = c.device;
				if (box && !boxes(d).includes(box)) skip(`This browser's window cannot be ${named(box)}`);
				if (box) await resize(d, box);
				const why = await leftOut(d, c.target, layer, box);
				if (why) skip(why);
				await openLayer(d, c.site, layer);
				const misplaced = await besideItsAnchor(d, layer);
				if (misplaced) throw Error(misplaced);
				await audit(d, `${layer.name} open`);
				const lowest = await d.call('lowest', []);
				// Proven drawn where a finger or the mouse reaches it: found in a screenshot on phones.
				if (lowest) await onceFree(() => d.locate({ css: lowest }));
				const unclosable = await closeLayer(d, layer);
				if (unclosable) t.diagnostic(`Not closed: ${unclosable}`);
			});
		}
});
