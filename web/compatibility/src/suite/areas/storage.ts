// Storage and the service worker: storage lost just before the Nth IndexedDB transaction of the app's
// start (another tab, or the browser, can take it between any two reads); storage blocked, as a
// browser that refuses it does; the service worker's update across a redeploy; and the sign-in page
// opening offline after a warm visit, from the worker's cache.
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Site } from '../../site/contract.ts';
import { area, scenario, skip, type Running } from '../context.ts';
import { audit, controlled, deployed, keptOffline, shown, uncontrolled, until, visit, workerless } from '../steps.ts';
import { messageOf } from '../../errors.ts';

/** How long the app stays closed, at most, before it opens again: a new worker mostly needs under 20 s. */
const CLOSED_FOR = 30_000;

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

	scenario('service worker update across a redeploy', updated);

	// A phone on a stalled network: the old worker still waits for the files it fetches ahead for
	// offline use when the app closes. A worker with work under way stays, so the new one would wait
	// behind a download that may never end.
	scenario('service worker update while a download hangs', (t, c) =>
		updated(t, c, /\/immutable\/bundles\/(pages|media)/)
	);
});

/**
 * A new version arrives while the app is open, and is in charge once the app has been closed and
 * opened again, one time. With `held`, the old version's downloads of these files get no answer.
 *
 * The app's worker does not skip waiting: the new one installs beside the old, and takes over once
 * no page of the app is open, as when a student closes the tab and comes back. That can be before the
 * app opens again or just as it does: a browser that has stopped the waiting worker for being idle
 * starts it only then. So the scenario closes the app, opens it, and looks at what is in charge.
 */
async function updated(t: TestContext, c: Running, held?: RegExp) {
	const d = c.device;
	const none = workerless(d);
	if (none && held) skip(`No worker to update: ${none}`);
	const services = c.site.url('demo', 'services');
	// A page of the app left for another in the same tab is not closed: Firefox keeps the last few in
	// its back-forward cache, each still held by the old worker, which then never gives way. So the tab
	// starts afresh with the app's page alone in its history, and that page is replaced when it is left.
	await d.reopen(c.site.url('demo', '__ci/blank'));
	await d.call('forget', []);
	if (held) {
		// A first visit: a version whose files were all kept before would have nothing to fetch. The
		// worker is gone once no page has it, so the tab leaves the build before the app opens.
		await d.call('dropWorker', []);
		await d.open(c.site.url('prod', '__ci/blank'));
	}
	c.site.hold = held;
	await d.call('go', [services, true]);
	await until(() => d.call('url', [], { again: true }), (url) => samePage(url, services), 'the services page in place of the blank one');
	await shown(d, 'services');
	// Without a worker (`workerless`) a redeploy reaches the page with its next load: the app
	// works, and says nothing wrong, with the new build and no worker.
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
	if (held)
		await until(async () => c.site.holding, (count) => count > 0, 'the old version to fetch ahead for offline use', 60_000, 250);

	const since = c.site.listenToWorker();
	const said = () => `the worker said: ${since().join(', ') || 'nothing'}`;
	const noted = (what: RegExp) => since().some((note) => what.test(note));
	await c.site.redeploy();
	const version = await deployed(c.site, 'demo');
	// The browser looks for a new worker on a navigation; the page goes on with the old one.
	await d.reload();
	await shown(d, 'services after the redeploy');
	await until(async () => noted(/install-(settled|failed)/), (done) => done, 'the new service worker to install', 120_000, 500).catch(
		(error: unknown) => {
			throw Error(`${messageOf(error)}; ${said()}`);
		}
	);

	// The app closed: the other build's blank page, of another origin, in its place, and the browser
	// left running. Some time passes before the app opens again. Opened at once, its page could be
	// given to the old worker while the browser has yet to put the new one in charge, which it does a
	// moment after the last page has gone.
	const away = c.site.url('prod', '__ci/blank');
	await d.call('go', [away, true]);
	await until(() => d.call('url', [], { again: true }), (url) => samePage(url, away), "the other build's blank page in place of the app's");
	const closed = Date.now();
	while (!noted(/activate-(settled|failed)/) && Date.now() - closed < CLOSED_FOR) await delay(250);
	t.diagnostic(
		noted(/activate-settled/)
			? `The new worker took over ${Date.now() - closed} ms after the app closed`
			: 'The new worker had not taken over when the app opened again'
	);

	// Opened once, and not reloaded: this very page is the new version, with the new worker in charge.
	await d.open(c.site.url('demo', 'elearning'));
	const opened = await d.call('documentId', [], { again: true });
	await until(
		async () => noted(/activate-(settled|failed)/),
		(done) => done,
		'the new service worker to be in charge of the app opened again',
		20_000,
		250
	).catch(async (error: unknown) => {
		const state = await d.call('workerState', [], { again: true }).catch((e: unknown) => messageOf(e));
		throw Error(`${messageOf(error)}: ${JSON.stringify(state)}; ${said()}`);
	});
	c.site.hold = undefined;
	const failed = since().filter((note) => /failed/.test(note));
	if (failed.length) throw Error(`The new service worker failed: ${failed.join(', ')}`);
	await shown(d, 'elearning after the update');
	await controlled(d, c.site);
	const page = await d.call('pageVersion', []);
	if (page !== version) throw Error(`The app opened again is version ${page || 'unknown'}, not ${version}; ${said()}`);
	if ((await d.call('documentId', [])) !== opened) throw Error('The app opened again loaded a second time');
	await audit(d, 'elearning after the update');

	// The new version is whole, and opens a page not seen since the update with no network.
	await keptOffline(d, c.site, 'demo');
	await quiet(c.site);
	c.site.network = 'offline';
	await d.open(c.site.url('demo', 'services/exams'));
	await shown(d, 'services/exams offline after the update');
	await audit(d, 'services/exams offline after the update');
	t.diagnostic(`Worker notes: ${since().join(', ')}`);
}
