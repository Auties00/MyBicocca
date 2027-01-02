// The system's and Safari's own controls, driven through XCUITest's accessibility tree in the native
// context: Settings, Safari's page menu (Page Zoom, desktop or mobile site), the iPad's multitasking
// menu, Control Center's Stage Manager, iPadOS 26 windows, and Add to Home Screen. Found by label where
// Apple's wording is known, by place where it is not (the multitasking control is the button at the
// top middle of the browser's own window). Every helper throws, naming what it did not find; the
// device then checks that what was asked for happened.
import { setTimeout as delay } from 'node:timers/promises';
import { untilSeen } from '../../core/wait.ts';
import { DeviceFault, Unsupported, type Point, type WindowMode } from '../device.ts';
import { IDLE_WAIT } from './capabilities.ts';
import { nativeElements } from './geometry.ts';
import { quote } from './popups.ts';

/** What these helpers need of the session: XCUITest in the native context. */
export interface Native {
	readonly browser: WebdriverIO.Browser;
	readonly bundle: string;
	native(): Promise<void>;
	/** The screen's size in points, upright. */
	window(): Promise<{ width: number; height: number }>;
}

type Size = { width: number; height: number };
type Rect = Size & { x: number; y: number };

export const labelled = (labels: string[], type = 'XCUIElementTypeButton') =>
	`type == ${quote(type)} AND (label IN {${labels.map(quote).join(', ')}} OR name IN {${labels.map(quote).join(', ')}})`;

/** The ids of the elements a locator finds (none is not an error). */
export async function find(ui: Native, using: string, value: string): Promise<string[]> {
	await ui.native();
	const found = (await ui.browser.findElements(using, value)) as unknown as Record<string, string>[];
	return found.map((element) => Object.values(element)[0]).filter((id): id is string => typeof id === 'string');
}

export async function displayed(ui: Native, predicate: string): Promise<string[]> {
	const shown: string[] = [];
	for (const id of await find(ui, '-ios predicate string', predicate)) if (await ui.browser.isElementDisplayed(id).catch(gone)) shown.push(id);
	return shown;
}

/**
 * An element found a moment ago and gone since (a menu's outside region closing by itself, CI run
 * 51478606835, iPadOS 15.5: "PopoverDismissRegion" stale as Safari started) is not shown; any other
 * error is the session's.
 */
export function gone(error: unknown): false {
	if (/stale element|not present in the current view/i.test(String(error))) return false;
	throw error;
}

async function rectOf(ui: Native, id: string): Promise<Rect> {
	return (await ui.browser.getElementRect(id)) as Rect;
}

/** Where the on-screen keys start, down the screen in points; undefined while none show. */
export async function keysTop(ui: Native): Promise<number | undefined> {
	const tops: number[] = [];
	for (const id of await find(ui, 'class name', 'XCUIElementTypeKeyboard'))
		if (await ui.browser.isElementDisplayed(id)) tops.push((await rectOf(ui, id)).y);
	return tops.length ? Math.min(...tops) : undefined;
}

export async function labelOf(ui: Native, id: string): Promise<string> {
	return String((await ui.browser.getElementAttribute(id, 'label')) ?? '');
}

/** Presses the first shown element the predicate finds, waiting for it; throws naming what was missing. */
export async function press(ui: Native, predicate: string, what: string, timeout = 10000) {
	await ui.browser.elementClick(await appear(ui, predicate, `${what} is not on the screen`, timeout));
	await delay(700);
}

/** The first element shown that a predicate finds, once there is one; `missing` says what is wrong without it. */
function appear(ui: Native, predicate: string, missing: string, timeout = 10000): Promise<string> {
	return untilSeen(async () => (await displayed(ui, predicate))[0], { limit: timeout, every: 500, late: () => new DeviceFault(missing) });
}

/**
 * Whose elements are asked for next: the browser's, or another app's, whose animations a touch then waits
 * for as long as XCTest does by itself. Only Safari was seen never to say that its own are over (IDLE_WAIT).
 */
async function turnTo(ui: Native, app: string) {
	const browser = app === 'auto' || app === ui.bundle;
	await ui.browser.updateSettings({ defaultActiveApplication: app, waitForIdleTimeout: browser ? IDLE_WAIT : 10 });
}

/** A finger's flick or scroll, in points: pressed briefly, moved at a speed, let go. */
export async function flick(ui: Native, from: Point, to: Point, ms = 300) {
	const distance = Math.hypot(to.x - from.x, to.y - from.y);
	const asked = Date.now();
	// One flick took 110 s on iOS 27.2, XCTest silent the while (CI run 51255977538): logged when slow.
	const slow = setTimeout(() => console.log(`A flick has taken over 10 s (from ${Math.round(from.y)} to ${Math.round(to.y)})`), 10000);
	await ui.browser.execute('mobile: dragFromToWithVelocity', {
		fromX: Math.round(from.x),
		fromY: Math.round(from.y),
		toX: Math.round(to.x),
		toY: Math.round(to.y),
		pressDuration: 0.05,
		holdDuration: 0,
		velocity: Math.max(100, (distance * 1000) / Math.max(ms, 50))
	}).finally(() => {
		clearTimeout(slow);
		if (Date.now() - asked > 10000) console.log(`The flick took ${Date.now() - asked} ms`);
	});
}

/** The button that closes iOS's own full-screen player; Safari's own "CloseButton" is a tab's. */
const LEAVE_VIDEO = 'type == "XCUIElementTypeButton" AND label IN {"Done", "Close"} AND NOT (name == "CloseButton")';

/** iOS's own full-screen player closed by its button; while it plays, a touch on the picture shows it first. */
export async function leaveVideo(ui: Native) {
	await ui.native();
	if (!(await displayed(ui, LEAVE_VIDEO)).length) {
		const { width, height } = await ui.window();
		const picture = { x: width / 2, y: height / 3 };
		await flick(ui, picture, picture, 60);
	}
	await press(ui, LEAVE_VIDEO, "The full-screen player's close button", 5000);
}

/** XCUITest's press-and-drag takes a press of 0.5 to 60 seconds before the drag. */
const holdSeconds = (seconds: number) => Math.min(60, Math.max(0.5, seconds));

/** A press held, then dragged: a divider, a window's corner. */
export async function hold(ui: Native, from: Point, to: Point, seconds = 0.6) {
	await ui.browser.execute('mobile: dragFromToForDuration', {
		fromX: Math.round(from.x),
		fromY: Math.round(from.y),
		toX: Math.round(to.x),
		toY: Math.round(to.y),
		duration: holdSeconds(seconds)
	});
}

/** The browser's own window (points): the whole screen, or its part in Split View, Slide Over, a window. */
export async function appWindow(ui: Native): Promise<Rect> {
	await ui.native();
	await turnTo(ui, ui.bundle);
	try {
		// A browser that comes to the front has none yet for a moment (after Windowed Apps was chosen in Settings:
		// iPad Air on 26.5 and 27.2, CI run 52878852159).
		const look = async () => {
			const windows = await find(ui, '-ios class chain', '**/XCUIElementTypeWindow');
			for (const id of windows) if (await ui.browser.isElementDisplayed(id).catch(gone)) return await rectOf(ui, id);
			return undefined;
		};
		return await untilSeen(look, { limit: 20_000, every: 500, late: () => new DeviceFault("The browser's window is not in the accessibility tree") });
	} finally {
		await turnTo(ui, 'auto');
	}
}

/** Whether Settings shows the option as chosen, asked for 2 s: its value is then 1 (iPadOS 26.5). */
async function chosen(ui: Native, predicate: string): Promise<boolean> {
	for (let look = 0; look < 5; look++) {
		if (look) await delay(500);
		for (const id of await displayed(ui, predicate)) if (String(await ui.browser.getElementAttribute(id, 'value').catch(gone)) === '1') return true;
	}
	return false;
}

