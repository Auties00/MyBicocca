// The app's service worker, as a scenario waits for it.
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import type { Workers } from '../page/features.ts';
import type { Site } from '../site/contract.ts';
import { until } from './wait.ts';

/**
 * Why the browser runs no service worker for the app, or nothing where it runs one. iOS's WKWebView
 * runs them only for the domains an app declares its own (App-Bound Domains, `WKAppBoundDomains`,
 * iOS 14), which a web view showing whatever site, as an app's in-app browser does, cannot declare:
 * Apple's staff say there is no supported way otherwise (developer.apple.com/forums/thread/773539),
 * and WebKit's bug for service workers in any WKWebView is still open (bugs.webkit.org/show_bug.cgi?id=206741).
 * Apple's own documentation does not say it. The suite's test app declares none (apps/WKWebView), and
 * its pages' worker never said a word in CI run 51320866412, `getRegistrations` never answering.
 */
export function workerless(d: Device): string | undefined {
	if (d.info.platform === 'ios' && d.info.browser === 'wkwebview')
		return "WKWebView runs service workers only for an app's own App-Bound Domains, which an in-app browser has none of";
	return undefined;
}

/**
 * For a browser that runs none (`workerless`): no service worker controls the page for 10 s, and the
 * app's worker says nothing. One that does proves the rule wrong.
 */
export async function uncontrolled(d: Device, site: Site, why: string) {
	const said = site.listenToWorker();
	for (const end = Date.now() + 10_000; Date.now() < end; await delay(1000))
		if ((await d.call('controlled', [], { again: true })) || said().length)
			throw Error(`A service worker ran in ${d.info.browser}, which should run none (${why}): ${said().join(', ') || 'it controls the page'}`);
}

/** The registrations' workers as they are now, and all the page says of them in the words of a failure, or why it could not. */
export async function workersNow(d: Device): Promise<{ states: readonly Workers[]; told: string }> {
	const now = await d.call('workerState', [], { again: true }).catch((error: unknown) => messageOf(error));
	if (typeof now === 'string' || !now.states) return { states: [], told: JSON.stringify(now) };
	const words = (workers: Workers) => (['installing', 'waiting', 'active'] as const).map((which) => `${which}:${workers[which] ?? '-'}`).join(' ');
	return { states: now.states, told: JSON.stringify({ ...now, states: now.states.map(words) }) };
}

/** Waits until a service worker controls the page; says what became of it when none does. */
export async function controlled(d: Device, site: Site) {
	await until(() => d.call('controlled', [], { again: true }), (yes) => yes, 'the service worker to control the page', 90_000, 500).catch(
		async (error: unknown) => {
			throw Error(`${messageOf(error)}: ${(await workersNow(d)).told}; worker said ${site.worker.slice(-8).join(', ')}`);
		}
	);
}

/** The version of the app `build` serves now. */
export async function deployed(site: Site, build: 'prod' | 'demo') {
	const answer = await fetch(site.url(build, '_app/version.json'));
	return ((await answer.json()) as { version: string }).version;
}

/**
 * Waits until a service worker controls the page and keeps the whole of the version `build` serves now.
 * What the app promises offline holds from then on: the worker controls the page as soon as it has
 * what the app starts from, and fetches every other page's files after, once the app is idle.
 */
export async function keptOffline(d: Device, site: Site, build: 'prod' | 'demo') {
	await controlled(d, site);
	const version = await deployed(site, build);
	await until(() => d.call('keptOffline', [], { again: true }), (kept) => kept.includes(version), `the whole app (version ${version}) to be kept for offline use`, 120_000, 500).catch(
		async (error: unknown) => {
			throw Error(`${messageOf(error)}: ${(await workersNow(d)).told}; worker said ${site.worker.slice(-8).join(', ')}`);
		}
	);
}
