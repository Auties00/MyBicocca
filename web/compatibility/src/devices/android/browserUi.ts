// The browser's own UI, driven through UiAutomator as a person would: its menu, and its settings
// (desktop site, bar position, text size) found by their text in English or Italian, each read back
// where the browser shows it. A setting that cannot be found or reached fails naming the step.
import { DeviceFault, Unsupported } from '../device.ts';
import type { Emulator } from './adb.ts';
import type { BrowserApp } from './browsers.ts';
import { BACK } from './keys.ts';
import type { PageChannel } from './page.ts';
import { display } from './posture.ts';
import { addressBar, area, barPosition, checkedState, coveredBy, darkThemeExplained, DESKTOP_SITE, javaPattern, lists, middle, named, noticeOver, notResponding, offerSheet, ownedBy, pageView, reachable, shownNames, type Bounds, type UiNode } from './ui.ts';
import { isDead } from './page.ts';
import { ANDROID, BAR_PLACE, CHROME, FIREFOX, javaSaying, MENU, saying } from './words.ts';

/** What driving the browser's UI needs of the device. */
export interface BrowserUi {
	/** The browser, as messages name it. */
	readonly browser: string;
	/** The browser's package: its own UI is what is driven, never another window's. */
	readonly pkg: string;
	/** The emulator, each of its commands checking the scenario's lease. */
	readonly e: Emulator;
	/** Work in the UiAutomator2 session's native context. */
	native<T>(work: (session: WebdriverIO.Browser) => Promise<T>): Promise<T>;
	/** A `mobile:` command of UiAutomator2. */
	mobile<T>(name: string, args?: Record<string, unknown>): Promise<T>;
	/** The screen's accessibility tree. */
	tree(): Promise<UiNode[]>;
	/** A pause that checks the scenario's lease after it. */
	sleep(ms: number): Promise<void>;
	/**
	 * Keeps the screen as it is (its accessibility tree as Appium dumps it, and a screenshot) in the
	 * configuration's results, for an error the names on screen do not explain: what to add to it.
	 */
	keep(label: string): Promise<string>;
	/** Whether the screen is turned (landscape) now. */
	turned(): boolean;
	/** Runs `work` with the screen upright, and turns it back after. */
	upright<T>(work: () => Promise<T>): Promise<T>;
	/** Closes an offer of the browser's own that lies over the page (ui.ts `offerSheet`). Whether one was. */
	closeOffer?(): Promise<boolean>;
	/** Brings the browser's bar back where a swipe over the page had folded it away. Whether it was. */
	barBack?(): Promise<boolean>;
}

/**
 * Runs a step of the browser's menu, and once more upright when it found nothing on a turned screen:
 * a menu longer than the landscape screen is tall runs off its bottom edge, where no scroll reaches
 * (Firefox 115's popup on 1280×720, its RecyclerView laid out past the screen, Settings under it:
 * CI run 50965071702, ui-1-screen.xml). A person turns the phone; the step's result is the retry's.
 */
async function withMenuUpright<T>(ui: BrowserUi, attempt: () => Promise<T | undefined>): Promise<T | undefined> {
	const result = await attempt();
	if (result !== undefined || !ui.turned()) return result;
	return ui.upright(attempt);
}

/**
 * Taps the browser's control whose text (or description) matches a Java regular expression: on the
 * screen through UiAutomator's own search, else further down one of the browser's lists (scrollTo)
 * unless `scroll` is off (the toolbar's buttons: no list of the browser's is to be moved for them).
 * Never where another control or a notification covers it (ui.ts `coveredBy`, `noticeOver`): UiAutomator's
 * click lands on the middle of what it found, whatever is drawn there.
 */
