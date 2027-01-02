// Paint failures on every page: fonts that did not load, pictures that loaded without a picture, and a
// page not drawn at all (a picture of the viewport with nothing in a few of the lines of text in view,
// drawn.ts). Same-origin answers of 4xx and 5xx fail every scenario already (the site's errors).
import { pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { drawnPicture, viewportLook } from '../drawn.ts';
import { Problems } from '../problems.ts';
import { visit } from '../visit.ts';

area(() => {
	for (const route of ['login', ...pages])
		scenario(`paint ${route}`, async (t, c) => {
			const d = c.device;
			await visit(d, c.site, route, { build: route === 'login' ? 'prod' : 'demo' });
			const { fonts, images } = await d.call('paintFailures', [5000], { timeout: 60_000 });
			const problems = new Problems(' | ');
			problems.add(...fonts.map((f) => `font ${f} did not load`), ...images.map((i) => `picture ${i} is broken`));
			await problems.of(async () => {
				const { note } = await drawnPicture(route, (look) => viewportLook(d, c.target.kind === 'desktop', look));
				if (note) t.diagnostic(note);
			});
			problems.judge();
		});
});
