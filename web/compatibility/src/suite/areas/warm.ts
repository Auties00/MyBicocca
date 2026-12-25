// Warm visits: a page opened again with what the first visit left (the service worker, caches,
// storage) shows its content, lays out, and does not shift more than a cold visit may.
import { area, scenario, Skip } from '../context.ts';
import { DESKTOP, fits, resize } from '../boxes.ts';
import { layoutShift } from '../shift.ts';
import { audit, shown, visit } from '../steps.ts';

area(() => {
	for (const route of ['calendar?view=week', 'services', 'elearning/5101', 'map', 'settings', 'services/exams'])
		scenario(`warm visit ${route}`, async (t, c) => {
			const d = c.device;
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await visit(d, c.site, route);
			// The page again, with nothing forgotten: as a student opening it a second time.
			await d.open(c.site.url('demo', '__ci/blank'));
			await d.open(c.site.url('demo', route));
			await shown(d, `${route} again`);
			// Before the audit, which scrolls the page to fold a phone's bars: what follows is no shift of its own.
			const value = await layoutShift(d, `${route} warm`, 0).catch((e: unknown) => {
				if (!(e instanceof Skip)) throw e;
				t.diagnostic(e.message);
				return 0;
			});
			if (value > 0) t.diagnostic(`CLS ${value.toFixed(3)} warm`);
			await audit(d, `${route} warm`);
		});
});