async function tapText(ui: BrowserUi, pattern: string, scroll = true): Promise<boolean> {
	const selectors = ownSelectors(pattern, ui.pkg);
	const dead = (error: unknown) => {
		if (isDead(error)) throw error;
		return undefined;
	};
	for (const selector of selectors) {
		const found = await ui
			.native(async (s) => {
				const elements = await s.findElements('-android uiautomator', selector);
				if (!elements.length) return undefined;
				const id = Object.values(elements[0])[0] as string;
				const r = await s.getElementRect(id);
				return { id, bounds: { left: r.x, top: r.y, right: r.x + r.width, bottom: r.y + r.height } };
			})
			.catch(dead);
		if (!found) continue;
		const nodes = await ui.tree();
		if (coveredBy(nodes, found.bounds, ui.pkg) || noticeOver(nodes, found.bounds)) continue;
		const clicked = await ui
			.native(async (s) => {
				await s.elementClick(found.id);
				return true;
			})
			.catch(dead);
		if (clicked) {
			await ui.sleep(700);
			return true;
		}
	}
	const item = scroll ? await scrollTo(ui, javaPattern(pattern)) : reachable(await ui.tree(), javaPattern(pattern), ui.pkg)[0];
	if (!item) return false;
	const at = middle(item.bounds);
	await ui.e.tap(at.x, at.y);
	await ui.sleep(700);
	return true;
}

/**
 * UiAutomator's searches for a text or a description matching `pattern` (a Java regular expression),
 * in the windows of `pkg` alone (ui.ts `ownedBy`): its first match is otherwise whatever window is
 * listed first, the launcher's taskbar on an unfolded foldable among them.
 */
export function ownSelectors(pattern: string, pkg: string): string[] {
	const java = (text: string) => text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	return ['textMatches', 'descriptionMatches'].map((by) => `new UiSelector().packageName("${java(pkg)}").${by}("${java(pattern)}")`);
}

/** What the browser's own UI shows (the clock and other apps' windows left out), to tell whether a tap or a swipe changed it. */
function ownNames(ui: BrowserUi, tree: UiNode[]): string {
	return shownNames(tree.filter((n) => !n.pkg || n.pkg === ui.pkg), 200).join('\n');
}

/** Scrolls of one list before giving up on it, should it never say it ended. */
const SCROLLS = 12;

/**
 * An item of the browser's own UI, on the screen or not yet: each of its lists that holds controls
 * (ui.ts `lists`, the browser's own only: those that say they scroll, then those that only look like
 * lists), scrolled down until the item shows or the list stops moving. The menus differ by release,
 * and each shows only the rows on screen in a dump: Firefox 115 to 144 a popup window with a
 * RecyclerView that never says it scrolls (Settings last, under the tools, with the toolbar at the
 * top), the redesigned menu a Compose `verticalScroll` Column in a bottom sheet (Settings under the
 * library and account rows).
 * UiAutomator's own `new UiScrollable(new UiSelector().scrollable(true))` scrolls only the first
 * scrollable node, which need not be that list (the sheet's drag handle is a scroll container of its
 * own). Each step is UiAutomator2's scroll gesture, then, when that moved nothing, a slow drag with
 * the device's own `input swipe`, a finger's pace, which no fling detection or nested scrolling of a
 * sheet tells from a person's. Only down: an upward swipe at the top of a bottom sheet drags it closed.
 */
async function scrollTo(ui: BrowserUi, label: RegExp): Promise<UiNode | undefined> {
	let nodes = await ui.tree();
	const there = reachable(nodes, label, ui.pkg)[0];
	if (there) return there;
	const own = (tree: UiNode[]) => ownNames(ui, tree);
	for (const list of lists(nodes, ui.pkg).slice(0, 3)) {
		for (let i = 0; i < SCROLLS; i++) {
			let after: UiNode[] = nodes;
			for (const swipe of [gesture, drag]) {
				await swipe(ui, list.bounds);
				await ui.sleep(500);
				after = await ui.tree();
				const found = reachable(after, label, ui.pkg)[0];
				if (found) return found;
				if (own(after) !== own(nodes)) break;
			}
			const moved = own(after) !== own(nodes);
			nodes = after;
			if (!moved) break;
		}
	}
	return undefined;
}

/**
 * UiAutomator2's scroll gesture over a list. What it says of the list's end is not read: Compose's
 * lists send UiAutomator no scroll event it counts, so it answers "no more" after the first swipe of a
 * list that has more.
 */
