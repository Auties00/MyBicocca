// The app in English: the sign-in page and every page with no Italian interface string left (the
// browser's language set to English through the page's navigator, as the app follows the system), and
// pages in English and dark (the app's theme put back when each ends),
// without motion, on denser screens, audited and checked with axe.
import { pages } from '../../config/pages.ts';
import { area, scenario } from '../context.ts';
import { boxes, DESKTOP, fits, resize } from '../boxes.ts';
import { apply, storeTheme } from '../settings.ts';
import { audit, axeFailures, visit } from '../steps.ts';

area(() => {
	for (const route of ['login', ...pages])
		scenario(`english ${route}`, async (_t, c) => {
			const d = c.device;
			c.site.language = 'en';
			if (fits(d, DESKTOP)) await resize(d, DESKTOP);
			await visit(d, c.site, route, { build: route === 'login' ? 'prod' : 'demo' });
			const { lang, italian } = await d.call('englishUi', [], { timeout: 60_000 });
			const problems: string[] = [];
			if (!/^en\b/.test(lang)) problems.push(`The page's language is ${lang || 'not set'}, not English`);
			if (italian.length) problems.push(`Italian left: ${italian.join(', ')}`);
			if (problems.length) throw Error(problems.join(' | '));
		});

	for (const [i, route] of ['calendar?view=week', 'services', 'elearning/5101', 'settings/security', 'map', 'services/mensa'].entries())
		scenario(`english dark ${route}`, async (t, c) => {
			const d = c.device;
			c.site.language = 'en';
			// Dark and without motion, where the browser can be set (Safari on macOS cannot: the app's own
			// theme stands in for the scheme there, and motion is not checked).
			if (d.apply) await apply(d, { colorScheme: 'dark', reducedMotion: true });
			// Phones show their own density; desktops alternate a phone and a desktop window at 1.5, 2 and 3.
			const sizes = boxes(d);
			const box = i % 2 ? sizes[0] : sizes.at(-1);
			if (box && d.window) await resize(d, box, [1.5, 2, 3][i % 3]);
			await storeTheme(d, c.site, 'dark');
			await visit(d, c.site, route);
			const seen = await d.call('appearance', []);
			const wanted = { lang: 'en', theme: 'dark', reducedMotion: !!d.apply };
			if (!/^en\b/.test(seen.lang) || seen.theme !== 'dark' || (wanted.reducedMotion && !seen.reducedMotion))
				throw Error(`The page shows ${JSON.stringify(seen)}, not ${JSON.stringify(wanted)}`);
			await audit(d, 'english dark');
			const fails = await axeFailures(d, t, `${route} in English, dark`);
			if (fails.length) throw Error('axe: ' + fails.join(' | '));
		});
});
