// Reading the screen's native side: the accessibility tree UiAutomator2 dumps, the windows it lists,
// and the tasks `dumpsys activity` shows. Pure functions, so they are tested without an emulator.

export interface Bounds {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

export interface UiNode {
	cls: string;
	text: string;
	desc: string;
	id: string;
	pkg: string;
	bounds: Bounds;
	clickable: boolean;
	checkable: boolean;
	checked: boolean;
	/** A list or sheet that scrolls (UiAutomator's `scrollable`). */
	scrollable: boolean;
	/** Inside the page's own view: the app's controls, never the browser's to answer. */
	inPage: boolean;
	/** The index, in the same dump, of the nearest enclosing node with bounds; -1 at the top. */
	parent?: number;
	/**
	 * The window it is in, by its place among the dump's top elements: a dump of all windows lists the
	 * topmost first (the navigation bar, a popup menu, then the browser's own window under it).
	 */
	window?: number;
	/** Its drawing order among its siblings, where the dump gives it: the higher is drawn later, over the lower. */
	order?: number;
}

/** An attribute, in either of XML's quotes: a writer may take single ones for a text with a `"` in it. */
const ATTRIBUTE = /([\w-]+)=(?:"([^"]*)"|'([^']*)')/g;
const ENTITIES: Readonly<Record<string, string>> = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
/** An attribute's text: XML's five names, and characters by number (a line break in a label is written `&#10;`). */
const unescape = (s: string) =>
	s.replace(/&(?:#x([\da-f]+)|#(\d+)|(quot|apos|lt|gt|amp));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
		if (name) return ENTITIES[name] ?? whole;
		const code = hex ? Number.parseInt(hex, 16) : Number(decimal);
		return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
	});

/** Whether a node is the view the page draws in: a WebView, or GeckoView's engine view. */
function isPageView(cls: string, id: string): boolean {
	return /WebView$/.test(cls) || /GeckoView/.test(cls) || /:id\/engineView$/.test(id);
}

/**
 * Every node of a UiAutomator dump: `adb uiautomator dump` writes `<node>` elements, Appium's page
 * source names each element after its class. Both carry `bounds="[l,t][r,b]"`.
 */