async function gesture(ui: BrowserUi, list: Bounds): Promise<void> {
	// A finger's movement too, though not through the emulator's swipe: counted as one (firstSwipe.ts).
	ui.e.swipes++;
	await ui.mobile<boolean>('scrollGesture', { ...swipeArea(list), direction: 'down', percent: 1 }).catch((error) => {
		if (isDead(error)) throw error;
		return false;
	});
}

/** A finger's drag up the middle of a list (its content moves down), inside its `swipeArea`, over 800 ms. */
async function drag(ui: BrowserUi, list: Bounds): Promise<void> {
	const zone = swipeArea(list);
	const x = zone.left + zone.width / 2;
	await ui.e.swipe(x, zone.top + zone.height, x, zone.top, 800);
}

/**
 * The middle of a list, where a scroll swipes: `scrollGesture` given an area starts its swipe at the
 * area's very bottom edge, and a bottom sheet's list ends on the navigation bar, so a swipe from there
 * landed on the bar's buttons (the list never moved) or, with gesture navigation, went home or to the
 * recent apps (the menu closed) in CI. A fifth off the top and the bottom keeps it on the list itself.
 */
export function swipeArea(b: Bounds): { left: number; top: number; width: number; height: number } {
	const height = b.bottom - b.top;
	const inset = Math.round(height / 5);
	return { left: b.left, top: b.top + inset, width: b.right - b.left, height: height - 2 * inset };
}

/**
 * What the browser shows instead, for the error of an item not found: the names on screen, the
 * browser's lists that were there to scroll (ui.ts `lists`), by id or class and bounds, and where the
 * screen was kept (`keep`, labelled `label`), its whole tree and a screenshot.
 */
async function shown(ui: BrowserUi, label = 'ui'): Promise<string> {
	const nodes = await ui.tree().catch(() => [] as UiNode[]);
	const names = shownNames(nodes);
	const found = lists(nodes, ui.pkg).map((n) => {
		const b = n.bounds;
		return `${n.id.replace(/^.*:id\//, '') || n.cls.replace(/^.*\./, '')} [${b.left},${b.top}][${b.right},${b.bottom}]`;
	});
	const kept = await ui.keep(label).catch(() => '');
	return (
		(names.length ? `; it shows: ${names.join(' | ')}` : '; it shows nothing') +
		`; lists to scroll: ${found.length ? found.join(', ') : 'none'}${kept}`
	);
}

/**
 * Answers the system's "isn't responding" or "keeps stopping" dialog (ui.ts `notResponding`), which covers the browser and
 * takes every tap meant for it. Whether there was one.
 */
async function unblock(ui: BrowserUi): Promise<boolean> {
	// The browser by the name messages give it, or by its package's last part (org.mozilla.firefox).
	const dialog = notResponding(await ui.tree(), [ui.browser, ui.pkg.replace(/^.*\./, '')]);
	if (!dialog) return false;
	// Reported, with the screen kept before the tap: an app that stops answering is a finding.
	const kept = await ui.keep('not-responding').catch(() => '');
	console.log(`::warning title=App not responding or stopped::${ui.browser}: "${(dialog.node.text || dialog.node.desc).trim()}" to "${dialog.title}"${kept}`);
	const at = middle(dialog.node.bounds);
	await ui.e.tap(at.x, at.y);
	await ui.sleep(1500);
	return true;
}

/**
 * Closes an offer the browser laid over the page by itself (ui.ts `offerSheet`) with Back, as a person
 * who wants none does, and returns what the report says of it. `seen`: how often each was closed in this
 * run. One that comes a fourth time, or that Back does not close, is left there and fails what it
 * covers: Opera shows it once per installation.
 */
