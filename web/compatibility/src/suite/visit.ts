// A page opened as a student arrives at it: shown, at its own address, with no error.
import { FIREFOX_WITHOUT_LESSONS } from '../config/matrix.ts';
import { landing, LANDS } from '../config/pages.ts';
import type { Device, Surroundings } from '../devices/device.ts';
import type { Site } from '../site/contract.ts';
import { noteInReport } from './context.ts';
import { until } from './wait.ts';

interface VisitOptions {
	build?: 'prod' | 'demo';
	/** The page may show an error or alert (a scenario that cuts the network expects one). */
	alerts?: boolean;
	/** How long the page may take to show its content. */
	timeout?: number;
	/** The app may send the student elsewhere (a career to pick first); the caller looks where. */
	redirect?: boolean;
	/**
	 * The page's lesson player need not have settled, and its failure notice is no error of the visit: the caller must
	 * then wait for the player's own controls, or for that notice, or a player that fails goes unseen. On a slow
	 * machine the notice is there before this looks (17.5-phone-1, CI run 53017330283).
	 */
	player?: false;
}

/**
 * The notice app.html shows a browser too old for the app (#unsupported) must never show where the
 * suite runs the app. It hides the rest of the page, but not from `shown` (the app starts beneath it
 * and its heading is there), so a visit looks for it where nothing else would catch it: on the demo
 * build `noAlerts` does, as the notice is an alert (both proved with the notice forced in Edge 159).
 */
export async function notTurnedAway(d: Device, route: string) {
	if ((await d.call('seek', [{ css: '#unsupported' }], { again: true })) !== 'missing')
		throw Error(
			`${route}: the "too old for MyBicocca" notice shows on ${d.info.browser} ${d.info.browserVersion}, which runs the app (app.html's first script)`
		);
}

/**
 * Opens a page as a student arriving at it, with nothing remembered from another scenario: the blank
 * page of the same build first, its storage forgotten, then the page, until it shows its content. A
 * redirect fails, but where the page goes on by design at its width (config/pages.ts' LANDS, which
 * `arrived` checks); so does an error or alert on a demo page (it has every answer it needs).
 */
export async function visit(d: Device, site: Site, route: string, options: VisitOptions = {}) {
	const build = options.build ?? 'demo';
	const blank = site.url(build, '__ci/blank');
	await (d.openUnmarked ? d.openUnmarked(blank) : d.open(blank));
	await d.call('forget', []);
	await d.open(site.url(build, route));
	await shown(d, route, options.timeout, options.player);
	const notice = options.player !== false && route.includes('/video/') ? await playerNotice(d, route) : options.player === false ? PLAYER_FAILED : undefined;
	if (!options.redirect) await arrived(d, site, route, { build });
	if (build === 'demo' && !options.alerts) await noAlerts(d, route, notice);
	else await notTurnedAway(d, route);
	// A field that takes the focus raises a phone's keyboard, or a tablet's shortcut bar alone; the page's own
	// layout is what is checked.
	if (d.keyboard && ((await d.keyboard.shown()) || (await d.keyboard.minimized?.()))) await d.keyboard.hide();
}

/**
 * Checks that the page is where it is to be at the viewport's width: at its own address (by path), or
 * where config/pages.ts' LANDS says it goes on to there (by path and query: the course still the one
 * open beside the list), unless it shows where LANDS says it stays (the Profile's pane). Where it must
 * go on, that is waited for; with `wait`, any right address is (the Profile beside the rail goes by
 * the calendar and comes back); otherwise anywhere else fails at once.
 */
export async function arrived(d: Device, site: Site, route: string, options: { build?: 'prod' | 'demo'; wait?: boolean; timeout?: number } = {}) {
	const own = new URL(site.url(options.build ?? 'demo', route)).pathname;
	const width = (await d.call('viewport', [], { again: true })).innerWidth;
	const needs = LANDS[route]?.needs;
	const supported = needs === undefined || (await d.call('supports', [needs], { again: true }));
	let { to, must } = landing(route, width, supported);
	// Shown where it stays (a course in the Profile's pane, kept open as the window widened), only
	// its own address is right.
	const stays = LANDS[route]?.stays;
	if (to && stays && (await d.call('seek', [{ css: stays }], { again: true })) === 'found') [to, must] = [undefined, false];
	const right = (at: string) => (must ? at === to : at === to || new URL(at, 'http://x').pathname === own);
	const at = await address(d);
	if (right(at)) return;
	const where = must ? `${to}, where it goes on to at ${width} px wide` : to ? `${own}, or ${to} where it goes on to at ${width} px wide` : own;
	if (!must && !options.wait) throw Error(`${route}: redirected to ${at}, not at ${where}`);
	await until(() => address(d), right, `${route} at ${where}`, options.timeout ?? 20_000);
}

