// Which page the session is on: XCUITest's native context, or the web view this view drives, found among those the web
// inspector lists.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { wait as delay } from './timing.ts';
import { messageOf } from '../../errors.ts';
import { DeviceDied } from '../device.ts';
import type { View } from './view.ts';
import { WEBVIEW_TIMEOUT, wdaPort } from './capabilities.ts';
import { NotListed } from './firefoxOpen.ts';
import { inFront, whileListed } from './inspectorWatch.ts';
import { within } from '../../time.ts';
import { died, pickContext, starting, TAB_GONE_MS, tabMissing, type WebContext } from './popups.ts';
import { xcrun } from './shell.ts';
import { APPS, answersWithin } from './versions.ts';
import { severalApps } from './windows.ts';

/** How long a newly listed page may take to be chosen, on the way back to our own (Appium gives its target 30 s). */
const FOLLOW_MS = 60_000;

const NATIVE = 'NATIVE_APP';
/** How long several pages without an address are taken for a browser that is only starting (popups.ts). */
const NAMELESS_MS = 10000;
export async function toNative(d: View) {
	if (d.core.context === NATIVE) return;
	await d.driver.switchAppiumContext(NATIVE);
	d.core.context = NATIVE;
}

/** What Appium lists; the web view in use is chosen again where reading the list left it (`severalApps`). */
export async function contexts(d: View): Promise<WebContext[]> {
	const answer = (await whileListed(() => d.driver.getAppiumContexts(), {
		app: d.app,
		look: () => {
			d.token.check('the app in front');
			return inFront(wdaPort());
		},
		behind: async (other) => {
			const line = `The web inspector gives no list of pages, and ${other} is in front of ${d.app}: it is brought back`;
			console.log(line);
			d.acted.push(line);
			await d.sim().launchApp(d.app!);
		}
	})) as unknown as (string | WebContext)[];
	const listed = answer.map((c) => (typeof c === 'string' ? { id: c } : c));
	const { context } = d.core;
	if (context && context !== NATIVE && severalApps(listed) && listed.some((c) => c.id === context)) await choose(d, context, listed);
	return listed;
}

/** `quiet`: a page not listed in time throws `NotListed`, with no evidence kept (the caller keeps its own). */
export async function toWeb(d: View, timeout = WEBVIEW_TIMEOUT, quiet = false): Promise<void> {
	const { core } = d;
	if (core.context && core.context !== NATIVE && core.owner === d.chooser) return d.keepPage(core.context, timeout);
	const end = Date.now() + timeout;
	let gone: number | undefined, nameless: number | undefined;
	for (;;) {
		const listed = (await d.contexts()).filter((c) => c.id.startsWith('WEBVIEW'));
		const own = listed.filter((c) => d.chooser(c));
		d.tabGoneSince = tabMissing(listed, d.tab, d.tabGoneSince, Date.now());
		if (d.tabGoneSince !== undefined && Date.now() - d.tabGoneSince >= TAB_GONE_MS) throw Error(`The tab's window closed: the web inspector lists ${d.tab} no more`);
		if (starting(own)) {
			if (nameless === undefined) console.log(`The web inspector lists ${own.length} pages without an address (${own.map((c) => c.id).join(', ')}): the browser is taken for only starting, for up to ${NAMELESS_MS / 1000} s`);
			nameless ??= Date.now();
		} else {
			if (nameless !== undefined) console.log(`After ${Date.now() - nameless} ms the web inspector lists ${own.map((c) => `${c.id} at ${c.url}`).join(', ') || 'no page'}`);
			nameless = undefined;
		}
		// Still nameless after that, they are what they say: several blank pages, told by pickContext.
		const waiting = nameless !== undefined && Date.now() - nameless < NAMELESS_MS;
		const chosen = waiting ? undefined : pickContext(own, core.expected);
		if (chosen) {
			await choose(d, chosen.id, listed);
			core.context = chosen.id;
			core.owner = d.chooser;
			core.listed = new Set(listed.map((c) => c.id));
			return;
		}
		if (d.app) {
			// 1: not running (XCUIApplicationState).
			const state = Number(await d.driver.execute('mobile: queryAppState', { bundleId: d.app }));
			gone = state === 1 ? (gone ?? Date.now()) : undefined;
			if (gone && Date.now() - gone > 10000) throw new DeviceDied(`${d.app} is not running`);
		}
		if (Date.now() > end) {
			if (quiet) throw new NotListed(`The page did not appear in the web inspector within ${Math.round(timeout / 1000)} s`);
			const kept = await d.inspectorEvidence().catch((e: unknown) => `its evidence was not kept: ${messageOf(e)}`);
			const message = `The page did not appear in the web inspector within ${Math.round(timeout / 1000)} s (cold starts took up to 369 s on iOS 27.2); ${kept}`;
			if (d.app) throw new DeviceDied(`${message}: the browser is treated as dead`);
			throw Error(message);
		}
		await delay(1000);
	}
}