export async function closeOffer(
	ui: Pick<BrowserUi, 'browser' | 'pkg' | 'tree' | 'sleep'> & { e: Pick<BrowserUi['e'], 'keyevent'> },
	nodes: UiNode[],
	seen: Map<string, number>
): Promise<string | undefined> {
	const title = offerSheet(nodes, ui.pkg);
	if (!title) return undefined;
	const times = (seen.get(title) ?? 0) + 1;
	if (times > 3) return undefined;
	seen.set(title, times);
	await ui.e.keyevent(BACK);
	await ui.sleep(700);
	if (offerSheet(await ui.tree(), ui.pkg)) {
		console.log(`::warning title=Browser offer::${ui.browser}: its offer "${title}" stays over the page after Back`);
		return undefined;
	}
	const what = `${ui.browser}: its offer "${title}" closed with Back${times > 1 ? ` (time ${times} of this run)` : ''}`;
	console.log(`::warning title=Browser offer::${what}`);
	return what;
}

/** Taps a step of a settings path, or fails naming it: a setting never silently stays as it was. */
async function step(ui: BrowserUi, pattern: string, where: string) {
	if (!(await tapText(ui, pattern))) throw Error(`${ui.browser} shows no ${pattern} ${where}${await shown(ui)}`);
}

/** The browser's menu button by its label (text or description), and by its resource id. */
export const MENU_LABEL = javaSaying(MENU.button);
const MENU_ID = /:id\/(menu_button|mozac_browser_toolbar_menu|menu|more\w*)$/;

/**
 * Opens the browser's menu: its button found by its label, or else by its resource id, waited for
 * up to 10 s (a browser turned or just started lays its toolbar out again; a notification that dropped down
 * over it goes back up after some seconds; a system "isn't
 * responding" dialog over it answered first, the wait then starting again), and tapped once more
 * should the first tap open nothing (the browser's own names on screen unchanged: a tap that landed
 * while the toolbar was still settling). A bar folded away with the button in it is brought back by a finger first,
 * twice at most.
 */
async function openMenu(ui: BrowserUi): Promise<void> {
	const own = (tree: UiNode[]) => ownNames(ui, tree);
	let end = Date.now() + 10_000;
	let answered = 0;
	let back = 0;
	const find = async () => {
		if (answered < 3 && ((await unblock(ui)) || (await ui.closeOffer?.()))) {
			answered++;
			end = Date.now() + 10_000;
		}
		const tap = async () => (await tapText(ui, MENU_LABEL, false)) || (await tapId(ui, MENU_ID));
		if (await tap()) return true;
		// The suite's own swipe before a press had folded it away, and "reload" found no button (android-33-tablet-firefox-2,
		// CI run 53017330283): a person draws the page down for it.
		// Never over a menu that opened late: its popup can hide the bar from the tree.
		if (back >= 2 || own(await ui.tree()) !== before) return false;
		back++;
		return !!(await ui.barBack?.()) && tap();
	};
	// What the browser showed before the first tap: a menu that opens late, after the wait for the first
	// tap, is open all the same, and its popup covers the button a second tap would look for (Firefox
	// 136 on a just booted API 34 emulator: "shows no menu button" with the menu on screen).
	const before = own(await ui.tree());
	for (let tap = 1; tap <= 2; tap++) {
		if (tap === 2 && own(await ui.tree()) !== before) return;
		let tapped = false;
		while (!(tapped = await find()) && Date.now() < end) {
			if (tap === 2 && own(await ui.tree()) !== before) return;
			await ui.sleep(1000);
		}
		if (!tapped) throw Error(`${ui.browser} shows no menu button${await shown(ui)}`);
		for (let wait = 0; wait < 3; wait++) {
			if (own(await ui.tree()) !== before) return;
			await ui.sleep(700);
		}
	}
	throw Error(`${ui.browser}'s menu did not open after two taps on its button${await shown(ui)}`);
}

/** Opens the browser's menu and picks an item. */
export async function menu(ui: BrowserUi, item: string): Promise<void> {
	let instead = '';
	const tapped = await withMenuUpright(ui, async () => {
		await openMenu(ui);
		if (await tapText(ui, item)) return true;
		instead = await shown(ui);
		await ui.e.keyevent(BACK);
		return undefined;
	});
	if (!tapped) throw Error(`${ui.browser}'s menu has no item ${item}${instead}`);
}