/**
 * Opens Settings at a page and presses an option there; the option by any of its names, the first
 * Settings shows ("Full-Screen Apps" on iPadOS 26.5, "Full Screen Apps" before), whole or before the
 * comma of a row that says more ("Windowed Apps, Resize and arrange..."). Settings is left for the
 * browser, which comes back to the front. With `fromList`, the page is a row of Settings' own list, found
 * there as a person finds it: iPadOS 26.5's search answered "No Results" for "Multitasking & Gestures",
 * a row of its sidebar, and the fifth scenario in a row that needed it ended ios-26.5-tablet-1 (rented
 * Mac, 24 Dec 2026). Without `fromList`, or when the list does not have the page, by the search field.
 * Settings starts afresh: a search or a page an earlier visit left open is not where either way begins.
 * An option it does not show as chosen after the press is pressed once more: one press of 32 was not taken
 * ("Full-Screen Apps" without its tick 15 s later, iPadOS 26.5, 26 Dec 2026). What the option does, the
 * caller checks, as an iPadOS may not say which is chosen.
 */
export async function settings(ui: Native, page: string, option: string | readonly string[], fromList = false) {
	const names = typeof option === 'string' ? [option] : option;
	await ui.native();
	await ui.browser.execute('mobile: terminateApp', { bundleId: 'com.apple.Preferences' });
	await ui.browser.execute('mobile: launchApp', { bundleId: 'com.apple.Preferences' });
	await turnTo(ui, 'com.apple.Preferences');
	try {
		await delay(1600);
		const small = await smallWindow(ui);
		const toPage = async () => {
			if (!fromList || !(await scrolledTo(ui, row(page), SIDEBAR, small))) await throughSearch(ui, page);
		};
		await toPage();
		if (!(await scrolledTo(ui, named(names), undefined, small))) {
			// The press on the row was not taken: Settings stayed at "General" on two busy iPads with iPadOS 26.0 (CI run 53129632384).
			// With no row to press the option is what is missing, and is said to be (windows.ts tells an iPad without Stage Manager by it).
			if (!fromList || !(await displayed(ui, row(page))).length) throw new DeviceFault(`Settings' ${names.join(' or ')} is not on the screen`);
			console.log(`Settings shows no ${names.join(' or ')} after the press on ${page}: pressed once more`);
			await toPage();
			await scrollTo(ui, named(names), `Settings' ${names.join(' or ')}`, undefined, small);
		}
		if (!(await chosen(ui, named(names)))) {
			console.log(`Settings does not show ${names.join(' or ')} as chosen after the press: pressed once more`);
			await scrollTo(ui, named(names), `Settings' ${names.join(' or ')}`, undefined, small);
			if (!(await chosen(ui, named(names)))) console.log(`Nor after the second press`);
		}
	} finally {
		await turnTo(ui, 'auto');
		await ui.browser.execute('mobile: activateApp', { bundleId: ui.bundle });
		await delay(1000);
	}
}

/**
 * Where a finger scrolls Settings' own list, in points from the left: an iPad has it in a sidebar beside
 * the page, and turned it is longer than the screen. Flicked at the middle, the page scrolled and the row
 * never showed (iPad Air 11, 26.5, rented Mac, 25 Dec 2026). A phone's list is the whole width.
 */
const SIDEBAR = 160;

/** A row of Settings' lists: a cell on a phone, a button in an iPad's sidebar and its pages. */
const row = (label: string) => `label == ${quote(label)} AND type IN {"XCUIElementTypeCell", "XCUIElementTypeButton"}`;

/** An element by any of its names, whole or before the comma of a label that says more. */
const named = (names: readonly string[]) =>
	'(' + names.flatMap((name) => [`label == ${quote(name)}`, `label BEGINSWITH ${quote(name + ',')}`]).join(' OR ') + ')';

/** Settings' page by its search field. */
async function throughSearch(ui: Native, page: string) {
	const { width, height } = await ui.window();
	// The search field shows once the list is pulled down a little.
	let [field] = await displayed(ui, 'type == "XCUIElementTypeSearchField"');
	if (!field) {
		await flick(ui, { x: width / 2, y: height * 0.3 }, { x: width / 2, y: height * 0.6 }, 400);
		[field] = await displayed(ui, 'type == "XCUIElementTypeSearchField"');
	}
	if (!field) throw new DeviceFault('Settings shows no search field');
	await ui.browser.elementClick(field);
	// A loaded simulator can repeat a key: typed again until the field says only that.
	for (let tries = 0; ; tries++) {
		await ui.browser.elementClear(field);
		await ui.browser.elementSendKeys(field, page);
		await delay(1200);
		if ((await ui.browser.getElementAttribute(field, 'value')) === page) break;
		if (tries === 3) throw new DeviceFault(`Settings' search field would not say ${page}`);
	}
	// A search result may say where the page is after its name ("Multitasking & Gestures, General"):
	// iPadOS 26.5 showed none by the name alone (CI run 51320866412, ios-26.5-tablet-2, "window freeform").
	await press(
		ui,
		`(label == ${quote(page)} OR label BEGINSWITH ${quote(page + ',')}) AND type != "XCUIElementTypeSearchField"`,
		`Settings' ${page}`,
		15000
	);
}

/**
 * A button that stands below the end of the system's sheet it is in, scrolled into sight as a person does;
 * undefined where there is none, or it never shows. On an iPhone 17 with iOS 27.2 the sheet in the keyboard's
 * place, "Never Forget a Password Again", ends 4 points above the end of its "Use Passwords", with "Not Now"
 * below that: never declined, no keys came (CI run 52456123524, "flow coffeecapp-password").
 */
export async function fromBelow(ui: Native, predicate: string, page: ReadonlySet<string>): Promise<string | undefined> {
	// Measured first: it takes a while, and a sheet that goes meanwhile must not leave the flick to the page.
	const { height } = await ui.window();
	for (let flicks = 0; flicks < 3; flicks++) {
		const hidden = (await find(ui, '-ios predicate string', predicate)).find((id) => !page.has(id));
		if (!hidden) return undefined;
		const r = await rectOf(ui, hidden).catch(gone);
		if (!r) continue;
		// From the sheet's lower part, which every sheet of the system reaches.
		const x = r.x + r.width / 2;
		await flick(ui, { x, y: height * 0.9 }, { x, y: height * 0.65 }, 400);
		await delay(700);
		const shown = (await displayed(ui, predicate)).find((id) => !page.has(id));
		if (shown) return shown;
	}
	return undefined;
}

/** Presses an element of a list, scrolling the list until it shows. */
async function scrollTo(ui: Native, predicate: string, what: string, x?: number, within?: Rect) {
	if (!(await scrolledTo(ui, predicate, x, within))) throw new DeviceFault(`${what} is not on the screen`);
}

/**
 * Settings' window where it is lower than the screen: on an iPad it keeps the size it was last given. Flicked by the
 * screen's height there, its list went past the row between two looks, for 7 scenarios and two restarts (iPadOS 27.0,
 * CI run 53017330283).
 */
async function smallWindow(ui: Native): Promise<Rect | undefined> {
	const { height } = await ui.window();
	for (const id of await displayed(ui, 'type == "XCUIElementTypeWindow"')) {
		const r = await rectOf(ui, id).catch(gone);
		if (r && r.height > 200 && r.height < height * 0.9) return r;
	}
	return undefined;
}

/**
 * Presses an element of a list, scrolling the list at `x` (the screen's middle) until it shows; false when it never
 * does. `within`: the window the list is in, where it is not the screen's height; scrolled by less than it shows.
 */
async function scrolledTo(ui: Native, predicate: string, x?: number, within?: Rect): Promise<boolean> {
	const { width, height } = await ui.window();
	const at = within ? within.x + Math.min(x ?? within.width / 2, within.width / 2) : (x ?? width / 2);
	const [from, to, ms] = within ? [within.y + within.height * 0.75, within.y + within.height * 0.45, 900] : [height * 0.75, height * 0.3, 500];
	for (let tries = 0; tries < 10; tries++) {
		const [id] = await displayed(ui, predicate);
		if (id) {
			// A list that still runs on is only stopped by a finger: pressed once it stands still.
			for (let was = await rectOf(ui, id), looks = 1; ; looks++) {
				await delay(200);
				const now = await rectOf(ui, id);
				if (now.x === was.x && now.y === was.y) break;
				if (looks === 10) {
					console.log(`The list still moves after ${looks} looks: its row is pressed all the same (${predicate})`);
					break;
				}
				was = now;
			}
			await ui.browser.elementClick(id);
			await delay(900);
			return true;
		}
		await flick(ui, { x: at, y: from }, { x: at, y: to }, ms);
		await delay(500);
	}
	return false;
}

