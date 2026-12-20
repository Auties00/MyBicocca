// The desktop site on phones and tablets (Chrome's and Safari's request for it), and the mobile site
// requested on an iPad, whose Safari asks for the desktop one by default. The pages and the dialog
// must work either way.
import { area, scenario, skip } from '../context.ts';
import { openPin } from '../layers.ts';
import { apply } from '../settings.ts';
import { audit, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

area((c) => {
	const ipad = c.target.kind === 'ios' && c.target.family === 'tablet';
	const runs: [name: string, desktopSite: boolean][] = ipad ? [['the mobile site on an iPad', false], ['the desktop site', true]] : [['the desktop site', true]];
	for (const [name, desktopSite] of runs)
		scenario(name, async (_t, c) => {
			const d = c.device;
			if (d.info.platform === 'desktop') skip('A desktop browser always asks for the desktop site');
			await apply(d, { desktopSite });
			const problems: string[] = [];
			for (const route of ['services', 'calendar?view=week', 'elearning/5101', 'map']) {
				await visit(d, c.site, route);
				await audit(d, route).catch((e: unknown) => problems.push(messageOf(e)));
			}
			await openPin(d, c.site);
			await audit(d, 'the dialog').catch((e: unknown) => problems.push(messageOf(e)));
			if (problems.length) throw Error(problems.join(' || '));
		});
});