async function tapId(ui: BrowserUi, id: RegExp): Promise<boolean> {
	const nodes = await ui.tree();
	const found = nodes.find((n) => !n.inPage && ownedBy(n, ui.pkg) && id.test(n.id) && area(n.bounds) > 0);
	if (!found || noticeOver(nodes, found.bounds)) return false;
	const at = middle(found.bounds);
	await ui.e.tap(at.x, at.y);
	await ui.sleep(700);
	return true;
}

/** Asks for the desktop or mobile site from the menu, after reading whether it is on already. */
export async function desktopSite(ui: BrowserUi, page: PageChannel, on: boolean): Promise<void> {
	const label = DESKTOP_SITE;
	let instead = '';
	// Found, read and tapped in one go: upright, the item is where the upright screen shows it.
	const done = await withMenuUpright(ui, async () => {
		await openMenu(ui);
		const found = await scrollTo(ui, label);
		const nodes = await ui.tree();
		const item = found && reachable(nodes, label, ui.pkg)[0];
		if (!item) {
			instead = await shown(ui);
			await ui.e.keyevent(BACK);
			return undefined;
		}
		// Where the menu says nothing of its switch (Firefox 162), the page says how it was asked for.
		const told = checkedState(nodes, item);
		const state = told ?? ((await page.call('asksDesktop', [], { again: true }).catch(() => null)) as boolean | null);
		if (state === null) {
			const unclear = await shown(ui, 'desktop-site');
			await ui.e.keyevent(BACK);
			throw Error(`${ui.browser}'s menu does not say whether the desktop site is on, nor does the page${unclear}`);
		}
		if (state === on) {
			await ui.e.keyevent(BACK);
			return true;
		}
		const before = await page.document();
		const at = middle(item.bounds);
		await ui.e.tap(at.x, at.y);
		await page.next(before, 30_000).catch(() => {
			throw Error(`Asking for the ${on ? 'desktop' : 'mobile'} site did not load the page again`);
		});
		// Read from the page where the menu could not say it: the page loaded again must be asked for so.
		if (told === null && (await page.call('asksDesktop', [], { again: true })) !== on)
			throw Error(`Asking for the ${on ? 'desktop' : 'mobile'} site loaded the page again, still asked for as ${on ? 'a phone or tablet' : 'a desktop'}`);
		return true;
	});
	if (!done) throw Error(`${ui.browser}'s menu has no desktop site item${instead}`);
}

/**
 * Chrome's own theme, Settings › Theme, as a person chooses it: on Android 9 Chrome leaves the system's dark mode
 * out of the page (config/android.ts `noSystemDark`), and this is the way there to a dark page. Whether the page
 * sees it is asked of the page afterwards (settings.ts `apply`).
 */
export async function chromeTheme(ui: BrowserUi, dark: boolean): Promise<void> {
	await menu(ui, javaSaying(MENU.settings));
	await step(ui, javaSaying(CHROME.theme), 'in its settings');
	await step(ui, javaSaying(dark ? CHROME.dark : CHROME.light), 'for its theme');
	// The page's own view, not the bar: the settings have a toolbar of their own.
	for (let i = 0; i < 3 && !pageView(await ui.tree(), ui.pkg); i++) {
		await ui.e.keyevent(BACK);
		await ui.sleep(700);
	}
}

/** The steps of Chrome's own zoom, in per cent (HostZoomMap.AVAILABLE_ZOOM_FACTORS of Chrome 138). */
const CHROME_ZOOMS = [50, 67, 75, 80, 90, 100, 110, 125, 133, 150, 175, 200, 250, 300];

/** The step of Chrome's zoom nearest to how many times as large the text is wanted. */
export const chromeZoomFor = (factor: number) =>
	CHROME_ZOOMS.reduce((best, step) => (Math.abs(Math.log(step / 100 / factor)) < Math.abs(Math.log(best / 100 / factor)) ? step : best));

