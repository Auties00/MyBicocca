// The browser's own UI, driven through UiAutomator as a person would: its menu, and its settings
// (desktop site, bar position, text size) found by their text in English or Italian, each read back
// where the browser shows it. A setting that cannot be found or reached fails naming the step.
import { Unsupported } from '../device.ts';
import type { Emulator } from './adb.ts';
import type { BrowserApp } from './browsers.ts';
import type { PageChannel } from './page.ts';
import { display } from './posture.ts';
import { addressBar, area, barPosition, checkedState, controls, middle, type UiNode } from './ui.ts';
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
 * Taps the browser's control whose text (or description) matches a Java regular expression,
 * scrolling a list to it when it is further down (settings screens): UiAutomator's own search.
 */
async function tapText(ui: BrowserUi, pattern: string): Promise<boolean> {
	const java = pattern.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
	const selectors = [
		`new UiSelector().textMatches("${java}")`,
		`new UiSelector().descriptionMatches("${java}")`,
		`new UiScrollable(new UiSelector().scrollable(true)).scrollIntoView(new UiSelector().textMatches("${java}"))`
	];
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
	return false;
}

/** Taps a step of a settings path, or fails naming it: a setting never silently stays as it was. */
async function step(ui: BrowserUi, pattern: string, where: string) {
	if (!(await tapText(ui, pattern))) throw Error(`${ui.browser} shows no ${pattern} ${where}`);
}

/** Opens the browser's menu: its button found by its label, or else by its resource id. */
async function openMenu(ui: BrowserUi): Promise<void> {
	const opened =
		(await tapText(ui, '(?i)^(more options|menu|main menu|customize and control .*|tools|altre opzioni)$')) ||
		(await tapId(ui, /:id\/(menu_button|mozac_browser_toolbar_menu|menu|more\w*)$/));
	if (!opened) throw Error(`${ui.browser} shows no menu button`);
}

/** Opens the browser's menu and picks an item. */
export async function menu(ui: BrowserUi, item: string): Promise<void> {
	await openMenu(ui);
	if (!(await tapText(ui, item))) {
		await ui.e.keyevent(BACK);
		throw Error(`${ui.browser}'s menu has no item ${item}`);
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
	const nodes = await ui.tree();
	const item = controls(nodes, label)[0];
	if (!item) {
		await ui.e.keyevent(BACK);
		throw Error(`${ui.browser}'s menu has no desktop site item`);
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
			if (!(await tapText(ui, `(?i)^move (the )?(address|search) bar to (the )?${where}$`))) await back(1);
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
	const item = controls(nodes, /^(automatic font sizing|ridimensionamento automatico dei caratteri)$/i)[0];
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
