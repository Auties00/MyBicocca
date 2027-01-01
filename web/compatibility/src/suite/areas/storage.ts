// Storage and the service worker: storage lost just before the Nth IndexedDB transaction of the app's
// start (another tab, or the browser, can take it between any two reads); storage blocked, as a
// browser that refuses it does; the service worker's update across a redeploy; and the sign-in page
// opening offline after a warm visit, from the worker's cache.
import { setTimeout as delay } from 'node:timers/promises';
import { area, scenario } from '../context.ts';
import { Problems } from '../problems.ts';
import { audit } from '../check.ts';
import { keptOffline, uncontrolled, workerless } from '../worker.ts';
import { onceFree } from '../press.ts';
import { shown, visit } from '../visit.ts';
import { until } from '../wait.ts';
import { closed, eitherWorker, forgottenThenLeft, inCharge, newVersion, quiet, redeployedWithoutWorker, samePage } from '../redeploy.ts';

/** How the message for storage that does not answer begins; what the page is asked for is cut short. */
const UNREADABLE = 'MyBicocca non riesce a leggere i dati salvati in questo browser.';

area(() => {
	for (const lose of [1, 2, 3, 5, 8])
		scenario(`storage lost before use ${lose}`, async (_t, c) => {
			const d = c.device;
			c.site.loseStorage = lose;
			await visit(d, c.site, 'services');
			await audit(d, `services, storage lost before use ${lose}`);
		});

	// The wait for storage ends whatever the browser does: with the message and its button, never a blank
	// page, nor one that takes the student for signed out. Once storage answers, the button opens the app.
	scenario('storage that never answers', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, 'services');
		c.site.silentStorage = true;
		await d.reload();
		const { errors } = await until(
			() => d.call('states', [], { again: true }),
			(state) => state.errors.length > 0,
			'the message for storage that does not answer',
			30_000
		);
		if (!errors.some((e) => e.includes(UNREADABLE))) throw Error(`The page says something else: ${errors.join(' | ')}`);
		await audit(d, 'the message for storage that does not answer');
		c.site.silentStorage = undefined;
		// A real press: the button loads the page again, and a click asked of the page itself could lose its answer with it.
		await onceFree(() => d.press({ css: 'main [role=alert] button' }));
		await until(() => d.call('states', [], { again: true }), (state) => state.errors.length === 0, 'the message to go', 30_000);
		await shown(d, 'services, once storage answers', 30_000);
	});

	scenario('storage blocked', async (_t, c) => {
		const d = c.device;
		c.site.blockStorage = true;
		const problems = new Problems();
		for (const route of ['services', 'calendar?view=week', 'settings/appearance']) {
			await problems.of(() => visit(d, c.site, route));
			await problems.of(() => audit(d, `${route} with storage blocked`));
		}
		problems.judge();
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

	// The student closes the app and opens it again: the new version, with its worker in charge.
	// Without a worker (`workerless`) a redeploy reaches the page with its next load.
	scenario('service worker update across a redeploy', async (t, c) => {
		const none = workerless(c.device);
		if (none) return redeployedWithoutWorker(t, c, none);
		const update = await newVersion(c);
		await closed(t, c, update);
		await forgottenThenLeft(t, c, update);
		await inCharge(t, c, update);
	});

	// A phone on a stalled network: the old worker still waits for the files it fetches ahead for
	// offline use when the app closes. A worker with work under way stays, so the new one would wait
	// behind a download that may never end.
	scenario('service worker update while a download hangs', async (t, c) => {
		const update = await newVersion(c, /\/immutable\/bundles\/(pages|media)/);
		await closed(t, c, update);
		await forgottenThenLeft(t, c, update);
		await inCharge(t, c, update);
	});

	// The student follows a link out of the app and comes back in the same tab. The browser may keep the
	// page left in its back-forward cache, still held by the old worker, which then stays in charge for
	// as long as the browser likes (Firefox 162: over a minute, with no client listed). So either worker
	// may be in charge here. What must hold: the app opens as the new version, and with no network as
	// one version, whole. And the old worker must not stay for good: closed after that, the app is the
	// new worker's.
	scenario('service worker update after leaving in the same tab', async (t, c) => {
		const d = c.device;
		const update = await newVersion(c, undefined, true);
		const away = c.site.url('prod', '__ci/blank');
		await d.open(away);
		await until(() => d.call('url', [], { again: true }), (url) => samePage(url, away), "the other build's blank page");

		await eitherWorker(t, c, update, 'after coming back');

		await closed(t, c, update);
		await inCharge(t, c, update);
	});
});
