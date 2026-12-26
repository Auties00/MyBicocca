// Paint failures on every page: fonts that did not load, and pictures that loaded without a picture.
// Same-origin answers of 4xx and 5xx fail every scenario already (the site's errors).
import { pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { visit } from '../steps.ts';

area(() => {
	for (const route of ['login', ...pages])
		scenario(`paint ${route}`, async (_t, c) => {
			const d = c.device;
			await visit(d, c.site, route, { build: route === 'login' ? 'prod' : 'demo' });
			const { fonts, images } = await d.call('paintFailures', [5000], { timeout: 60_000 });
			const problems = [...fonts.map((f) => `font ${f} did not load`), ...images.map((i) => `picture ${i} is broken`)];
			if (problems.length) throw Error(problems.join(' | '));
		});
});