/**
 * Safari's page menu: the "aA" button beside the address before iOS 26, the page menu after. Its
 * identifier and labels across versions: by its name where Safari gives it one, else by its label. Never the
 * menu's "Website Settings" item (name WebsiteSettings, iPadOS 15): matched by its label, it was
 * pressed to close the menu after "page zoom 80%" and opened the site's settings, which then covered
 * Safari for every later scenario (CI run 51320866412, ios-15.5-tablet-2: Page Zoom, the desktop and
 * mobile sites, Split View and the app-lock switch).
 */
const PAGE_MENU = `type == "XCUIElementTypeButton" AND (name IN {"PageFormatMenuButton", "PageMenuButton"} OR (label IN {"Page Menu", "Page Settings", "Website Settings", "Format Options", "Reader View Options"} AND NOT (name IN {"WebsiteSettings"})))`;
const PAGE_MENU_NAMED = 'type == "XCUIElementTypeButton" AND name IN {"PageFormatMenuButton", "PageMenuButton"}';

/** The page menu's button on the screen: the one Safari names first. */
async function menuButton(ui: Native): Promise<string | undefined> {
	return (await displayed(ui, PAGE_MENU_NAMED))[0] ?? (await displayed(ui, PAGE_MENU))[0];
}

/**
 * Safari 15 says "Translation Available" in its address field for a while after a page in another
 * language than the system's loads; meanwhile the page menu's button translates the page instead of
 * opening the menu, and the first translation asks to be enabled (CI, iOS 15.5: the alert then stayed
 * over every later scenario).
 */
const TRANSLATION_OFFER = 'label ==[c] "Translation Available"';
const TRANSLATION_ALERT = 'type == "XCUIElementTypeAlert" AND label CONTAINS[c] "Enable Translation"';

/**
 * A setting of Safari's page menu that failed before anything in the menu was pressed: the setting is
 * still what it was, and the device records no change to put back.
 */
export class Untouched extends DeviceFault {
	override readonly code = 'untouched';
}

async function openPageMenu(ui: Native) {
	// A menu still open is the menu: its button would close it. One stayed open after the press meant
	// to close it once Page Zoom reached 50%, and every later open then closed it instead (CI run
	// 51320866412, iOS 15.5: 537 scenarios failed on "no Page Zoom" under an open menu).
	const state = await menuState(ui);
	if (state === 'steps') await closePageMenu(ui);
	else if (state !== 'closed') return;
	await untilSeen(async () => !(await displayed(ui, TRANSLATION_OFFER)).length || undefined, {
		limit: 15_000,
		every: 500,
		late: () => new Untouched(`Safari's address field still says "Translation Available" after 15 s: its page menu button translates`)
	});
	await press(ui, (await displayed(ui, PAGE_MENU_NAMED)).length ? PAGE_MENU_NAMED : PAGE_MENU, "Safari's page menu").catch((error: Error) => {
		throw new Untouched(error.message, { cause: error });
	});
	if ((await displayed(ui, TRANSLATION_ALERT)).length) {
		await press(ui, labelled(['Not Now']), "The translation alert's Not Now");
		throw new Untouched("Safari's page menu button asked to enable translation instead of opening the menu");
	}
	if (!(await menuBecomes(ui, true))) {
		const shows = await contents(ui);
		// Whatever the press opened is closed again, by a touch outside it: left open, it covered every
		// later scenario (CI run 51411820906, iOS 27.2: 206 scenarios on "Safari's page menu is not on
		// the screen"). Its own button is not pressed again: if nothing opened, that would open it.
		const [outside] = await displayed(ui, 'name == "PopoverDismissRegion"');
		if (outside) await ui.browser.elementClick(outside).catch(() => {});
		throw new Untouched(`Safari's page menu did not open; the screen shows ${shows}`);
	}
}

/**
 * What only the open page menu shows: its desktop or mobile site item, or on iOS 26 and later, whose
 * menu begins with Translate, the bookmarks and Find on Page (CI run 51411820906, iOS 27.2), those.
 */
const SITE_ITEM = 'label IN {"Request Desktop Website", "Request Mobile Website", "Find on Page", "Add to Bookmarks", "Hide Distracting Items"}';

/**
 * Safari 18 and later's Page Zoom: two buttons named for the text, smaller and larger, with no
 * percentage the accessibility tree gives (CI run 51320866412: iOS 18.6, iPadOS 18.6, iOS 26.0 and
 * 26.5, 1077 scenarios on "shows no Page Zoom"; run 51481071498: the menu taken for closed). iOS 26.5
 * labels them "Decrease text size" and "Increase text size", its menu beginning with "Hide Distracting
 * Items": taken for a menu that did not open, five scenarios in a row ended ios-26.5-phone-1 (rented
 * Mac, 24 Dec 2026).
 */
const ZOOM_SMALLER = 'type == "XCUIElementTypeButton" AND (name == "textformat.size.smaller" OR label IN {"textformat.size.smaller", "Decrease text size"})';
export const ZOOM_LARGER = 'type == "XCUIElementTypeButton" AND (name == "textformat.size.larger" OR label IN {"textformat.size.larger", "Increase text size"})';

/** iPadOS 27: the steps in the menu of its own behind the page menu's "Page Zoom, 100%". */
export const ZOOM_IN_OUT = 'label IN {"Zoom In", "Zoom Out"}';

/**
 * What Safari shows of its page menu: the menu, with its site item or Page Zoom's percentage; of it only the bar
 * with Page Zoom's two buttons, which a press on one of them leaves on an iPhone from iOS 18; Page Zoom's steps
 * over the menu, which is then not in the tree (iPadOS 27); or nothing.
 */
async function menuState(ui: Native): Promise<'menu' | 'bar' | 'steps' | 'closed'> {
	if ((await displayed(ui, SITE_ITEM)).length || (await zoomShown(ui)) !== undefined) return 'menu';
	if ((await displayed(ui, ZOOM_LARGER)).length) return 'bar';
	return (await displayed(ui, ZOOM_IN_OUT)).length ? 'steps' : 'closed';
}

/** Whether Safari's page menu is open, or its bar with Page Zoom's buttons. */
const menuOpen = async (ui: Native) => (await menuState(ui)) !== 'closed';

/** Waits up to 5 s for the page menu to be open, or closed; whether it is. */
async function menuBecomes(ui: Native, open: boolean) {
	for (const end = Date.now() + 5000; ; await delay(300)) {
		if ((await menuOpen(ui)) === open) return true;
		if (Date.now() > end) return false;
	}
}

/** What a menu shows, in words, for an error that says it lacks something: its texts and buttons. */
async function contents(ui: Native) {
	const seen: string[] = [];
	for (const id of (await displayed(ui, 'type IN {"XCUIElementTypeStaticText", "XCUIElementTypeButton"}')).slice(0, 40)) {
		const value = String((await ui.browser.getElementAttribute(id, 'value')) ?? '');
		seen.push(`${String(await ui.browser.getElementAttribute(id, 'type')).replace('XCUIElementType', '')} "${await labelOf(ui, id)}"${value ? `=${value}` : ''}`);
	}
	return seen.join(', ') || 'nothing';
}

/** The percentage Page Zoom shows as its label ("100%", "100 %"). */
const PERCENT = '^[0-9]+ ?%$';

/**
 * Closes the page menu by pressing its own button again, without a tap that could reach the page, and
 * sees it closed: a press while the menu redraws Page Zoom can leave it open (CI run 51320866412).
 * On iOS 26.5 a text size pressed leaves only a bar with its two buttons, and neither the address bar nor
 * the menu's button: it closes by a touch on the page beside it, which is the site's blank page
 * whenever Page Zoom is set (`change`, `restore` in settings.ts).
 * With the address at the top the menu's button stays beside that bar. On iOS 26 and later it closes the bar;
 * on 18.6 it opens the whole menu again, and a touch beside the menu leaves the bar: two presses ended there, and
 * both jobs of ios-18.6-phone-3 with them (CI run 52878852159). So a bar still there after its button is touched beside.
 * On iPadOS 27 the menu lies over its own button, which is then not displayed: a touch on the page closes it too.
 */
