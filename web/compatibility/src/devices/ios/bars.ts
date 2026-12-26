// The browser's bars on iOS: folded by a swipe, and moved where the browser lets them (Safari's and
// Firefox's address bar, Safari's tab bar on iPad) by writing the setting where the browser reads it
// at launch, starting it again, and proving the position on the screen.
import { setTimeout as delay } from 'node:timers/promises';
import { Abandoned, DeviceDied, Unsupported } from '../device.ts';
import type { IosDevice } from './device.ts';
import { readDefault, writeBars } from './provision.ts';
import { until } from './shell.ts';
import * as ui from './ui.ts';
import { barEdge, barsPlan, barsProvenUpright, defaultsEqual, isTablet, LISTED_WITHIN, safariStarts } from './versions.ts';

/** What the bars need of the device. */
type View = Pick<IosDevice, 'core' | 'token' | 'native' | 'doc' | 'open' | 'reopenNow' | 'screenPoints' | 'sim' | 'contexts' | 'orientation'>;

/** How much taller Safari's separate tab bar is than its compact one on iPad, with two tabs open, at least (points). */
const SEPARATE_TAB_ROW = 20;

type Written = { plist: string; values: Record<string, number | boolean | string> };

/**
 * Swipes the page up so that the bars fold, and with `check`, says whether they did: the bars measured
 * before and after, from the whole screen. Without it only the screen's size is needed, which is the
 * same until the device turns (`core.screens`).
 */
export async function fold(d: View, check = true) {
	const before = check ? await d.screenPoints() : undefined;
	const screen = before?.screen ?? (await screenSize(d));
	const x = screen.width / 2;
	await ui.flick(d.native, { x, y: screen.height * 0.67 }, { x, y: screen.height * 0.32 }, 250);
	// The blank page each scenario starts on shows the bars out again: its calibration stays.
	d.core.mappings.dropGuesses();
	await delay(1200);
	if (!before) return true;
	const after = (await d.screenPoints()).bars;
	return after.top + after.bottom < before.bars.top + before.bars.bottom - 4;
}

/** The screen in points, as last measured in this orientation. */
async function screenSize(d: View) {
	return d.core.screens.get(d.core.state.orientation) ?? (await d.screenPoints()).screen;
}

/**
 * Moves the bar: written where the browser reads it, the browser started again (on the blank page,
 * where the bar is proven), then the page it was on opened again.
 */
export async function place(d: View, where: 'top' | 'bottom' | 'compact') {
	const { core } = d;
	const url = (await d.doc()).url;
	const before = core.state.bars;
	const plan = barsPlan(core.target, core.sim.version, where);
	if ('unsupported' in plan) throw new Unsupported(plan.unsupported);
	// On iPad the bar is at the top either way: the separate tab bar is a row taller than the
	// compact one, measured on the blank page with two tabs open under each layout.
	const compare = ipadSafari(d) && before !== undefined && before !== where;
	let measured = 0;
	if (compare) {
		await d.reopenNow(core.blank);
		measured = await twoTabsTop(d);
	}
	core.state.bars = where;
	const written = await writeBars(core.sim.udid, core.configured, where, d.token);
	if ('unsupported' in written) throw new Unsupported(written.unsupported);
	await d.reopenNow(core.blank);
	await proveBars(d, where, written);
	if (compare) {
		const top = await twoTabsTop(d);
		// Back to the one tab every scenario starts with.
		await d.reopenNow(core.blank);
		proveTabRow(where, top, before, measured);
	}
	if (url !== core.blank) await d.open(url);
}

function ipadSafari(d: View) {
	return d.core.target.browser === 'safari' && isTablet(d.core.target);
}

/**
 * Throws unless the separate tab bar (`top`) measured a row taller than the compact one: `top` is the
 * top bars' height with `where`, `otherTop` with `other`, each with two tabs open.
 */
function proveTabRow(where: 'top' | 'bottom' | 'compact', top: number, other: string, otherTop: number) {
	const taller = where === 'top' ? top - otherTop : otherTop - top;
	if (taller < SEPARATE_TAB_ROW)
		throw Error(
			`Safari on iPad did not change its tab bar to ${where}: with two tabs open the top bars are ${Math.round(top)} points with ${where} and ` +
				`${Math.round(otherTop)} with ${other}, where the separate tab bar should add a row of ${SEPARATE_TAB_ROW} points or more (EnableStandaloneTabBar read back as written)`
		);
}

/**
 * The top bars' height (points) with a second tab open: Safari on iPad shows no separate tab bar for
 * one tab, so the layouts are told apart with two. The caller starts Safari again afterwards (one tab).
 */
