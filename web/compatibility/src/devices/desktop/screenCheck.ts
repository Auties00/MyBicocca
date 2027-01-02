// Whether the screen is the one the target asks for, and holds the windows its scenarios open: asked at each start of a
// browser with a window (device.ts).
import type { Installed } from '../../config/env.ts';
import type { DeviceInfo } from '../device.ts';
import type { DesktopName } from './capabilities.ts';
import { frameOf, offeredModes, screenNeeds, sizeText, unheld, type Bars, type Size } from './display.ts';
import { ownsScreen } from './processes.ts';
import { metrics } from './scripts.ts';
import type { BrowserSettings } from './settings.ts';

/** What the check needs of the browser's own window. */
interface CheckedWindow {
	readonly target: { readonly browser: DesktopName };
	readonly options: { headless?: boolean; installed?: Installed };
	readonly info: DeviceInfo;
	readonly scale: number;
	readonly usual: Size;
	readonly settings: BrowserSettings;
	/** The browser's bars, as measured. */
	readonly viewportOffset: Bars;
	/** The screen in words, before what each start measures. */
	readonly screenBase: string;
	live(): WebdriverIO.Browser;
	cdp<T = unknown>(command: string, params?: object): Promise<T>;
}

/** Browsers that tell their pages a made-up screen by default (`screenMetrics`). */
const MADE_UP_SCREEN = new Set<DesktopName>(['brave']);

/** A screen as DevTools' Emulation.getScreenInfos gives it, in CSS pixels as the page's `screen`. */
interface ScreenInfo {
	left: number;
	top: number;
	width: number;
	height: number;
	availLeft: number;
	availTop: number;
	availWidth: number;
	availHeight: number;
}

/**
 * The scaling the target asks for must be what the page sees: it is given to Windows itself where
 * provisioning could give it a virtual display (`installed.scaling`), Chromium then taking it from
 * the display, and otherwise to the browser (`--force-device-scale-factor`); Firefox is always
 * given it (`layout.css.devPixelsPerPx`). The screen must have
 * the resolution provisioning set, and hold, besides the taskbar and at that scaling, the window
 * and the window of each viewport drawn on the screen below the browser's bars as measured: a
 * window the screen clips would test a smaller one, and a viewport it clips hides the controls the
 * suite must find on the screen. Any of them missing fails the start, where the screen was sized
 * for the run (a Windows runner's display, Linux's virtual screen). It also notes the screen's
 * room, which windows grow into for viewports larger than their page (settings.ts).
 */
export async function checkScreen(w: CheckedWindow) {
	const m = await screenMetrics(w);
	const ratio = m.ratio;
	// A target at 100% takes the screen's own ratio (a Retina Mac's 2), recorded below.
	if (w.scale !== 1 && Math.abs(ratio - w.scale) > 0.01)
		throw Error(
			`The page sees a pixel ratio of ${ratio}, not the ${w.scale} the target asks for`
		);
	// Where provisioning set the system's scaling (Windows on a virtual display), the page's ratio
	// is the system's: Chromium is not forced to it (capabilities.ts), Firefox's factor repeats it.
	const system = w.options.headless ? undefined : w.options.installed?.scaling;
	if (system !== undefined && Math.abs(ratio - system) > 0.01)
		throw Error(
			`The page sees a pixel ratio of ${ratio}, but provisioning set Windows to ${Math.round(system * 100)}%`
		);
	// Chromium scaled by a factor the system does not have divides the screen's size by it twice
	// (Edge at 125% on Windows at 100%: 1638×921 for 2560×1440), and what the taskbar leaves of it
	// once, as it should: a screen smaller than that is one divided twice. Forced on a system at the
	// same scaling it divides the screen twice too, which is why it is not forced there: a screen
	// that is not the one provisioning set fails below.
	const twice = system === undefined && m.screenWidth < m.availWidth - 1 ? ratio : 1;
	const screen = {
		width: Math.round(m.screenWidth * twice),
		height: Math.round(m.screenHeight * twice)
	};
	const room = {
		x: Math.ceil(m.availLeft),
		y: Math.ceil(m.availTop),
		width: Math.floor(m.availWidth),
		height: Math.floor(m.availHeight)
	};
	w.settings.room = w.options.headless ? undefined : room;
	const pixels = (s: { width: number; height: number }) => ({
		width: Math.round(s.width * ratio),
		height: Math.round(s.height * ratio)
	});
	const [screenPixels, roomPixels] = [pixels(screen), pixels(room)];
	const wanted = w.options.installed?.screen;
	if (wanted && !w.options.headless) {
		const { width: w, height: h } = screenPixels;
		if (Math.abs(w - wanted.width) > 2 || Math.abs(h - wanted.height) > 2)
			throw Error(
				`The screen is ${w}×${h}, not the ${wanted.width}×${wanted.height} provisioning set`
			);
	}
	if (!w.options.headless && (wanted || ownsScreen())) {
		// Provisioning sets the largest mode offered when none holds them all (two pixels for the
		// rounding of the screen's CSS size).
		const bars = w.viewportOffset;
		const missing = unheld(screenNeeds(w.usual, frameOf(bars), ratio), roomPixels, 2);
		if (missing.length)
			throw Error(
				`The screen, ${sizeText(screenPixels)} (${sizeText(roomPixels)} besides the taskbar), cannot hold at ${Math.round(ratio * 100)}%, below the browser's bars (${bars.left} and ${bars.top} CSS pixels at the side and top): ${missing.join('; ')}. The display offers ${process.platform === 'win32' ? await offeredModes() : sizeText(screenPixels)}`
			);
	}
	// Built afresh from the base description at each start: a relaunch measures again, it never adds.
	w.info.screen = `${w.screenBase}, screen ${screen.width}×${screen.height} at ${ratio}${m.told ? `, the page told ${m.told}` : ''}`;
}

/**
 * METRICS, with the screen from the browser itself where the page is told another. Brave's
 * fingerprinting protection, on by default, gives each page a made-up screen, a new one each
 * launch (1366×768 and 1360×996 on a 1920×1200 Xvfb, 1680×1050 on a 1638×921 Windows screen),
 * and leaves the window's sizes and the pixel ratio alone. DevTools' Emulation.getScreenInfos
 * answers what Chrome's page sees (the same size divided twice at a forced scale, Brave 1.101 on
 * Windows), so checkScreen reads the same on both, and Brave keeps its Shields at their defaults,
 * as its users have them. The made-up screen is noted beside the real one.
 */
async function screenMetrics(w: CheckedWindow) {
	const m = await metrics(w.live());
	if (!MADE_UP_SCREEN.has(w.target.browser)) return { ...m, told: '' };
	const { screenInfos: screens } = await w.cdp<{ screenInfos: ScreenInfo[] }>(
		'Emulation.getScreenInfos'
	);
	const rect = screens.length === 1 ? undefined : await w.live().getWindowRect();
	const [x, y] = rect ? [rect.x + rect.width / 2, rect.y + rect.height / 2] : [0, 0];
	const real = rect
		? screens.find((s) => x >= s.left && x < s.left + s.width && y >= s.top && y < s.top + s.height)
		: screens[0];
	if (!real)
		throw Error(
			`The browser names no screen under its window (${JSON.stringify(rect)}): ${JSON.stringify(screens)}`
		);
	return {
		...m,
		screenWidth: real.width,
		screenHeight: real.height,
		availWidth: real.availWidth,
		availHeight: real.availHeight,
		availLeft: real.availLeft,
		availTop: real.availTop,
		told: `${m.screenWidth}×${m.screenHeight}`
	};
}
