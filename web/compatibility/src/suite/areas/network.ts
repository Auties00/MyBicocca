// The network as students meet it: slow, cut while a page loads, gone altogether, and a page left
// while its code still loads. The site cuts requests only when they reach the network: a page the
// service worker serves from its cache asks for nothing, so wherever the network is cut, a `cut` entry
// in the site's requests proves the scenario tested what it says. The browser's own update check of
// the worker's script does not count: the app never sees it.
import { setTimeout as delay } from 'node:timers/promises';
import type { Site } from '../../site/contract.ts';
import { area, scenario, skip, type Running } from '../context.ts';
import { audit } from '../check.ts';
import { cannotPlay, noAlerts, PLAYER_FAILED, shown, visit } from '../visit.ts';
import { keptOffline, uncontrolled, workerless } from '../worker.ts';
import { onceFree } from '../press.ts';
import { path, until } from '../wait.ts';
import { astray, landing, leftHow, type Left } from '../backLanding.ts';
import { openLeaving } from '../leftAtOnce.ts';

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
		throw Error(`${what}: the site cut no request (a service worker or the browser's cache answered everything), so the network was never tested`);
}

const LINK = 'a[href*="/elearning"]';
/** A page nothing before has loaded in this configuration: neither the scenarios above nor the app. */
const UNSEEN = 'a[href="/map"]';
/** What the app's own error page, the whole screen, leaves a person to press. */
const RETRY = 'main [role=alert] button';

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
		// Run again after a simulator that stood still, it found the worker the first attempt had installed, which
		// gave all of the code (ios-27.0-phone-2, CI run 52878852159). The browser's own copies the site asks to be
		// checked each time (site/server.ts).
		if (!workerless(d)) await d.call('dropWorker', []);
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
	// use (and the browser's cache the code it has run), and the demo's data is the app's own. That holds
	// once the worker has it all, which it fetches after the app has started: the network is cut then.
	// Reloading does need it: the worker asks the network for the page first and answers with the kept
	// one only when that fails, so the page's own request is cut. Offline use is the worker's: one that
	// never controls the page, or never has every page's code, fails here, with what became of it.
	// Without a worker (`workerless`), what the app has already loaded is all it has: it must say so,
	// or show it, and stay usable; a reload then is the browser's own error page, not the app's. So the courses
	// are opened before, whose code the browser's own cache then gives without a request (iOS 15.5 WKWebView,
	// 25 Dec 2026): left to "interrupted network", they had never been where that one runs in another part of
	// the job (iOS 27.2, CI run 52878852159). It then goes to a page never opened before: that one cannot
	// show, so it must say so, and its button must bring it once the network is back.
	scenario('offline while using the app', async (t, c) => {
		const d = c.device;
		const none = workerless(d);
		if (none) await visit(d, c.site, 'elearning');
		await visit(d, c.site, 'services');
		if (none) await uncontrolled(d, c.site, none);
		else await keptOffline(d, c.site, 'demo');
		c.site.network = 'offline';
		await d.call('click', [LINK]);
		// The app says it is offline, or shows what it has: either way it stays usable.
		await delay(3000);
		await shown(d, 'the page offline', 30_000);
		if (none) {
			await audit(d, 'offline without a service worker');
			await d.call('click', [UNSEEN]);
			await delay(3000);
			await until(() => d.call('exists', [RETRY], { again: true }), (e) => e, 'the error page of a page never loaded, offline', 30_000);
			await audit(d, 'a page never loaded, offline without a service worker');
			cutSomething(c.site, 'offline while using the app');
			// Its only way on must work once the network is back.
			c.site.network = 'ok';
			await onceFree(() => d.press({ css: RETRY }));
			await until(() => d.call('exists', [RETRY], { again: true }), (e) => !e, 'the error page to go once the network is back', 30_000);
			await shown(d, 'the page never loaded, tried again with the network back');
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

	// The app's storage created as its first page loads, and that page left meanwhile: a browser that
	// keeps the page frozen in its back/forward cache kept the database's creation with it, and every
	// later page of the app waited on it (Chrome 135: the suite's own forget, then the app's open,
	// still waiting after 15 s). The app comes back by a new navigation, and its storage must answer.
	scenario('a page left while it creates its storage', async (_t, c) => {
		const d = c.device;
		// No database yet on the production build: the sign-in page creates it as it starts.
		await d.open(c.site.url('prod', '__ci/blank'));
		await d.call('forget', []);
		c.site.network = 'slow';
		await d.call('go', [c.site.url('prod', 'login')]);
		// Left while the database is still being created (Chrome 135 asked for it 1.3 s in, and
		// had it 3 to 5 s in on the slow network).
		await delay(3500);
		c.site.network = 'ok';
		await d.open(c.site.url('demo', '__ci/blank'));
		await visit(d, c.site, 'login', { build: 'prod', timeout: 30_000 });
	});

	// The same, made sure of: the app's own open of its database is held in its creation for as long as
	// the page lives (a request after request on the creation's transaction), so the page is always
	// left in the middle of it. Chromium only: it takes DevTools to put a script in the page before the
	// app's own, which no other browser's driver offers here.
	scenario('a page left in the middle of creating its storage', async (_t, c) => {
		const d = c.device;
		const devtools = d.devtoolsCommand;
		if (!devtools) skip(`${d.info.browser} on ${d.info.system} has no DevTools to hold the app's open in its creation`);
		const cdp = async <T>(command: string, params?: object) => (await devtools(command, params)) as T;
		await d.open(c.site.url('prod', '__ci/blank'));
		await d.call('forget', []);
		const { identifier } = await cdp<{ identifier: string }>('Page.addScriptToEvaluateOnNewDocument', {
			source: `(() => {
				if (location.pathname !== '/login') return;
				const open = IDBFactory.prototype.open;
				IDBFactory.prototype.open = function (...args) {
					const request = open.apply(this, args);
					// A store of its own in the creation, kept busy request after request: it does not wait
					// for the app's own stores, and it counts its requests, so the hold is seen to begin.
					request.addEventListener('upgradeneeded', () => {
						const store = request.result.createObjectStore('held');
						const busy = () => {
							window.__held = (window.__held || 0) + 1;
							store.get('x').onsuccess = busy;
						};
						busy();
					});
					return request;
				};
			})();`
		});
		try {
			await d.call('go', [c.site.url('prod', 'login')]);
			await delay(3000);
			// Left only once the creation is held: a run where it never began tests nothing.
			const { result } = await cdp<{ result: { value?: number } }>('Runtime.evaluate', { expression: 'window.__held || 0', returnByValue: true });
			if (!result.value) throw Error('The app\'s creation of its storage was never held (no request on the held store): the page would be left with nothing under way');
		} finally {
			await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
		}
		await d.open(c.site.url('demo', '__ci/blank'));
		await visit(d, c.site, 'login', { build: 'prod', timeout: 30_000 });
	});

	// Safari up to about iOS 18.1 runs one transaction of a database at a time, and keeps a page left with
	// one unfinished: every later page of the app then stayed blank until Safari was started again (iPad
	// 15.5, 14 of 20 pages opened after one left 40 to 160 ms after its start, 25 December 2026). The page
	// leaves by itself, with the app's data in place: it is reading its accounts then.
	// The page that leaves and the address it leaves to each have an address of their own
	// (backLanding.ts), and what came before it is read from the page: where Back lands then shows.
	const leave = async (c: Running, after: number) => {
		const d = c.device;
		const before: string = await d.call('url', [], { again: true });
		const page = c.site.url('demo', `services?left=${after}`);
		const away = c.site.url('demo', `__ci/blank?left=${after}`);
		c.site.leave = { after, to: away };
		// It may be gone again before the driver has seen its call come (Safari 27.2 on macOS).
		await openLeaving(d, page, away);
		await until(() => d.call('url', [], { again: true }), (u) => u === away, `the page to leave ${after} ms after its start`, 30_000);
		c.site.leave = undefined;
		return { before, page, away, after };
	};

	// The same as a person makes it: the page before is pressed to come to the page, and that one is
	// pressed as soon as it takes one. Each link is pressed by its address: only a page loaded anew has
	// the one away.
	const leaveTo = (to: string) => ({ css: `a[data-ci-leave][href="${to}"]` });
	const pressAway = async (c: Running, n: number) => {
		const d = c.device;
		const [before, page, away] = ['services?before', 'services?left', '__ci/blank?left'].map((at) => c.site.url('demo', `${at}=press${n}`));
		c.site.leave = { to: page };
		await d.open(before);
		c.site.leave = { to: away };
		await onceFree(() => d.press(leaveTo(page)));
		await until(() => d.call('url', [], { again: true }), (u) => u === page, 'the page pressed for', 30_000);
		const came = Date.now();
		await onceFree(() => d.press(leaveTo(away)));
		await until(() => d.call('url', [], { again: true }), (u) => u === away, 'the page to be left by its press', 30_000);
		c.site.leave = undefined;
		return { before, page, away, after: Date.now() - came };
	};

	scenario('the app opened again after it was left at once', async (_t, c) => {
		const d = c.device;
		await visit(d, c.site, 'services');
		for (const after of [40, 60, 80, 100, 120, 140, 160]) {
			await leave(c, after);
			await d.call('go', [c.site.url('demo', 'services')]);
			await until(() => path(d), (at) => at.startsWith('/services'), 'the app to open again', 15_000);
			await shown(d, `the app opened again after a page left at ${after} ms`, 30_000);
			await noAlerts(d, `the app opened again after a page left at ${after} ms`);
		}
	});

	// A browser may put the next page in the place of one that left itself before it had loaded: there is
	// then nothing to go back to. A page left by a press must be there, each time (backLanding.ts).
	scenario('back to a page that was left at once', async (t, c) => {
		const d = c.device;
		await visit(d, c.site, 'services');
		// The first moments of a start only the page itself can leave in. Not on Android: its Back passes
		// over such a page, into earlier scenarios' or out of the browser (backLanding.ts).
		const alone = d.info.platform === 'android' ? [] : [60, 120];
		for (const [n, after] of [...alone, undefined, undefined].entries()) {
			const { before, page, away, after: took } = await (after === undefined ? pressAway(c, n) : leave(c, after));
			const left: Left = { by: after === undefined ? 'press' : 'itself', after: took };
			await d.back();
			const at = await until(() => d.call('url', [], { again: true }), (now) => now !== away, 'the page before the one gone to', 15_000);
			const other = astray(left, landing(at, page, before), at);
			if (other) {
				if (left.by === 'press') throw Error(other);
				t.diagnostic(other);
				continue;
			}
			await shown(d, `the page ${leftHow(left)}, gone back to`, 30_000);
			// Its storage answers too: the next page reads from it.
			await d.call('click', [LINK]);
			await until(() => path(d), (now) => now.startsWith('/elearning'), 'E-Learning', 15_000);
			await shown(d, 'E-Learning, from the page gone back to', 30_000);
			await noAlerts(d, `the page ${leftHow(left)}, gone back to`);
		}
	});

	// The player said nothing where the recording never came: Safari gives up after 20 s, and the player
	// spun on (iOS 26.5, CI run 52091081027). The app itself waits 30 s.
	scenario('a lesson whose recording does not come', async (_t, c) => {
		const d = c.device;
		c.site.hold = /^\/__ci\/stream\//;
		// Asked first: the player tells a browser that cannot play the lessons so at once, maybe before the
		// visit looks (Chrome 91, CI run 52553481303).
		const why = await cannotPlay(d);
		if (why) skip(why);
		await visit(d, c.site, 'elearning/5101/video/510131', { player: false });
		await until(async () => c.site.holding, (count) => count > 0, 'the lesson to ask for its recording', 30_000, 250);
		const failed = () => d.call('exists', [PLAYER_FAILED], { again: true });
		await until(failed, (e) => e, 'the lesson player to say that its recording does not come', 45_000);
		await audit(d, 'a lesson whose recording does not come');
		// Tried again before the recording is let go: one that comes late plays without a press.
		await onceFree(() => d.press({ css: `${PLAYER_FAILED} button` }));
		await until(failed, (e) => !e, 'the notice to go once the lesson is tried again', 10_000);
		c.site.hold = undefined;
		await until(() => d.call('exists', ['.stage .scrub'], { again: true }), (e) => e, "the player's bar once the recording comes", 45_000);
		await noAlerts(d, 'a lesson tried again');
	});
});