/** The page's address: its path and query. */
async function address(d: Device): Promise<string> {
	const url = new URL(await d.call('url', [], { again: true }));
	return url.pathname + url.search;
}

/** The lesson player's failure notice. */
export const PLAYER_FAILED = '.stage > .overlay.error';

/**
 * Fails where a Firefox that cannot play the lessons, for `why`, would be skipped. It plays them on every desktop
 * here, on Linux through the system's FFmpeg: one that cannot was set up wrong (no FFmpeg, or one it does not
 * know), and its job would be green without a lesson seen. Not a release config/matrix.ts names on this system
 * (`without`), whose reason it gives, nor any other browser.
 */
export function firefoxPlays(d: Device, why: string, without = FIREFOX_WITHOUT_LESSONS): string | undefined {
	const { browser, browserVersion, platform, system } = d.info;
	if (browser !== 'firefox' || platform !== 'desktop') return undefined;
	// Ubuntu says its point release too: `Ubuntu 24.04.5 LTS`.
	const here = (named: string) => system === named || system.startsWith(named + '.') || system.startsWith(named + ' ');
	const known = without.find((one) => one.version === parseInt(browserVersion, 10) && here(one.system));
	if (known) return known.why;
	throw Error(`Firefox ${browserVersion} on ${system} must play the lessons, and config/matrix.ts names no reason why not: is its H.264 decoder there (on Linux the system's FFmpeg)? ${why}`);
}

/** Why this browser cannot play the lessons, or nothing. Opera for Linux has no H.264 decoder and says it plays it all the same. */
export async function cannotPlay(d: Device, without = FIREFOX_WITHOUT_LESSONS): Promise<string | undefined> {
	if (d.info.browser === 'opera' && d.info.platform === 'desktop') return 'Opera for Linux has no H.264 decoder (declared out of scope)';
	if (await d.call('playsVideo', [], { again: true })) return undefined;
	const why = 'This browser cannot play the lessons';
	return firefoxPlays(d, why, without) ?? why;
}

/**
 * Where the lesson player settled on its failure notice: right only in a browser that cannot play the
 * lessons, which the report says (the bar was not there to check), and the notice is then no error of the
 * page's (its selector, for `noAlerts`); in a browser that plays them it fails.
 */
export async function playerNotice(d: Device, route: string): Promise<string | undefined> {
	if (!(await d.call('exists', [PLAYER_FAILED], { again: true }))) return undefined;
	const why = await cannotPlay(d);
	if (!why) throw Error(`${route}: the lesson player shows its failure notice, though this browser plays the lessons`);
	noteInReport(`${route}: ${why}, so the lesson player shows its failure notice: its bar and controls were not there to be checked`);
	return PLAYER_FAILED;
}

/** Waits until the page shows its content (no skeletons, the map ready). */
export async function shown(d: Device, what: string, timeout = 45_000, player = true) {
	await until(() => d.call('pending', [player], { again: true, timeout: 15_000 }), (state) => state === true, what, timeout, 250);
}

/** Points a toolbar takes at the least: what an installed app's window must be shorter by than a tab's. */
const TOOLBAR = 30;

/**
 * What is wrong with a page as an installed app: it must know it is one (its display mode, or Safari's
 * `navigator.standalone`: a Home Screen page without a manifest keeps the display mode of a tab, iOS 26.0
 * and 26.5), and the browser's bars must be gone from around it, seen from outside the page: none of its
 * controls by name, or where the system names none, a toolbar's height less than `tab` had around it, a tab
 * of the same browser. A look that names nothing around the tab either would see no bar at all, and fails.
 */
export function unlikeAnApp(look: { standalone: boolean; homeScreen: boolean }, around?: Surroundings, tab?: Surroundings): string[] {
	const wrong: string[] = [];
	if (!look.standalone && !look.homeScreen) wrong.push('it is not standalone (neither its display-mode nor navigator.standalone says so)');
	if (!around) return wrong;
	if (around.controls) {
		if (around.controls.length) wrong.push(`the browser's controls are on the screen (${around.controls.join(', ')})`);
		if (!tab?.controls?.length) wrong.push('no control of the browser was found around a tab either, so the look at the screen says nothing');
	} else if (!tab || tab.height - around.height < TOOLBAR)
		wrong.push(`the browser's bars are on the screen (${Math.round(around.height)} high around it, ${tab ? Math.round(tab.height) : 'not known'} around a tab)`);
	return wrong;
}

/** Fails when the page shows an ErrorState or a `role=alert`. */
export async function noAlerts(d: Device, where: string, except?: string) {
	const { errors } = await d.call('states', except === undefined ? [] : [except], { again: true });
	if (errors.length) throw Error(`${where} shows an error: ${errors.join(' | ')}`);
}