/** Chrome's zoom of the site in front, set in its menu's Zoom bar a step at a time, as a person does. */
export async function chromeZoom(ui: BrowserUi, percent: number): Promise<void> {
	await menu(ui, javaSaying(CHROME.zoom));
	const level = async () => {
		const node = (await ui.tree()).find((n) => ownedBy(n, ui.pkg) && /:id\/page_zoom_current_zoom_level$/.test(n.id));
		return node ? Number(/\d+/.exec(node.text)?.[0] ?? NaN) : NaN;
	};
	let now = await level();
	for (let presses = 0; now !== percent && presses < CHROME_ZOOMS.length; presses++) {
		if (Number.isNaN(now)) break;
		if (!(await tapId(ui, now < percent ? /:id\/page_zoom_increase_zoom_button$/ : /:id\/page_zoom_decrease_zoom_button$/))) break;
		now = await level();
	}
	const said = now === percent ? '' : await shown(ui, 'zoom');
	await ui.e.keyevent(BACK);
	await ui.sleep(700);
	if (now !== percent) throw Error(`${ui.browser}'s zoom is at ${now}%, not ${percent}%${said}`);
}

/** The dark theme's switch in Android 10's display settings, by its name. */
const DARK_THEME = saying(ANDROID.darkTheme);
/** How long the display settings may take to show the switch as it was pressed. */
const SWITCH_WITHIN_MS = 10_000;

/**
 * What the dark theme's switch says once pressed for `dark`: on, off, or null where it is not on the screen. Android
 * builds its settings anew in the new theme, and for a moment they list no switch: looked at once, a second after the
 * press, it was "not readable" while the screen kept just after showed it on (android-29-phone-customtabs-2, CI run
 * 53129632384). Looked at until it says what was asked, its place and its state from one and the same tree.
 */
export async function darkSwitch(ui: Pick<BrowserUi, 'tree' | 'sleep' | 'pkg'>, dark: boolean, now: () => number = Date.now): Promise<boolean | null> {
	for (const end = now() + SWITCH_WITHIN_MS; ; ) {
		const nodes = await ui.tree();
		const item = reachable(nodes, DARK_THEME, ui.pkg)[0];
		const state = item ? checkedState(nodes, item) : null;
		if (state === dark || now() > end) return state;
		await ui.sleep(500);
	}
}

/**
 * Android's dark theme turned on or off as a person does it, with its switch in the display settings:
 * on Android 10 the shell may not change it (android-29-phone-chrome-1's image, CI run 51845038860:
 * UiModeManager "Night mode locked, requires MODIFY_DAY_NIGHT_MODE permission", no `su`, and the
 * secure setting alone not read; `cmd uimode night yes` answered "Night mode: no"). The settings are
 * left with Back, which brings back what was in front of them. A switch not found, or not at what was
 * asked once pressed, is a fault of the device.
 */
export async function systemDarkTheme(ui: BrowserUi, dark: boolean): Promise<void> {
	const settings: BrowserUi = { ...ui, browser: "Android's settings", pkg: 'com.android.settings' };
	await ui.e.sh(['am', 'start', '-W', '-a', 'android.settings.DISPLAY_SETTINGS'], 30_000);
	await ui.sleep(1500);
	try {
		const item = await scrollTo(settings, DARK_THEME);
		if (!item) throw new DeviceFault(`Android's display settings show no dark theme switch${await shown(settings, 'dark-theme')}`);
		if (checkedState(await settings.tree(), item) !== dark) {
			const at = middle(item.bounds);
			await ui.e.tap(at.x, at.y);
			await ui.sleep(1500);
			// The first time it is turned on, Android 10 explains it in a dialog over the switch: its OK, and
			// what the mode is behind it, said (CI run 51847153811, the first dark scenario of a fresh phone).
			const ok = darkThemeExplained(await settings.tree());
			if (ok) {
				const behind = (await ui.e.sh(['cmd', 'uimode', 'night']).catch(() => '')).trim();
				const button = middle(ok.bounds);
				await ui.e.tap(button.x, button.y);
				await ui.sleep(1000);
				console.log(`Android explained its dark theme once, the mode behind it "${behind}": its OK pressed`);
			}
		}
		const state = await darkSwitch(settings, dark);
		if (state !== dark)
			throw new DeviceFault(`The dark theme's switch in Android's display settings is ${state === null ? 'not readable' : state ? 'on' : 'off'} after it was pressed for ${dark ? 'on' : 'off'}${await shown(settings, 'dark-theme')}`);
	} catch (error) {
		await leaveSettings(settings).catch((left: unknown) => console.warn(`Android's settings were not left after a fault: ${String(left)}`));
		throw error;
	}
	await leaveSettings(settings);
}

