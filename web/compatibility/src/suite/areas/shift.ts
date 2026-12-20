// Layout shift (CLS through web-vitals) on every page as it loads: over 0.1 fails. Only what the page
// did counts: nothing the suite does comes before the page loads, and where it does (warm visits,
// warm.test.ts) the measure starts after it (`layoutShiftReset`). Browsers that report no layout
// shifts (Firefox, Safari) skip.
import { pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { DESKTOP, fits, resize } from '../boxes.ts';
import { layoutShift } from '../shift.ts';
import { visit } from '../steps.ts';

area(() => {
	for (const route of pages)
		scenario(`layout shift ${route}`, async (t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await visit(d, c.site, route);
			const value = await layoutShift(d, route, 0);
			if (value > 0) t.diagnostic(`CLS ${value.toFixed(3)}`);
		});
});
