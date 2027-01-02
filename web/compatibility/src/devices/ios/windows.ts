// The iPad's windows (multitasking modes, iPadOS 26's resizable windows), the tabs a page opens, and
// a page installed as a Home Screen web app: each found again in the web inspector and driven as a
// device of its own under the same lease.
import { setTimeout as delay } from 'node:timers/promises';
import { Abandoned, DeviceDied, DeviceFault, Unsupported, type Device, type WindowMode } from '../device.ts';
import type { View as Whole } from './view.ts';
import { pickOpened } from '../opened.ts';
import type { WebContext } from './popups.ts';
import { removeWebClips } from './provision.ts';
import { OPENED_URL } from './scripts.ts';
import { until } from './shell.ts';
import * as ui from './ui.ts';
import { SAFARI, parseVersion, windowFits, windowModes } from './versions.ts';
import { FIREFOX_BARS, sizeWindow, type Limits } from './windowSize.ts';

/** What windows and tabs need of the device. */
type View = Pick<
	Whole,
	'core' | 'info' | 'app' | 'driver' | 'native' | 'sim' | 'contexts' | 'toWeb' | 'viewport' | 'open' | 'reopenNow' | 'screenPoints' | 'sibling' | 'turn' | 'script' | 'hideKeyboard' | 'keyboardShown' | 'readOrientation' | 'throughOpener' | 'losesTabs'
>;

/** The touches windows are changed by, a stand-in's in the tests. */
type Hands = Pick<typeof ui, 'appWindow' | 'multitask' | 'divide' | 'settings' | 'shutSidebar' | 'windowCorner'>;

/** From iPadOS 26 on full screen and windows are a choice in Settings, for every app. */
const bySettings = (d: Pick<View, 'core'>) => parseVersion(d.core.sim.version).major >= 26;

/**
 * Whether the iPad has its apps in windows or on the whole screen, read from the iPad (iPadOS 26 and later): by the
 * corner SpringBoard draws on a window. An open keyboard covers it: put away before it is taken for missing.
 */
async function windowsNow(d: View, hands: Pick<Hands, 'windowCorner'>): Promise<WindowMode> {
	const { core } = d;
	let corner = await hands.windowCorner(d.native);
	if (!corner && core.state.window !== 'full' && (await keysAway(d))) corner = await hands.windowCorner(d.native);
	if (!corner) return 'full';
	// Stage Manager's windows have the same corner.
	return core.state.window === 'stage-manager' ? 'stage-manager' : 'ipados-windows';
}

/**
 * The windows as the next scenario finds them, and whether they stay. From iPadOS 26 on each change is a way through
 * Settings and back, 60 to 80 minutes in each part of an iPad, and after one in five of them iPadOS 27.0's display
 * service crashed on the 13-inch iPad (CI run 53129632384). The scenarios that size a window stand side by side: the
 * windows stay for the next one, and give way to the whole screen before anything else is done (`IosDevice.guard`).
 * They stay only where nothing else is to be put back, which was always done on the whole screen; but for the text size,
 * set by simctl, and Page Zoom, which the scenarios set in a window too: of the same menu, by the same touches.
 */
export async function windowsBetween(d: View, hands: Hands = ui): Promise<boolean> {
	const { core } = d;
	if (!bySettings(d)) {
		if (core.state.window !== 'full') await setWindow(d, 'full', hands);
		return false;
	}
	const now = await windowsNow(d, hands);
	if (now === 'full' && core.state.window === 'full') return false;
	if (now !== core.state.window) console.log(`The iPad's windows are ${now}, where ${core.state.window} was left`);
	if (now === 'ipados-windows' && nothingElse(core.state, core.baseline()) && (await d.readOrientation()) === core.baseline().orientation) {
		core.state.window = now;
		return true;
	}
	await setWindow(d, 'full', hands);
	return false;
}

/** Whether nothing differs from the configuration but the windows, the text size and Page Zoom, which are put back in a window. */
function nothingElse(state: View['core']['state'], base: View['core']['state']) {
	return (
		state.timeZone === undefined &&
		state.desktopSite.on === base.desktopSite.on &&
		(['colorScheme', 'reducedMotion', 'bars', 'orientation'] as const).every((key) => state[key] === base[key])
	);
}

