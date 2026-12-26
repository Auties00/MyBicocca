// Layout shift (CLS through web-vitals) on every page as it loads: over 0.1 fails. Only what the page
// did counts: nothing the suite does comes before the page loads, and where it does (warm visits,
// warm.test.ts) the measure starts after it (`layoutShiftReset`). Browsers that report no layout
// shifts (Firefox, Safari) skip.
import { pages } from '../../config/pages.ts';
import { area, scenario, skip } from '../context.ts';
import { DESKTOP, fits, PHONE, resize } from '../boxes.ts';
import { layoutShift, needsLayoutShifts } from '../shift.ts';
import { visit } from '../steps.ts';

/** Pages laid out differently on a phone from the start: a sheet over the map, one column. */
const PHONE_PAGES = ['map', 'map/U01', 'map/U01/U1-01', 'services/library/4912615d-501b-4c4e-a2a7-ccaec81c5429'];

area(() => {
	for (const route of pages)
		scenario(`layout shift ${route}`, async (t, c) => {
			const d = c.device;
			await needsLayoutShifts(d, c.site);
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await visit(d, c.site, route);
			const value = await layoutShift(d, route, 0);
			if (value > 0) t.diagnostic(`CLS ${value.toFixed(3)}`);
		});
	for (const route of PHONE_PAGES)
		scenario(`layout shift ${route} at a phone's size`, async (t, c) => {
			const d = c.device;
			if (!d.window?.emulated) skip('Phones have their own screen, and real windows no smaller one');
			await needsLayoutShifts(d, c.site);
			await resize(d, PHONE);
			await visit(d, c.site, route);
			const value = await layoutShift(d, route, 0);
			if (value > 0) t.diagnostic(`CLS ${value.toFixed(3)}`);
		});
});
