// The network as students meet it: slow, cut while a page loads, gone altogether, and a page left
// while its code still loads. The site cuts requests only when they reach the network: a page the
// service worker serves from its cache asks for nothing, so wherever the network is cut, a `cut` entry
// in the site's requests proves the scenario tested what it says.
import { setTimeout as delay } from 'node:timers/promises';
import type { Site } from '../../site/contract.ts';
import { area, scenario } from '../context.ts';
import { audit, path, shown, until, visit } from '../steps.ts';

/**
 * Fails unless the site cut at least one request of this scenario. The site's requests carry their
 * scenario's number (`#<n>`), and this scenario has asked for pages, so the newest number is its own.
 */
function cutSomething(site: Site, what: string) {
	const generation = Math.max(0, ...site.requests.map((r) => Number(/^#(\d+)/.exec(r)?.[1] ?? 0)));
	if (!site.requests.some((r) => r.startsWith(`#${generation} `) && / cut /.test(r)))
		throw Error(`${what}: the site cut no request (a service worker answered everything from its cache), so the network was never tested`);
}

const LINK = 'a[href*="/elearning"]';

area(() => {
	scenario('slow network', async (_t, c) => {
		const d = c.device;
		c.site.network = 'slow';
		await visit(d, c.site, 'services/exams', { timeout: 90_000 });
		await audit(d, 'services/exams on a slow network');
	});

	// The app's code is cut the first time it is asked for, as a train's tunnel cuts it. Only a browser
	// that has not cached the code yet asks the network for it: this area runs before any other page of
	// the configuration loads, while the service worker has nothing.
	scenario('interrupted network', async (_t, c) => {
		const d = c.device;
		c.site.network = 'flaky';
		await d.open(c.site.url('demo', '__ci/blank'));
		await d.call('forget', []);
		await d.open(c.site.url('demo', 'services'));
		// The app reloads once when its start fails to load, and then shows the page.
		await shown(d, 'services after its code was cut', 90_000);
		await d.call('click', [LINK]);
		await delay(1500);
		c.site.network = 'ok';
		cutSomething(c.site, 'interrupted network');
		await visit(d, c.site, 'elearning');
		await audit(d, 'elearning after the interruption');
	});

	scenario('offline while using the app', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, 'services');
		c.site.network = 'offline';
		await d.call('click', [LINK]);
		// The app says it is offline, or shows what it has: either way it stays usable.
		await delay(3000);
		await shown(d, 'the page offline', 30_000);
		await audit(d, 'offline');
		cutSomething(c.site, 'offline while using the app');
	});

	scenario('leaving a page while it loads', async (_t, c) => {
		const d = c.device;
		// Safari and Firefox fail the code still loading. The app must not reload and undo the click.
		await visit(d, c.site, 'services');
		c.site.network = 'slow';
		await d.call('click', [LINK]);
		const target = c.site.url('prod', 'login');
		await d.call('go', [target]);
		await delay(5000);
		await until(() => d.call('url', [], { again: true }), (u) => u === target, 'the sign-in page to stay', 10_000).catch(async () => {
			throw Error(`Leaving the page was undone: the browser is at ${await path(d)}`);
		});
	});
});