export async function closePageMenu(ui: Native) {
	let barPressed = false;
	for (let unmoved = 0, touches = 0; unmoved < 2 && touches < 5; touches++) {
		const state = await menuState(ui);
		if (state === 'closed') return;
		const button = state === 'bar' && barPressed ? undefined : await menuButton(ui);
		if (button) {
			await ui.browser.elementClick(button);
			if (state === 'bar') barPressed = true;
		} else if (state !== 'bar') {
			const [row] = await displayed(ui, state === 'menu' ? SITE_ITEM : ZOOM_IN_OUT);
			if (!row) break;
			const r = await rectOf(ui, row);
			// On the page, on the side with more room beside the menu. By the screen's size the touch met Settings, which
			// stood beside an iPad's smaller window and came to the front (iPadOS 27.0 and 27.2, CI run 53017330283).
			const [web] = await find(ui, '-ios class chain', '**/XCUIElementTypeWebView');
			const page = (web && (await rectOf(ui, web).catch(gone))) || { x: 0, y: 0, ...(await ui.window()) };
			const middle = { x: page.x + page.width / 2, y: page.y + page.height / 2 };
			// Near the page's foot; above a menu that comes up from there, a sheet on an iPhone with iOS 18.6: touched at
			// the foot, the sheet took the touch and stayed.
			const y = r.y > middle.y ? (page.y + Math.min(r.y, page.y + page.height)) / 2 : page.y + page.height * 0.9;
			await ui.browser.execute('mobile: tap', { x: Math.round(r.x + r.width / 2 < middle.x ? page.x + page.width - 40 : page.x + 40), y: Math.round(y) });
		} else {
			const [bar] = await displayed(ui, ZOOM_LARGER);
			if (!bar) break;
			const r = await rectOf(ui, bar);
			// Half way between the bar and the top of the screen, or below a bar that is up there.
			await ui.browser.execute('mobile: tap', { x: Math.round(r.x), y: Math.round(r.y > 200 ? r.y / 2 : r.y + r.height + 100) });
		}
		let now: Awaited<ReturnType<typeof menuState>> = state;
		for (const end = Date.now() + 5000; now === state && Date.now() <= end; now = await menuState(ui)) await delay(300);
		if (now === 'closed') return;
		if (now === state) unmoved++;
	}
	throw new DeviceFault(`Safari's page menu stayed open; the screen shows ${await contents(ui)}`);
}

/** Scrolls the open page menu down, a few times, until Page Zoom shows in it; it if it does. */
async function scrollToZoom(ui: Native): Promise<{ id: string; percent: number } | undefined> {
	for (let swipe = 0; swipe < 3; swipe++) {
		const [last] = (await displayed(ui, SITE_ITEM)).slice(-1);
		if (!last) return undefined;
		const r = await rectOf(ui, last);
		const x = r.x + r.width / 2;
		await flick(ui, { x, y: r.y + r.height / 2 }, { x, y: Math.max(10, r.y - 200) }, 400);
		await delay(500);
		const shown = await zoomShown(ui);
		if (shown) return shown;
	}
	return undefined;
}

/** Page Zoom's percentage in the open menu, and the element showing it; none outside a step. */
async function zoomShown(ui: Native): Promise<{ id: string; percent: number } | undefined> {
	// A text labelled with it (iOS 16 and later), or Safari 15's "Reset" button with it as its value
	// (between "Decrement" and "Increment", CI run 51261790314). Only one of Page Zoom's steps counts:
	// Safari 17.5 also lists a "0%" by value outside the menu (CI run 51154186076).
	const percents = `type IN {"XCUIElementTypeStaticText", "XCUIElementTypeButton"} AND (label MATCHES "${PERCENT}" OR value MATCHES "${PERCENT}")`;
	for (const id of await displayed(ui, percents)) {
		const label = await labelOf(ui, id);
		const percent = parseInt(new RegExp(PERCENT).test(label) ? label : String((await ui.browser.getElementAttribute(id, 'value')) ?? ''), 10);
		if (ZOOM_STEPS.includes(percent)) return { id, percent };
	}
	return undefined;
}

/** The steps of Safari's Page Zoom, in percent. */
const ZOOM_STEPS = [50, 75, 85, 100, 115, 125, 150, 175, 200, 250, 300];

/**
 * Safari's Page Zoom for the page's site, through its page menu: the percentage between the two
 * buttons that make it smaller and larger. The buttons are found by where they are (left and right
 * of the percentage), not by name. Returns the percentage the menu showed first. Where the menu shows
 * no percentage (Safari 18 and later), from `known`, the zoom the device set last, one step a press;
 * the caller proves the result in the page, which a wrong `known` fails.
 */
export async function zoom(ui: Native, percent: number, known?: number): Promise<number> {
	if (!ZOOM_STEPS.includes(percent)) throw new Unsupported(`Safari has no Page Zoom of ${percent}%: ${ZOOM_STEPS.join(', ')}`);
	await openPageMenu(ui);
	const item = await behindPageZoom(ui);
	if (item) return zoomBySteps(ui, item, percent);
	if (known !== undefined && (await zoomShown(ui)) === undefined && (await displayed(ui, ZOOM_LARGER)).length) return zoomByButtons(ui, known, percent);
	let first: number | undefined;
	let tapped = 0;
	try {
		for (let taps = 0; taps < ZOOM_STEPS.length + 2; taps++) {
			// The percentage between the two buttons. iOS 26 and later list it lower in a menu that
			// scrolls, below its first items when the phone is turned (CI run 51411820906, iOS 27.2).
			const shown = (await zoomShown(ui)) ?? (taps ? undefined : await scrollToZoom(ui));
			// Nothing pressed yet leaves the zoom as it was: nothing for `reset` to put back.
			const failed = (message: string) => (tapped ? new DeviceFault(message) : new Untouched(message));
			if (!shown) throw failed(`Safari's page menu shows no Page Zoom; it shows ${await contents(ui)}`);
			const { id: middle, percent: current } = shown;
			first ??= current;
			if (current === percent) {
				await closePageMenu(ui);
				return first;
			}
			const box = await rectOf(ui, middle);
			const row: { id: string; x: number }[] = [];
			for (const id of await displayed(ui, 'type == "XCUIElementTypeButton"')) {
				if (id === middle) continue;
				const r = await rectOf(ui, id);
				if (Math.abs(r.y + r.height / 2 - (box.y + box.height / 2)) < box.height) row.push({ id, x: r.x + r.width / 2 });
			}
			const centre = box.x + box.width / 2;
			const [named] = await displayed(ui, labelled([current < percent ? 'Increment' : 'Decrement']));
			const side =
				(named && row.find((b) => b.id === named)) ||
				row.filter((b) => (current < percent ? b.x > centre : b.x < centre)).sort((a, b) => Math.abs(a.x - centre) - Math.abs(b.x - centre))[0];
			if (!side) throw failed(`Safari's Page Zoom has no button to go from ${current}% to ${percent}%; the menu shows ${await contents(ui)}`);
			await ui.browser.elementClick(side.id);
			tapped++;
			await delay(500);
		}
		throw new DeviceFault(`Safari's Page Zoom did not reach ${percent}%`);
	} catch (error) {
		// What failed is the error; a menu left open is found open by the next `openPageMenu`.
		await closePageMenu(ui).catch(() => {});
		throw error;
	}
}

/**
 * iOS 27: the open page menu has only an item "Page Zoom" (GitHub run 52034764708), and behind it the two
 * buttons (Apple's iPhone guide). The suite scrolled past it, to a list without either (run 52029287756).
 * Nothing where the menu shows Page Zoom itself, has no such item, or stays open under the press: that
 * was a heading, and the percentage is looked for further down as before. On an iPad the item is labelled with
 * the percentage too, "Page Zoom, 100%", and is returned: `zoomBySteps` goes on from it.
 */
