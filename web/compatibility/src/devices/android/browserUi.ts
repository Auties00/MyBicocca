// The browser's own UI, driven through UiAutomator as a person would: its menu, and its settings
// (desktop site, bar position, text size) found by their text in English or Italian, each read back
// where the browser shows it. A setting that cannot be found or reached fails naming the step.
import { Unsupported } from '../device.ts';
import type { Emulator } from './adb.ts';
import type { BrowserApp } from './browsers.ts';
import type { PageChannel } from './page.ts';
import { display } from './posture.ts';
import { addressBar, area, barPosition, checkedState, javaPattern, middle, named, scrollables, shownNames, type Bounds, type UiNode } from './ui.ts';
import { isDead } from './page.ts';

const BACK = 4;

/** What driving the browser's UI needs of the device. */
export interface BrowserUi {
	/** The browser, as messages name it. */
	readonly browser: string;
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
}

/**
 * Taps the browser's control whose text (or description) matches a Java regular expression: on the
 * screen through UiAutomator's own search, else further down one of the browser's lists (scrollTo)
 * unless `scroll` is off (the toolbar's buttons: no list of the browser's is to be moved for them).
 */
async function tapText(ui: BrowserUi, pattern: string, scroll = true): Promise<boolean> {
	const java = pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	const selectors = [`new UiSelector().textMatches("${java}")`, `new UiSelector().descriptionMatches("${java}")`];
	for (const selector of selectors) {
		const clicked = await ui
			.native(async (s) => {
				const found = await s.findElements('-android uiautomator', selector);
				if (!found.length) return false;
				await s.elementClick(Object.values(found[0])[0]);
				return true;
			})
			.catch((error) => {
				if (isDead(error)) throw error;
				return false;
			});
		if (clicked) {
			await ui.sleep(700);
			return true;
		}
	}
	const item = scroll ? await scrollTo(ui, javaPattern(pattern)) : named(await ui.tree(), javaPattern(pattern))[0];
	if (!item) return false;
	const at = middle(item.bounds);
	await ui.e.tap(at.x, at.y);
	await ui.sleep(700);
	return true;
}

/** Scrolls of one list before giving up on it, should it never say it ended. */
const SCROLLS = 12;

/**
 * An item of the browser's own UI, on the screen or not yet: each of its scrolling lists,
 * largest first, scrolled down until the item shows or the list stops moving. Firefox's menu
 * (Firefox 162: a `verticalScroll` Column in a bottom sheet, its sections page controls, tools with
 * More, library, then account and Settings) shows only the rows on screen in a dump, so Settings is in
 * none until scrolled to on a short screen or in landscape. UiAutomator's own
 * `new UiScrollable(new UiSelector().scrollable(true))` scrolls only the first scrollable node, which
 * need not be that list (the sheet's drag handle is a scroll container of its own), and found nothing
 * in Firefox 162's menu in CI. Only down: an upward swipe at the top of a bottom sheet drags it closed.
 */
