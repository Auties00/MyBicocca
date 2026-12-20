// The browser's bars on iOS: folded by a swipe, and moved where the browser lets them (Safari's and
// Firefox's address bar, Safari's tab bar on iPad) by writing the setting where the browser reads it
// at launch, starting it again, and proving the position on the screen.
import { setTimeout as delay } from 'node:timers/promises';
import { Unsupported } from '../device.ts';
import type { IosDevice } from './device.ts';
import { readDefault, writeBars } from './provision.ts';
import * as ui from './ui.ts';
import { barEdge, barsPlan, defaultsEqual, isTablet } from './versions.ts';

/** What the bars need of the device. */
type View = Pick<IosDevice, 'core' | 'token' | 'native' | 'doc' | 'open' | 'reopenNow' | 'screenPoints'>;

/** How much taller Safari's separate tab bar is than its compact one on iPad, at least (points). */
const SEPARATE_TAB_ROW = 20;

export async function fold(d: View) {
	const { bars: before, screen } = await d.screenPoints();
	const x = screen.width / 2;
	await ui.flick(d.native, { x, y: screen.height * 0.67 }, { x, y: screen.height * 0.32 }, 250);
	d.core.mappings.clear();
	await delay(1200);
	const after = (await d.screenPoints()).bars;
	return after.top + after.bottom < before.top + before.bottom - 4;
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
	// compact one, measured on the blank page with each.
	const compare = ipadSafari(d) && before !== undefined && before !== where;
	let measured = 0;
	if (compare) {
		await d.reopenNow(core.blank);
		measured = (await d.screenPoints()).bars.top;
	}
	core.state.bars = where;
	const written = await writeBars(core.sim.udid, core.configured, where, d.token);
	if ('unsupported' in written) throw new Unsupported(written.unsupported);
	await d.reopenNow(core.blank);
	const top = await proveBars(d, where, written);
	if (compare) proveTabRow(where === 'top' ? top - measured : measured - top, where);
	if (url !== core.blank) await d.open(url);
}

function ipadSafari(d: View) {
	return d.core.target.browser === 'safari' && isTablet(d.core.target);
}

function proveTabRow(taller: number, where: string) {
	if (taller < SEPARATE_TAB_ROW)
		throw Error(`Safari on iPad did not change its tab bar to ${where} (the top bars changed by ${Math.round(taller)} points): EnableStandaloneTabBar is not read`);
}

/**
 * Proves a bar position after the browser started again: the browser kept the values (Safari
 * removes PreferredCapsuleLayoutStyle values it does not accept, at launch), and the address bar
 * is at the edge asked for. Returns the top bars' height (points).
 */
async function proveBars(d: View, where: 'top' | 'bottom' | 'compact', written: { plist: string; values: Record<string, number | boolean | string> }) {
	const { core } = d;
	for (const [key, value] of Object.entries(written.values)) {
		const read = await readDefault(core.sim.udid, written.plist, key, d.token);
		if (!defaultsEqual(read, value)) throw Error(`${core.target.browser} did not keep ${key} = ${value} at launch (it reads ${read ?? 'nothing'})`);
	}
	const { bars } = await d.screenPoints();
	if (!ipadSafari(d)) {
		const edge = barEdge(where);
		const onEdge = edge === 'top' ? bars.top > bars.bottom : bars.bottom > bars.top;
		if (!onEdge) throw Error(`The address bar is not at the ${edge} (${where}): bars ${Math.round(bars.top)} points above, ${Math.round(bars.bottom)} below`);
	}
	return bars.top;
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
	const top = await proveBars(d, where, written);
	if (ipadSafari(d)) {
		// Proven against the other layout: Safari started with each in turn.
		const other = where === 'top' ? 'compact' : 'top';
		const switched = await writeBars(core.sim.udid, core.configured, other, d.token);
		if ('unsupported' in switched) throw Error(switched.unsupported);
		await d.reopenNow(core.blank);
		const otherTop = await proveBars(d, other, switched);
		await writeBars(core.sim.udid, core.configured, where, d.token);
		await d.reopenNow(core.blank);
		proveTabRow(where === 'top' ? top - otherTop : otherTop - top, where);
	}
}