async function behindPageZoom(ui: Native): Promise<ZoomItem | undefined> {
	const shown = async () => (await displayed(ui, ZOOM_LARGER)).length > 0 || (await zoomShown(ui)) !== undefined;
	if (await shown()) return undefined;
	const item = await menuItem(ui, 'Page Zoom', 'OR label BEGINSWITH "Page Zoom, "');
	if (!item) return undefined;
	const percent = parseInt((await labelOf(ui, item)).slice('Page Zoom, '.length), 10);
	if (percent) return { id: item, percent };
	await ui.browser.elementClick(item);
	for (const end = Date.now() + 5000; !(await shown()); await delay(300)) {
		if (Date.now() <= end) continue;
		if (await menuOpen(ui)) return undefined;
		const seen = await contents(ui);
		await closePageMenu(ui).catch(() => {});
		throw new Untouched(`Safari's "Page Zoom" was pressed and shows no buttons this suite knows; the screen shows ${seen}`);
	}
	return undefined;
}

/** The page menu's "Page Zoom, 100%" (iPadOS 27) and the percentage it says. */
interface ZoomItem {
	id: string;
	percent: number;
}

/**
 * iPadOS 27: Page Zoom from what the open menu's own item says to `percent`, by the "Zoom In" and "Zoom Out" of the
 * menu behind it (iPad Air, 27.2; every zoom of an iPad failed for want of it in CI run 52878852159). Whether or not
 * that menu stays open under a press, the item is read again after. Returns the percentage it said first.
 */
async function zoomBySteps(ui: Native, item: ZoomItem, percent: number): Promise<number> {
	const first = item.percent;
	let pressed = 0;
	try {
		for (let reads = 0; item.percent !== percent; reads++) {
			if (reads === ZOOM_STEPS.length) throw new DeviceFault(`Safari's Page Zoom did not reach ${percent}%: it says ${item.percent}%`);
			const larger = item.percent < percent;
			await ui.browser.elementClick(item.id);
			const step = `label == "${larger ? 'Zoom In' : 'Zoom Out'}"`;
			await appear(ui, step, `Safari's "Page Zoom, ${item.percent}%" was pressed and shows no ${larger ? 'Zoom In' : 'Zoom Out'}`);
			for (let left = Math.max(1, Math.abs(ZOOM_STEPS.indexOf(percent) - ZOOM_STEPS.indexOf(item.percent))); left > 0; left--) {
				const [button] = await displayed(ui, step);
				if (!button) break;
				await ui.browser.elementClick(button);
				pressed++;
				await delay(500);
			}
			await closePageMenu(ui);
			await openPageMenu(ui);
			const now = await behindPageZoom(ui);
			if (!now) throw new DeviceFault(`Safari's page menu shows no Page Zoom any more; it shows ${await contents(ui)}`);
			item = now;
		}
		await closePageMenu(ui);
		return first;
	} catch (error) {
		await closePageMenu(ui).catch(() => {});
		throw pressed ? error : new Untouched((error as Error).message, { cause: error });
	}
}

/** Page Zoom from `known` to `percent` by Safari 18's two buttons, the menu open; returns `known`. */
async function zoomByButtons(ui: Native, known: number, percent: number): Promise<number> {
	const from = ZOOM_STEPS.indexOf(known);
	const to = ZOOM_STEPS.indexOf(percent);
	if (from < 0) {
		await closePageMenu(ui).catch(() => {});
		throw new Untouched(`Safari's Page Zoom shows no percentage, and the zoom it is at (${known}%) is none of its steps`);
	}
	let tapped = 0;
	try {
		for (let at = from; at !== to; at += to > from ? 1 : -1) {
			const [button] = await displayed(ui, to > from ? ZOOM_LARGER : ZOOM_SMALLER);
			if (!button) {
				const message = `Safari's Page Zoom has no ${to > from ? 'larger' : 'smaller'} button at ${ZOOM_STEPS[at]}%; the menu shows ${await contents(ui)}`;
				throw tapped ? new DeviceFault(message) : new Untouched(message);
			}
			await ui.browser.elementClick(button);
			tapped++;
			await delay(500);
		}
		await closePageMenu(ui);
		return known;
	} catch (error) {
		await closePageMenu(ui).catch(() => {});
		throw error;
	}
}

/** The setting for the whole site in the sheet behind the menu's "More", labelled as the page's own item is. */
const WHOLE_SITE = 'RequestDesktopSitePreferenceSwitchCell';

/**
 * An item of the open page menu, scrolled into sight if it stands below the menu's fold: on a turned
 * iPhone SE Safari 17.5 shows 283 points of a menu 592 high, the site item in its hidden part (rented Mac,
 * 25 Dec 2026). None if the menu does not hold it. `or`: what else it may be known by. `short`: flicked over the
 * middle half of the list alone.
 */
async function menuItem(ui: Native, label: string, or = '', short = false): Promise<string | undefined> {
	const wanted = `(label == ${quote(label)} ${or}) AND name != ${quote(WHOLE_SITE)}`;
	let list: { top: number; end: number } | undefined;
	for (let flicks = 0; ; flicks++) {
		const [item] = await displayed(ui, wanted);
		if (item) return item;
		const [hidden] = await find(ui, '-ios predicate string', wanted);
		if (!hidden) return undefined;
		const r = await rectOf(ui, hidden).catch(gone);
		if (!r) {
			if (flicks === 3) return undefined;
			continue;
		}
		const x = r.x + r.width / 2;
		list ??= await listShown(ui, r);
		if (flicks === 3) {
			// Back to its top, where `menuOpen` knows it: taken for closed, it would stay open over the page.
			for (let back = 0; back < 3; back++) await flick(ui, { x, y: list.top }, { x, y: list.end }, 400);
			await delay(700);
			return undefined;
		}
		const below = r.y + r.height / 2 > list.end;
		// An iPad's menu, whose whole height a flick went over, closed each time (4 of 4, iPadOS 27.0); over half of it none did.
		const screen = await ui.window();
		const inset = short || Math.min(screen.width, screen.height) >= 700 ? (list.end - list.top) / 4 : 0;
		const [upper, lower] = [list.top + inset, list.end - inset];
		await flick(ui, { x, y: below ? lower : upper }, { x, y: below ? upper : lower }, 400);
		await delay(700);
	}
}

/**
 * Between which heights a finger scrolls the open menu's list: the middles of the first and the last of its rows on
 * the screen, those as wide as the row `hidden` and under each other with it. With the address at the top the menu
 * hangs from there and ends above the screen's lower third: flicked from there, the page was touched and the menu
 * closed (iPhone 18 Pro Max, iOS 27.0 and 27.2, CI run 52878852159, "offers neither"). At least 200 points, as one
 * row alone gives no way; 0.3 and 0.7 of the screen where no row like it is seen.
 */
async function listShown(ui: Native, hidden: Rect): Promise<{ top: number; end: number }> {
	const { height } = await ui.window();
	const middles: number[] = [];
	for (const id of await displayed(ui, 'type == "XCUIElementTypeButton"')) {
		const r = await rectOf(ui, id).catch(gone);
		if (r && Math.abs(r.x - hidden.x) <= 1 && Math.abs(r.width - hidden.width) <= 1) middles.push(r.y + r.height / 2);
	}
	if (!middles.length) return { top: height * 0.3, end: height * 0.7 };
	const [top, end] = [Math.min(...middles), Math.max(...middles)];
	return hidden.y > end ? { top: Math.max(10, Math.min(top, end - 200)), end } : { top, end: Math.min(height - 10, Math.max(end, top + 200)) };
}

/**
 * iPadOS 18.6 and iOS 26.5: the page menu has no site item; its "More" opens a sheet that does, among the
 * page's actions (rented Mac, 25 Dec 2026). Only that one is pressed, by its name, not `WHOLE_SITE` further
 * down. Whether the site is now, or already was, as asked; undefined without a "More".
 */
