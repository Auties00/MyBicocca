// Error and empty states with the university stand-in's edge cases: no data at all, a great deal of
// it, and very long names. No page may show an error (an ErrorState or `role=alert`: the demo has
// every answer it needs), empty pages show their empty state, and every layout holds.
import type { Target } from '../../config/schema.ts';
import type { Fixture } from '../../page/options.ts';
import { area, scenario } from '../context.ts';
import { audit, fatal, path, runSteps, shown, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

const ROUTES = [
	'calendar?view=week',
	'calendar?view=month',
	'elearning',
	'elearning/5101',
	'services/exams',
	'services/results',
	'services/fees',
	'services/deadlines',
	'profile/exams',
	'services/library',
	'services/library/libraries',
	'services/library/bookings'
];
const FIXTURES: Fixture[] = ['empty', 'huge', 'long-names'];

/**
 * Where "fixture empty" runs last: with Chrome on Android 9 the emulator's renderer crashed (segfault in
 * RenderThread) when the empty week page was photographed, and the emulator went with it (CI runs 51976516744
 * and 52051706632), before it drew through ANGLE there (devices/android/drawing.ts). Last of the target's last
 * part, a loss there costs that scenario alone, which fails by name.
 */
export const emptyLast = (target: Target) => target.kind === 'android' && target.api === '28' && target.browser === 'chrome';

area(() => {
	for (const fixture of FIXTURES)
		scenario(`fixture ${fixture}`, async (t, c) => {
			const d = c.device;
			c.site.fixture = fixture;
			const problems: string[] = [];
			const empty: string[] = [];
			for (const route of ROUTES) {
				try {
					await visit(d, c.site, route, { timeout: 90_000, redirect: true });
					// An account with several careers picks one first, as its student does.
					if ((await path(d)) === '/login/career') {
						await runSteps(d, [
							{ do: 'press', css: 'form .careers label' },
							{ do: 'press', css: 'form .actions button[type=submit]' },
							{ do: 'at', path: '^/(calendar|elearning|services|profile|settings|map)' }
						]);
						await d.open(c.site.url('demo', route));
						await shown(d, route, 90_000);
					}
					const at = await path(d);
					const wanted = new URL(c.site.url('demo', route)).pathname;
					if (at !== wanted) throw Error(`${route}: the ${fixture} account was sent to ${at}`);
					if (fixture === 'empty') {
						const { empties } = await d.call('states', [], { again: true });
						if (empties.length) empty.push(`${route}: ${empties.join(', ')}`);
					}
					await audit(d, `${route} with ${fixture}`);
				} catch (error) {
					if (fatal(error)) throw error;
					problems.push(messageOf(error));
				}
			}
			if (empty.length) t.diagnostic(`Empty states: ${empty.join(' | ')}`);
			if (fixture === 'empty' && !empty.length) problems.push('No page showed an empty state with no data');
			if (problems.length) throw Error(problems.join(' || '));
		}, { last: fixture === 'empty' ? emptyLast : undefined });
});
