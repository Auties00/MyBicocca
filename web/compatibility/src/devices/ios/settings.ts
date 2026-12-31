// Settings on iOS, each applied the way the simulator or the browser takes it (simctl, the
// simulator's defaults, the host Mac's own zone for the time zone, Safari's own menu for Page Zoom and the desktop
// site) and then proven in the page: what the page does not see as asked for throws. `reset` puts
// back only what a scenario changed (State), per-site settings on their site.
import { Abandoned, DeviceDied, DeviceFault, Unsupported, isDeviceFault, type Settings } from '../device.ts';
import { firstLine } from '../../errors.ts';
import { place } from './bars.ts';
import type { IosDevice } from './device.ts';
import { forgetSitePreferences, unwriteBars } from './provision.ts';
import { USER_AGENT, type Sees } from './scripts.ts';
import { run, until } from './shell.ts';
import { Env } from '../../config/env.ts';
import * as ui from './ui.ts';
import { bodySize, contentSize } from '../../config/iosText.ts';

/** What settings need of the device: its session's state, simctl, the page's scripts and documents. */
type View = Pick<IosDevice, 'core' | 'token' | 'native' | 'sim' | 'script' | 'sees' | 'doc' | 'viewport' | 'ready' | 'open' | 'reopenNow' | 'screenPoints' | 'contexts' | 'orientation'>;

/** Whether a user agent is Safari's desktop one (it says Macintosh, and neither iPhone nor iPad). */
export function desktopAgent(agent: string) {
	return /Macintosh/.test(agent) && !/iPhone|iPad/.test(agent);
}

/** Whether a viewport width is the one Page Zoom should give, within rounding. */
export function zoomed(width: number, expected: number) {
	return Math.abs(width - expected) <= Math.max(2, expected * 0.01);
}

/**
 * Applies settings, recording each before it is tried (a failure half way leaves `reset` knowing
 * what to put back), then proves what the page can see.
 */
export async function change(d: View, settings: Partial<Settings>) {
	const { core } = d;
	const safari = core.target.browser === 'safari';
	let relaunch = false;
	if (settings.forcedColors) throw new Unsupported('iOS has no forced colours');
	// Desktop browsers' font settings: phones have none (text size is textScale).
	if (settings.fontSize !== undefined && settings.fontSize !== 16) throw new Unsupported(`iOS browsers have no default font size setting (asked for ${settings.fontSize})`);
	if (settings.minimumFontSize !== undefined && settings.minimumFontSize !== 0)
		throw new Unsupported(`iOS browsers have no minimum font size setting (asked for ${settings.minimumFontSize})`);
	if (settings.pointer === 'fine') throw new Unsupported('The simulator has no fine pointer to give the page');
	if (settings.colorScheme && settings.colorScheme !== core.state.colorScheme) {
		core.state.colorScheme = settings.colorScheme;
		await d.sim().setAppearance(settings.colorScheme);
	}
	if (settings.textScale !== undefined && settings.textScale !== core.state.textScale) {
		const changed = contentSize(settings.textScale) !== contentSize(core.state.textScale);
		core.state.textScale = settings.textScale;
		if (changed) await d.sim().setContentSize(contentSize(settings.textScale));
	}
	if (settings.reducedMotion !== undefined && settings.reducedMotion !== core.state.reducedMotion) {
		core.state.reducedMotion = settings.reducedMotion;
		await d.sim().spawnProcess(['defaults', 'write', 'com.apple.Accessibility', 'ReduceMotionEnabled', '-int', settings.reducedMotion ? '1' : '0']);
		relaunch = true;
	}
	if (settings.timeZone !== undefined && settings.timeZone !== core.state.timeZone) {
		await hostZone(d, settings.timeZone);
		core.state.timeZone = settings.timeZone;
		relaunch = true;
	}
	if (relaunch) await d.reopenNow((await d.doc()).url);
	await proveSettings(d, settings);
	const perSite = (settings.zoom !== undefined && settings.zoom !== core.state.zoom.percent) || (settings.desktopSite !== undefined && settings.desktopSite !== core.state.desktopSite.on);
	if (!perSite) return;
	if (!safari)
		throw new Unsupported(`${core.target.browser} on iOS has ${settings.zoom !== undefined ? 'no page zoom' : 'no desktop site'} this suite can set`);
	// Set on the site's blank page, then the page opened again: Safari 15 offers to translate a page in
	// another language than the system's, and its page menu's button then asks to enable translation
	// instead of opening (CI run 51275412276: every Page Zoom asked on the Italian services page). The
	// blank page has no text to translate; both settings are the site's, not the page's.
	const page = (await d.doc()).url;
	const origin = new URL(page).origin;
	const blank = `${origin}/__ci/blank`;
	if (page !== blank) await d.open(blank);
	if (settings.zoom !== undefined && settings.zoom !== core.state.zoom.percent) {
		const width = (await d.viewport()).innerWidth;
		const was = core.state.zoom;
		core.state.zoom = { percent: settings.zoom, origin };
		const from = await ui.zoom(d.native, settings.zoom, was.percent).catch((error: unknown) => untouched(error, () => (core.state.zoom = was)));
		core.mappings.clear();
		await d.ready();
		await proveZoom(d, width, from, settings.zoom);
	}
	if (settings.desktopSite !== undefined && settings.desktopSite !== core.state.desktopSite.on) {
		const was = core.state.desktopSite;
		core.state.desktopSite = { on: settings.desktopSite, origin };
		await ui.desktopSite(d.native, settings.desktopSite).catch((error: unknown) => untouched(error, () => (core.state.desktopSite = was)));
		core.mappings.clear();
		await d.ready();
		await proveDesktopSite(d, settings.desktopSite);
	}
	if (page !== blank) await d.open(page);
}