/** `hands`: the touches it is done by, a stand-in's in the tests. */
export async function setWindow(d: View, mode: WindowMode, hands: Hands = ui) {
	const { core } = d;
	const modes = windowModes(core.sim.version, core.target.device);
	if (!modes.includes(mode)) throw new Unsupported(`iPadOS ${core.sim.version} has no ${mode} this suite can drive`);
	const settings = bySettings(d);
	core.windowsKept = false;
	const from = core.state.window;
	if (settings) {
		// Windows are seen by their corner; that none is seen does not prove the whole screen where windows were left.
		const now = await windowsNow(d, hands);
		core.windowsRead = true;
		if (mode === now && (mode === from || mode !== 'full')) {
			core.state.window = mode;
			return;
		}
		console.log(`The iPad's windows, change ${++core.windowChanges} of this job: ${now} to ${mode}`);
	} else if (mode === from) return;
	core.state.window = mode;
	core.mappings.clear();
	// On its side the tree puts the menu's items and the Home Screen's icons where they are not drawn
	// (iPad Air, iPadOS 17.5: "Split View" pressed chose Slide Over, Contacts said at 657,140 and drawn at
	// 178,107): turned upright for these touches, and back with the windows as they then are.
	const menu = !settings && [from, mode].some((m) => m !== 'full' && m !== 'stage-manager');
	const side = menu && core.state.orientation === 'landscape';
	/** The mode the iPad may be in, whatever fails. */
	let now = from;
	try {
		if (settings) {
			if (mode !== 'full') now = mode;
			// Each by its names across 26.x: "Full-Screen Apps" on 26.5 (rented Mac, 24 Dec 2026).
			const option = { full: ['Full-Screen Apps', 'Full Screen Apps'], 'ipados-windows': ['Windowed Apps'], 'stage-manager': ['Stage Manager'] }[mode as 'full'];
			// A row of Settings' own list: its search does not always find the page (ui.ts `settings`).
			await hands.settings(d.native, 'Multitasking & Gestures', option, true).catch((error: Error) => {
				// Listed by model in versions.ts, proven here: a wrong list fails the run, naming the iPad.
				if (mode === 'stage-manager' && /is not on the screen/.test(error.message))
					throw ui.noStageManager(core.target.device, core.sim.version, 'Settings (Multitasking & Gestures)');
				throw error;
			});
			// The system may end the browser as it changes the windows: XCTest then waits a minute for it to come to
			// the front and says nothing (iPad Air, iPadOS 26.5: twice in a row, and the job's other 298 scenarios
			// not run, CI run 52878852159). 1: not running (XCUIApplicationState).
			if (Number(await d.driver.execute('mobile: queryAppState', { bundleId: d.native.bundle })) === 1) {
				// A page can end it too: said where the run's reader sees it.
				console.log(`::warning title=Browser ended::The browser was gone as its windows became ${mode}, with ${core.expected ?? 'no page'} shown: started again`);
				await d.reopenNow(core.blank);
			}
		} else {
			if (side) await d.turn('portrait');
			if (from === 'stage-manager') await stageManager(d, false);
			// Out of Split View or Slide Over first: the menu offers each mode from full screen.
			else if (from !== 'full') await hands.multitask(d.native, 'full');
			if (from !== 'full' && mode !== 'full') await until(`the browser's window to be whole after ${from}`, 10000, () => isWhole(d, hands));
			if (mode !== 'full') now = mode;
			if (mode === 'stage-manager') await stageManager(d, true);
			else if (mode !== 'full') await hands.multitask(d.native, mode as 'split-half');
			if (side) await d.turn('landscape');
		}
		await delay(1000);
		let own = await hands.appWindow(d.native);
		const { screen } = await d.screenPoints();
		// Halves chosen upright are 490 of 820 points, and 795 of 1180 once the iPad is on its side again (iPad
		// Air, iPadOS 17.5): the divider is then drawn to the middle, as a person does. Upright there is only the wider share.
		if (mode === 'split-half' && !windowFits(mode, own, screen)) {
			await hands.divide(d.native, screen.height > screen.width ? 0.62 : 0.5);
			own = await hands.appWindow(d.native);
		}
		// iPadOS 26 gives an app the window it last had, which may be as large as the screen (the 26.5 iPad on
		// the rented Mac, 24 Dec 2026: Windowed Apps on, Safari's window 820x1180 on an 820x1180 screen, only
		// its corner showing): made smaller as a person does it, by that corner.
		if (settings && mode !== 'full' && windowFits('full', own, screen)) {
			await ui.resizeWindow(d.native, -Math.round(screen.width / 4), -Math.round(screen.height / 4), screen, () => keysAway(d));
			own = await hands.appWindow(d.native);
		}
		if (!windowFits(mode, own, screen))
			throw new DeviceFault(`The browser's window is ${Math.round(own.width)}x${Math.round(own.height)} on a ${Math.round(screen.width)}x${Math.round(screen.height)} screen: not ${mode}`);
		// A window may be as large as the screen: on the whole screen it has no corner either.
		if (settings && mode === 'full' && (await hands.windowCorner(d.native))) throw new DeviceFault("The browser's window still has its corner: not full");
		// A browser started again meanwhile (`reopenNow`) was so before the choice was seen to hold.
		if (settings) core.windowsRead = true;
	} catch (error) {
		// What went wrong is told, not what follows from it: the next reset starts from the window there is.
		// A mode that is a setting may be on with the window still whole: it stays known until it is off.
		const setting = settings || now === 'stage-manager';
		core.state.window = !setting && (await isWhole(d, hands).catch(() => false)) ? 'full' : now;
		if (side) await d.turn('landscape').catch((e: Error) => console.log(`After it the iPad did not turn back: ${e.message}`));
		throw error;
	}
	core.context = undefined;
	await d.toWeb();
	if (settings) await closeSide(d, hands);
}

