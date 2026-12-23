// Storage and the service worker: storage lost just before the Nth IndexedDB transaction of the app's
// start (another tab, or the browser, can take it between any two reads); storage blocked, as a
// browser that refuses it does; the service worker's update across a redeploy; and the sign-in page
// opening offline after a warm visit, from the worker's cache.
import { setTimeout as delay } from 'node:timers/promises';
import type { Site } from '../../site/contract.ts';
import { area, scenario } from '../context.ts';
import { audit, controlled, keptOffline, shown, uncontrolled, until, visit, workerless } from '../steps.ts';
import { messageOf } from '../../errors.ts';

/** Waits until the university stand-in has had no question for a while: the page has all its code. */
async function quiet(site: Site) {
	let asked = site.answers;
	let since = Date.now();
	await until(
		async () => {
			if (asked !== site.answers) since = Date.now();
			asked = site.answers;
			return Date.now() - since > 2500;
		},
		(still) => still,
		'the last of the page\u2019s requests',
		45_000,
		250
	);
}

/** Whether two addresses name the same page of the same build (origin and path). */
const samePage = (a: string, b: string) => {
	const [x, y] = [new URL(a), new URL(b)];
	return x.origin === y.origin && x.pathname === y.pathname;
};

area(() => {
	for (const lose of [1, 2, 3, 5, 8])
		scenario(`storage lost before use ${lose}`, async (_t, c) => {
			const d = c.device;
			c.site.loseStorage = lose;
			await visit(d, c.site, 'services');
			await audit(d, `services, storage lost before use ${lose}`);
		});

	scenario('storage blocked', async (_t, c) => {
		const d = c.device;
		c.site.blockStorage = true;
		const problems: string[] = [];
		for (const route of ['services', 'calendar?view=week', 'settings/appearance']) {
			await visit(d, c.site, route).catch((e: unknown) => problems.push(messageOf(e)));
			await audit(d, `${route} with storage blocked`).catch((e: unknown) => problems.push(messageOf(e)));
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	// Offline once the worker keeps the whole app, which it says (the page itself may not have been
	// loaded through it: the browser's own cache could hide what the worker lacks until then).
	scenario('offline after a warm visit', async (t, c) => {
		const d = c.device;
		const login = c.site.url('prod', 'login');
		// A fresh start with only this page: Safari may run a worker in an older, suspended process of
		// the same site, whose install then never ends.
		await d.reopen(login);
		// Without a worker (`workerless`) nothing is kept for offline: the app works, and says nothing
		// wrong, without one.
		const none = workerless(d);
		if (none) {
			await uncontrolled(d, c.site, none);
			await shown(d, 'the sign-in page');
			await audit(d, 'the sign-in page without a service worker');
			return t.diagnostic(`Nothing to load offline: ${none}`);
		}
		await keptOffline(d, c.site, 'prod');
		// A slow device may still be loading the page: cutting it off there tests something else.
		await shown(d, 'the sign-in page');
		await quiet(c.site);
		const online = await d.call('documentId', []);
		c.site.network = 'offline';
		await d.call('go', [login]);
		await delay(1500);
		await until(
			async () =>
				(await d.call('documentId', [], { again: true })) !== online &&
				(await d.call('pending', [], { again: true })) === true &&
				(await d.call('seek', [{ css: 'main button', text: 'Inizia' }], { again: true })) === 'found',
			(ok) => ok,
			// A new load of the sign-in, with the first launch's welcome, its "Inizia" ready to press:
			// the sign-in, whole, from the cache with no network, not the page that was already there.
			'the sign-in page loaded again from the cache',
			30_000
		);
		await audit(d, 'offline');
	});

	// The app's worker does not skip waiting: the new one installs beside the old, and takes over once
	// no page of the app is open, as when a student closes the tab and comes back. A page of the app
	// left for another in the same tab is not closed: Firefox keeps the last few in its back-forward
	// cache, each still held by the old worker, which then never gives way. So the tab starts afresh
	// with the app's page alone in its history, and that page is replaced when it is left.
	scenario('service worker update across a redeploy', async (t, c) => {
		const d = c.device;
		const services = c.site.url('demo', 'services');
		await d.reopen(c.site.url('demo', '__ci/blank'));
		await d.call('forget', []);
		await d.call('go', [services, true]);
		await until(() => d.call('url', [], { again: true }), (url) => samePage(url, services), 'the services page in place of the blank one');
		await shown(d, 'services');
		// Without a worker (`workerless`) a redeploy reaches the page with its next load: the app
		// works, and says nothing wrong, with the new build and no worker.
		const none = workerless(d);
		if (none) {
			await uncontrolled(d, c.site, none);
			await c.site.redeploy();
			await d.reload();
			await shown(d, 'services after the redeploy');
			await audit(d, 'services after the redeploy, without a service worker');
			return t.diagnostic(`No worker to update: ${none}`);
		}
		await controlled(d, c.site);
		await quiet(c.site);
		const before = c.site.worker.length;
		const since = () => c.site.worker.slice(before);
		const noted = (what: RegExp, wait: string) =>
			until(async () => since().some((note) => what.test(note)), (done) => done, wait, 120_000, 500).catch((error: unknown) => {
				throw Error(`${messageOf(error)}; the worker said: ${since().join(', ') || 'nothing'}`);
			});
		await c.site.redeploy();
		// The browser looks for a new worker on a navigation; the page goes on with the old one.
		await d.reload();
		await shown(d, 'services after the redeploy');
		await noted(/install-(settled|failed)/, 'the new service worker to install');
		// Every page of the app closed (the other build's blank page is another origin, in the app's
		// place): the new worker takes over then, before the app opens again. Opened at once, the app's next page could be
		// given to the old worker while the browser has yet to activate the new one (it does so
		// asynchronously once the last page has gone), and would then hold the old one in place.
		const away = c.site.url('prod', '__ci/blank');
		await d.call('go', [away, true]);
		await until(() => d.call('url', [], { again: true }), (url) => samePage(url, away), "the other build's blank page in place of the app's");
		await noted(/activate-(settled|failed)/, 'the new service worker to take over once no page of the app is open');
		await d.open(c.site.url('demo', 'elearning'));
		const failed = since().filter((note) => /failed/.test(note));
		if (failed.length) throw Error(`The new service worker failed: ${failed.join(', ')}`);
		await shown(d, 'elearning after the update');
		await controlled(d, c.site);
		await audit(d, 'elearning after the update');
		// The new version is whole, and opens a page not seen since the update with no network.
		await keptOffline(d, c.site, 'demo');
		await quiet(c.site);
		c.site.network = 'offline';
		await d.open(c.site.url('demo', 'services/exams'));
		await shown(d, 'services/exams offline after the update');
		await audit(d, 'services/exams offline after the update');
		t.diagnostic(`Worker notes: ${since().join(', ')}`);
	});
});
