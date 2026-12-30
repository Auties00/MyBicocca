// The system's and the browsers' own windows over the page, found by their accessibility labels, and
// which errors mean the browser died. Popups are prevented while provisioning (simulator defaults,
// PerSitePreferences.db, simctl privacy, Firefox's own settings); these are the fallback, which names
// what it answered so that a prevention that stopped working is seen. iOS 15 and 16 wordings are kept
// beside the newer ones.
import { driverGone } from '../driverErrors.ts';

/** One popup: how it is recognised, and the buttons that decline it, in order of preference. */
export interface Popup {
	name: string;
	/** An NSPredicate over the popup's own element (alert, sheet or its title). */
	find: string;
	decline: string[];
	/** Only when the keyboard is down: over the keys it is one more suggestion and covers nothing. */
	keyboardDown?: boolean;
	/** Its declining button may stand below the end of its sheet, and is then scrolled into sight. */
	below?: boolean;
}

/** An NSPredicate string literal. */
export const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
/** Both apostrophes: WebKit's strings use the typographic one. */
const DONT_ALLOW = ['Don\u2019t Allow', "Don't Allow"];

export const POPUPS: Popup[] = [
	{
		name: 'Refusing the camera',
		// iOS 15: "“127.0.0.1” Would Like to Access the Camera"; later WebKit: "Allow “…” to use your camera?".
		find: 'type == "XCUIElementTypeAlert" AND (label CONTAINS[c] "Access the Camera" OR label CONTAINS[c] "use your camera")',
		decline: [...DONT_ALLOW, 'Cancel']
	},
	{
		name: 'Refusing the location',
		find: 'type == "XCUIElementTypeAlert" AND (label CONTAINS[c] "Use Your Current Location" OR label CONTAINS[c] "use your current location")',
		decline: [...DONT_ALLOW, 'Cancel']
	},
	{
		name: 'Declining to save the password',
		// Safari from iOS 17 "Save Password?"; iOS 18.6 "Do you want to save your password for 127.0.0.1?"
		// (CI run 51320866412: unanswered, it covered every later scenario); before, "Would you like to
		// save this password to use with apps and websites?"; Firefox for iOS "Save password?" and "Save
		// username?" (Strings.swift).
		find: 'label ==[c] "Save Password?" OR label ==[c] "Save username?" OR label BEGINSWITH[c] "Would you like to save this password" OR label BEGINSWITH[c] "Do you want to save your password"',
		decline: ['Never for This Website', 'Not Now']
	},
	{
		name: "Declining Safari's translation",
		// Safari 15 asks once, when its translation is first used: "Enable Translation?". The page
		// menu's button translates while the address field says "Translation Available" (ui.ts).
		find: 'type == "XCUIElementTypeAlert" AND label CONTAINS[c] "Enable Translation"',
		decline: ['Not Now']
	},
	{
		// iOS 26.5 can show it in the keyboard's place when a password field is pressed (rented Mac,
		// 25 Dec 2026): no keys until it is declined. "Use Passwords" would open the Passwords app.
		name: 'Declining the Passwords app',
		find: 'label ==[c] "Never Forget a Password Again"',
		decline: ['Not Now'],
		below: true
	},
	{
		name: 'Dismissing the strong password suggestion',
		find: 'label CONTAINS[c] "strong password"',
		decline: ['Not Now', 'Close', 'Dismiss'],
		keyboardDown: true
	}
];

/** The predicate for a popup's declining buttons. */
export function buttons(popup: Popup) {
	return `type == "XCUIElementTypeButton" AND label IN {${popup.decline.map(quote).join(', ')}}`;
}

/**
 * The declining button of the camera question, in the question itself (a class chain): not the "Cancel" of
 * another window, and nothing at all while another question stands there.
 */
export const CAMERA_REFUSED =
	'**/XCUIElementTypeAlert[`label CONTAINS[c] "Access the Camera" OR label CONTAINS[c] "use your camera"`]' +
	`/**/XCUIElementTypeButton[\`label IN {${[...DONT_ALLOW, 'Cancel'].map(quote).join(', ')}}\`]`;

/** Every window over the page: alerts and sheets, the page's own `alert()` included. */
export const WINDOWS = 'type IN {"XCUIElementTypeAlert", "XCUIElementTypeSheet"}';

/** Alerts, sheets, and the region outside a popover or menu that closes it when touched. */
export const COVERS = 'type IN {"XCUIElementTypeAlert", "XCUIElementTypeSheet"} OR name == "PopoverDismissRegion"';

