// The desktop site on phones and tablets (Chrome's and Safari's request for it), and the mobile site
// requested on an iPad, whose Safari asks for the desktop one by default, and on an Android tablet or
// foldable whose browser does (Firefox 152: its other scenarios run on the desktop site, as a student
// gets it). The pages and the dialog must work either way.
import { area, scenario, skip } from '../context.ts';
import { openPin } from '../layers.ts';
import { apply } from '../settings.ts';
import { audit, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

area((c) => {
	const ipad = c.target.kind === 'ios' && c.target.family === 'tablet';
	const large = c.target.kind === 'android' && c.target.family !== 'phone';
	const runs: [name: string, desktopSite: boolean][] = ipad
		? [['the mobile site on an iPad', false], ['the desktop site', true]]
		: large
			? [['the mobile site where the browser asks for the desktop one', false], ['the desktop site', true]]
			: [['the desktop site', true]];
	for (const [name, desktopSite] of runs)
		scenario(name, async (_t, c) => {
			const d = c.device;
			if (d.info.platform === 'desktop') skip('A desktop browser always asks for the desktop site');
			// An app's WebView has no menu of its own, so nothing that could ask for the desktop site
			// (android-32-phone-webview-1, CI run 51774613083: "webview shows no menu button").
			if (d.info.browser === 'webview') skip(`An app's WebView has no menu to ask for the desktop site with`);
			// The reset left the site the browser asks for by its own default.
			if (large && !desktopSite && !(await d.call('asksDesktop', [], { again: true })))
				skip(`${d.info.browser} asks for the mobile site here by default: every other scenario runs on it`);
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