async function siteBehindMore(ui: Native, wanted: string, other: string): Promise<boolean | undefined> {
	const [more] = await displayed(ui, 'name == "MoreMenuItem"');
	if (!more) return undefined;
	await ui.browser.elementClick(more);
	const item = await appear(ui, 'name == "ToggleDesktopMobileWebsite"', 'No site item behind More').catch(() => undefined);
	const label = item && (await labelOf(ui, item));
	if (item && label === wanted) {
		await ui.browser.elementClick(item);
		await delay(1500);
	}
	// Seen closed: left open it covers the page, and its setting for the whole site passes for the menu's item.
	const done = 'type == "XCUIElementTypeButton" AND label == "Done"';
	const sheet = `name IN {"ToggleDesktopMobileWebsite", "${WHOLE_SITE}"} OR (${done})`;
	for (const end = Date.now() + 5000; (await displayed(ui, sheet)).length; await delay(500)) {
		if (Date.now() > end) throw new DeviceFault(`The sheet behind the page menu's More stayed open; the screen shows ${await contents(ui)}`);
		const [button] = await displayed(ui, done);
		if (button) await ui.browser.elementClick(button).catch(gone);
	}
	return label === wanted || label === other;
}

/** Asks Safari for the desktop or the mobile site of the page's site. */
export async function desktopSite(ui: Native, desktop: boolean) {
	await openPageMenu(ui);
	const wanted = desktop ? 'Request Desktop Website' : 'Request Mobile Website';
	const other = desktop ? 'Request Mobile Website' : 'Request Desktop Website';
	let item = await menuItem(ui, wanted);
	let already = !item && (await menuItem(ui, other)) !== undefined;
	// The flick to an item below the fold now and then closes an iPad's menu instead of scrolling it (iPadOS 27.0
	// and 27.2, CI runs 52878852159 and 53017330283): opened once more, and flicked over less of it.
	if (!item && !already && !(await menuOpen(ui))) {
		console.log("Safari's page menu closed as it was scrolled: opened once more");
		await openPageMenu(ui);
		item = await menuItem(ui, wanted, '', true);
		already = !item && (await menuItem(ui, other, '', true)) !== undefined;
	}
	if (item) {
		await ui.browser.elementClick(item);
		await delay(1500);
		return;
	}
	const shows = already ? '' : await contents(ui);
	if (!already && (await siteBehindMore(ui, wanted, other))) return;
	await closePageMenu(ui);
	if (!already) throw new Untouched(`Safari's page menu offers neither ${wanted} nor ${other}; it shows ${shows}`);
}

/** How far below its window's top iPadOS draws the three dots of the multitasking control (points). */
const DOTS_Y = 12;

/**
 * Where those dots are drawn for the browser's window. In Slide Over iPadOS 15.5 gives the window as at 0,0
 * while it floats at the right, as far from that edge as from the top and the foot (320 wide, drawn from
 * 470 to 790 of 810; 26 Dec 2026).
 */
export function dotsDrawn(own: Rect, screen: { width: number; height: number }): Point {
	const floats = Math.abs(own.x) <= 2 && Math.abs(own.y) <= 2 && own.width < screen.width * 0.6 && own.height < screen.height - 4;
	const margin = floats ? (screen.height - own.height) / 2 : 0;
	return { x: (floats ? screen.width - margin - own.width : own.x) + own.width / 2, y: own.y + margin + DOTS_Y };
}

/**
 * Whether something on the screen stands where those dots are, at the top middle of the browser's window, and no
 * lower: 30 points below them is the address, whose field was taken for them (15.5's by half the screen's width;
 * iPadOS 18.6 upright, 27 Dec 2026: Safari's own button, pressed, opened the field and its keys over the divider).
 */
export function atDots(r: Rect, own: Rect): boolean {
	return r.y + r.height / 2 < own.y + 2 * DOTS_Y && Math.abs(r.x + r.width / 2 - (own.x + own.width / 2)) < 80 && r.width < 120;
}

/**
 * Presses an item of the multitasking menu, in whichever app's tree it is: the browser's, or on iPadOS
 * 15.5 the system's own, which writes "Split view" and "Slide over" (26 Dec 2026). False if it does not show.
 */
async function pressMenuItem(ui: Native, item: string): Promise<boolean> {
	for (const end = Date.now() + 5000; ; await delay(300)) {
		for (const app of [ui.bundle, 'com.apple.springboard']) {
			await turnTo(ui, app);
			const [found] = await displayed(ui, `type == "XCUIElementTypeButton" AND label ==[c] "${item}"`);
			if (!found) continue;
			await ui.browser.elementClick(found);
			await delay(700);
			return true;
		}
		if (Date.now() > end) return false;
	}
}

/**
 * The apps that may stand beside the browser. The Home Screen shows the page it was left at: on an iPad 9th
 * generation (15.5, 26 Dec 2026) the second, with Contacts, where Settings is on the first. Not Photos or
 * Calendar: they ask for permissions over both windows as they start.
 */
const BESIDE = ['Settings', 'Contacts', 'Messages'];

/**
 * Presses the first of these icons that has a place on the Home Screen: by the app's name or, while iPadOS
 * 15.5 asks for the app beside the browser, by "Create Safari split view with Contacts".
 */
async function pressHomeIcon(ui: Native, names: readonly string[]) {
	const { width, height } = await ui.window();
	const touched = async () => {
		for (const name of names)
			for (const icon of await find(ui, '-ios predicate string', `type == "XCUIElementTypeIcon" AND (label == ${quote(name)} OR label ENDSWITH ${quote(` with ${name}`)})`)) {
				const r = await rectOf(ui, icon).catch(gone);
				if (!r || !r.width || r.x < 0 || r.y < 0 || r.x + r.width > width || r.y + r.height > height) continue;
				console.log(`Beside the browser: ${name}, its icon at ${r.x},${r.y}`);
				await ui.browser.execute('mobile: tap', { x: r.x + r.width / 2, y: r.y + r.height / 2 });
				return true;
			}
		return undefined;
	};
	const late = async () => {
		const there = nativeElements(await ui.browser.getPageSource()).elements.filter((e) => /Icon/.test(e.type)).map((e) => `${e.label} at ${e.x},${e.y} ${e.width}x${e.height}`);
		return new DeviceFault(`The Home Screen has none of the icons of ${names.join(', ')}; it has: ${there.join('; ').slice(0, 1500) || 'none'}`);
	};
	await untilSeen(touched, { limit: 15_000, every: 500, late });
}

/** Touches the multitasking control of the browser's window, which opens its menu. */
async function openMultitasking(ui: Native) {
	const own = await appWindow(ui);
	await turnTo(ui, ui.bundle);
	let control: string | undefined;
	try {
		for (const id of await displayed(ui, 'type == "XCUIElementTypeButton"')) if (atDots(await rectOf(ui, id), own)) control = id;
		if (control) await ui.browser.elementClick(control);
		else {
			// iPadOS 15.5 draws it (its three dots show at the top middle) without a button the tree calls
			// shown (CI run 51478606835, ios-15.5-tablet-2: the four window modes): found by place among
			// every element there, and touched there; or, where the tree has nothing there at all, touched
			// where they are drawn (at 405,12 of the 9th generation iPad's 810x1080, 26 Dec 2026). The menu
			// must open from it: its item is pressed next, and fails if it is not there.
			const near = nativeElements(await ui.browser.getPageSource()).elements.filter((e) => atDots(e, own));
			const [dots] = near.sort((a, b) => a.width * a.height - b.width * b.height);
			const drawn = dotsDrawn(own, await ui.window());
			if (!dots) console.log(`The tree has no multitasking control: touched where its three dots are drawn, at ${drawn.x},${drawn.y}, for a window of ${own.width}x${own.height} at ${own.x},${own.y}`);
			await ui.browser.execute('mobile: tap', dots ? { x: dots.x + dots.width / 2, y: dots.y + dots.height / 2 } : drawn);
		}
		await delay(800);
	} finally {
		await turnTo(ui, 'auto');
	}
}

/**
 * iPadOS before 26: the multitasking menu at the top middle of the browser's own window (Full Screen,
 * Split View, Slide Over). Split View and Slide Over then ask for the other app, from the Home
 * Screen (BESIDE).
 */
