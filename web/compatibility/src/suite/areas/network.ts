// The network as students meet it: slow, cut while a page loads, gone altogether, and a page left
// while its code still loads. The site cuts requests only when they reach the network: a page the
// service worker serves from its cache asks for nothing, so wherever the network is cut, a `cut` entry
// in the site's requests proves the scenario tested what it says. The browser's own update check of
// the worker's script does not count: the app never sees it.
import { setTimeout as delay } from 'node:timers/promises';
import type { Site } from '../../site/contract.ts';
import { area, scenario } from '../context.ts';
import { audit, controlled, path, shown, uncontrolled, until, visit, workerless } from '../steps.ts';

/** The browser's own check for a new service worker, which it makes whatever the app does. */
const WORKER_CHECK = / GET \/service-worker\.js(\?|$)/;

/**
 * Fails unless the site cut at least one request of this scenario that the app made. The site's
 * requests carry their scenario's number (`#<n>`), and this scenario has asked for pages, so the
 * newest number is its own.
 */
function cutSomething(site: Site, what: string) {
	const generation = Math.max(0, ...site.requests.map((r) => Number(/^#(\d+)/.exec(r)?.[1] ?? 0)));
	if (!site.requests.some((r) => r.startsWith(`#${generation} `) && / cut /.test(r) && !WORKER_CHECK.test(r)))
		throw Error(`${what}: the site cut no request (a service worker answered everything from its cache), so the network was never tested`);
}

const LINK = 'a[href*="/elearning"]';

area(() => {
	// The app's code is cut the first time it is asked for, as a train's tunnel cuts it. Only a browser
	// that has not cached the code yet asks the network for it: this area runs before any other page of
	// the configuration loads, and this scenario first in it, while the service worker has nothing. (After
	// the slow network's visit, the worker had precached the code: Chrome and Firefox 162 on Android 9
	// to 12 then cut nothing, CI run 50965071702.)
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

	scenario('slow network', async (_t, c) => {
		const d = c.device;
		c.site.network = 'slow';
		await visit(d, c.site, 'services/exams', { timeout: 90_000 });
		await audit(d, 'services/exams on a slow network');
	});

	// Going from page to page needs no network: the service worker keeps every page's code ahead of
	// use (and the browser's cache the code it has run), and the demo's data is the app's own. Reloading
	// does: the worker asks the network for the page first and answers with the kept one only when that
	// fails, so the page's own request is cut. Offline use is the worker's: one that never controls
	// the page fails here, with what became of it.
	// Without a worker (`workerless`), what the app has already loaded is all it has: it must say so,
	// or show it, and stay usable; a reload then is the browser's own error page, not the app's.
	scenario('offline while using the app', async (t, c) => {
		const d = c.device;
		const none = workerless(d);
		await visit(d, c.site, 'services');
		if (none) await uncontrolled(d, c.site, none);
		else await controlled(d, c.site);
		c.site.network = 'offline';
		await d.call('click', [LINK]);
		// The app says it is offline, or shows what it has: either way it stays usable.
		await delay(3000);
		await shown(d, 'the page offline', 30_000);
		if (none) {
			await audit(d, 'offline without a service worker');
			cutSomething(c.site, 'offline while using the app');
			return t.diagnostic(`No reload offline: ${none}`);
		}
		await d.reload();
		await shown(d, 'the page reloaded offline', 30_000);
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
