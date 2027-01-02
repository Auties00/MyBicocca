// Every task from one end to the other, the browser's own back, forward and reload among its steps:
// on desktops at a phone's width and a desktop's (Safari: a desktop window), on phones and tablets in
// their screen configuration. The sign-in flows run on the production build, the rest on the demo;
// and the sign-in, opened with an address to come back to off the site, keeps the page on it. On a few
// targets, signed in on the production build, the tasks that write to the university.
import { flows } from '../../config/scenarios.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario, skip } from '../context.ts';
import { boxes, DESKTOP, named, PHONE, resize, type Box } from '../boxes.ts';
import { layerFits, leftOut } from '../layers.ts';
import { choosesTheme, restoreThemeAfter } from '../settings.ts';
import { bookAndCancel, handIn, signedIn, signIn, writeInForum } from '../signedIn.ts';
import { fatal, until } from '../wait.ts';
import { runSteps } from '../steps.ts';
import { visit } from '../visit.ts';

/**
 * E-Learning's same-tab sign-in, opened with an address of its own to come back to that leads off the
 * site (`/./`, then `//example.com`: a path to the browser's URL parser, another host to a careless
 * check) and no hand-off of the app's saved: the app must not follow it. Watched for a while, then
 * the page must still be one of the site's.
 */
const PHISH = 'login/moodle-remote?state=x&return=%2F.%2F%2Fexample.com%2Fphish';

area((c) => {
	const desktop = c.target.kind !== 'ios' && c.target.kind !== 'android';
	const sizes: (Box | undefined)[] = desktop ? (c.target.browser === 'safari' ? [DESKTOP] : [PHONE, DESKTOP]) : [undefined];
	for (const flow of flows)
		for (const box of sizes) {
			// A flow through the phone layout's own controls is not another layout's to do.
			if (!layerFits(flow, c.target, box)) continue;
			scenario(`flow ${flow.name}${box ? ' ' + box[0] : ''}`, async (_t, c) => {
				const d = c.device;
				if (box && !boxes(d).includes(box)) skip(`This browser's window cannot be ${named(box)}`);
				if (box) await resize(d, box);
				// A theme chosen in the app outlives the scenario (forget() keeps it): it goes back after.
				if (choosesTheme(flow.steps)) restoreThemeAfter();
				c.site.noWindows = flow.noWindows ?? false;
				c.site.remoteBrowserDown = flow.remoteBrowserDown ?? false;
				c.site.faults = flow.faults;
				await visit(d, c.site, flow.route, { build: flow.prod ? 'prod' : 'demo', redirect: flow.redirect });
				// Not for this device or window, as the flows of "reduced motion: flows" are told (layers.ts).
				const why = await leftOut(d, c.target, flow, box, true);
				if (why) skip(why);
				await runSteps(d, flow.steps);
			});
		}

	scenario('the sign-in never sends the page off the site', async (_t, c) => {
		const d = c.device;
		const origin = new URL(c.site.url('prod', '')).origin;
		await d.open(c.site.url('prod', '__ci/blank'));
		await d.call('forget', []);
		await d.open(c.site.url('prod', PHISH));
		// Every address the page is seen at, for 8 s; one it cannot be asked for may be a page off the site.
		for (const end = Date.now() + 8000; Date.now() < end; await delay(250)) {
			let url: string;
			try {
				url = await d.call('url', [], { timeout: 3000 });
			} catch (error) {
				if (fatal(error)) throw error;
				continue;
			}
			if (new URL(url).origin !== origin) throw Error(`The sign-in sent the page to ${url}, off the site (${origin})`);
		}
		await until(
			() => d.call('url', [], { again: true }),
			(url) => new URL(url).origin === origin,
			`the page to be one of the site's (${origin}), not one it was sent to`,
			15_000
		);
	});

	if (signedIn(c.target))
		for (const [name, task] of [
			['an assignment handed in with a file', handIn],
			['a discussion opened in a forum and answered', writeInForum],
			['an appointment booked and cancelled', bookAndCancel]
		] as const)
			scenario(`signed in: ${name}`, async (_t, c) => {
				await signIn(c.device, c.site);
				await task(c.device, c.site);
			});
});