export function parseHierarchy(xml: string): UiNode[] {
	const nodes: UiNode[] = [];
	// Open elements, each marked with whether it is (or is inside) the page's view, and the index of
	// the nearest node with bounds it is or is inside (-1 for none).
	const stack: { page: boolean; node: number }[] = [];
	let window = -1;
	// An attribute's text may hold `>` as it is (only `<` and `&` must be escaped there): a tag ends past its quotes.
	for (const tag of xml.matchAll(/<(\/?)([A-Za-z_][\w.$-]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g)) {
		const [, closing, name, rest, selfClosing] = tag;
		if (name === 'hierarchy' || name === '?xml') continue;
		if (closing) {
			stack.pop();
			continue;
		}
		const attrs: Record<string, string> = {};
		for (const [, key, double, single] of rest.matchAll(ATTRIBUTE)) attrs[key] = unescape(double ?? single);
		if (stack.length === 0) window++;
		const enclosing = stack.length > 0 ? stack[stack.length - 1] : { page: false, node: -1 };
		const parentInPage = enclosing.page;
		const cls = attrs.class ?? name;
		const id = attrs['resource-id'] ?? '';
		const page = isPageView(cls, id);
		const b = attrs.bounds?.match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
		if (b)
			nodes.push({
				cls,
				text: attrs.text ?? '',
				desc: attrs['content-desc'] ?? '',
				id,
				pkg: attrs.package ?? '',
				bounds: { left: +b[1], top: +b[2], right: +b[3], bottom: +b[4] },
				clickable: attrs.clickable === 'true',
				checkable: attrs.checkable === 'true' || /CheckBox|Switch|RadioButton/.test(cls),
				checked: attrs.checked === 'true',
				scrollable: attrs.scrollable === 'true',
				inPage: parentInPage,
				parent: enclosing.node,
				window,
				order: attrs['drawing-order'] === undefined ? undefined : Number(attrs['drawing-order'])
			});
		if (!selfClosing) stack.push({ page: parentInPage || page, node: b ? nodes.length - 1 : enclosing.node });
	}
	return nodes;
}

export const area = (b: Bounds) => Math.max(0, b.right - b.left) * Math.max(0, b.bottom - b.top);
export const middle = (b: Bounds) => ({ x: Math.round((b.left + b.right) / 2), y: Math.round((b.top + b.bottom) / 2) });

/**
 * The page's view on screen: the largest page-view node; else a Chromium browser's content view, less
 * the browser's controls over it (Opera's, less the system's bars too: `operaView`); or null when none
 * is shown.
 */
export function pageView(nodes: UiNode[], pkg?: string): Bounds | null {
	const ours = (n: UiNode) => !pkg || !n.pkg || n.pkg === pkg;
	const views = nodes.filter((n) => isPageView(n.cls, n.id) && !n.inPage && ours(n));
	views.sort((a, b) => area(b.bounds) - area(a.bounds));
	if (views.length && area(views[0].bounds) > 0) return views[0].bounds;
	// The described content view first: the compositor's own child may hold a surface too.
	const contents = nodes.filter((n) => ours(n) && isContentView(nodes, n));
	const content = contents.find((n) => n.desc !== '') ?? contents[0];
	if (content) return belowControls(content.bounds, nodes.filter(ours));
	return operaView(nodes, ours);
}

/**
 * Opera's page view: its `chromium_container_view`, which Opera 105 lists with no WebView and no
 * description, its page's own tree never in the dump. It spans the whole screen, the page drawn
 * between Opera's own bars and the system's: the status bar above; Opera's address bar
 * (`appbar_root`; its `appbar_container` reaches 32 px further, over the page's drawn top) at the top
 * or in Opera's `bottom_bar` with the tabs' buttons; the navigation bar below. Every Opera scenario
 * that swiped or measured the bars failed on "No page view on screen" (CI run 51822773776, 208 of the
 * 241 failures of android-30-phone-opera-1; fixtures/opera-105-page-bar-*.xml, the page there seen
 * from 257 to 1070 and from 145 to 966). Null without one.
 */
function operaView(nodes: UiNode[], ours: (n: UiNode) => boolean): Bounds | null {
	const view = nodes.find((n) => ours(n) && /:id\/chromium_container_view$/.test(n.id) && area(n.bounds) > 0);
	if (!view) return null;
	// Bars across the screen only: a navigation bar at the side (a turned phone) takes no height.
	const across = (n: UiNode) => n.bounds.right - n.bounds.left > n.bounds.bottom - n.bounds.top;
	const bars = nodes.filter(
		(n) =>
			across(n) &&
			((ours(n) && /:id\/(appbar_root|bottom_bar)$/.test(n.id)) ||
				(n.pkg === 'com.android.systemui' && /:id\/(status_bar_container|navigation_bar_frame)$/.test(n.id)))
	);
	return belowControls(view.bounds, bars, /:id\/(appbar_root|bottom_bar|status_bar_container|navigation_bar_frame)$/);
}

/**
 * Chromium's content view (Chrome's): the described child of `compositor_view_holder` (or the one holding
 * the page's SurfaceView, where its description is missing), which
 * the browser lists without the page's own tree when its renderer keeps no accessibility tree. Chrome
 * 159 on API 29 to 32 showed only this, `content-desc="Web View"` and no `android.webkit.WebView`
 * (CI run 50965071702: "No page view on screen to swipe" in every scenario that looked for one).
 */
function isContentView(nodes: UiNode[], n: UiNode): boolean {
	const parent = n.parent !== undefined && n.parent >= 0 ? nodes[n.parent] : undefined;
	if (!parent || !/:id\/compositor_view_holder$/.test(parent.id) || !/FrameLayout$/.test(n.cls) || area(n.bounds) === 0) return false;
	// Custom Tabs once listed it without its description, holding only the page's drawing surface, while a
	// layer of the page's was open (37.0-phone-customtabs-1, CI run 51842647471: "No page view on screen").
	// Chrome 159 lists that surface as a plain View, as large as the content view (Android 10, CI run 52878852159).
	const at = nodes.indexOf(n);
	const surface = (m: UiNode) => /\.SurfaceView$/.test(m.cls) || (m.cls === 'android.view.View' && area(m.bounds) === area(n.bounds));
	return n.desc !== '' || nodes.some((m) => m.parent === at && surface(m) && area(m.bounds) > 0);
}

/**
 * A content view's part the page shows in: the content view spans the browser's controls, which are
 * drawn over it (`control_container`, at the top or, the address bar moved, the bottom;
 * `bottom_controls`, a bottom toolbar). Controls scrolled away are not listed, and take nothing.
 */
function belowControls(view: Bounds, nodes: UiNode[], ids = /:id\/(control_container|bottom_controls)$/): Bounds {
	const shown = { ...view };
	const half = (view.top + view.bottom) / 2;
	for (const c of nodes) {
		if (!ids.test(c.id) || area(c.bounds) === 0) continue;
		const b = c.bounds;
		if (b.right <= view.left || b.left >= view.right || b.bottom <= view.top || b.top >= view.bottom) continue;
		if ((b.top + b.bottom) / 2 < half) shown.top = Math.max(shown.top, b.bottom);
		else shown.bottom = Math.min(shown.bottom, b.top);
	}
	return shown;
}

/**
 * What a control may be named by: its text, its description, and the first part of a text Compose
 * merged from a row's title and summary ("Settings, …" or a title over a second line).
 */
function names(n: UiNode): string[] {
	const text = n.text.trim();
	const first = text.split(/\n|, /)[0].trim();
	return [text, n.desc.trim(), ...(first !== text ? [first] : [])];
}

/** The browser's controls (outside the page) whose text or description matches. */
export function controls(nodes: UiNode[], label: RegExp): UiNode[] {
	return nodes.filter((n) => !n.inPage && area(n.bounds) > 0 && (label.test(n.text.trim()) || label.test(n.desc.trim())));
}

/**
 * The browser's menu items and settings (outside the page) named so, a merged Compose row's title
 * included; the ones that take taps first.
 */
export function named(nodes: UiNode[], label: RegExp): UiNode[] {
	return nodes
		.filter((n) => !n.inPage && area(n.bounds) > 0 && names(n).some((name) => label.test(name)))
		.sort((a, b) => Number(b.clickable) - Number(a.clickable));
}

const holds = (outer: Bounds, inner: Bounds) =>
	outer.left <= inner.left && outer.top <= inner.top && outer.right >= inner.right && outer.bottom >= inner.bottom;

/**
 * Another of the browser's controls (of `pkg`) over the middle of `item`, where a tap meant for the
 * item lands instead: a control there that neither holds the item (its row, its list) nor is held by
 * it (its switch). Where the dump says which of two overlapping views is drawn later (their branches'
 * drawing order under the node that holds both), that one covers the other; where it does not, either
 * is taken as covering the other. Firefox 136's menu keeps its Back | Forward | Share | Refresh row over
 * the bottom of its list while the list scrolls under it, and reports the item there at its place
 * under the row (fixtures/firefox-136-menu-under-row.xml): a tap on Settings there opened the share
 * sheet (CI run 51154186076, android-34-phone-firefox-2, and locally). Such an item is scrolled
 * further, as a person does, never tapped.
 */
export function coveredBy(nodes: UiNode[], item: Bounds, pkg: string): UiNode | undefined {
	const at = middle(item);
	// Only from its own window or one above it: Firefox's toolbar under its menu popup covers none of the
	// menu's items, though their middles lie in its box (Forward and Refresh, android-33-phone-firefox-3,
	// CI run 51976516744). An item the dump does not list is judged against every window, as before.
	const own = nodes.filter((n) => sameBounds(n.bounds, item));
	const window = own.length ? Math.min(...own.map((n) => n.window ?? 0)) : Infinity;
	const self = own.find((n) => (n.window ?? 0) === window);
	return nodes.find(
		(n) =>
			n.pkg === pkg &&
			(n.window ?? 0) <= window &&
			n.clickable &&
			!n.inPage &&
			area(n.bounds) > 0 &&
			n.bounds.left <= at.x &&
			at.x < n.bounds.right &&
			n.bounds.top <= at.y &&
			at.y < n.bounds.bottom &&
			!holds(n.bounds, item) &&
			!holds(item, n.bounds) &&
			// Drawn under it, by the dump's drawing order: Firefox's menu lists the row it pins at its top over the
			// list's first rows, and draws the row over them (android-33-phone-firefox-3, as above).
			!(self && drawnUnder(nodes, n, self))
	);
}

/**
 * Whether `a` is drawn under `b` by the dump's drawing order: the branches of the two under the nearest
 * node holding both, the one with the lower order first. False where the dump does not say (no order, or
 * no node holding both).
 */
function drawnUnder(nodes: UiNode[], a: UiNode, b: UiNode): boolean {
	const chain = (n: UiNode) => {
		const up: UiNode[] = [n];
		for (let at = n.parent ?? -1, hops = 0; at >= 0 && hops < nodes.length; at = nodes[at].parent ?? -1, hops++) up.push(nodes[at]);
		return up.reverse();
	};
	const [x, y] = [chain(a), chain(b)];
	let i = 0;
	while (i < x.length && i < y.length && x[i] === y[i]) i++;
	if (i === 0 || i >= x.length || i >= y.length) return false;
	const [p, q] = [x[i].order, y[i].order];
	return p !== undefined && q !== undefined && p < q;
}

const sameBounds = (a: Bounds, b: Bounds) => a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom;

/**
 * The notification of Android's over the middle of `item`, dropped down over the browser for some seconds
 * or in the open shade: a tap meant for the item lands on it, and opens it (fixtures/android-28-notice-over-toolbar.xml).
 */
export function noticeOver(nodes: UiNode[], item: Bounds): UiNode | undefined {
	const at = middle(item);
	const stacks = nodes.flatMap((n, i) => (n.pkg === 'com.android.systemui' && /:id\/notification_stack_scroller$/.test(n.id) ? [i] : []));
	return nodes.find(
		(n) =>
			n.clickable &&
			n.bounds.left <= at.x &&
			at.x < n.bounds.right &&
			n.bounds.top <= at.y &&
			at.y < n.bounds.bottom &&
			stacks.some((stack) => inside(nodes, n, stack))
	);
}

/** The browser's items named so (`named`) that a tap on their middle reaches: none covered (`coveredBy`, `noticeOver`). */
export function reachable(nodes: UiNode[], label: RegExp, pkg: string): UiNode[] {
	return named(nodes, label).filter((n) => ownedBy(n, pkg) && !coveredBy(nodes, n.bounds, pkg) && !noticeOver(nodes, n.bounds));
}

/**
 * Whether a node is of the package `pkg`: the browser's own, or the system window a step means (Android's
 * settings, a permission dialog), as its caller names it. Never another app's that shows the same name:
 * the launcher's taskbar stays on an unfolded foldable's screen, and its "Impostazioni" icon was tapped
 * for Firefox's menu item, opening Android's settings (android-34-foldable-firefox-2, CI run 51976516744).
 */
export const ownedBy = (n: UiNode, pkg: string) => !n.pkg || n.pkg === pkg;

/**
 * A Java regular expression as UiAutomator takes it (`(?i)^(settings|impostazioni)$`), for JavaScript:
 * the leading `(?i)` becomes the `i` flag.
 */
export function javaPattern(pattern: string): RegExp {
	const insensitive = pattern.startsWith('(?i)');
	return new RegExp(insensitive ? pattern.slice(4) : pattern, insensitive ? 'i' : '');
}

/** Whether `node` is inside the node at index `ancestor` of the same dump. */
function inside(nodes: UiNode[], node: UiNode, ancestor: number): boolean {
	for (let at = node.parent ?? -1, hops = 0; at >= 0 && hops < nodes.length; at = nodes[at].parent ?? -1, hops++) if (at === ancestor) return true;
	return false;
}

/**
 * The lists and sheets of the browser's own UI that scroll, where an item further down is (a menu, a
 * settings screen): those of the browser's package (`pkg`) that hold named controls, the ones holding
 * the most first, then the largest. Never the page's view, nor anything inside it; never another app's
 * list (the dump holds every window: the status bar's, the launcher's), nor one holding nothing
 * named, such as the layout the page's view sits in: a swipe on those lands outside the menu, which
 * a popup menu takes as a tap outside it and closes.
 */
export function scrollables(nodes: UiNode[], pkg?: string): UiNode[] {
	const named = nodes.filter((n) => !n.inPage && area(n.bounds) > 0 && (n.text.trim() || n.desc.trim()));
	return nodes
		.map((n, index) => ({ n, index }))
		.filter(({ n }) => n.scrollable && !n.inPage && !isPageView(n.cls, n.id) && area(n.bounds) > 0 && (!pkg || !n.pkg || n.pkg === pkg))
		.map(({ n, index }) => ({ n, holds: named.filter((c) => inside(nodes, c, index)).length }))
		.filter(({ holds }) => holds > 0)
		.sort((a, b) => b.holds - a.holds || area(b.n.bounds) - area(a.n.bounds))
		.map(({ n }) => n);
}

/** A list by its kind: a RecyclerView, ListView or ScrollView class, or a view id naming a list. */
const LIST = { cls: /(RecyclerView|ListView|ScrollView)$/, id: /:id\/\w*(recycler_?view|list)\w*$/i };

/**
 * The browser's lists where an item further down is: those that say they scroll (`scrollables`),
 * then those of the browser's package that only look like lists (LIST: by class or id) and hold
 * named controls. Firefox 115 to 144's menu (android-components' BrowserMenu) never says its list
 * scrolls (CI run 50856409011: "lists to scroll: none" under its first rows, Settings further down).
 * Why is assumed, not seen: an accessibility delegate of BrowserMenu's own on its RecyclerView would
 * replace RecyclerView's, which is what marks it scrollable.
 */
export function lists(nodes: UiNode[], pkg?: string): UiNode[] {
	const flagged = scrollables(nodes, pkg);
	const named = nodes.filter((n) => !n.inPage && area(n.bounds) > 0 && (n.text.trim() || n.desc.trim()));
	const looking = nodes
		.map((n, index) => ({ n, index }))
		.filter(({ n }) => !flagged.includes(n) && !n.inPage && !isPageView(n.cls, n.id) && area(n.bounds) > 0 && (!pkg || !n.pkg || n.pkg === pkg))
		.filter(({ n }) => LIST.cls.test(n.cls) || LIST.id.test(n.id))
		.map(({ n, index }) => ({ n, holds: named.filter((c) => inside(nodes, c, index)).length }))
		.filter(({ holds }) => holds > 0)
		.sort((a, b) => b.holds - a.holds || area(b.n.bounds) - area(a.n.bounds))
		.map(({ n }) => n);
	return [...flagged, ...looking];
}

/** The names the browser's own controls show, for an error that says what was there instead. */
export function shownNames(nodes: UiNode[], limit = 40): string[] {
	const seen = new Set<string>();
	for (const n of nodes) {
		if (n.inPage || area(n.bounds) === 0) continue;
		const name = (n.text.trim() || n.desc.trim()).replace(/\s+/g, ' ').slice(0, 60);
		if (name) seen.add(name);
	}
	return [...seen].slice(0, limit);
}

/**
 * The browsers' desktop site item, by its name. Firefox 152's menu (Compose) names it with its state
 * in one description, "Sito desktop Attiva", and says the state in its test tag too,
 * `mainMenu.desktop.site.on` (android-36-tablet-firefox-1, CI run 51780356296, a tablet where it is
 * on from the start): a word after the name is allowed, the state is read from the tag.
 */
export const DESKTOP_SITE = /^(desktop site|desktop version|view desktop site|request desktop site|sito desktop|versione desktop|desktop layout|disposizione desktop)(\s\S+)?$/i;

/**
 * The OK of the explanation Android 10's settings show once, the first time their dark theme is
 * turned on ("Tema scuro: Anche le app supportate passeranno al tema scuro", CI run 51847153811): a
 * dialog of the settings' package with a message and an OK button, and no switch to be seen. Nothing
 * for any other OK, a dialog of another app, or a screen that still shows a switch.
 */
export function darkThemeExplained(nodes: UiNode[], pkg = 'com.android.settings'): UiNode | undefined {
	const own = nodes.filter((n) => !n.inPage && n.pkg === pkg && area(n.bounds) > 0);
	if (!own.some((n) => n.id === 'android:id/message')) return undefined;
	if (own.some((n) => n.checkable)) return undefined;
	return own.find((n) => n.id === 'android:id/button1' && n.clickable && /^(ok)$/i.test(n.text.trim()));
}

/**
 * Whether the menu item or setting labelled so is checked: its own `checked`; else that of the
 * checkbox or switch in its row, the nearest tappable node it is inside (a preference's row: its
 * title, its summary and its switch, which sits level with neither when the summary runs over
 * several lines) when that holds one only; else that of one level with the label. Null when
 * nothing in the row says. A test tag naming the state (Firefox 152's desktop site) decides first.
 */
export function checkedState(nodes: UiNode[], label: UiNode): boolean | null {
	const tagged = /(?:^|\.)desktop\.site\.(on|off)$/.exec(label.id);
	if (tagged) return tagged[1] === 'on';
	if (label.checkable) return label.checked;
	let at = label.clickable ? nodes.indexOf(label) : (label.parent ?? -1);
	for (let hops = 0; at >= 0 && !nodes[at].clickable && hops < 4; hops++) at = nodes[at].parent ?? -1;
	// Only a tappable row is the item's own: a climb that found none falls back to the level test.
	if (at >= 0 && nodes[at].clickable) {
		const own = nodes.filter((n) => n.checkable && !n.inPage && inside(nodes, n, at));
		if (own.length === 1) return own[0].checked;
	}
	const row = nodes.filter(
		(n) =>
			n.checkable &&
			!n.inPage &&
			n.bounds.top < label.bounds.bottom &&
			n.bounds.bottom > label.bounds.top
	);
	if (row.length) return row[0].checked;
	return describedState(label.desc);
}

/**
 * What a menu item's description says of its box: Chrome 159 draws the box as a picture
 * (`:id/checkbox`, not checkable) and says the state only in the label's description, as the action a
 * tap takes: "Attiva Richiedi sito desktop" ("Turn on Request desktop site") while it is off
 * (android-33-phone-chrome-1 and android-37.0-foldable-chrome-1, CI runs 51780356296 and
 * 51781608218). Null for a description that says neither.
 */
function describedState(desc: string): boolean | null {
	if (/^(turn on|attiva)\s/i.test(desc)) return false;
	if (/^(turn off|disattiva)\s/i.test(desc)) return true;
	return null;
}

/**
 * The browser's address bar or toolbar, by its id; the largest when several match. Firefox's
 * Compose toolbar (android-components' compose browser-toolbar, Firefox 144 on) has no view id: its
 * test tags stand in as resource ids (`testTagsAsResourceId`), bare: `ADDRESSBAR_URL_BOX` around the
 * address, `ADDRESSBAR_URL` the address itself, `MINIMAL_ADDRESS_BAR` the bar left once it scrolled away.
 */
const BAR =
	/(:id\/(url_bar|location_bar\w*|search_box_text|address_bar\w*|mozac_browser_toolbar|toolbar|url\w*|omnibox\w*)|^(ADDRESSBAR_URL_BOX|ADDRESSBAR_URL|MINIMAL_ADDRESS_BAR))$/;

export function addressBar(nodes: UiNode[], pkg: string): UiNode | undefined {
	return nodes
		.filter((n) => !n.inPage && (!n.pkg || n.pkg === pkg) && BAR.test(n.id) && area(n.bounds) > 0)
		.sort((a, b) => area(b.bounds) - area(a.bounds))[0];
}

/**
 * The list of suggestions a Chromium browser (Chrome, Edge) lays over the whole page while its address
 * bar is being edited, by its resource id under the browser's package: there only in edit mode.
 */
export const SUGGESTIONS_ID = 'omnibox_suggestions_dropdown';

/**
 * Whether the browser's address bar is being edited, its suggestions over the page. A Tab out of the
 * page put Chrome 159's address bar so (android-34-phone-chrome-2 and foldable-chrome-1, CI run
 * 51154186076, "focus in pin-create"); BACK took its keyboard down and left it editing, and every
 * press in the next 50 scenarios found its control hidden.
 */
export function addressBarEditing(nodes: UiNode[], pkg: string): boolean {
	return nodes.some((n) => n.id === `${pkg}:id/${SUGGESTIONS_ID}` && area(n.bounds) > 0);
}

/** Where a bar sits on a screen of this height. */
export function barPosition(bar: Bounds, height: number): 'top' | 'bottom' {
	return (bar.top + bar.bottom) / 2 > height / 2 ? 'bottom' : 'top';
}

/**
 * What declines or goes past a browser's or the system's own question, never anything that accepts
 * an offer: saving a password, translating, notifications, a welcome that needs going past. In English
 * and Italian, the system's language on every emulator. The Italian words are what the pinned APKs
 * give the English ones (`aapt2 dump resources`: Chrome 138 and 159, Firefox 136 and 162, Opera 105,
 * and API 28's framework, System UI and package installer), and no more: "Annulla" and "Nascondi" are
 * a browser's "Dismiss".
 */
const DECLINE =
	/^(no thanks|not now|never|never save|don.t save|don.t allow|deny|block|skip|later|maybe later|close|dismiss|got it|ok|continue|agree|accept|start|no,? grazie|non adesso|non ora|mai|non salvare mai|non consentire|non permettere|nega|rifiuta|blocca|salta|ignora|più tardi|dopo|forse più tardi|chiudi|nascondi|annulla|capito|ho capito|continua|accetta|accetto|avvia)$/i;

/**
 * Of those, what goes past a question rather than declining it. "Ho capito" is Opera 105's "Got it",
 * the one way past its sheet about points earned for being the default browser, which covers the page
 * (fixtures/opera-105-points-sheet.xml; CI runs 51822773776 and 51926555193, where nothing answered it
 * and the scenarios after it found no page view).
 */
const PAST = /^(continue|agree|accept|start|ok|got it|continua|accetta|accetto|avvia|capito|ho capito)$/i;

/**
 * Whether a control belongs to one of the browser's tabs, in the strip a tablet shows them in. Opera's tab
 * has a "Chiudi" of its own: taken for a question's, it closed the page's tab before each scenario (CI run
 * 51976516744, android-30-tablet-opera-1-part2, 418 failures; fixtures/opera-105-tablet-tab.xml).
 */
function inTabStrip(nodes: UiNode[], node: UiNode): boolean {
	return nodes.some((n, i) => /[/_]tab_(bar|strip)$/.test(n.id) && inside(nodes, node, i));
}

/** The first control that answers a question over the page, with the question's words. */
export function answerable(nodes: UiNode[], pkgs: string[]): { node: UiNode; label: string; context: string } | null {
	const candidates = controls(nodes, DECLINE).filter((n) => (!n.pkg || pkgs.includes(n.pkg)) && !inTabStrip(nodes, n));
	if (!candidates.length) return null;
	// Prefer declining over going past: "Not now" before "OK".
	const order = (n: UiNode) => {
		const label = (n.text || n.desc).trim().toLowerCase();
		return PAST.test(label) ? 1 : 0;
	};
	candidates.sort((a, b) => order(a) - order(b));
	const node = candidates[0];
	const label = (node.text || node.desc).trim();
	// The question itself: the nearest plain text outside the page (not a field such as the address bar).
	const at = middle(node.bounds);
	const distance = (n: UiNode) => {
		const m = middle(n.bounds);
		return Math.hypot(m.x - at.x, m.y - at.y);
	};
	const context = nodes
		.filter((n) => !n.inPage && n.text && n !== node && !n.clickable && !/EditText|Button/.test(n.cls) && (!node.pkg || n.pkg === node.pkg))
		.filter((n) => !DECLINE.test(n.text.trim()))
		.sort((a, b) => distance(a) - distance(b))[0]?.text;
	return { node, label, context: context ? context.slice(0, 80) : '' };
}

/**
 * What Opera offers in a sheet over the page by itself, by the sheet's title. Its night mode comes from
 * nine in the evening to midnight, once per installation (Opera 105.1's own code), and has no button
 * that declines: "Provala" turns it on, which recolours pages, and "Ulteriori informazioni" opens its
 * settings. Nothing answered it, and it lay over the page for an hour and a half (CI run 51976516744,
 * android-30-phone-opera-3-part1, 124 failures; fixtures/opera-105-night-mode-sheet.xml).
 */
const OFFERS = /^(try night mode|prova modalità notte)$/i;
/**
 * Its points for being the default browser, answered with the sheet's own button ("Ho capito", `answerable`).
 * At a large text size the text fills the screen and the button is pushed off its foot, where nothing
 * scrolls to it: 119 scenarios found no page view (CI run 52878852159, android-30-phone-opera-2;
 * fixtures/opera-105-points-sheet-large.xml). Only then is it put away as an offer.
 */
const POINTS = /^hai guadagnato punti!$/i;

/**
 * The title of such an offer, when one lies over the page: a person puts it away with Back. A sheet
 * with any other title is none, stays, and fails what it covers.
 */
export function offerSheet(nodes: UiNode[], pkg: string): string | null {
	const own = (n: UiNode, name: string) => n.pkg === pkg && !n.inPage && n.id === `${pkg}:id/${name}` && area(n.bounds) > 0;
	const sheet = nodes.find((n) => own(n, 'design_bottom_sheet'));
	if (!sheet || !nodes.some((n) => own(n, 'touch_outside'))) return null;
	const title = nodes.find((n) => own(n, 'title') && n.bounds.top >= sheet.bounds.top && n.bounds.bottom <= sheet.bounds.bottom);
	if (!title) return null;
	const buttonless = () => !nodes.some((n) => n.clickable && !n.inPage && n.pkg === pkg && area(n.bounds) > 0 && n.id !== `${pkg}:id/touch_outside`);
	return OFFERS.test(title.text.trim()) || (POINTS.test(title.text.trim()) && buttonless()) ? title.text.trim() : null;
}

/**
 * Android's own hint over a page shown full screen ("Visualizzazione a schermo intero / Per uscire,
 * scorri verso il basso dalla parte superiore dello schermo", "Viewing full screen"), with its one
 * button. It comes once per install, the first time an app goes full screen, from the system
 * (`android` or System UI), and while it stands the Back key goes to it, not to the page: a turned
 * phone's Back left no full-screen video (CI run 51870874659, Chrome and Firefox). Null when it is
 * not on screen.
 */
export function fullScreenHint(nodes: UiNode[]): { node: UiNode; title: string } | null {
	const system = (n: UiNode) => !n.inPage && (n.pkg === 'android' || n.pkg === 'com.android.systemui');
	const title = nodes.find((n) => system(n) && /^(visualizzazione a schermo intero|viewing full screen)$/i.test((n.text || n.desc).trim()));
	if (!title) return null;
	// Its own button: clickable, drawn, below its title; never a first "Ok" elsewhere in the same package.
	const button = nodes.find(
		(n) =>
			system(n) &&
			n.pkg === title.pkg &&
			n.clickable &&
			area(n.bounds) > 0 &&
			n.bounds.top >= title.bounds.bottom &&
			/^(ok|got it|ho capito)$/i.test((n.text || n.desc).trim())
	);
	return button ? { node: button, title: (title.text || title.desc).trim() } : null;
}

/**
 * The step that takes a browser's first-run welcome further, declining what it offers, as a person
 * does. Asked only while the browser has no page yet: a welcome's "Next" is no answer anywhere else.
 * Opera 105 (fixtures/opera-105-welcome-*.xml), whose welcome opens no tab, so chromedriver found
 * none to attach to ("unable to discover open pages", every Opera job since CI run 51069894446):
 * "Next" past its terms; on "Help us make Opera better", "Customize" rather than "Allow"; there
 * "Deselect all", then "Confirm" once nothing is selected (its toggle then offers "Select all");
 * "Start browsing" past its wallpaper and interests. Null when no such step shows.
 */
export function welcomeStep(nodes: UiNode[], pkg: string): { node: UiNode; label: string } | null {
	const own = nodes.filter((n) => n.pkg === pkg && !n.inPage && area(n.bounds) > 0);
	const byId = (name: string) => own.find((n) => n.id === `${pkg}:id/${name}`);
	const toggle = byId('menu_item_toggle');
	if (toggle && /^(deselect all|deseleziona tutti)$/i.test(toggle.desc.trim())) return { node: toggle, label: 'Deselect all' };
	const confirm = byId('confirm_button');
	if (confirm && toggle && /^(select all|seleziona tutti)$/i.test(toggle.desc.trim())) return { node: confirm, label: 'Confirm' };
	const customize = byId('customize_button');
	if (customize && byId('allow_button')) return { node: customize, label: customize.text.trim() || 'Customize' };
	// In Italian as Opera 105's resources have them.
	const past = own.find((n) => /^(next|start browsing|successivo|avanti|inizia a navigare)$/i.test(n.text.trim()));
	return past ? { node: past, label: past.text.trim() } : null;
}

/**
 * A dialog of the browser's own over the page, which hides the page's view from the accessibility
 * tree: no page view in the dump, and the browser's largest node a box smaller than the screen (the
 * extent of everything dumped). Firefox 162 on Android 9 left a link's long-press menu ("Open link in
 * new tab", over /elearning) up, and every scenario after it failed on "No page view" (CI run
 * 50965071702, evidence 006 and ui-1-screen.xml). What it shows, or null when there is none.
 */
export function ownDialog(nodes: UiNode[], pkg: string): string[] | null {
	if (pageView(nodes, pkg)) return null;
	const own = nodes.filter((n) => n.pkg === pkg && !n.inPage && area(n.bounds) > 0);
	if (!own.length) return null;
	const width = Math.max(...nodes.map((n) => n.bounds.right));
	const height = Math.max(...nodes.map((n) => n.bounds.bottom));
	const largest = Math.max(...own.map((n) => area(n.bounds)));
	if (largest >= 0.8 * width * height) return null;
	return shownNames(own, 6);
}

const TAB_COUNT = /\b(?:tabs open|schede (?:non anonime )?aperte):?\s*(\d+)|\b(\d+) open tabs\b|\baperte (\d+) schede\b/i;

/**
 * How many tabs the browser says are open, from its toolbar's tab counter (Firefox's content
 * description: "Schede non anonime aperte: 13. Tocca per cambiare scheda.", in English "Non-private Tabs
 * Open: 13. Tap to switch tabs."; on Firefox 115 to 128 "Aperte 13 schede.", "13 open tabs."). The words are
 * the pinned APKs' own, and 144 and 152 show the first on API 34 (probe run 52792493249). Null when no
 * counter shows.
 */
export function tabsOpen(nodes: UiNode[], pkg: string): number | null {
	for (const n of nodes) {
		if (n.inPage || (n.pkg && n.pkg !== pkg)) continue;
		const count = TAB_COUNT.exec(n.desc)?.slice(1).find(Boolean);
		if (count) return Number(count);
	}
	return null;
}

/**
 * The system's home and bars: waited on when they stop answering, never closed (`notResponding`). In Italian
 * the Pixel's launcher is "Avvio app Pixel" (fixtures/android-34-launcher-not-responding.xml), and System UI
 * "UI sistema" on API 28 to 35, "UI di sistema" from 36 (their APKs' labels, probe run 52796137457).
 */
const SYSTEM_SHELL = /launcher|avvio app|system ui|ui (di )?sistema|interfaccia di sistema/i;

/** The system's words for an app that does not answer, in English and in Italian (never for one that crashed). */
const NOT_RESPONDING = /(isn.t|is not) responding|non risponde/i;

/**
 * The button that closes the system's dialog about an app that stopped answering (an ANR) or
 * crashed, which covers the screen and takes every tap until answered. "isn't responding": "Wait"
 * when the app it names is the browser (its title holds one of the browser's `names`), or the
 * system's home or bars (`SYSTEM_SHELL`): the launcher closed comes back to the front, over the
 * browser just started (CI run 51320866412: three Firefox jobs began on the home screen, right after
 * "Close app" to "Pixel Launcher isn't responding"). "Close app" for any other, which a wait would
 * leave to answer again. "keeps stopping": "Close app" for another app (Bluetooth's, over Firefox's start on
 * API 34 locally, fixtures/android-34-keeps-stopping.xml); none for the browser's own crash, which
 * is the start's or the check's failure, not a dialog to answer. Null with no dialog to answer.
 */
export function notResponding(nodes: UiNode[], names: string[]): { node: UiNode; title: string; crashed: boolean } | null {
	const title = nodes.find((n) => n.pkg === 'android' && /(isn.t|is not) responding|non risponde|keeps stopping|has stopped|continua ad arrestarsi|continua a interrompersi|si .? interrott/i.test(n.text));
	if (!title) return null;
	const own = names.some((name) => name && title.text.toLowerCase().includes(name.toLowerCase()));
	const crashed = !NOT_RESPONDING.test(title.text);
	if (own && crashed) return null;
	const wait = /:id\/aerr_wait$|^(wait|attendi)$/i;
	const close = /:id\/aerr_close$|^(close app|chiudi app)$/i;
	const want = own || (SYSTEM_SHELL.test(title.text) && !crashed) ? wait : close;
	const node = nodes.find((n) => n.pkg === 'android' && area(n.bounds) > 0 && (want.test(n.id) || want.test(n.text.trim())));
	return node ? { node, title: title.text.trim(), crashed } : null;
}

/** What the device did about something over the page; `said` is what the report says of it. */
export type Answer =
	| { kind: 'question' | 'own-dialog'; said: string }
	/** The system's dialog about an app that does not answer; `title` as it stands there. */
	| { kind: 'not-responding'; title: string; said: string };

/**
 * The "isn't responding" dialog that keeps coming back among a start's answers, look by look: its text, once
 * `limit` looks have answered it, else null. A system that keeps not answering is the start's failure, named,
 * not one to wait out. One look counts it once: it answers up to five times, and a slow system still draws a
 * dialog already answered.
 */
export function repeatedDialog(looks: readonly (readonly Answer[])[], limit = 3): string | null {
	const counts = new Map<string, number>();
	for (const answers of looks) {
		for (const title of new Set(answers.flatMap((answer) => (answer.kind === 'not-responding' ? [answer.title] : [])))) {
			const times = (counts.get(title) ?? 0) + 1;
			if (times >= limit) return title;
			counts.set(title, times);
		}
	}
	return null;
}

/**
 * The page's view where it last stood at this size, turn and window, to swipe in, while the system's tree lists
 * not one node of the browser's and the browser is the app in front: Android 9's tree left Firefox's window out
 * for minutes, System UI's bars alone listed, while the screen showed the page (seven scenarios of
 * android-28-phone-firefox-1, first wave). Never where the browser is not in front, nor where its window is
 * listed without a page, nor where anything listed lies on the stretch the swipe goes over (the middle, 35 to
 * 70 % down the view): the shade, a dialog of the system's or another app's, a keyboard.
 */
export function keptPageView(nodes: UiNode[], pkg: string, resumed: string | null, kept: Bounds | undefined): Bounds | null {
	if (!kept || resumed !== pkg || nodes.some((node) => node.pkg === pkg)) return null;
	const x = (kept.left + kept.right) / 2;
	const height = kept.bottom - kept.top;
	const [from, to] = [kept.top + height * 0.35, kept.top + height * 0.7];
	const over = nodes.some(
		({ bounds: b }) => area(b) > 0 && b.left <= x && x <= b.right && b.top < to && b.bottom > from
	);
	return over ? null : kept;
}

/** The package of the activity `dumpsys activity activities` says is resumed (in front), or null. */

export function resumedPackage(dump: string): string | null {
	return dump.match(/(?:mResumedActivity|topResumedActivity)[:=]\s*ActivityRecord\{\S+ \S+ ([\w.]+)\//)?.[1] ?? null;
}

/**
 * Whether the browser, running but not in front, is brought forward: the last two looks (5 s apart)
 * both saw another app resumed, so a slow start is not disturbed, and at most twice in a start.
 */
export function bringForward(looks: (string | null)[], pkg: string, done: number): boolean {
	if (done >= 2 || looks.length < 2) return false;
	return looks.slice(-2).every((look) => look !== null && look !== pkg);
}

export interface WindowInfo {
	packageName: string | null;
	rect: Bounds;
}

/** Packages whose windows belong to any screen: bars, the keyboard, the wallpaper, the launcher. */
const ALWAYS = [
	'com.android.systemui',
	'com.google.android.inputmethod.latin',
	'com.android.inputmethod.latin',
	'com.google.android.apps.nexuslauncher',
	'com.android.launcher3'
];

/**
 * Windows other than the page's: everything but the browser's largest window and the system's own
 * bars and keyboard. Named by package and place, for the check that fails when one is found.
 */
export function otherWindows(windows: WindowInfo[], pkg: string): string[] {
	const own = windows.filter((w) => w.packageName === pkg).sort((a, b) => area(b.rect) - area(a.rect));
	const main = own[0];
	return windows
		.filter((w) => w !== main && area(w.rect) > 0 && !ALWAYS.includes(w.packageName ?? ''))
		.map((w) => `${w.packageName ?? 'unknown'} [${w.rect.left},${w.rect.top}][${w.rect.right},${w.rect.bottom}]`);
}

/**
 * Sheets and bars the browser draws inside its own window over the page (Chrome's message banners
 * and bottom sheets, Firefox's prompts), which the windows list cannot see.
 */
const SHEET = /:id\/(message_banner|bottom_sheet|bottomsheet|infobar\w*|snackbar\w*|translate\w*|password\w*|signin\w*|sign_in\w*|promo\w*|cfr\w*|onboarding\w*)$/i;
/**
 * Not a sheet: Chrome's toolbar button for signing in, on every page of a tablet (Chromium's
 * SigninButtonCoordinatorTest, testSigninButtonShownOnNavigationOnTablet), part of the toolbar as its
 * users have it (android-34-tablet-chrome-1, CI run 51780356296: "Windows besides the page:
 * com.android.chrome signin_button", the toolbar's person icon in the picture). What it opens, the
 * account picker's bottom sheet, still counts.
 */
const TOOLBAR = /:id\/signin_button$/;
/**
 * Where the browser puts its snackbars. Opera 105's own is there from its start and lies over the page's
 * whole view with nothing in it (CI run 52878852159, android-30-phone-opera-1): it counts once it holds something.
 */
const HOLDER = /:id\/snackbar_container$/;

export function sheets(nodes: UiNode[], pkg: string): string[] {
	const holds = (n: UiNode) => nodes.some((child) => nodes[child.parent ?? -1] === n && area(child.bounds) > 0);
	return nodes
		.filter((n) => !n.inPage && n.pkg === pkg && SHEET.test(n.id) && !TOOLBAR.test(n.id) && area(n.bounds) > 0)
		.filter((n) => !HOLDER.test(n.id) || holds(n))
		.map((n) => n.id.replace(/^.*:id\//, `${pkg} `));
}

/** The task of a package in `dumpsys activity activities`, with its id and windowing mode. */
export function taskOf(dump: string, pkg: string): { id: number; mode: string } | null {
	for (const line of dump.split('\n')) {
		const task = line.match(/\bTask\{[0-9a-f]+ #(\d+)\b.*?\bA=(?:\d+:)?([\w.]+)/);
		if (!task || task[2] !== pkg) continue;
		const mode = line.match(/\bmode=([\w-]+)/)?.[1] ?? 'fullscreen';
		return { id: Number(task[1]), mode };
	}
	// Older releases list `* Task{… #12 … A=pkg …}` without a mode, then `mWindowingMode` lines below.
	const match = dump.match(new RegExp(`#(\\d+)[^\\n]*A=(?:\\d+:)?${pkg.replace(/\./g, '\\.')}\\b`));
	return match ? { id: Number(match[1]), mode: 'fullscreen' } : null;
}

/** The commands the Window Manager Shell offers, from its help text. */
export function shellCommands(help: string): Set<string> {
	return new Set([...help.matchAll(/^ {2}(\w+) *$/gm)].map((m) => m[1]));
}

/**
 * The default display's `DisplayInfo` from `dumpsys display`: the logical display whose
 * `mDisplayId=0` line opens its block, its `mOverrideDisplayInfo` (what the window manager set) or,
 * while that is null or lacks what is read, its `mBaseDisplayInfo`; `read` takes the value out of one.
 * Null when the dump has no such display or neither says.
 */
function defaultDisplayInfo<T>(dump: string, read: (info: string) => T | null): T | null {
	let id: string | undefined;
	let base: T | null = null;
	for (const raw of dump.split('\n')) {
		const line = raw.trim();
		const display = line.match(/^mDisplayId=(\d+)$/);
		if (display) {
			id = display[1];
			base = null;
			continue;
		}
		if (id !== '0') continue;
		const info = line.match(/^m(Base|Override)DisplayInfo=(.*)$/);
		if (!info) continue;
		const value = read(info[2]);
		if (info[1] === 'Base') base = value;
		else return value ?? base;
	}
	return null;
}

/**
 * The rotation (0–3, quarter turns from the natural orientation) of the default display, from
 * `dumpsys display` (`defaultDisplayInfo`). `DisplayInfo.toString` has written `, rotation N` from
 * Android 9 to 16. Null when the dump has no such display. Not `dumpsys input`'s `SurfaceOrientation`
 * (appium-adb's reading): Android 13 renamed it, and on the API 30–32 emulators the first touch device
 * it lists is not the default display's, so a turned screen read as unturned.
 */
export function displayRotation(dump: string): number | null {
	return defaultDisplayInfo(dump, (info) => {
		const rotation = info.match(/, rotation ([0-3])\b/)?.[1];
		return rotation === undefined ? null : Number(rotation);
	});
}

/**
 * The physical display behind the default display, as `screencap -d` takes it, from `dumpsys display`
 * (`defaultDisplayInfo`): the number of its `uniqueId "local:<id>"`, which `DisplayInfo.toString`
 * writes for the system's own dump. A foldable has two physical displays, the inner and the outer
 * one, and the default display moves between them as it folds and unfolds. Null when none is named.
 */
export function defaultPhysicalDisplay(dump: string): string | null {
	return defaultDisplayInfo(dump, (info) => info.match(/\buniqueId "local:(\d+)"/)?.[1] ?? null);
}

/**
 * Whether `screencap`, given no display, says it found several and picked one (Android 10 on: written
 * before the image, which `adb exec-out` mixes into the same stream).
 */
export function severalDisplays(output: Buffer): boolean {
	return /Multiple displays were found/.test(output.subarray(0, 1024).toString('latin1'));
}

/**
 * The hinge angle from the emulator console's `sensor get hinge-angle0`, which echoes
 * `hinge-angle0 = 180.000000` (then `OK`): the value after the sensor's own name, whose `0` is no angle.
 */
export function hingeAngle(answer: string): number {
	const value = answer.match(/hinge-angle0\s*=\s*(-?\d+(?:\.\d+)?)/)?.[1];
	if (value === undefined) throw Error(`No hinge angle in the console's answer: ${answer.trim()}`);
	return Number(value);
}

/**
 * Whether a box's top edge and its bottom edge each lie strictly inside a view (the page's), with the
 * box across it: Chrome clips a box to the view, so a text cut there ends exactly at the view's edge,
 * and that is no edge of the text. Nothing is inside no view.
 */
export function edgesShown(box: Bounds, view: Bounds | null): { top: boolean; bottom: boolean } {
	if (!view || box.right <= box.left || box.left < view.left || box.right >= view.right) return { top: false, bottom: false };
	return { top: box.top > view.top && box.top < view.bottom, bottom: box.bottom < view.bottom && box.bottom > view.top };
}
