// Paint failures on every page: fonts that did not load, pictures that loaded without a picture, and a
// page not drawn at all (a picture of the viewport with nothing in a few of the lines of text in view,
// drawn.ts). Same-origin answers of 4xx and 5xx fail every scenario already (the site's errors).
import { pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { drawnPicture, viewportLook } from '../drawn.ts';
import { messageOf } from '../../errors.ts';
import { visit } from '../steps.ts';

area(() => {
	for (const route of ['login', ...pages])
		scenario(`paint ${route}`, async (t, c) => {
			const d = c.device;
			await visit(d, c.site, route, { build: route === 'login' ? 'prod' : 'demo' });
			const { fonts, images } = await d.call('paintFailures', [5000], { timeout: 60_000 });
			const problems = [...fonts.map((f) => `font ${f} did not load`), ...images.map((i) => `picture ${i} is broken`)];
			await drawnPicture(route, (look) => viewportLook(d, c.target.kind === 'desktop', look)).then(
				({ note }) => note && t.diagnostic(note),
				(error: unknown) => problems.push(messageOf(error))
			);
			if (problems.length) throw Error(problems.join(' | '));
		});
});