async function scrollTo(ui: BrowserUi, label: RegExp): Promise<UiNode | undefined> {
	let nodes = await ui.tree();
	const there = named(nodes, label)[0];
	if (there) return there;
	for (const list of scrollables(nodes).slice(0, 3)) {
		for (let i = 0; i < SCROLLS; i++) {
			// What the gesture says of the list's end is not read: Compose's lists send UiAutomator no
			// scroll event it counts, so it answers "no more" after the first swipe of a list that has more.
			await ui.mobile<boolean>('scrollGesture', { ...swipeArea(list.bounds), direction: 'down', percent: 1 }).catch((error) => {
				if (isDead(error)) throw error;
				return false;
			});
			await ui.sleep(500);
			const after = await ui.tree();
			const found = named(after, label)[0];
			if (found) return found;
			const moved = shownNames(after, 200).join('\n') !== shownNames(nodes, 200).join('\n');
			nodes = after;
			if (!moved) break;
		}
	}
	return undefined;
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

/** What the browser shows instead, for the error of an item not found. */
async function shown(ui: BrowserUi): Promise<string> {
	const names = await ui.tree().then(shownNames, () => []);
	return names.length ? `; it shows: ${names.join(' | ')}` : '';
}

/** Taps a step of a settings path, or fails naming it: a setting never silently stays as it was. */
async function step(ui: BrowserUi, pattern: string, where: string) {
	if (!(await tapText(ui, pattern))) throw Error(`${ui.browser} shows no ${pattern} ${where}${await shown(ui)}`);
}

/** Opens the browser's menu: its button found by its label, or else by its resource id. */
async function openMenu(ui: BrowserUi): Promise<void> {
	const opened =
		(await tapText(ui, '(?i)^(more options|menu|main menu|customize and control .*|tools|altre opzioni)$', false)) ||
		(await tapId(ui, /:id\/(menu_button|mozac_browser_toolbar_menu|menu|more\w*)$/));
	if (!opened) throw Error(`${ui.browser} shows no menu button`);
}

/** Opens the browser's menu and picks an item. */
export async function menu(ui: BrowserUi, item: string): Promise<void> {
	await openMenu(ui);
	if (!(await tapText(ui, item))) {
		const instead = await shown(ui);
		await ui.e.keyevent(BACK);
		throw Error(`${ui.browser}'s menu has no item ${item}${instead}`);
	}
}

async function tapId(ui: BrowserUi, id: RegExp): Promise<boolean> {
	const found = (await ui.tree()).find((n) => !n.inPage && id.test(n.id) && area(n.bounds) > 0);
	if (!found) return false;
	const at = middle(found.bounds);
	await ui.e.tap(at.x, at.y);
	await ui.sleep(700);
	return true;
}

/** Asks for the desktop or mobile site from the menu, after reading whether it is on already. */
export async function desktopSite(ui: BrowserUi, page: PageChannel, on: boolean): Promise<void> {
	const label = /^(desktop site|desktop version|view desktop site|request desktop site|sito desktop)$/i;
	await openMenu(ui);
	const found = await scrollTo(ui, label);
	const nodes = await ui.tree();
	const item = found && named(nodes, label)[0];
	if (!item) {
		const instead = await shown(ui);
		await ui.e.keyevent(BACK);
		throw Error(`${ui.browser}'s menu has no desktop site item${instead}`);
	}
	const state = checkedState(nodes, item);
	if (state === null) {
		await ui.e.keyevent(BACK);
		throw Error(`${ui.browser}'s menu does not say whether the desktop site is on`);
	}
	if (state === on) {
		await ui.e.keyevent(BACK);
		return;
	}
	const before = await page.document();
	const at = middle(item.bounds);
	await ui.e.tap(at.x, at.y);
	await page.next(before, 30_000).catch(() => {
		throw Error(`Asking for the ${on ? 'desktop' : 'mobile'} site did not load the page again`);
	});
}

/** Where the browser's address bar or toolbar is now. */
async function barAt(ui: BrowserUi, pkg: string): Promise<'top' | 'bottom' | undefined> {
	const bar = addressBar(await ui.tree(), pkg);
	if (!bar) return undefined;
	return barPosition(bar.bounds, (await display(ui.e)).height);
}

/**
 * Moves the address bar or toolbar, through each browser's own setting, and checks where it ends
 * up: Chrome through its address bar's long-press menu (Chrome 135 on) or Settings › Address bar;
 * Firefox through Settings › Customize; Samsung Internet through Settings › Layout and menus;
 * Edge through its settings. A position that is not reached fails.
 */
export async function placeBars(ui: BrowserUi, app: BrowserApp, where: 'top' | 'bottom' | 'compact'): Promise<void> {
	if (where === 'compact') throw new Unsupported(`${ui.browser} has no compact bar`);
	if ((await barAt(ui, app.package)) === where) return;
	const option = where === 'bottom' ? '(?i)^(bottom|show at bottom|at the bottom|in basso|bottom of screen)$' : '(?i)^(top|show at top|at the top|in alto|top of screen)$';
	const settings = '(?i)^(settings|impostazioni)$';
	const back = async (n: number) => {
		for (let i = 0; i < n; i++) await ui.e.keyevent(BACK);
	};
	if (app.name === 'chrome') {
		const bar = addressBar(await ui.tree(), app.package);
		if (bar) {
			await ui.mobile('longClickGesture', { ...middle(bar.bounds), duration: 1000 });
			await ui.sleep(700);
			// A two-item popup: nothing to scroll to, and a list scrolled behind it would move the page's.
			if (!(await tapText(ui, `(?i)^move (the )?(address|search) bar to (the )?${where}$`, false))) await back(1);
		}
		if ((await barAt(ui, app.package)) !== where) {
			await menu(ui, settings);
			await step(ui, '(?i)^(address bar|barra degli indirizzi)$', 'in its settings');
			await step(ui, option, 'for the address bar');
			await back(2);
		}
	} else if (app.name === 'firefox') {
		await menu(ui, settings);
		await step(ui, '(?i)^(customize|personalizza)$', 'in its settings');
		await step(ui, option, 'for the toolbar');
		await back(2);
	} else if (app.name === 'samsung') {
		await menu(ui, settings);
		await step(ui, '(?i)^(layout and menus|layout e menu)$', 'in its settings');
		await step(ui, '(?i)^(address bar( position)?|toolbar( position)?|posizione barra degli indirizzi)$', 'in Layout and menus');
		await step(ui, option, 'for the address bar');
		await back(3);
	} else if (app.name === 'edge') {
		await menu(ui, settings);
		await tapText(ui, '(?i)^(appearance|aspetto|general|generale)$');
		await step(ui, '(?i)^(address bar( position)?|toolbar( position)?|address bar location|posizione barra degli indirizzi)$', 'in its settings');
		await step(ui, option, 'for the address bar');
		await back(3);
	} else throw new Unsupported(`${app.label}'s bar does not move`);
	await ui.sleep(1000);
	const now = await barAt(ui, app.package);
	if (now !== where) throw Error(`${ui.browser}'s bar is at the ${now ?? 'unknown place'}, not the ${where}`);
}

/** Firefox follows the system's font size while "Automatic font sizing" is on: turned on if it is off. */
export async function firefoxAutomaticFonts(ui: BrowserUi): Promise<void> {
	await menu(ui, '(?i)^(settings|impostazioni)$');
	await step(ui, '(?i)^(accessibility|accessibilità)$', 'in its settings');
	const nodes = await ui.tree();
	// Fenix's preference_accessibility_auto_size_2: "Ridimensiona automaticamente i caratteri" in Italian.
	const item = named(nodes, /^(automatic font sizing|ridimensiona(mento)? automatic(o|amente) (dei|i) caratteri)$/i)[0];
	const on = item && checkedState(nodes, item);
	if (!item || on === null) throw Error("Firefox's accessibility settings do not say whether automatic font sizing is on");
	if (!on) await ui.e.tap(middle(item.bounds).x, middle(item.bounds).y);
	for (let i = 0; i < 2; i++) await ui.e.keyevent(BACK);
}

/** Samsung Internet's own text size slider, moved a step at a time until its label says `percent`%. */
export async function samsungTextSize(ui: BrowserUi, percent: number): Promise<void> {
	await menu(ui, '(?i)^(settings|impostazioni)$');
	await step(ui, '(?i)^(accessibility|accessibilità)$', 'in its settings');
	const label = async () => {
		const nodes = await ui.tree();
		const shown = nodes.find((n) => !n.inPage && /^\d+\s?%$/.test(n.text.trim()));
		const bar = nodes.find((n) => !n.inPage && /SeekBar/.test(n.cls));
		return { value: shown ? Number.parseInt(shown.text, 10) : NaN, bar };
	};
	let now = await label();
	if (!now.bar || Number.isNaN(now.value)) throw Error("Samsung Internet's accessibility settings show no text size slider");
	// The slider takes the arrow keys once it has the focus: a tap at its thumb's end gives it.
	const end = now.bar.bounds;
	await ui.e.tap(now.value >= percent ? end.left + 8 : end.right - 8, middle(end).y);
	for (let i = 0; i < 60; i++) {
		now = await label();
		if (now.value === percent) break;
		await ui.e.keyevent(now.value < percent ? 22 : 21);
		await ui.sleep(150);
	}
	for (let i = 0; i < 2; i++) await ui.e.keyevent(BACK);
	if (now.value !== percent) throw Error(`Samsung Internet's text size stayed at ${now.value}%, not ${percent}%`);
}