/**
 * Safari on iPadOS 26.0 opens its sidebar by itself as a window as narrow as a phone's is made wider: from about
 * 1045 points on it is drawn, and the page is 340 narrower than its window (840 of 1180); below, the page is 10
 * narrower with nothing drawn there (552 of 562). It stays so until the sidebar is shut (iPad (A16), rented Mac,
 * 27 Dec 2026). Shut here as a person does, so that the page has its window again.
 *
 * Only by what Safari itself says: its window's width, and less for the page. A page that has not followed its
 * window yet, or is laid out wider, does not say that, and stays the fault it is.
 */
export async function closeSide(d: Pick<View, 'core' | 'native' | 'script' | 'toWeb'>, hands: Pick<typeof ui, 'shutSidebar'> = ui) {
	const { core } = d;
	if (core.target.browser !== 'safari') return;
	const beside = () => d.script<number>('return outerWidth - innerWidth * arguments[0]', true, core.state.zoom.percent / 100);
	const taken = await beside();
	if (taken <= 2) return;
	try {
		await hands.shutSidebar(d.native);
	} catch (error) {
		// A page slow to follow its window said the same for a moment: with no sidebar there was no button to shut one,
		// and the page had its whole window by then (iPadOS 27.0 and 27.2, CI run 53017330283).
		core.context = undefined;
		await d.toWeb();
		if ((await beside()) > 2) throw error;
		console.log(`The page was ${Math.round(taken)} points narrower than its window for a while, with no sidebar beside it`);
		return;
	}
	core.mappings.clear();
	core.context = undefined;
	await d.toWeb();
	// Safari gives the page its window back a moment after the sidebar is gone.
	let left = await beside();
	for (let i = 0; left > 2 && i < 20; i++) {
		await delay(250);
		left = await beside();
	}
	console.log(`Safari's own sidebar took ${Math.round(taken)} points of the window beside the page: shut by its button, ${Math.round(left)} are taken now`);
}

async function isWhole(d: View, hands: Pick<typeof ui, 'appWindow'>): Promise<boolean> {
	const { screen } = await d.screenPoints();
	return windowFits('full', await hands.appWindow(d.native), screen);
}

/**
 * Stage Manager on iPadOS 16 to 18, by SpringBoard's own setting: on the simulator
 * Control Center comes down without any of its controls (iPad Air, iPadOS 17.5: 8 pulls of 8, upright and
 * turned, rented Mac, 26 Dec 2026), and Settings has no page for it. The system takes the setting at once;
 * the window it then gives is checked above, so an iPad that versions.ts lists wrongly still fails.
 */
async function stageManager(d: View, on: boolean) {
	await d.sim().spawnProcess(['defaults', 'write', 'com.apple.springboard', 'SBChamoisWindowingEnabled', '-bool', on ? 'YES' : 'NO']);
	await delay(1500);
	await d.native.browser.execute('mobile: activateApp', { bundleId: d.native.bundle });
	await delay(1500);
}