/**
 * A page menu setting that failed before the menu was touched (Untouched), or that Safari cannot take
 * at all (Unsupported, thrown before the menu opens), leaves nothing for `reset` to put back: the change
 * recorded before it is taken back. Otherwise every later reset would try the menu again (CI, iOS 15.5:
 * 530 scenarios after one), or ask Safari to come back from a zoom it was never at ("page zoom 80%",
 * which Safari has not: 18.6 phone-1, 25 Dec 2026, 523 scenarios not run). Rethrows.
 */
export function untouched(error: unknown, takeBack: () => void): never {
	if (error instanceof ui.Untouched || error instanceof Unsupported) takeBack();
	throw error;
}

/** Page Zoom proven in the page: its viewport is as many CSS pixels narrower as the zoom is larger. */
async function proveZoom(d: View, before: number, from: number, to: number) {
	const expected = (before * from) / to;
	let width = 0;
	try {
		await until(`the page at ${to}% Page Zoom`, 10000, async () => {
			width = (await d.viewport()).innerWidth;
			return zoomed(width, expected);
		});
	} catch (error) {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		throw new DeviceFault(`Page Zoom ${to}%: the page is ${width} CSS pixels wide, not about ${Math.round(expected)}`);
	}
}

/** The desktop or mobile site proven in the page: Safari asks for the desktop site as a Mac. */
async function proveDesktopSite(d: View, desktop: boolean) {
	let agent = '';
	try {
		await until(`the ${desktop ? 'desktop' : 'mobile'} site`, 15000, async () => {
			agent = await d.script<string>(USER_AGENT, true);
			return desktopAgent(agent) === desktop;
		});
	} catch (error) {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		throw new DeviceFault(`Asked for the ${desktop ? 'desktop' : 'mobile'} site, the page says it runs in ${agent}`);
	}
}

/** What the page sees must be what was set: theme, motion, time zone. */
async function proveSettings(d: View, settings: Partial<Settings>) {
	const wanted = settings.colorScheme !== undefined || settings.reducedMotion !== undefined || settings.timeZone !== undefined || settings.textScale !== undefined;
	if (!wanted) return;
	// How large the page's own system text is: with three simulators at work a page opened 1.3 s after the
	// size was set still had the old one (iPhone SE, iOS 15.5, 26 Dec 2026).
	const text = settings.textScale === undefined ? undefined : bodySize(settings.textScale);
	let seen: Sees | undefined;
	try {
		await until('the page to see the settings', 10000, async () => {
			seen = await d.sees();
			return (
				(settings.colorScheme === undefined || seen.dark === (settings.colorScheme === 'dark')) &&
				(settings.reducedMotion === undefined || seen.reducedMotion === settings.reducedMotion) &&
				(settings.timeZone === undefined || seen.timeZone === settings.timeZone) &&
				(text === undefined || Math.abs(seen.bodyText - text) < 0.5)
			);
		});
	} catch (error) {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		throw new DeviceFault(`The page does not see the settings applied: ${JSON.stringify(settings)}; it sees ${JSON.stringify(seen)}`);
	}
}

/**
 * The simulator's time zone, which is the host Mac's: set there, read by the browser's processes when
 * they start (the browser is started again after). `launchctl setenv TZ` in the simulator did not reach
 * the page, in Safari on iOS 15.5 and 18.6 nor in WKWebView (CI runs 51320866412 and 51415341818), and
 * the Mac's own zone did, at once (51415341818, iOS 18.6). It is the job's own Mac on CI, one target
 * at a time; on anyone else's it is not touched. `undefined` puts back the zone it had before.
 */
