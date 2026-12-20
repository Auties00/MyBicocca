// Storage and the service worker: storage lost just before the Nth IndexedDB transaction of the app's
// start (another tab, or the browser, can take it between any two reads); storage blocked, as a
// browser that refuses it does; the service worker's update across a redeploy; and the sign-in page
// opening offline after a warm visit, from the worker's cache.
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../../devices/device.ts';
import type { Site } from '../../site/contract.ts';
import { area, scenario } from '../context.ts';
import { audit, shown, until, visit } from '../steps.ts';
import { messageOf } from '../../errors.ts';

/** Waits until a service worker controls the page; says what became of it when none does. */
async function controlled(d: Device, site: Site) {
	await until(() => d.call('controlled', [], { again: true }), (yes) => yes, 'the service worker to control the page', 90_000, 500).catch(
		async (error: unknown) => {
			const state = await d.call('workerState', [], { again: true }).catch((e: unknown) => messageOf(e));
			throw Error(`${messageOf(error)}: ${JSON.stringify(state)}; worker said ${site.worker.slice(-8).join(', ')}`);
		}
	);
}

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

	scenario('offline after a warm visit', async (_t, c) => {
		const d = c.device;
		const login = c.site.url('prod', 'login');
		// A fresh start with only this page: Safari may run a worker in an older, suspended process of
		// the same site, whose install then never ends.
		await d.reopen(login);
		await controlled(d, c.site);
		// A slow device may still be loading the page: cutting it off there tests something else.
		await shown(d, 'the sign-in page');
		await quiet(c.site);
		c.site.network = 'offline';
		await d.call('go', [login]);
		await delay(1500);
		await until(
			async () => (await d.call('pending', [], { again: true })) === true && (await d.call('seek', [{ css: 'main button', text: 'Inizia' }], { again: true })) === 'found',
			(ok) => ok,
			// The first launch's welcome, its "Inizia" ready to press: the sign-in, whole, with no network.
			'the sign-in page from the cache',
			30_000
		);
		await audit(d, 'offline');
	});

	// The app's worker does not skip waiting: the new one installs beside the old, and takes over once
	// no page of the app is open, as when a student closes the tab and comes back.
	scenario('service worker update across a redeploy', async (t, c) => {
		const d = c.device;
		await visit(d, c.site, 'services');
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
		// Every page of the app closed (the other build's blank page is another origin), then the app again.
		await d.open(c.site.url('prod', '__ci/blank'));
		await d.open(c.site.url('demo', 'elearning'));
		await noted(/activate-(settled|failed)/, 'the new service worker to take over');
		const failed = since().filter((note) => /failed/.test(note));
		if (failed.length) throw Error(`The new service worker failed: ${failed.join(', ')}`);
		await shown(d, 'elearning after the update');
		await controlled(d, c.site);
		await audit(d, 'elearning after the update');
		t.diagnostic(`Worker notes: ${since().join(', ')}`);
	});
});