export async function multitask(ui: Native, mode: Extract<WindowMode, 'full' | 'split-half' | 'split-third' | 'slide-over'>) {
	const item = { full: 'Full Screen', 'split-half': 'Split View', 'split-third': 'Split View', 'slide-over': 'Slide Over' }[mode];
	// The touch may open nothing while the windows still settle from a turn (iPad Air, iPadOS 17.5, 26 Dec
	// 2026, one of eight): touched again, as a person does.
	for (let time = 1; ; time++) {
		await openMultitasking(ui);
		const pressed = await pressMenuItem(ui, item).finally(() => turnTo(ui, 'auto'));
		if (pressed) break;
		if (time === 3) throw new DeviceFault(`The multitasking menu's ${item} is not on the screen after three touches of its control`);
		console.log(`The multitasking menu shows no ${item} after touch ${time} of its control`);
	}
	if (mode === 'full') return;
	// The Home Screen shows to pick the app beside the browser.
	await turnTo(ui, 'com.apple.springboard');
	try {
		await pressHomeIcon(ui, BESIDE);
	} finally {
		await turnTo(ui, 'auto');
	}
	await delay(1500);
	if (mode === 'split-third') await divide(ui, 0.32);
}

/** Split View's divider dragged to where the browser has this share of the screen's width; iPadOS rests it at the nearest it allows. */
export async function divide(ui: Native, share: number) {
	const screen = await ui.window();
	const before = await appWindow(ui);
	const [from, to, seconds] = dividerDrag(before, screen, share);
	await hold(ui, from, to, seconds);
	await delay(1500);
	// iPadOS 15.5 let a divider held first and then drawn go back (iPad 9th generation, upright, 26 Dec
	// 2026: 480 of 810 before and after): drawn at once, as a quick finger does.
	if (Math.abs((await appWindow(ui)).width - before.width) <= 2) {
		console.log(`The divider held and drawn stayed at ${before.width}: drawn at once`);
		await flick(ui, from, to, 500);
		await delay(1500);
		console.log(`The browser's window is ${(await appWindow(ui)).width} wide now`);
	}
}

/**
 * Where the Split View divider is (the inner edge of the browser's window, whichever side the browser is
 * on), and where to drag it so the browser keeps this share of the screen.
 */
export function dividerDrag(own: Rect, screen: { width: number; height: number }, share: number): [Point, Point, number] {
	const y = screen.height / 2;
	const left = Math.abs(own.x) <= 2;
	return left
		? [{ x: own.x + own.width + 4, y }, { x: screen.width * share, y }, 0.6]
		: [{ x: own.x - 4, y }, { x: screen.width * (1 - share), y }, 0.6];
}

/** The error when versions.ts lists Stage Manager for an iPad whose system does not have it. */
export function noStageManager(model: string, version: string, place: string) {
	return new DeviceFault(`Stage Manager listed for ${model} on ${version} but ${place} has no control: fix versions.ts`);
}

const GRABBER = 'name == "resize-grabber"';

/**
 * Where the screen shows what SpringBoard has of a window. On an iPad on its side its tree still has the
 * window and its corner as an upright iPad would, while a touch lands on the screen as it is turned (iPad
 * Pro, iPadOS 26.5, 26 Dec 2026: the corner said at 0,1376 and drawn at 1376,1032 of 1376x1032): dragged
 * at the tree's place, it stayed as it was, or the window was thrown aside.
 */
function onScreen(r: Rect, screen: Size): Rect {
	if (screen.width <= screen.height) return r;
	return { x: r.y, y: screen.height - r.x - r.width, width: r.height, height: r.width };
}

/**
 * iPadOS 26 windows: resizes the browser's window by its corner (points), as a person does: the grabber SpringBoard draws there
 * ("resize-grabber", "Resize Safari"), held and dragged. XCUITest gives the app's window at 0,0 while
 * iPadOS 26.5 showed it at 202,175: a corner taken from that frame was a point of the page, where holding
 * and dragging a link made a second window of it (24 Dec 2026, "Presenze"). A drag that
 * changes how many windows the browser has fails here, loudly: it met the page, not the corner.
 * The keyboard covers the corner of a window that reaches the screen's foot (26.5, the PIN dialog open as
 * the windows were switched on, 26 Dec 2026: the grabber listed, not displayed): `uncover` then puts it
 * away, as a person does, and says whether it was up, and the corner is looked for once more.
 * Gives the window it left.
 */
export async function resizeWindow(ui: Native, dx: number, dy: number, screen: Size, uncover?: () => Promise<boolean>): Promise<Rect> {
	await ui.native();
	await turnTo(ui, 'com.apple.springboard');
	try {
		const before = await windowCards(ui);
		let grabbers = await displayed(ui, GRABBER);
		if (!grabbers.length && uncover) {
			await turnTo(ui, 'auto');
			const keys = await uncover();
			console.log(`The window's corner is not shown: ${keys ? 'the keyboard was up and is put away' : 'no keyboard is up'}; looked for once more`);
			await ui.native();
			await turnTo(ui, 'com.apple.springboard');
			grabbers = await displayed(ui, GRABBER);
		}
		if (!grabbers.length) throw new DeviceFault("The browser's window shows no corner to resize it by");
		if (grabbers.length > 1 || before.length > 1) console.log(`The browser has ${before.length} windows and ${grabbers.length} corners: the first is resized`);
		const r = onScreen(await rectOf(ui, grabbers[0]!), screen);
		const from = { x: r.x + r.width / 2, y: r.y + r.height / 2 };
		await hold(ui, from, { x: from.x + dx, y: from.y + dy }, 0.6);
		await delay(1200);
		const after = await windowCards(ui);
		if (after.length !== before.length)
			throw new DeviceFault(`Resizing the window changed the browser's windows from ${before.length} to ${after.length}: the drag met the page, not the window's corner`);
		return onScreen(await rectOf(ui, after[0]!), screen);
	} finally {
		await turnTo(ui, 'auto');
	}
}

/** Whether SpringBoard draws the corner windows are resized by (iPadOS 26 and later): apps are in windows now. */
export async function windowCorner(ui: Native): Promise<boolean> {
	await ui.native();
	await turnTo(ui, 'com.apple.springboard');
	try {
		return (await displayed(ui, GRABBER)).length > 0;
	} finally {
		await turnTo(ui, 'auto');
	}
}

/** The browser's window on the screen (iPadOS 26 and later), where XCUITest's own frame has it at 0,0. */
export async function windowCard(ui: Native, screen: Size): Promise<Rect> {
	await ui.native();
	await turnTo(ui, 'com.apple.springboard');
	try {
		const [card] = await windowCards(ui);
		if (!card) throw new DeviceFault('SpringBoard lists no window of the browser');
		return onScreen(await rectOf(ui, card), screen);
	} finally {
		await turnTo(ui, 'auto');
	}
}

/** Safari's button for its sidebar, and the one that only an open sidebar has beside it. */
const SIDEBAR_BUTTON = 'type == "XCUIElementTypeButton" AND name == "SidebarButton"';
const SIDEBAR_OPEN = 'type == "XCUIElementTypeButton" AND name == "NewTabGroupButton"';

/**
 * Shuts Safari's sidebar by its own button, as a person does. In a window too narrow to draw the one it
 * holds open (`closeSide` in windows.ts) the button opens it over the page first: shut from there, it is
 * shut for wide windows too (iPadOS 26.0, rented Mac, 27 Dec 2026).
 */
export async function shutSidebar(ui: Native) {
	if (!(await displayed(ui, SIDEBAR_OPEN)).length) {
		await press(ui, SIDEBAR_BUTTON, "Safari's sidebar button");
		await appear(ui, SIDEBAR_OPEN, "Safari's sidebar did not open for its button", 5000);
	}
	await press(ui, SIDEBAR_BUTTON, "The open sidebar's button");
	await untilSeen(async () => !(await displayed(ui, SIDEBAR_OPEN)).length || undefined, { limit: 5000, every: 250, late: () => new DeviceFault("Safari's sidebar did not shut for its button") });
}