/** Where this run's windows stopped, upright and turned (windowSize.ts). */
const limits = new WeakMap<object, Record<'portrait' | 'landscape', Limits>>();

/** iPadOS 26 windows: the corner dragged until the page's viewport has the size asked for, or the system's limit. */
export async function resize(d: View, width: number, height: number, ratio?: number, hands: Hands & Pick<typeof ui, 'windowCard' | 'resizeWindow' | 'moveWindow'> = ui) {
	const { core } = d;
	// A person makes the browser a window before resizing it: the scenarios that size the page ask for
	// a size, not for the windowing (CI run 51320866412, ios-26.5-tablet-2: 12 of them failed here).
	// `reset` puts the windowing back. What was left is not believed: read once a scenario, and after a new start.
	if (core.windowsKept || !core.windowsRead || core.state.window !== 'ipados-windows') await setWindow(d, 'ipados-windows', hands);
	const viewport = await d.viewport();
	if (ratio !== undefined && ratio !== viewport.devicePixelRatio) throw new DeviceFault(`A real window keeps the screen's device pixel ratio (${viewport.devicePixelRatio}), not ${ratio}`);
	const { screen, webView } = await d.screenPoints();
	const found = limits.get(core) ?? { portrait: {}, landscape: {} };
	limits.set(core, found);
	const forget = () => {
		core.mappings.clear();
		core.context = undefined;
	};
	return sizeWindow(
		{
			page: async () => {
				const v = await d.viewport();
				return { width: v.innerWidth, height: v.innerHeight };
			},
			card: () => hands.windowCard(d.native, screen),
			drag: async (dx, dy) => {
				const card = await hands.resizeWindow(d.native, dx, dy, screen, () => keysAway(d));
				forget();
				return card;
			},
			move: async (dx, dy) => {
				const card = await hands.moveWindow(d.native, dx, dy, screen);
				forget();
				return card;
			},
			wait: () => delay(250),
			closeSide: () => closeSide(d),
			screen,
			pointsPerCss: webView ? webView.width / viewport.visual.width : 1,
			bars: core.target.browser === 'firefox' ? FIREFOX_BARS : undefined,
			limits: found[core.state.orientation]
		},
		{ width, height }
	);
}

/** How long a tab may take to be listed, where Safari is known to lose some, before it is reached without. */
const LISTED_MS = 10_000;

/**
 * The tab the last press or navigation opened: the browser's page that was not there before it
 * (by its address when several are new), once its document is interactive. Same lease; closed by
 * `reset`; it is in front, so native input reaches it. Where Safari does not list it (`losesTabs`),
 * it is worked through the page that opened it.
 */
export async function openedTab(d: View, expect?: RegExp): Promise<Device> {
	const { core } = d;
	if (core.target.browser === 'wkwebview')
		throw Error(
			'The WKWebView test app loads window.open into its one web view (apps/WKWebView/main.swift): no second window opens, and the page that opened it is gone'
		);
	const before = core.before;
	if (!before) throw Error('No press or navigation came before: nothing can have opened a tab');
	let chosen: WebContext | undefined;
	let handedOver = false;
	/** The tab's address, as the page that opened it has it. */
	let unlisted: string | null = null;
	const asked = Date.now();
	try {
		await until('the page the last action opened', 30000, async () => {
			const fresh = (await d.contexts()).filter((c) => c.id.startsWith('WEBVIEW') && !before.has(c.id));
			// SFSafariViewController has no tabs: a window it hands to Safari is Safari's page.
			handedOver = core.target.browser === 'sfsafariviewcontroller' && fresh.some((c) => c.bundleId === SAFARI);
			chosen = pickOpened(fresh.filter(core.page), expect);
			if (!chosen && d.losesTabs && Date.now() - asked > LISTED_MS) {
				const url = await d.script<string | null>(OPENED_URL, true);
				if (url && /^https?:/.test(url) && (!expect || expect.test(new URL(url).pathname))) unlisted = url;
			}
			return !!chosen || !!unlisted;
		});
	} catch (error) {
		if (error instanceof Abandoned || error instanceof DeviceDied || !/Timed out/.test(String(error))) throw error;
		if (handedOver) throw Error('SFSafariViewController handed the new window to Safari: the app has no second window, and the page lost its opener');
		// A window may have opened all the same, in front of the page, without reaching the inspector
		// in time: `closeTabs` cannot see it, so the next reset starts the browser afresh.
		core.unseenTab = true;
		throw Error(
			`No new page in the web inspector 30 s after the last action (${core.target.browser}): the window did not open, opened in the same view, or is not inspectable`
		);
	}
	if (!chosen) {
		console.log(`The web inspector does not list the tab the page opened (${unlisted}): it is worked through that page`);
		// Not seen by `closeTabs` either.
		core.unseenTab = true;
		const tab = d.throughOpener(async () => {
			await tab.script('window.close(); return true', false).catch((error: Error) => {
				if (error instanceof Abandoned) throw error;
			});
		});
		await tab.ready();
		return tab;
	}
	const id = chosen.id;
	core.extra.add(id);
	const tab: Device & Whole = d.sibling({ ...d.info }, (c) => c.id === id, d.app, async () => {
		// A window the page opened may close itself; its opener's page is found again.
		await tab.script('window.close(); return true', false).catch((error: Error) => {
			if (error instanceof Abandoned) throw error;
		});
		core.extra.delete(id);
		core.context = undefined;
	});
	core.context = undefined;
	core.expected = chosen.url;
	await tab.toWeb(60000);
	tab.tab = id;
	await tab.ready();
	return tab;
}

