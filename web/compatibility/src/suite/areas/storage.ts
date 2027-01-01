// Storage and the service worker: storage lost just before the Nth IndexedDB transaction of the app's
// start (another tab, or the browser, can take it between any two reads); storage blocked, as a
// browser that refuses it does; the service worker's update across a redeploy; and the sign-in page
// opening offline after a warm visit, from the worker's cache.
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type { Site } from '../../site/contract.ts';
import { area, scenario, skip, type Running } from '../context.ts';
import { audit, controlled, deployed, keptOffline, onceFree, shown, uncontrolled, until, visit, workerless } from '../steps.ts';
import { messageOf } from '../../errors.ts';
import { apply } from '../settings.ts';
import { below } from '../../config/ios.ts';
import { firefoxKeptOld } from '../firefoxWaiting.ts';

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
		const problems: string[] = [];
		for (const route of ['services', 'calendar?view=week', 'settings/appearance']) {
			await visit(d, c.site, route).catch((e: unknown) => problems.push(messageOf(e)));
			await audit(d, `${route} with storage blocked`).catch((e: unknown) => problems.push(messageOf(e)));
		}
		if (problems.length) throw Error(problems.join(' || '));
	});

	// Offline once the worker keeps the whole app, which it says (the page itself may not have been
	// loaded through it: the browser's own cache could hide what the worker lacks until then).
	for (let round = 1; round <= 8; round++) scenario(`offline after a warm visit${round > 1 ? ` ${round}` : ''}`, async (t, c) => {
		const d = c.device;
		const login = c.site.url('prod', 'login');
		// A fresh start with only this page: Safari may run a worker in an older, suspended process of
		// the same site, whose install then never ends.
		await apply(d, { textScale: round % 2 ? 1.3 : 1.15 });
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

/** A new version that arrived while the app was open: the versions, and what the workers said since. */
interface Update {
	before: string;
	version: string;
	/** The old version's downloads got no answer: it never had all its files. */
	held: boolean;
	said(): string;
	noted(what: RegExp): boolean;
}

/** The app opened at its services page as if for the first time; `held` as for `newVersion`. */
async function openServices(c: Running, held?: RegExp) {
	const d = c.device;
	const services = c.site.url('demo', 'services');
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
}

/** With no worker, the app works after a redeploy, and says nothing wrong, with the new build. */
async function redeployedWithoutWorker(t: TestContext, c: Running, none: string) {
	const d = c.device;
	await openServices(c);
	await uncontrolled(d, c.site, none);
	await c.site.redeploy();
	await d.reload();
	await shown(d, 'services after the redeploy');
	await audit(d, 'services after the redeploy, without a service worker');
	t.diagnostic(`No worker to update: ${none}`);
}

/**
 * The app open, and a new version of it installed beside the old. With `held`, the old version's
 * downloads of these files get no answer; with `whole`, the old version has all its files first.
 */
async function newVersion(c: Running, held?: RegExp, whole = false): Promise<Update> {
	const d = c.device;
	const none = workerless(d);
	if (none) skip(`No worker to update: ${none}`);
	await openServices(c, held);
	await controlled(d, c.site);
	if (whole) await keptOffline(d, c.site, 'demo');
	await quiet(c.site);
	if (held)
		await until(async () => c.site.holding, (count) => count > 0, 'the old version to fetch ahead for offline use', 60_000, 250);

	const since = c.site.listenToWorker();
	const said = () => `the worker said: ${since().join(', ') || 'nothing'}`;
	const noted = (what: RegExp) => since().some((note) => what.test(note));
	const before = await deployed(c.site, 'demo');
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
	return { before, version, held: !!held, said, noted };
}

/**
 * Closes the app as a person does: its tab where the driver can close one, the browser running on;
 * elsewhere the whole browser, as swiped away on a phone. Another page put in its place in the same
 * tab would not do: the browser may keep the app's in its back-forward cache, and that is not closed.
 * Leaves the other build's blank page, of another origin, open.
 *
 * The app's worker does not skip waiting: the new one takes over once no page of the app is open. That
 * can be before the app opens again or just as it does: a browser that has stopped the waiting worker
 * for being idle starts it only then. So this gives it some time, but does not insist. Opened at once,
 * the app's page could be given to the old worker while the browser has yet to put the new one in
 * charge, which it does a moment after the last page has gone.
 */
async function closed(t: TestContext, c: Running, { noted }: Update) {
	const d = c.device;
	const away = c.site.url('prod', '__ci/blank');
	const already = noted(/activate-settled/);
	if (d.replaceTab) await d.replaceTab(away);
	else await d.reopen(away);
	t.diagnostic(`The app was closed by ${d.replaceTab ? 'closing its tab, the browser running on' : 'ending the browser, which was then started again'}`);
	await until(() => d.call('url', [], { again: true }), (url) => samePage(url, away), "the other build's blank page, the app closed");
	const since = Date.now();
	while (!noted(/activate-(settled|failed)/) && Date.now() - since < CLOSED_FOR) await delay(250);
	t.diagnostic(
		already
			? 'The new worker had taken over before the app closed'
			: noted(/activate-settled/)
				? `The new worker took over ${Date.now() - since} ms after the app closed`
				: 'The new worker had not taken over when the app opened again'
	);
}

/** The app opened, online the new version and (`offlineToo`) offline one version, whole, whichever worker is in charge. */
async function eitherWorker(t: TestContext, c: Running, update: Update, when: string, offlineToo = true) {
	const d = c.device;
	await d.open(c.site.url('demo', 'elearning'));
	await shown(d, `elearning ${when}`);
	const page = await d.call('pageVersion', []);
	if (page !== update.version) throw Error(`The app ${when} is version ${page || 'unknown'}, not ${update.version}; ${update.said()}`);
	await controlled(d, c.site);
	await audit(d, `elearning ${when}`);
	t.diagnostic(`The app ${when} has ${update.noted(/activate-settled/) ? 'the new' : 'the old'} worker`);

	if (!offlineToo) return;
	await quiet(c.site);
	c.site.network = 'offline';
	await d.open(c.site.url('demo', 'services/exams'));
	await shown(d, `services/exams offline ${when}`);
	const offline = await d.call('pageVersion', []);
	if (offline !== update.version && offline !== update.before)
		throw Error(`Offline the app is version ${offline || 'unknown'}, neither ${update.before} nor ${update.version}; ${update.said()}`);
	await audit(d, `services/exams offline ${when}`);
	c.site.network = 'ok';
}

/**
 * Safari 15 forgets a worker that waits when Safari itself is ended: started again it installs it
 * anew, and the old one stays in charge, as often as that is done (seen on 15.5; not on 17.5). So there,
 * where the app was closed so, either worker may be in charge, and what must hold is what must hold after
 * coming back in the same tab. The old one must not stay for good there either: once the app is left for
 * another site in the running Safari, it is the new worker's. An old version whose downloads hung never had
 * the files of a page not seen, and stops fetching them once a new one waits: offline is asked of the new
 * version alone then, by `inCharge`. The downloads are let go before the app is opened again, and ending
 * Safari ends them anyway: that a hanging download cannot hold the new worker back is shown by the
 * other browsers, not here.
 */
async function forgottenThenLeft(t: TestContext, c: Running, update: Update) {
	const { target, device: d } = c;
	if (target.kind !== 'ios' || !below(target.version, '16') || update.noted(/activate-/)) return;
	c.site.hold = undefined;
	if (update.held) t.diagnostic('The old version never had all its files: only the new one is opened offline, once its worker is in charge');
	await eitherWorker(t, c, update, 'after Safari was ended', !update.held);
	const charge = await d.call('workerVersion', []);
	const again = `Safari ${target.version} was ended and started again`;
	if (charge !== update.before) {
		// The new one, its note that it took over lost, or one that cannot say: `inCharge` asks it.
		t.diagnostic(`${again}: ${charge === update.version ? 'the new worker was in charge' : `the worker in charge gave the version ${charge || 'unknown'}`}`);
		return;
	}
	t.diagnostic(`${again}: the old worker was still in charge. Safari 15 forgets a waiting worker then`);
	const away = c.site.url('prod', '__ci/blank');
	await d.open(away);
	await until(() => d.call('url', [], { again: true }), (url) => samePage(url, away), "the other build's blank page, the app left");
	await until(async () => update.noted(/activate-(settled|failed)/), (done) => done, 'the new service worker to take over once the app is left', 20_000, 250).catch((error: unknown) => {
		throw Error(`${messageOf(error)}; ${update.said()}`);
	});
}

/**
 * Firefox for Android forgot the waiting worker when it was ended and installed it anew (`firefoxKeptOld`,
 * bug 1426401): the old version stays in charge. What matters to a student still holds: the page opened
 * again is the new version, loaded once, and the app opens offline as one version, whole.
 */
async function firefoxKnownLimit(t: TestContext, c: Running, update: Update, opened: unknown) {
	const d = c.device;
	c.site.hold = undefined;
	// The new version's install failing is ours, whatever Firefox does after.
	if (update.noted(/failed/)) throw Error(`The new service worker failed; ${update.said()}`);
	await shown(d, 'elearning after the update');
	await controlled(d, c.site);
	if ((await d.call('documentId', [])) !== opened) throw Error('The app opened again loaded a second time');
	const page = await d.call('pageVersion', []);
	if (page !== update.version) throw Error(`The app opened again is version ${page || 'unknown'}, not ${update.version}; ${update.said()}`);
	await audit(d, 'elearning after the update');
	t.diagnostic(`known limit: Firefox bug 1426401, version ${update.before} stays in charge`);
	// The old version never had all its files where its downloads hung, and stops fetching them once a
	// new one waits: with it in charge, nothing whole may open offline (as forgottenThenLeft on Safari 15).
	if (update.held) {
		t.diagnostic('The old version never had all its files: the app is not opened offline with it in charge');
		t.diagnostic(`Worker notes: ${update.said()}`);
		return;
	}
	await quiet(c.site);
	c.site.network = 'offline';
	await d.open(c.site.url('demo', 'services/exams'));
	await shown(d, 'services/exams offline after the update');
	const offline = await d.call('pageVersion', []);
	if (offline !== update.version && offline !== update.before)
		throw Error(`Offline the app is version ${offline || 'unknown'}, neither ${update.before} nor ${update.version}; ${update.said()}`);
	await audit(d, 'services/exams offline after the update');
	c.site.network = 'ok';
	if (update.noted(/failed/)) throw Error(`The new service worker failed; ${update.said()}`);
	t.diagnostic(`Worker notes: ${update.said()}`);
}

/** Opens the closed app once: that very page is the new version, whole, with the new worker in charge. */
async function inCharge(t: TestContext, c: Running, update: Update) {
	const { before, version, said, noted } = update;
	const d = c.device;
	const opening = c.site.listenToWorker();
	await d.open(c.site.url('demo', 'elearning'));
	const opened = await d.call('documentId', [], { again: true });
	// The worker's note that it took over is lost when the browser is ended just then (Safari on iOS
	// 17.5: in charge and activated, and never noted). So the worker in charge of the page is asked too.
	const ownWord = () => d.call('workerVersion', [], { again: true });
	const reopenedAs = await d.call('pageVersion', [], { again: true }).catch(() => '');
	let keptOld = false;
	await until(
		async () => noted(/activate-(settled|failed)/) || (await ownWord()) === version,
		(done) => done,
		'the new service worker to be in charge of the app opened again',
		20_000,
		500
	).catch(async (error: unknown) => {
		const state = await d.call('workerState', [], { again: true }).catch((e: unknown) => messageOf(e));
		const old = await ownWord().catch((e: unknown) => messageOf(e));
		const states = typeof state === 'object' && state !== null && 'states' in state ? (state.states as string[]) : [];
		keptOld = firefoxKeptOld({
			target: c.target,
			endedBrowser: !d.replaceTab,
			version,
			before,
			page: reopenedAs,
			inCharge: old,
			states,
			installedAgain: opening().some((note) => / install$/.test(note))
		});
		if (!keptOld)
			throw Error(`${messageOf(error)}: ${JSON.stringify(state)}, in charge: version ${old || 'unknown'}, not ${version}; the app opened again is version ${reopenedAs || 'unknown'}; ${said()}`);
	});
	if (keptOld) return firefoxKnownLimit(t, c, update, opened);
	c.site.hold = undefined;
	if (noted(/failed/)) throw Error(`The new service worker failed; ${said()}`);
	await shown(d, 'elearning after the update');
	await controlled(d, c.site);
	await until(ownWord, (of) => of === version, `the page's service worker to be that of version ${version}`, 20_000, 500);
	// A worker installed only now is a first one: ending the browser took the others and the storage.
	if (opening().some((note) => / install$/.test(note))) {
		if (!d.replaceTab) skip(`${d.info.browser} on ${d.info.system} does not keep its service workers when it is ended here`);
		throw Error(`The app opened again installed a worker anew; ${said()}`);
	}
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
	// By now every note has come that was to come: a worker whose taking over failed answers for its version too.
	if (noted(/failed/)) throw Error(`The new service worker failed; ${said()}`);
	if (!noted(/activate-/)) t.diagnostic('The new worker is in charge by its own word; its note of taking over never came');
	t.diagnostic(`Worker notes: ${said()}`);
}