/**
 * Back until no screen of Android's settings is left in front (three at most: the explanation, the
 * display settings, a screen under it), so the browser is in front again. A settings screen still there
 * is a fault of the device.
 */
async function leaveSettings(settings: BrowserUi): Promise<void> {
	const shows = async () => (await settings.tree()).some((n) => n.pkg === settings.pkg && area(n.bounds) > 0);
	for (let i = 0; i < 3 && (await shows()); i++) {
		await settings.e.keyevent(BACK);
		await settings.sleep(1000);
	}
	if (await shows()) throw new DeviceFault(`Android's settings stay in front after three times Back${await shown(settings, 'dark-theme')}`);
}

/** Where the browser's address bar or toolbar is now. */
async function barAt(ui: BrowserUi, pkg: string): Promise<'top' | 'bottom' | undefined> {
	const bar = addressBar(await ui.tree(), pkg);
	if (!bar) return undefined;
	return barPosition(bar.bounds, (await display(ui.e)).height);
}

/** How long a browser just started may take to show its address bar, before its place is asked of its settings. */
const BAR_SHOWS = 15_000;

/**
 * Where the bar is, waited for while the screen shows none: a browser just started has none yet. Undefined
 * after `BAR_SHOWS`: scrolled away, or none at all.
 */
export async function barOnceShown(at: () => Promise<'top' | 'bottom' | undefined>, sleep: (ms: number) => Promise<void>, clock = () => Date.now()) {
	const start = clock();
	let now = await at();
	while (now === undefined && clock() - start < BAR_SHOWS) {
		await sleep(500);
		now = await at();
	}
	return { at: now, ms: clock() - start };
}

/**
 * Moves the address bar or toolbar, through each browser's own setting, and checks where it ends
 * up: Chrome through its address bar's long-press menu (Chrome 135 on) or Settings › Address bar;
 * Firefox through Settings › Customize. A position that is not reached fails.
 */
export async function placeBars(ui: BrowserUi, app: BrowserApp, where: 'top' | 'bottom' | 'compact'): Promise<void> {
	if (where === 'compact') throw new Unsupported(`${ui.browser} has no compact bar`);
	// Chrome 138 on Android 9 has its bar at the top and no setting for it: read before it showed, the bar was
	// sought in the settings, twice, and the browser did not start (android-28-phone-chrome-3, probe run 53008234720).
	const shows = await barOnceShown(() => barAt(ui, app.package), (ms) => ui.sleep(ms));
	if (shows.ms > 3000) console.log(`${ui.browser}'s bar ${shows.at ? `showed at the ${shows.at}` : 'did not show'} after ${shows.ms} ms`);
	if (shows.at === where) return;
	const option = javaSaying(BAR_PLACE[where]);
	const settings = javaSaying(MENU.settings);
	const back = async (n: number) => {
		for (let i = 0; i < n; i++) await ui.e.keyevent(BACK);
	};
	/*
	 * Out of the settings to the tab, `n` presses at most, none once the tab's page shows: where the
	 * settings close by themselves on the choice, one Back more would leave the tab. A precaution: the
	 * tab lost after "bars at the top" (CI run 51320866412) came from Chrome building its tab again as
	 * the font size changed (page/tabs.ts `followRebuiltTab`), not from a Back.
	 */
	const backToTab = async (n: number) => {
		for (let i = 0; i < n; i++) {
			// The page's own view, not the bar: the settings have a toolbar of their own.
			if (pageView(await ui.tree(), app.package)) return;
			await ui.e.keyevent(BACK);
			await ui.sleep(500);
		}
	};
	if (app.name === 'chrome') {
		const bar = addressBar(await ui.tree(), app.package);
		if (bar) {
			await ui.mobile('longClickGesture', { ...middle(bar.bounds), duration: 1000 });
			await ui.sleep(700);
			// A two-item popup: nothing to scroll to, and a list scrolled behind it would move the page's.
			if (!(await tapText(ui, javaSaying(where === 'top' ? CHROME.barToTop : CHROME.barToBottom), false))) await back(1);
		}
		if ((await barAt(ui, app.package)) !== where) {
			await menu(ui, settings);
			await step(ui, javaSaying(CHROME.addressBar), 'in its settings');
			await step(ui, option, 'for the address bar');
			await backToTab(2);
		}
	} else if (app.name === 'firefox') {
		await menu(ui, settings);
		await step(ui, javaSaying(FIREFOX.customize), 'in its settings');
		await step(ui, option, 'for the toolbar');
		await backToTab(2);
	} else throw new Unsupported(`${app.label}'s bar does not move`);
	await ui.sleep(1000);
	const now = await barAt(ui, app.package);
	if (now !== where) throw Error(`${ui.browser}'s bar is at the ${now ?? 'unknown place'}, not the ${where}`);
}