/** Puts the keyboard away where it is up, for what it covers; whether it was. */
async function keysAway(d: View) {
	const up = await d.keyboardShown();
	if (up) await d.hideKeyboard();
	return up;
}

/** Between scenarios: tabs the page opened are closed, by starting the browser again on one page. */
export async function closeTabs(d: View) {
	const { core } = d;
	const pages = (await d.contexts()).filter((c) => c.id.startsWith('WEBVIEW') && core.page(c) && (!c.url || /^https?:/.test(c.url)));
	// A tab the inspector never listed stayed in front of the page for every later scenario (CI run
	// 51154186076, iOS 17.5: the university's sign-in page over 22 presses and fills, "no marker").
	if (pages.length > 1 || core.extra.size || core.unseenTab) await d.reopenNow(core.blank);
	core.extra.clear();
	core.unseenTab = false;
}

/**
 * Whether web views of more than one app are listed (`WEBVIEW_<process>.<page>`). Reading the list then
 * leaves the driver at the first app listed, not at the page chosen: a Home Screen web app's questions were
 * answered by Safari's page behind it, for as long as iOS had not yet suspended Safari (`selectApp` of
 * appium-remote-debugger 19.1.47; rented Mac, iOS 26.5, an iPhone and an iPad, 26 Dec 2026).
 */
export const severalApps = (listed: WebContext[]) =>
	new Set(listed.filter((c) => c.id.startsWith('WEBVIEW_')).map((c) => c.id.split('.')[0])).size > 1;

/** iOS 26 and later: the page added to the Home Screen and opened from there, as a device of its own. */
export async function installWebApp(d: View, url: string): Promise<Device> {
	const { core } = d;
	if (core.installed) await core.installed.close();
	// Icons of earlier installs go; SpringBoard forgets them when it starts again.
	if (await removeWebClips(core.sim.udid)) {
		await d.sim().spawnProcess(['launchctl', 'stop', 'com.apple.SpringBoard']);
		await delay(5000);
		await d.driver.execute('mobile: activateApp', { bundleId: SAFARI });
		core.context = undefined;
	}
	await d.open(url);
	// A name of its own, so its icon is the one opened whatever else is on the Home Screen.
	const name = `CI app ${++core.installs}`;
	await ui.addToHomeScreen(d.native, name).catch((error: unknown) => {
		// Its keys hid the form from `covers`, and the key that puts them away added the web app, which put Safari
		// behind the Home Screen: the next scenario lasted 13 minutes (iOS 27.0, CI run 52878852159).
		core.formLeft = true;
		throw error;
	});
	const app: Device & Whole = d.sibling(
		{ ...d.info, screen: `${d.info.screen}, Home Screen web app` },
		(c) => !!c.bundleId && c.bundleId !== SAFARI,
		undefined,
		async () => {
			core.installed = undefined;
			await d.driver.execute('mobile: pressButton', { name: 'home' });
			await d.driver.execute('mobile: activateApp', { bundleId: SAFARI });
			core.context = undefined;
			core.mappings.clear();
		}
	);
	core.installed = app;
	core.context = undefined;
	core.expected = url;
	await app.toWeb(120000);
	await app.ready();
	return app;
}
