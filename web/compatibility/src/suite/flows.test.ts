// Every task from one end to the other, the browser's own back, forward and reload among its steps:
// on desktops at a phone's width and a desktop's (Safari: a desktop window), on phones and tablets in
// their screen configuration. The sign-in flows run on the production build, the rest on the demo.
import { flows } from '../config/scenarios.ts';
import { area, scenario, skip } from './context.ts';
import { boxes, choosesTheme, DESKTOP, named, PHONE, resize, restoreThemeAfter, runSteps, visit, type Box } from './steps.ts';

area((c) => {
	const desktop = c.target.kind !== 'ios' && c.target.kind !== 'android';
	const sizes: (Box | undefined)[] = desktop ? (c.target.browser === 'safari' ? [DESKTOP] : [PHONE, DESKTOP]) : [undefined];
	for (const flow of flows)
		for (const box of sizes)
			scenario(`flow ${flow.name}${box ? ' ' + box[0] : ''}`, async (_t, c) => {
				const d = c.device;
				if (box && !boxes(d).includes(box)) skip(`This browser's window cannot be ${named(box)}`);
				if (box) await resize(d, box);
				// A theme chosen in the app outlives the scenario (forget() keeps it): it goes back after.
				if (choosesTheme(flow.steps)) restoreThemeAfter();
				await visit(d, c.site, flow.route, { build: flow.prod ? 'prod' : 'demo', redirect: flow.redirect });
				await runSteps(d, flow.steps);
			});
});