/**
 * Into the browser's settings and back to its page. Started a second time, by a link or its icon, Firefox keeps its bar fixed:
 * no finger folded it, 0 of 24 tries against 4 of 4 after the first start, whose bar is placed in the settings
 * (162, runs 53167688141, 53172874858 and 53177990891). With its settings visited it folds again; leaving for the
 * home screen and coming back changes nothing.
 */
export async function throughSettings(ui: BrowserUi): Promise<void> {
	await menu(ui, '(?i)^(settings|impostazioni)$');
	// Slid in late they would open over the next page: Back only once the page is gone.
	for (let wait = 0; pageView(await ui.tree(), ui.pkg); wait++) {
		if (wait === 20) throw Error(`${ui.browser}'s settings do not open${await shown(ui)}`);
		await ui.sleep(500);
	}
	for (let i = 0; i < 3 && !pageView(await ui.tree(), ui.pkg); i++) {
		await ui.e.keyevent(BACK);
		await ui.sleep(500);
	}
	if (!pageView(await ui.tree(), ui.pkg)) throw Error(`${ui.browser}'s settings do not close${await shown(ui)}`);
}

/**
 * Firefox follows the system's font size while "Automatic font sizing" is on: turned on if it is off,
 * then read back. The accessibility screen is waited for (up to 10 s: it slides in after the tap on
 * its row, and on a slow emulator it was not there yet 700 ms on), the setting scrolled to when the
 * screen is too short for it (landscape, a large font), and its state read from its row's switch.
 */
export async function firefoxAutomaticFonts(ui: BrowserUi): Promise<void> {
	await menu(ui, javaSaying(MENU.settings));
	await step(ui, javaSaying(FIREFOX.accessibility), 'in its settings');
	const label = saying(FIREFOX.automaticFonts);
	const read = async () => {
		const nodes = await ui.tree();
		const item = named(nodes, label).find((n) => ownedBy(n, ui.pkg));
		return { item, on: item ? checkedState(nodes, item) : null };
	};
	let now = await read();
	for (const end = Date.now() + 10_000; (!now.item || now.on === null) && Date.now() < end; now = await read()) await ui.sleep(500);
	if (!now.item && (await scrollTo(ui, label))) now = await read();
	if (!now.item || now.on === null) {
		const what = now.item ? 'do not say whether automatic font sizing is on' : 'show no automatic font sizing';
		throw Error(`Firefox's accessibility settings ${what}${await shown(ui, 'firefox-fonts')}`);
	}
	if (!now.on) {
		const at = middle(now.item.bounds);
		await ui.e.tap(at.x, at.y);
		await ui.sleep(700);
		now = await read();
		if (now.on !== true) throw Error(`Firefox's automatic font sizing stayed off after a tap on it${await shown(ui, 'firefox-fonts')}`);
	}
	for (let i = 0; i < 2; i++) await ui.e.keyevent(BACK);
}