/** Drags the browser's window by the strip above its bar, clear of the buttons in it, and gives where it is. */
export async function moveWindow(ui: Native, dx: number, dy: number, screen: Size): Promise<Rect> {
	const r = await windowCard(ui, screen);
	await turnTo(ui, 'com.apple.springboard');
	try {
		const from = { x: r.x + r.width / 2, y: r.y + 4 };
		await hold(ui, from, { x: from.x + dx, y: from.y + dy }, 0.6);
		await delay(1200);
	} finally {
		await turnTo(ui, 'auto');
	}
	return windowCard(ui, screen);
}

/** The browser's windows as SpringBoard lists them, one card each (iPadOS 26 and later). */
export async function windowCards(ui: Native): Promise<string[]> {
	return find(ui, '-ios predicate string', `name BEGINSWITH ${quote(`card:${ui.bundle}:`)}`);
}

/** An iPad's share sheet: a popover, and the region beside it that closes it. */
const SHARE_SHEET = 'type == "XCUIElementTypePopover" OR name == "PopoverDismissRegion"';

/**
 * Adds the page to the Home Screen as a web app (Share, Add to Home Screen, a name, Add), and opens it
 * from its icon, found by that name.
 */
export async function addToHomeScreen(ui: Native, name: string) {
	const share = labelled(['Share']);
	if (!(await displayed(ui, share)).length) await press(ui, labelled(['More', 'Page Menu', 'Tab Options', 'Show Menu']), "Safari's menu with Share");
	await press(ui, share, "Safari's Share button");
	const item = `label == "Add to Home Screen"`;
	// iPadOS 26 folds the list away behind "View More" (rented Mac, iPad on 26.5, 26 Dec 2026).
	const more = `label == "View More"`;
	// The sheet slides in too: looked for before anything is swiped, or the swipe meets the page and closes it.
	// Neither shows where the entry is further down an open list: that is swiped to, below.
	const entries = () =>
		appear(ui, `${item} OR ${more}`, 'The share sheet shows neither', 5000).then(
			() => true,
			(error: unknown) => {
				if (!(error instanceof DeviceFault)) throw error;
				return false;
			}
		);
	// The press opened nothing in 8 to 12 s on an iPad and an iPhone with iOS 26.0, and ten swipes then moved the page
	// (CI run 53017330283). Told by the button itself: no finger reaches it under a sheet. Pressed once more, and said.
	const free = async () => {
		const [button] = await displayed(ui, share);
		return button !== undefined && !(await displayed(ui, SHARE_SHEET)).length && String(await ui.browser.getElementAttribute(button, 'hittable')) === 'true';
	};
	if (!(await entries()) && (await free())) {
		console.log("Safari's Share button opened no share sheet: pressed once more");
		await press(ui, share, "Safari's Share button");
		await entries();
	}
	if (!(await displayed(ui, item)).length && (await displayed(ui, more)).length) await press(ui, more, '"View More" in the share sheet');
	// On an iPad the sheet hangs from its button at the window's side: a swipe in the screen's middle closed it.
	const [sheet] = await displayed(ui, `type == "XCUIElementTypePopover"`);
	const box = sheet ? await rectOf(ui, sheet) : undefined;
	// iPadOS 26.0 may show the sheet in its short form, two rows of buttons with a "More" at the end of each: with
	// neither entry in it, ten swipes closed it (CI runs 53017330283 and 53129632384). The one of the actions opens the
	// list; it is known by its name, as the apps' has another, and not by its place: the system gives what is in the
	// sheet from the sheet's own corner there, x 274 in a sheet that begins at 786 (CI run 53173426485).
	if (box && !(await displayed(ui, item)).length) {
		const [actions] = await displayed(ui, 'name == "actionGroupCell" AND label == "More"');
		if (actions) {
			const r = await rectOf(ui, actions).catch(gone);
			await ui.browser.elementClick(actions);
			// Given from the screen, the button begins inside the sheet: the press was then at its place already.
			const at = r && r.x < box.x ? { x: Math.round(box.x + r.x + r.width / 2), y: Math.round(box.y + r.y + r.height / 2) } : undefined;
			const inSheet = at && at.x < box.x + box.width && at.y < box.y + box.height;
			if (!(await entries()) && inSheet && (await displayed(ui, 'name == "actionGroupCell" AND label == "More"')).length) {
				console.log('The press on "More" in the share sheet opened nothing: touched where the sheet shows it');
				await ui.browser.execute('mobile: tap', at);
				await entries();
			}
		}
	}
	await scrollTo(ui, item, 'Add to Home Screen', box ? box.x + box.width / 2 : undefined);
	// The form slides in: under load its field came after the first look (rented Mac, iOS 26.5, 25 Dec 2026), and
	// 12 to 20 s after the press on a busy one (iOS 27.0, CI run 52878852159). Safari's own address is a field too.
	const field = await appear(ui, 'type == "XCUIElementTypeTextField" AND name != "TabBarItemTitle"', 'Add to Home Screen shows no name field', 60_000);
	await ui.browser.elementClear(field);
	await ui.browser.elementSendKeys(field, name);
	if ((await ui.browser.getElementAttribute(field, 'value')) !== name) throw new DeviceFault(`The web app's name would not be ${name}`);
	await press(ui, labelled(['Add']), 'The Add button');
	await ui.browser.execute('mobile: pressButton', { name: 'home' });
	await delay(1500);
	const icon = `type == "XCUIElementTypeIcon" AND label == ${quote(name)}`;
	const { width, height } = await ui.window();
	await turnTo(ui, 'com.apple.springboard');
	try {
		// New icons go to the last page of the Home Screen.
		for (let page = 0; page < 6 && !(await displayed(ui, icon)).length; page++) {
			await flick(ui, { x: width * 0.85, y: height / 2 }, { x: width * 0.15, y: height / 2 }, 250);
			await delay(800);
		}
		await press(ui, icon, `The ${name} icon on the Home Screen`);
	} finally {
		await turnTo(ui, 'auto');
	}
}

/** iOS's own prompt to open another app with an address ("Open in “Firefox”?"), shown by SpringBoard. */
const OPEN_IN = 'type == "XCUIElementTypeAlert" AND (label BEGINSWITH[c] "Open in" OR label CONTAINS[c] "Firefox")';
/** Firefox's address field (AddressToolbar.address in Firefox 162 for iOS, CI run 52053778451). */
const FIREFOX_ADDRESS = 'type == "XCUIElementTypeTextField" AND (name == "AddressToolbar.address" OR placeholderValue == "Search or enter address")';

/**
 * Asks Firefox once more for the page at `url`, the way the screen allows (firefoxOpen.ts): iOS's prompt to
 * open Firefox accepted as a person would, where one stands; else the address typed into Firefox's own bar.
 * Returns which way.
 */
export async function firefoxAskAgain(ui: Native, url: string): Promise<string> {
	const accepted = await acceptOpenIn(ui);
	if (accepted) return accepted;
	const field = await appear(ui, FIREFOX_ADDRESS, "Firefox shows no address field to type the page's address into");
	await ui.browser.elementClick(field);
	await delay(500);
	await ui.browser.elementClear(field).catch(() => {});
	await ui.browser.elementSendKeys(field, `${url}\n`);
	return "the address typed into Firefox's address bar";
}

/** What iOS's prompt to open Firefox says, where one stands; nothing is pressed. */
export async function openInShown(ui: Native): Promise<string | undefined> {
	await ui.native();
	await turnTo(ui, 'com.apple.springboard');
	try {
		const [prompt] = await displayed(ui, OPEN_IN);
		return prompt ? await labelOf(ui, prompt).catch(() => 'a prompt') : undefined;
	} finally {
		await turnTo(ui, 'auto');
	}
}

/** Accepts iOS's prompt to open Firefox as a person would, where one stands; says which, else nothing. */
export async function acceptOpenIn(ui: Native): Promise<string | undefined> {
	await ui.native();
	await turnTo(ui, 'com.apple.springboard');
	try {
		const [prompt] = await displayed(ui, OPEN_IN);
		const [open] = prompt ? await displayed(ui, labelled(['Open', 'Apri'])) : [];
		if (!prompt || !open) return undefined;
		const said = await labelOf(ui, prompt).catch(() => 'a prompt');
		await ui.browser.elementClick(open);
		await delay(1000);
		return `iOS's prompt "${said}", accepted`;
	} finally {
		await turnTo(ui, 'auto');
	}
}