/** What closes what covers the page, as a person would close it. */
export const CLOSERS = ['Done', 'Cancel', 'Close', 'Not Now', 'OK', 'Don’t Allow', "Don't Allow"];

/** Buttons inside the page, which are the app's and never the browser's to press. */
export const PAGE_BUTTONS = '**/XCUIElementTypeWebView/**/XCUIElementTypeButton';

/** What the page's own code threw: a product failure, never the browser's death, whatever it says. */
export class PageError extends Error {
	override name = 'PageError';
}

/** XCUITest's words for the browser under test having ended. */
const APP_GONE = [/The application under test with bundle id .* is not running/i];

/**
 * Appium's words, after half a minute of waiting, for a page the web inspector has no target of any more: its
 * process ended, or Appium mixed it up with another page (device.ts `keepPage`). Every later question ends the
 * same way (nine minutes of them, eleven flows, CI run 52694629231): the scenario fails and the browser starts
 * again, its crash reports kept, as after any death.
 */
const TARGET_GONE = [/No targets could be matched for the app/i];

/**
 * Whether an error says the browser or its driver stopped answering, rather than that one command
 * failed: the session or the Appium server is gone, or the app under test is not running. Only
 * driver and transport errors count: what the page threw (PageError, WebDriver's "javascript error")
 * never does, whatever its text. A web inspector that lost the page is handled where it is waited
 * for (device.ts), which says DeviceDied itself when the page does not come back.
 */
export function died(error: unknown): boolean {
	if (!(error instanceof Error) || error instanceof PageError) return false;
	if (/javascript ?error/i.test(error.name) || /^javascript error/i.test(error.message)) return false;
	return driverGone(error, [...APP_GONE, ...TARGET_GONE]);
}

/** Whether a web-context command failed because its page went away (a new web process, a closed tab). */
export function lostContext(error: unknown): boolean {
	if (!(error instanceof Error) || error instanceof PageError || died(error)) return false;
	return /no such (context|window)|NoSuchContext|not connected|disconnected|could not find (a|the) (page|web ?view|context)|page.*(closed|not found)|context .* does not exist/i.test(
		`${error.name} ${error.message}`
	);
}

/** A web view as Appium lists it with `fullContextList`. */
export interface WebContext {
	id: string;
	url?: string;
	title?: string;
	bundleId?: string;
}

const withoutHash = (url: string) => url.split('#')[0];
/** A page's origin and path, without its query and fragment. */
const pathOf = (url: string) => url.split(/[?#]/)[0];

/** How long a tab may be missing from the web inspector's list, which has its opener's page, before it is closed. */
export const TAB_GONE_MS = 900;

/**
 * Since when the web inspector has listed other web views but not the tab a page opened, or undefined
 * while it lists the tab, or nothing at all (Safari or the inspector starting again).
 */
export const tabMissing = (listed: WebContext[], tab: string | undefined, since: number | undefined, now: number) =>
	!tab || !listed.length || listed.some((c) => c.id === tab) ? undefined : (since ?? now);

/**
 * Whether Safari is only starting: the web inspector lists several pages, and none says its address yet.
 * iOS 15.5 did so for less than a second after the suite opened Safari anew, then listed the one page
 * there was, at the address it was opened with (rented Mac, 25 Dec 2026).
 */
export const starting = (candidates: WebContext[]) =>
	candidates.length > 1 && candidates.every((c) => !c.url || c.url === 'about:blank');

/**
 * The page to drive among the web views a device may drive: the only one; else the one at the address
 * last opened; else none, naming them (the device never guesses between two tabs). Pages the site
 * serves are preferred over a browser's own (Firefox's home).
 */
export function pickContext(candidates: WebContext[], expected?: string): WebContext | undefined {
	const pages = candidates.filter((c) => c.url && /^https?:/.test(c.url));
	const pool = pages.length ? pages : candidates;
	if (pool.length <= 1) return pool[0];
	const matching = expected ? pool.filter((c) => c.url && withoutHash(c.url) === withoutHash(expected)) : [];
	if (matching.length === 1) return matching[0];
	// The page may have changed its own query since it was opened (the app's `/login` became
	// `/login?step=welcome` while a sign-in window opened beside it: CI run 51261790314): the one page
	// still at the same path is it.
	const samePath = expected && !matching.length ? pool.filter((c) => c.url && pathOf(c.url) === pathOf(expected)) : [];
	if (samePath.length === 1) return samePath[0];
	throw Error(`${pool.length} pages could be the browser's (${pool.map((c) => c.url ?? c.id).join(', ')})${expected ? `, ${matching.length} of them at ${expected}` : ''}`);
}