/** Whether the web inspector lists a page of this browser within `timeout` ms. */
export function listed(d: View, timeout: number): Promise<boolean> {
	return answersWithin(timeout, async () => {
		d.token.check('the page in the web inspector');
		return (await d.contexts()).some((c) => c.id.startsWith('WEBVIEW') && d.chooser(c));
	});
}

/**
 * Appium follows a page the web inspector newly lists on its own, under the name of the context in
 * use and without being asked (CI runs 51295858416 and 51320866412, iOS 15.5: the sign-in window's
 * page answered for the page that opened it, so the suite took the window for the page itself, and
 * reading back what was typed there in the page's own context found nothing). A web view listed since
 * the suite chose its context puts that context back, and the log says so. The new page itself
 * stays listed: `opened`, and the checks that no window opened, still find it.
 *
 * The new page is chosen first, which waits until Appium is done following it. Put back before that, the page
 * was lost: Appium keeps one page it waits for (`_pendingTargetNotification`, appium-remote-debugger 19.1.47),
 * took the new page's target for this one's, and dropped this page's own when that did not answer; every
 * question after ended in "No targets could be matched", for eleven flows (CI run 52694629231, iOS 27.2; the
 * page itself lived on). Out of any web view first: Appium takes the one it follows for chosen already.
 */
export async function keepPage(d: View, context: string, timeout: number): Promise<void> {
	const { core } = d;
	const ids = (await d.contexts()).filter((c) => c.id.startsWith('WEBVIEW')).map((c) => c.id);
	const added = ids.filter((id) => !core.listed.has(id));
	core.listed = new Set(ids);
	// The app that showed the page has ended while another's are listed (Safari's, behind a Home Screen web
	// app): Appium answers from those under the old page's name, so the page is looked for again.
	const process = (id: string) => id.split('.')[0];
	if (ids.length && !ids.some((id) => process(id) === process(context))) {
		console.log(`The web inspector lists ${ids.join(', ')} and no page of ${process(context)} any more: ${context} is looked for again`);
		core.context = undefined;
		return d.toWeb(timeout);
	}
	if (!added.length || !ids.includes(context)) return;
	console.log(`The web inspector lists ${added.join(', ')} since ${context} was chosen: Appium may have followed it, ${context} is chosen again`);
	// It follows the last one of the same app.
	const followed = added.filter((id) => process(id) === process(context)).at(-1);
	if (followed) {
		await d.driver.switchAppiumContext(NATIVE);
		// Closed again meanwhile, it has nothing to wait for; and one that never answers must not hold the page.
		await within(() => d.driver.switchAppiumContext(followed), FOLLOW_MS, `choosing ${followed}`).catch((error: unknown) => {
			if (died(error)) throw error;
			console.log(`${followed} could not be chosen (${messageOf(error)})`);
		});
	}
	await d.driver.switchAppiumContext(context);
}

/** Checks that the web context in use is still listed before work that must not run twice. */
export async function fresh(d: View) {
	const { core } = d;
	if (!(await d.contexts()).some((c) => c.id === core.context)) {
		core.context = undefined;
		await d.toWeb();
	}
}

/**
 * What the simulator logged of the browser's process, the web inspector's daemon and WebKit's own
 * processes while the page did not show, and the screen: kept as `inspector-<n>.log` and `.png`.
 * The test apps log their web view's life (apps/WKWebView/main.swift). Returns where.
 */
export async function inspectorEvidence(d: View) {
	const { core } = d;
	const n = ++core.inspectorEvidence;
	// Firefox for iOS runs as Client (its Xcode target), Safari as MobileSafari.
	const process = core.target.browser === 'wkwebview' || core.target.browser === 'sfsafariviewcontroller' ? APPS[core.target.browser].name : core.target.browser === 'firefox' ? 'Client' : 'MobileSafari';
	const predicate = `process == "${process}" OR process == "webinspectord" OR process BEGINSWITH "com.apple.WebKit" OR eventMessage CONTAINS "ci.compat"`;
	const log = await xcrun(['simctl', 'spawn', core.sim.udid, 'log', 'show', '--last', '15m', '--style', 'compact', '--predicate', predicate], {
		timeout: 180000
	}).catch((e: unknown) => `log show: ${messageOf(e)}`);
	const file = join(core.results, `inspector-${n}.log`);
	// The test apps' own account of their web view (apps/WKWebView/main.swift).
	const own = await d.sim()
		.getAppContainer(core.bundle, 'data')
		.then((dir) => readFile(join(String(dir).trim(), 'Library/Caches/ci.log'), 'utf8'))
		.catch((e: unknown) => `no ci.log: ${messageOf(e)}`);
	await writeFile(file, `${own}\n\n${log.split('\n').slice(-4000).join('\n')}`);
	await writeFile(join(core.results, `inspector-${n}.png`), await (await d.frame()).png()).catch(() => {});
	return `the simulator's log and the screen are in ${file}`;
}

/** Chooses a web view. Appium takes the one it was told last for chosen, so it is sent out of it first. */
async function choose(d: View, id: string, listed: WebContext[]) {
	if (severalApps(listed)) await d.driver.switchAppiumContext(NATIVE);
	await d.driver.switchAppiumContext(id);
}