async function twoTabsTop(d: View): Promise<number> {
	const { core } = d;
	const second = `${core.blank}?tab=2`;
	const opened = async () => (await d.contexts()).some((c) => c.url?.split('#')[0] === second);
	const again = safariStarts(core.sim.version) > 1;
	await d.sim().openUrl(second);
	try {
		await until('Safari to open a second tab', again ? LISTED_WITHIN : 30000, opened, 500).catch(async (error: unknown) => {
			if (!again || error instanceof Abandoned || error instanceof DeviceDied) throw error;
			// Safari 17 may show a page and never list it (versions.ts `safariStarts`): ended and only
			// launched, it brings back both tabs, and the one in front is listed.
			await d.sim().terminateApp(core.bundle).catch(() => {});
			await delay(1500);
			core.context = undefined;
			core.expected = second;
			core.mappings.clear();
			await d.sim().launchApp(core.bundle);
			await until('Safari, started again, to bring back its second tab', 30000, opened, 500);
			console.log(`Safari listed no second tab in the web inspector for ${LISTED_WITHIN / 1000} s: started again, and its second tab came back`);
		});
	} catch (error) {
		if (error instanceof Abandoned || error instanceof DeviceDied) throw error;
		throw Error(`Safari on iPad opened no second tab at ${second}: its tab bar layout is told apart with two tabs (${(error as Error).message})`);
	}
	// The tab bar animates in: measured once two looks agree.
	let last = NaN;
	for (let tries = 0; tries < 6; tries++) {
		await delay(800);
		const top = (await d.screenPoints()).bars.top;
		if (Math.abs(top - last) < 1) return top;
		last = top;
	}
	return last;
}

/** The browser kept the values written (Safari removes PreferredCapsuleLayoutStyle values it does not accept, at launch). */
async function proveKept(d: View, written: Written) {
	const { core } = d;
	for (const [key, value] of Object.entries(written.values)) {
		const read = await readDefault(core.sim.udid, written.plist, key, d.token);
		if (!defaultsEqual(read, value)) throw Error(`${core.target.browser} did not keep ${key} = ${value} at launch (it reads ${read ?? 'nothing'})`);
	}
}

/**
 * Proves a bar position after the browser started again: the browser kept the values, and (but on
 * the iPad, whose bar is at the top either way) the address bar is at the edge asked for. On a phone
 * that is proven upright: in landscape Safari and Firefox put the address bar at the top whatever
 * the setting (barsProvenUpright), so a turned phone is turned upright for the proof and back.
 */
async function proveBars(d: View, where: 'top' | 'bottom' | 'compact', written: Written) {
	await proveKept(d, written);
	if (ipadSafari(d)) return;
	await upright(d, async () => {
		const { bars } = await d.screenPoints();
		const edge = barEdge(where);
		const onEdge = edge === 'top' ? bars.top > bars.bottom : bars.bottom > bars.top;
		if (!onEdge) throw Error(`The address bar is not at the ${edge} (${where}) in portrait: bars ${Math.round(bars.top)} points above, ${Math.round(bars.bottom)} below`);
	});
}

/** Runs the work in portrait where the bar is proven upright, turning a landscape phone and back. */
async function upright(d: View, work: () => Promise<void>) {
	const turned = barsProvenUpright(d.core.target) && d.core.state.orientation === 'landscape';
	if (!turned) return work();
	await d.orientation.set('portrait');
	try {
		await work();
	} catch (error) {
		// The proof's failure is what is reported; the turn back is best effort then.
		await d.orientation.set('landscape').catch(() => {});
		throw error;
	}
	await d.orientation.set('landscape');
}

/** At launch: the configuration's bar position exists here and took effect. */
export async function prepareBars(d: View) {
	const { core } = d;
	const where = core.screen.bars;
	if (!where) return;
	const plan = barsPlan(core.target, core.sim.version, where);
	if ('unsupported' in plan) throw Error(`The configuration's bar position: ${plan.unsupported}`);
	const written = await writeBars(core.sim.udid, core.configured, where, d.token);
	if ('unsupported' in written) throw Error(written.unsupported);
	await d.reopenNow(core.blank);
	await proveBars(d, where, written);
	if (ipadSafari(d)) {
		// Proven against the other layout: Safari started with each in turn, two tabs open.
		const top = await twoTabsTop(d);
		const other = where === 'top' ? 'compact' : 'top';
		const switched = await writeBars(core.sim.udid, core.configured, other, d.token);
		if ('unsupported' in switched) throw Error(switched.unsupported);
		await d.reopenNow(core.blank);
		await proveBars(d, other, switched);
		const otherTop = await twoTabsTop(d);
		const back = await writeBars(core.sim.udid, core.configured, where, d.token);
		if ('unsupported' in back) throw Error(back.unsupported);
		await d.reopenNow(core.blank);
		await proveKept(d, back);
		proveTabRow(where, top, other, otherTop);
	}
}
