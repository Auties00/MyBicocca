// The width sweep: every page (this shard's share of them) at each width from 320 to 3840 pixels, in a
// frame the page's bundle resizes a pixel at a time; nothing may overflow, no heading word may split,
// no column may stand empty, what a course or CoffeecApp is opened for keeps a least width, and the
// PIN dialog's buttons must stay inside. First the sweep proves it sees a page that is broken
// on purpose (/__ci/wide, broken from 480 to 498 pixels). Only sweep targets run this file.
import { area, scenario } from '../context.ts';
import { runSteps } from '../steps.ts';
import { visit } from '../visit.ts';
import { FROM, ranges, share, TO } from '../widths.ts';

area((c) => {
	if (c.target.kind !== 'sweep') return;
	const { shard, count } = c.target;

	scenario('the sweep sees a broken page', async (_t, c) => {
		const d = c.device;
		await d.open(c.site.url('demo', '__ci/blank'));
		const found = await d.call('sweep', [{ route: '/__ci/wide', from: 480, to: 520 }], { timeout: 120_000 });
		if ('error' in found) throw Error(found.error);
		const [first, last] = [found.bad[0]?.[0], found.bad.at(-1)?.[0]];
		if (first !== 480 || last !== 498) throw Error(`Saw ${first}-${last}, not 480-498`);
	});

	for (const { route, first, press, least } of share(shard, count))
		scenario(
			`widths ${route}${press ? ' with a dialog' : first ? ' in use' : ''}`,
			async (_t, c) => {
				const d = c.device;
				if (first) {
					await visit(d, c.site, route);
					await runSteps(d, first);
					await d.open(c.site.url('demo', '__ci/blank'));
				} else {
					await d.open(c.site.url('demo', '__ci/blank'));
					await d.call('forget', []);
				}
				const found = await d.call('sweep', [{ route: '/' + route, from: FROM, to: TO, ...(press && { press }), ...(least && { least }) }], { timeout: 25 * 60_000 });
				if ('error' in found) throw Error(found.error);
				if (found.widths !== TO - FROM + 1) throw Error('Not every width was tried');
				if (found.bad.length) throw Error(ranges(found.bad).join(', '));
			},
			{ timeout: 30 * 60_000 }
		);
});
