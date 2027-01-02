// The simulator's screen: its picture, its points, its bars, and where the page's pixels stand on it.
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { timed } from './timing.ts';
import { Abandoned, checkpoint } from '../../core/lease.ts';
import { messageOf } from '../../errors.ts';
import type { Viewport } from '../../page/contract.ts';
import { Frame } from './frame.ts';
import type { View } from './view.ts';
import { estimate, mappingKey as shapeKey, nativeBars, nativeControls, nativeElements, type Mapping } from './geometry.ts';
import { retry, xcrun } from './shell.ts';

/** A host command or gesture slower than this is logged, with its time. */
const SLOW_MS = 5000;

/** A screenshot, upright. */
export function frame(d: View) {
	return timed('screenshots', () => screenshotNow(d));
}

export async function pixelScale(d: View) {
	const { core } = d;
	if (!core.scale) {
		const info = (await d.driver.execute('mobile: deviceScreenInfo')) as { scale?: number; statusBarSize?: { height?: number } };
		if (!info?.scale) throw Error('XCUITest gave no screen scale');
		core.scale = info.scale;
		core.statusBar = info.statusBarSize?.height ?? 0;
	}
	return core.scale;
}

/** The screen in points, the bars over the page and the web views, from the accessibility tree. */
export async function screenPoints(d: View) {
	const frame = await d.frame();
	const screen = { width: frame.size.width / frame.scale, height: frame.size.height / frame.scale };
	await d.toNative();
	const tree = nativeElements(await d.driver.getPageSource());
	const bars = nativeBars(tree, screen, d.core.statusBar);
	const controls = nativeControls(tree);
	const webView = tree.webViews.sort((a, b) => b.width * b.height - a.width * a.height)[0];
	d.core.screens.set(d.core.state.orientation, screen);
	return { frame, screen, bars, controls, webView };
}

/**
 * Appium's calibration taps an overlay twice: run on the blank page only, where nothing can be
 * pressed. Kept per viewport; presses correct it.
 */
export async function calibrate(d: View) {
	if ((await d.doc()).url !== d.core.blank) throw Error('Calibration runs on the blank page only');
	const key = d.mappingKey(await d.viewport());
	// Measured for this shape already, and nothing since moved the page on the screen (`Mappings`):
	// it took 1.5 s a scenario on iOS 15.5 and 14 s on 18.6 (CI run 51320866412).
	if (d.core.mappings.calibrated.has(key)) return;
	const mapping = await d.inWeb(() => d.driver.execute('mobile: calibrateWebToRealCoordinatesTranslation') as Promise<Mapping>, false);
	d.core.mappings.set(key, mapping, true);
}

/** The mapping known for this viewport, or a first estimate from the web view and the bars. */
export async function mapping(d: View, viewport: Viewport): Promise<Mapping | undefined> {
	const key = d.mappingKey(viewport);
	const known = d.core.mappings.get(key);
	if (known) return known;
	const { webView, bars } = await d.screenPoints();
	if (!webView) return undefined;
	const guess = estimate(webView, bars.top, viewport);
	d.core.mappings.set(key, guess);
	return guess;
}

export function mappingKey(d: View, viewport: Viewport) {
	return shapeKey(viewport, d.core.state.orientation === 'landscape');
}

async function screenshotNow(d: View) {
	const { core } = d;
	const file = join(core.results, `.simulator-${++core.shots}.png`);
	try {
		// A busy simulator refuses a picture now and then.
		const asked = Date.now();
		const taken = await timed('simctl', () =>
			retry(3, 1500, () => {
				checkpoint();
				return xcrun(['simctl', 'io', core.sim.udid, 'screenshot', '--type=png', file], { timeout: 60000 });
			})
		).then(
			() => undefined,
			async (error: unknown) => {
				// simctl alone stood still for 3 minutes on iPads with iPadOS 26.5, in three jobs of CI run 53017330283:
				// the driver is asked for the picture then.
				// Out of our time, or of simctl's own ("Operation timed out"); a scenario given up says so in such words too.
				if (error instanceof Abandoned || !/timed out/.test(messageOf(error))) throw error;
				console.log(`simctl gave no picture of the simulator in ${Math.round((Date.now() - asked) / 1000)} s: the driver was asked for it`);
				return Buffer.from(await d.driver.takeScreenshot(), 'base64');
			}
		);
		// Where a page's minutes go (iOS 27.2: 126 s for one page, CI run 51255977538).
		if (Date.now() - asked > SLOW_MS) console.log(`A screenshot of the simulator took ${Date.now() - asked} ms`);
		const raw = taken ?? (await readFile(file));
		return new Frame(raw, core.state.orientation === 'landscape', await d.pixelScale());
	} finally {
		await rm(file, { force: true });
	}
}