export async function hostZone(d: Pick<View, 'core' | 'token'>, zone: string | undefined) {
	const { core } = d;
	if (Env.parse(process.env).CI !== 'true') throw new Unsupported("The simulator's time zone is the Mac's own: it is changed on CI only, where the Mac is the job's");
	d.token.check('time zone');
	core.hostZone ??= /Time Zone: (\S+)/.exec(await run('sudo', ['systemsetup', '-gettimezone']))?.[1] ?? 'GMT';
	const to = zone ?? core.hostZone;
	d.token.check('time zone');
	const said = await run('sudo', ['systemsetup', '-settimezone', to]);
	if (!said.includes(to)) throw new DeviceFault(`The Mac's time zone was not set to ${to}: ${said.trim()}`);
}

/** Puts back what a scenario changed: per-site settings on their site, the rest anywhere. */
export async function restore(d: View, forget = forgetSitePreferences) {
	const { core } = d;
	const base = core.baseline();
	const state = core.state;
	if (state.timeZone !== undefined) {
		await hostZone(d, undefined);
		state.timeZone = undefined;
		await d.reopenNow(core.blank);
		// Back to what the page saw at launch.
		if (core.pageTimeZone) await proveSettings(d, { timeZone: core.pageTimeZone });
	}
	if (state.bars !== base.bars) {
		if (base.bars) await place(d, base.bars);
		else if (state.bars) {
			// The configuration names no position: the browser keeps its own layout.
			const moved = state.bars;
			state.bars = undefined;
			if (await unwriteBars(core.sim.udid, core.configured, moved, d.token)) await d.reopenNow(core.blank);
		}
	}
	await restoreSites(d).catch((error: unknown) => forgetSites(d, error, forget));
	await change(d, { colorScheme: base.colorScheme, textScale: base.textScale, reducedMotion: base.reducedMotion });
}

/** Page zoom and the desktop site, by Safari's own menu, on the site they were set for. */
async function restoreSites(d: View) {
	const { core } = d;
	const base = core.baseline();
	const state = core.state;
	for (const [key, origin] of [
		['zoom', state.zoom.percent !== base.zoom.percent ? state.zoom.origin : undefined],
		['desktopSite', state.desktopSite.on !== base.desktopSite.on ? state.desktopSite.origin : undefined]
	] as const) {
		if (!origin) continue;
		await d.open(`${origin}/__ci/blank`);
		// The menu reads its own state: asked for the baseline, it moves there from wherever it is.
		if (key === 'zoom') {
			const width = (await d.viewport()).innerWidth;
			const from = await ui.zoom(d.native, base.zoom.percent, state.zoom.percent);
			await d.ready();
			await proveZoom(d, width, from, base.zoom.percent);
			state.zoom = { percent: base.zoom.percent };
		} else {
			await ui.desktopSite(d.native, base.desktopSite.on);
			await d.ready();
			await proveDesktopSite(d, base.desktopSite.on);
			state.desktopSite = { on: base.desktopSite.on };
		}
	}
}

/**
 * Where Safari's menu does not put them back, they are taken from what Safari keeps for its sites, and the page
 * must show it. The scenario the menu failed in has its failure; tried by the same menu again and again, it
 * became every later one's too, and the restart's (iPhone 16 Pro Max, iOS 18.6, CI run 52878852159: a menu that
 * stayed open, and 583 scenarios not run).
 */
export async function forgetSites(d: View, error: unknown, forget = forgetSitePreferences) {
	const { core } = d;
	if (core.target.browser !== 'safari' || !isDeviceFault(error)) throw error;
	const base = core.baseline();
	await d.sim().terminateApp(core.bundle).catch(() => {});
	const tables = await forget(core.sim.udid, d.token);
	console.log(`Safari's menu did not put its settings for this site back (${firstLine(error)}): ${tables.length ? `taken from ${tables.join(', ')}` : 'Safari keeps none in its database'}`);
	await d.reopenNow(core.blank);
	const { webView } = await d.screenPoints();
	if (!webView) throw new Error('Safari shows no web view after it forgot its settings for this site: its Page Zoom is not proven', { cause: error });
	await proveZoom(d, webView.width, 100, base.zoom.percent);
	await proveDesktopSite(d, base.desktopSite.on);
	core.state.zoom = { percent: base.zoom.percent };
	core.state.desktopSite = { on: base.desktopSite.on };
}
