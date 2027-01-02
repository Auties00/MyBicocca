import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mock, test } from 'node:test';
import { DeviceDied } from '../device.ts';
import { classify, isUnloaded } from './page.ts';
import { MENU_LABEL, barOnceShown, chromeTheme, chromeZoomFor, closeOffer, menu, ownSelectors, swipeArea, throughSettings, type BrowserUi } from './browserUi.ts';
import {
	addressBar,
	answerable,
	fullScreenHint,
	defaultPhysicalDisplay,
	displayRotation,
	hingeAngle,
	barPosition,
	checkedState,
	darkThemeExplained,
	DESKTOP_SITE,
	coveredBy,
	javaPattern,
	lists,
	named,
	noticeOver,
	notResponding,
	offerSheet,
	ownDialog,
	tabsOpen,
	otherWindows,
	keptPageView,
	pageView,
	SUGGESTIONS_ID,
	parseHierarchy,
	ownedBy,
	reachable,
	scrollables,
	severalDisplays,
	sheets,
	shellCommands,
	shownNames,
	taskOf,
	welcomeStep,
	resumedPackage,
	bringForward,
	repeatedDialog,
	edgesShown,
	type Answer,
	type UiNode
} from './ui.ts';

// Appium's page source: elements named after their class, a WebView with the app's own buttons in it.
const CHROME = `<?xml version="1.0" encoding="UTF-8"?><hierarchy rotation="0">
<android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" text="" bounds="[0,0][1080,2340]">
  <android.widget.EditText package="com.android.chrome" class="android.widget.EditText" resource-id="com.android.chrome:id/url_bar" text="127.0.0.1:5173/login" bounds="[150,140][900,260]"/>
  <android.webkit.WebView package="com.android.chrome" class="android.webkit.WebView" text="MyBicocca" bounds="[0,280][1080,2200]">
    <android.widget.Button package="com.android.chrome" class="android.widget.Button" text="Not now" bounds="[100,900][500,1000]"/>
  </android.webkit.WebView>
  <android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" resource-id="com.android.chrome:id/message_banner" bounds="[0,2000][1080,2200]">
    <android.widget.TextView package="com.android.chrome" class="android.widget.TextView" text="Save password?" bounds="[40,2020][700,2080]"/>
    <android.widget.Button package="com.android.chrome" class="android.widget.Button" text="Never" bounds="[700,2100][1040,2180]"/>
    <android.widget.Button package="com.android.chrome" class="android.widget.Button" text="Save" bounds="[700,2020][1040,2090]"/>
  </android.widget.FrameLayout>
</android.widget.FrameLayout></hierarchy>`;

// `adb uiautomator dump`: <node> elements, Firefox's engine view.
const FIREFOX = `<hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.widget.FrameLayout" package="org.mozilla.firefox" bounds="[0,0][720,1280]">
<node index="0" text="" resource-id="org.mozilla.firefox:id/engineView" class="android.view.View" package="org.mozilla.firefox" bounds="[0,63][720,1124]"><node text="Annulla" class="android.widget.Button" package="org.mozilla.firefox" bounds="[10,500][200,560]" /></node>
<node index="1" text="" resource-id="org.mozilla.firefox:id/toolbar" class="android.view.ViewGroup" package="org.mozilla.firefox" bounds="[0,1124][720,1236]" />
</node></hierarchy>`;

test('page view and page controls, in both dump formats', () => {
	const chrome = parseHierarchy(CHROME);
	assert.deepEqual(pageView(chrome, 'com.android.chrome'), { left: 0, top: 280, right: 1080, bottom: 2200 });
	assert.equal(chrome.find((n) => n.text === 'Not now')?.inPage, true);
	assert.equal(chrome.find((n) => n.text === 'Never')?.inPage, false);
	const firefox = parseHierarchy(FIREFOX);
	assert.deepEqual(pageView(firefox, 'org.mozilla.firefox'), { left: 0, top: 63, right: 720, bottom: 1124 });
	assert.equal(firefox.find((n) => n.text === 'Annulla')?.inPage, true);
	assert.equal(firefox.find((n) => n.id.endsWith('/toolbar'))?.inPage, false);
});

test("a label's text as it stands on the screen: characters by number, and a > inside the quotes", () => {
	// Firefox 162's first screen, as dumped on API 34: its line break is written `&#10;`.
	assert.ok(parseHierarchy(captured('firefox-162-terms.xml')).some((n) => n.text === 'Veloce, sicuro e non ti tradirà.\nNavigare ora è ancora più piacevole.'));
	const nodes = parseHierarchy(`<hierarchy rotation="0"><node class="android.widget.LinearLayout" package="android" bounds="[0,0][720,1280]">
<node class="android.widget.TextView" package="android" text="L&#8217;app &#x1F512; &quot;Uno&quot;&#10;Impostazioni > Schermo &amp;#10; &apos;due&apos;" bounds="[0,0][720,60]"/>
<node class="android.widget.Button" package="android" text="Attendi" bounds="[0,60][720,120]" />
</node><node class="android.view.View" package="android" bounds="[0,1200][720,1280]"/></hierarchy>`);
	assert.deepEqual(
		nodes.map((n) => [n.text, n.parent, n.window]),
		[['', -1, 0], ['L\u2019app \u{1F512} "Uno"\nImpostazioni > Schermo &#10; \'due\'', 0, 0], ['Attendi', 0, 0], ['', -1, 1]]
	);
	// A text with a quote in it, written in the other quotes: one alone, a pair, and beside a `>`.
	for (const text of ['schermo da 5" nuovo', 'dice "ciao" oggi', '5" > 4"']) {
		const quoted = parseHierarchy(`<hierarchy><node class="android.widget.TextView" text='${text}' bounds="[0,0][720,60]" /><node text="L'app" bounds="[0,60][720,120]" /></hierarchy>`);
		assert.deepEqual(quoted.map((n) => [n.text, n.bounds.top]), [[text, 0], ["L'app", 60]], text);
	}
});

test('a node inside an element without bounds belongs to the nearest one that has them', () => {
	const nodes = parseHierarchy('<hierarchy><a bounds="[0,0][9,9]"><b bounds="[0,0][5,5]"/><c><d bounds="[5,5][9,9]"/></c></a><e><f bounds="[0,0][1,1]"/></e></hierarchy>');
	assert.deepEqual(nodes.map((n) => [n.cls, n.parent, n.window]), [['a', -1, 0], ['b', 0, 0], ['d', 0, 0], ['f', -1, 1]]);
});

test("everything under the page's view is in the page, however deep", () => {
	const nodes = parseHierarchy('<hierarchy><a bounds="[0,0][9,9]"><android.webkit.WebView bounds="[0,0][9,8]"><b bounds="[0,0][9,8]"><c bounds="[0,0][1,1]"/></b></android.webkit.WebView><d bounds="[0,8][9,9]"/></a></hierarchy>');
	assert.deepEqual(nodes.map((n) => [n.cls, n.inPage]), [['a', false], ['android.webkit.WebView', false], ['b', true], ['c', true], ['d', false]]);
});

// Chrome 159 on API 32 (CI run 50965071702, cut down): no android.webkit.WebView, only Chromium's
// content view, `Web View`, spanning the toolbar drawn over it; `bar` places the control container.
const contentView = (bar: string) => `<?xml version="1.0" encoding="UTF-8"?><hierarchy rotation="1">
<android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" resource-id="com.android.chrome:id/compositor_view_holder" bounds="[132,48][1184,720]">
  <android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" content-desc="Web View" bounds="[132,48][1184,720]"/>
  <android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" bounds="[132,48][1184,720]">
    <android.view.View package="com.android.chrome" class="android.view.View" bounds="[132,48][1184,720]"/>
  </android.widget.FrameLayout>
</android.widget.FrameLayout>
${bar}</hierarchy>`;
const control = (bounds: string) =>
	`<android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" resource-id="com.android.chrome:id/control_container" bounds="${bounds}"/>`;

test("Chrome's content view is the page's view when Chrome lists no WebView, less its bars", () => {
	// The address bar at the top, at the bottom, and scrolled away (not listed).
	assert.deepEqual(pageView(parseHierarchy(contentView(control('[132,48][1184,162]'))), 'com.android.chrome'), { left: 132, top: 162, right: 1184, bottom: 720 });
	assert.deepEqual(pageView(parseHierarchy(contentView(control('[132,606][1184,720]'))), 'com.android.chrome'), { left: 132, top: 48, right: 1184, bottom: 606 });
	assert.deepEqual(pageView(parseHierarchy(contentView('')), 'com.android.chrome'), { left: 132, top: 48, right: 1184, bottom: 720 });
	// Another app's content view is not this browser's page.
	assert.equal(pageView(parseHierarchy(contentView('')), 'com.opera.browser'), null);
	// Without its description, the child that holds the page's drawing surface (Custom Tabs, CI run
	// 51842647471); a child without either is no page view.
	const bare = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><hierarchy rotation="0">
<android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" resource-id="com.android.chrome:id/compositor_view_holder" bounds="[0,74][720,1184]">
  <android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" bounds="[0,74][720,1184]">${inner}</android.widget.FrameLayout>
</android.widget.FrameLayout></hierarchy>`;
	assert.deepEqual(pageView(parseHierarchy(bare('<android.view.SurfaceView package="com.android.chrome" class="android.view.SurfaceView" bounds="[0,74][720,1184]"/>')), 'com.android.chrome'), { left: 0, top: 74, right: 720, bottom: 1184 });
	// Android 10 lists that surface as a plain view of the whole size (CI run 52878852159); a smaller one is something else.
	const plain = (bounds: string) => pageView(parseHierarchy(bare(`<android.view.View package="com.android.chrome" class="android.view.View" bounds="${bounds}"/>`)), 'com.android.chrome');
	assert.deepEqual(plain('[0,74][720,1184]'), { left: 0, top: 74, right: 720, bottom: 1184 });
	assert.equal(plain('[0,74][720,300]'), null);
	assert.equal(pageView(parseHierarchy(bare('')), 'com.android.chrome'), null);
	assert.equal(pageView(parseHierarchy(bare('<android.view.SurfaceView package="com.android.chrome" class="android.view.SurfaceView" bounds="[0,74][0,74]"/>')), 'com.android.chrome'), null);
	// A WebView, when listed, is still the page's view (Chrome 138 on API 28).
	assert.deepEqual(pageView(parseHierarchy(CHROME), 'com.android.chrome'), { left: 0, top: 280, right: 1080, bottom: 2200 });
});

test("Opera's page view is its Chromium container, less its own bars and the system's", () => {
	// The address bar at the top: the page drawn from under it (257, not its container's 289) to Opera's
	// bottom bar; at the bottom: from under the status bar to the top of the bottom bar.
	assert.deepEqual(pageView(parseHierarchy(captured('opera-105-page-bar-top.xml')), 'com.opera.browser'), { left: 0, top: 257, right: 720, bottom: 1070 });
	assert.deepEqual(pageView(parseHierarchy(captured('opera-105-page-bar-bottom.xml')), 'com.opera.browser'), { left: 0, top: 145, right: 720, bottom: 966 });
	// A navigation bar at the side takes nothing from the page's height.
	const side = captured('opera-105-page-bar-top.xml').replace(/(navigation_bar_frame"[^>]*bounds=")\[0,1184\]\[720,1280\]/, '$1[624,145][720,1184]');
	assert.notEqual(side, captured('opera-105-page-bar-top.xml'));
	assert.deepEqual(pageView(parseHierarchy(side), 'com.opera.browser'), { left: 0, top: 257, right: 720, bottom: 1070 });
	// Another browser's: not this one's page.
	assert.equal(pageView(parseHierarchy(captured('opera-105-page-bar-top.xml')), 'com.android.chrome'), null);
	// Its sheet over the page lists no container: no page view, and the sheet answered past with "Ho capito",
	// never "Scopri di più".
	const sheet = parseHierarchy(captured('opera-105-points-sheet.xml'));
	assert.equal(pageView(sheet, 'com.opera.browser'), null);
	const found = answerable(sheet, ['com.opera.browser', 'android']);
	assert.equal(found?.label, 'Ho capito');
	assert.equal(found?.context, 'Hai guadagnato: \uFFFC 40');
});

const OPERA_PKG = 'com.opera.browser';
const nightCard = () => captured('opera-105-night-mode-sheet.xml');

/** Opera's screens one after another, the last one staying, and the keys pressed. */
function operaShowing(...screens: string[]) {
	const keys: (string | number)[] = [];
	return {
		keys,
		ui: {
			browser: 'opera',
			pkg: OPERA_PKG,
			tree: async () => parseHierarchy(screens.length > 1 ? screens.shift()! : screens[0]),
			sleep: async () => {},
			e: { keyevent: async (key: string | number) => void keys.push(key) }
		} as unknown as Parameters<typeof closeOffer>[0]
	};
}

test("Opera's offer of night mode hides the page and has no button that declines: put away with Back, once, and said", async () => {
	const night = nightCard();
	const nodes = parseHierarchy(night);
	assert.equal(pageView(nodes, OPERA_PKG), null);
	assert.equal(ownDialog(nodes, OPERA_PKG), null);
	assert.equal(answerable(nodes, [OPERA_PKG, 'android']), null, '"Provala" would turn it on, "Ulteriori informazioni" opens its settings');
	assert.equal(offerSheet(nodes, OPERA_PKG), 'Prova modalità notte');
	assert.equal(offerSheet(parseHierarchy(night.replace('Prova modalità notte', 'Try night mode')), OPERA_PKG), 'Try night mode');
	const seen = new Map<string, number>();
	const first = operaShowing(captured('opera-105-page-bar-top.xml'));
	assert.equal(await closeOffer(first.ui, nodes, seen), 'opera: its offer "Prova modalità notte" closed with Back');
	assert.deepEqual(first.keys, [4]);
	const again = operaShowing(captured('opera-105-page-bar-top.xml'));
	assert.match((await closeOffer(again.ui, nodes, seen))!, /closed with Back \(time 2 of this run\)$/);
});

test('a card over the page that is not known is left there, for the scenario to fail on', async () => {
	const night = nightCard();
	const unknown = night.replace('Prova modalità notte', 'Prova la nuova VPN');
	assert.notEqual(unknown, night);
	const nodes = parseHierarchy(unknown);
	assert.equal(pageView(nodes, OPERA_PKG), null);
	const { ui, keys } = operaShowing(unknown);
	assert.equal(await closeOffer(ui, nodes, new Map()), undefined);
	assert.deepEqual(keys, [], 'no Back: it would leave the page once the card is gone');
	// Nor the same words anywhere but in the browser's own sheet: on the page, or in another app.
	assert.equal(offerSheet(parseHierarchy(night.replaceAll('design_bottom_sheet', 'main_frame')), OPERA_PKG), null);
	assert.equal(offerSheet(parseHierarchy(night), 'com.android.chrome'), null);
	assert.equal(offerSheet(parseHierarchy(captured('opera-105-points-sheet.xml')), OPERA_PKG), null);
});

test("Opera's sheet about points is put away with Back only where its buttons are pushed off its foot", async () => {
	const large = captured('opera-105-points-sheet-large.xml');
	const nodes = parseHierarchy(large);
	assert.equal(pageView(nodes, OPERA_PKG), null);
	assert.equal(answerable(nodes, [OPERA_PKG, 'android']), null, 'no button of it shows');
	assert.equal(offerSheet(nodes, OPERA_PKG), 'Hai guadagnato punti!');
	const { ui, keys } = operaShowing(captured('opera-105-page-bar-top.xml'));
	assert.equal(await closeOffer(ui, nodes, new Map()), 'opera: its offer "Hai guadagnato punti!" closed with Back');
	assert.deepEqual(keys, [4]);
});

test('an offer that Back does not close, or that comes a fourth time, is not taken for closed', async () => {
	const night = nightCard();
	const stays = operaShowing(night);
	assert.equal(await closeOffer(stays.ui, parseHierarchy(night), new Map()), undefined);
	const { ui, keys } = operaShowing(captured('opera-105-page-bar-top.xml'));
	assert.equal(await closeOffer(ui, parseHierarchy(night), new Map([['Prova modalità notte', 3]])), undefined);
	assert.deepEqual(keys, []);
});

test("the close button of the browser's own tab answers no question", () => {
	const tablet = captured('opera-105-tablet-tab.xml');
	const nodes = parseHierarchy(tablet);
	assert.ok(nodes.some((n) => n.id === 'com.opera.browser:id/close_button' && n.desc === 'Chiudi'));
	assert.equal(answerable(nodes, [OPERA_PKG, 'android']), null);
	// A question over the page is still closed by its own, the tab's in the same tree.
	const card = '<android.widget.ImageView package="com.opera.browser" class="android.widget.ImageView" text="" content-desc="Chiudi" resource-id="com.opera.browser:id/close_button" clickable="true" bounds="[1080,900][1160,980]" />';
	const asked = answerable(parseHierarchy(tablet.replace(/<\/hierarchy>\s*$/, `${card}</hierarchy>`)), [OPERA_PKG, 'android']);
	assert.deepEqual(asked?.node.bounds, { left: 1080, top: 900, right: 1160, bottom: 980 });
	// Also one drawn over the strip: the tab's own are those inside it, not those at its place.
	const over = card.replace('[1080,900][1160,980]', '[1080,150][1160,220]');
	assert.equal(answerable(parseHierarchy(tablet.replace(/<\/hierarchy>\s*$/, `${over}</hierarchy>`)), [OPERA_PKG, 'android'])?.node.bounds.top, 150);
});

test("Opera's page menu is the one opened, by its one button, and names the desktop site its own way", () => {
	for (const screen of ['opera-105-page-bar-top.xml', 'opera-105-page-bar-bottom.xml', 'opera-105-tablet-tab.xml']) {
		const buttons = named(parseHierarchy(captured(screen)), javaPattern(MENU_LABEL));
		assert.deepEqual(buttons.map((n) => n.desc), ['Menu della pagina con funzioni di condivisione, traduzione e altro'], screen);
	}
	// `desktop_site` in the pinned APK, on `page_menu_desktop_site`.
	for (const name of ['Disposizione desktop', 'Desktop layout']) assert.match(name, DESKTOP_SITE);
	assert.doesNotMatch('Impostazioni desktop', DESKTOP_SITE);
});

test("answering declines the browser's question, never the page's buttons", () => {
	const found = answerable(parseHierarchy(CHROME), ['com.android.chrome']);
	assert.equal(found?.label, 'Never');
	assert.equal(found?.context, 'Save password?');
	assert.equal(answerable(parseHierarchy(FIREFOX), ['org.mozilla.firefox']), null);
});

test('declining comes before going past', () => {
	const xml = `<hierarchy><node class="android.widget.Button" text="OK" package="android" bounds="[0,0][10,10]"/><node class="android.widget.Button" text="Don't allow" package="android" bounds="[0,20][10,30]"/></hierarchy>`;
	assert.equal(answerable(parseHierarchy(xml), ['android'])?.label, "Don't allow");
});

test('in Italian, as the pinned APKs word them, declining still comes before going past', () => {
	const buttons = (...texts: string[]) =>
		`<hierarchy>${texts.map((t, i) => `<node class="android.widget.Button" text="${t}" package="android" bounds="[0,${i * 20}][10,${i * 20 + 10}]"/>`).join('')}</hierarchy>`;
	assert.equal(answerable(parseHierarchy(buttons('Continua', 'Non adesso')), ['android'])?.label, 'Non adesso');
	assert.equal(answerable(parseHierarchy(buttons('Ok', 'Non consentire')), ['android'])?.label, 'Non consentire');
	assert.equal(answerable(parseHierarchy(buttons('Accetta', 'No, grazie')), ['android'])?.label, 'No, grazie');
	assert.equal(answerable(parseHierarchy(buttons('Più tardi')), ['android'])?.label, 'Più tardi');
	// What accepts an offer is never pressed, in either language.
	assert.equal(answerable(parseHierarchy(buttons('Consenti', 'Traduci')), ['android']), null);
});

test('windows other than the page, and sheets inside the browser', () => {
	const windows = [
		{ packageName: 'com.android.chrome', rect: { left: 0, top: 0, right: 1080, bottom: 2340 } },
		{ packageName: 'com.android.systemui', rect: { left: 0, top: 0, right: 1080, bottom: 120 } },
		{ packageName: 'com.google.android.inputmethod.latin', rect: { left: 0, top: 1500, right: 1080, bottom: 2340 } },
		{ packageName: 'com.android.chrome', rect: { left: 100, top: 800, right: 980, bottom: 1400 } },
		{ packageName: 'com.google.android.permissioncontroller', rect: { left: 0, top: 1600, right: 1080, bottom: 2340 } }
	];
	assert.deepEqual(otherWindows(windows, 'com.android.chrome'), [
		'com.android.chrome [100,800][980,1400]',
		'com.google.android.permissioncontroller [0,1600][1080,2340]'
	]);
	assert.deepEqual(sheets(parseHierarchy(CHROME), 'com.android.chrome'), ['com.android.chrome message_banner']);
	// Opera's place for snackbars is there from its start, empty: a window once it holds one.
	const bar = (inside: string) =>
		parseHierarchy(`<hierarchy><node class="android.view.ViewGroup" resource-id="com.opera.browser:id/snackbar_container" package="com.opera.browser" bounds="[0,145][720,1184]">${inside}</node></hierarchy>`);
	assert.deepEqual(sheets(bar(''), 'com.opera.browser'), []);
	const said = '<node class="android.widget.TextView" text="Scheda chiusa" package="com.opera.browser" bounds="[0,1100][720,1184]"/>';
	assert.deepEqual(sheets(bar(said), 'com.opera.browser'), ['com.opera.browser snackbar_container']);
	// A tablet's toolbar has its sign-in button on every page: no sheet. The picker it opens is one.
	const tablet = (id: string) =>
		parseHierarchy(`<hierarchy><node class="android.widget.ImageButton" resource-id="com.android.chrome:id/${id}" package="com.android.chrome" bounds="[1630,140][1715,225]"/></hierarchy>`);
	assert.deepEqual(sheets(tablet('signin_button'), 'com.android.chrome'), []);
	assert.deepEqual(sheets(tablet('signin_promo_view_container'), 'com.android.chrome'), ['com.android.chrome signin_promo_view_container']);
});

test("a package's task and its windowing mode", () => {
	const dump = `  * Task{8a1b2c3 #41 type=standard A=10123:com.android.chrome U=0 visible=true visibleRequested=true mode=freeform translucent=false sz=1}
  * Task{7f00aa1 #40 type=home I=com.google.android.apps.nexuslauncher/.NexusLauncherActivity U=0 visible=false mode=fullscreen}`;
	assert.deepEqual(taskOf(dump, 'com.android.chrome'), { id: 41, mode: 'freeform' });
	assert.equal(taskOf(dump, 'org.mozilla.firefox'), null);
});

test("the Window Manager Shell's commands from its help", () => {
	const help = 'Window Manager Shell commands:\n  splitscreen\n  desktopmode\n  help\n      Print this help text.\n  <no arguments provided>\n';
	assert.deepEqual([...shellCommands(help)], ['splitscreen', 'desktopmode', 'help']);
});

test('driver errors: a dead browser is DeviceDied, a navigation is an unload', () => {
	assert.ok(classify(Error('chrome not reachable'), 'x') instanceof DeviceDied);
	assert.ok(classify(Error('invalid session id'), 'x') instanceof DeviceDied);
	assert.ok(!(classify(Error('javascript error: boom'), 'x') instanceof DeviceDied));
	assert.ok(isUnloaded(Error('javascript error: Execution context was destroyed')));
	assert.ok(isUnloaded(Error('__ci is not ready')));
	assert.ok(!isUnloaded(Error('javascript error: boom')));
});

test('a menu item\'s checked state, from its own row', () => {
	const xml = `<hierarchy>
<node class="android.widget.TextView" text="Desktop site" package="com.android.chrome" bounds="[40,800][700,900]"/>
<node class="android.widget.CheckBox" text="" checkable="true" checked="true" package="com.android.chrome" bounds="[900,810][1000,890]"/>
<node class="android.widget.TextView" text="Settings" package="com.android.chrome" bounds="[40,900][700,1000]"/></hierarchy>`;
	const nodes = parseHierarchy(xml);
	assert.equal(checkedState(nodes, nodes[0]), true);
	assert.equal(checkedState(nodes, nodes[2]), null);
});

test('where the address bar is', () => {
	const bar = addressBar(parseHierarchy(CHROME), 'com.android.chrome');
	assert.equal(bar?.id, 'com.android.chrome:id/url_bar');
	assert.equal(barPosition(bar!.bounds, 2340), 'top');
	assert.equal(barPosition({ left: 0, top: 2100, right: 1080, bottom: 2240 }, 2340), 'bottom');
	assert.equal(addressBar(parseHierarchy(FIREFOX), 'org.mozilla.firefox')?.id, 'org.mozilla.firefox:id/toolbar');
});

test("the hinge angle from the emulator console's echo, not the 0 in its name", () => {
	assert.equal(hingeAngle('hinge-angle0 = 180.000000\r\nOK\r\n'), 180);
	assert.equal(hingeAngle('hinge-angle0 = 90.500000\nOK'), 90.5);
	assert.equal(hingeAngle('hinge-angle0 = 0.000000\nOK'), 0);
	assert.throws(() => hingeAngle('KO: unknown sensor name'), /No hinge angle/);
});

// Firefox 162's menu, modelled on its source (MenuFragment, MenuDialogBottomSheet, android-components'
// Menu), not captured from a run: a Compose bottom sheet whose drag handle scrolls too, and a
// LazyColumn that composes only the rows on screen (Settings is further down, not in the dump).
const FIREFOX_MENU = `<hierarchy rotation="1"><node class="android.widget.FrameLayout" package="org.mozilla.firefox" bounds="[0,0][1280,720]">
<node class="android.view.View" package="org.mozilla.firefox" scrollable="true" bounds="[300,40][980,70]"><node class="android.widget.Button" content-desc="Close menu" package="org.mozilla.firefox" clickable="true" bounds="[600,44][680,66]"/></node>
<node class="android.view.View" package="org.mozilla.firefox" scrollable="true" bounds="[300,80][980,720]">
<node class="android.view.View" package="org.mozilla.firefox" text="Bookmark this page" clickable="true" bounds="[320,90][960,150]"/>
<node class="android.view.View" package="org.mozilla.firefox" text="Desktop site, Off" clickable="true" bounds="[320,160][960,220]"/>
<node class="android.view.View" package="org.mozilla.firefox" text="Sign in, Sync passwords, tabs, and more" clickable="true" bounds="[320,600][960,700]"/>
</node></node>
<node class="android.webkit.WebView" package="org.mozilla.firefox" scrollable="true" bounds="[0,0][1280,720]"><node class="android.view.View" text="Settings" package="org.mozilla.firefox" scrollable="true" bounds="[0,0][100,100]"/></node></hierarchy>`;

test("the browser's own scrolling lists, the one holding the most controls first, never the page's", () => {
	const nodes = parseHierarchy(FIREFOX_MENU);
	assert.deepEqual(
		scrollables(nodes, 'org.mozilla.firefox').map((n) => n.bounds),
		[
			{ left: 300, top: 80, right: 980, bottom: 720 },
			{ left: 300, top: 40, right: 980, bottom: 70 }
		]
	);
});

// Firefox 115 to 136's menu, modelled on android-components' BrowserMenu (a focusable PopupWindow
// holding a RecyclerView, Settings last), with every window dumped (`enableMultiWindows`): the
// browser's window under it, whose layout around the page scrolls and holds nothing named, and the
// status bar's notification list, another app's and larger than the menu.
const LEGACY_MENU = `<hierarchy rotation="0">
<node class="android.widget.FrameLayout" package="com.android.systemui" bounds="[0,0][720,1280]">
<node class="android.widget.ScrollView" package="com.android.systemui" scrollable="true" bounds="[0,0][720,1200]"><node class="android.widget.TextView" package="com.android.systemui" text="Serial console enabled" bounds="[0,10][720,60]"/></node></node>
<node class="android.widget.FrameLayout" package="org.mozilla.firefox" bounds="[0,0][720,1280]">
<node class="androidx.swiperefreshlayout.widget.SwipeRefreshLayout" resource-id="org.mozilla.firefox:id/swipeRefresh" package="org.mozilla.firefox" scrollable="true" bounds="[0,112][720,1280]">
<node class="android.view.View" resource-id="org.mozilla.firefox:id/engineView" package="org.mozilla.firefox" bounds="[0,112][720,1280]"><node class="android.view.View" text="Avanti" package="org.mozilla.firefox" bounds="[40,300][680,380]"/></node></node></node>
<node class="android.widget.FrameLayout" package="org.mozilla.firefox" bounds="[300,40][710,1240]">
<node class="androidx.recyclerview.widget.RecyclerView" resource-id="org.mozilla.firefox:id/mozac_browser_menu_recyclerView" package="org.mozilla.firefox" scrollable="true" bounds="[300,40][710,1240]">
<node class="android.widget.TextView" package="org.mozilla.firefox" text="New tab" clickable="true" bounds="[300,140][710,240]"/>
<node class="android.widget.TextView" package="org.mozilla.firefox" text="Add to Home screen" clickable="true" bounds="[300,1140][710,1240]"/>
</node></node></hierarchy>`;

test("a popup menu's list is the one scrolled: not another app's, not the empty layout behind it", () => {
	const nodes = parseHierarchy(LEGACY_MENU);
	const lists = scrollables(nodes, 'org.mozilla.firefox');
	assert.deepEqual(
		lists.map((n) => n.id),
		['org.mozilla.firefox:id/mozac_browser_menu_recyclerView']
	);
	// Without the package, the status bar's list (larger) would still come after the menu's two items.
	assert.equal(scrollables(nodes)[0].id, 'org.mozilla.firefox:id/mozac_browser_menu_recyclerView');
	// Each node knows the node it sits in.
	const item = nodes.find((n) => n.text === 'New tab')!;
	assert.equal(nodes[item.parent!].id, 'org.mozilla.firefox:id/mozac_browser_menu_recyclerView');
});

/** A captured dump in ./fixtures (see each file's first line for where it was taken). */
const captured = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');

test("a page view kept for a tree that leaves the browser's window out, only while it is in front", () => {
	// Android 9, Firefox in front with its page on the screen: the tree lists System UI's nodes alone.
	const nodes = parseHierarchy(captured('firefox-136-tree-without-browser.xml'));
	const firefox = 'org.mozilla.firefox';
	const last = { left: 0, top: 260, right: 720, bottom: 1184 };
	assert.equal(pageView(nodes, firefox), null);
	assert.deepEqual(keptPageView(nodes, firefox, firefox, last), last);
	// Not with another app in front, nor without a place it stood before.
	assert.equal(keptPageView(nodes, firefox, 'com.android.settings', last), null);
	assert.equal(keptPageView(nodes, firefox, null, last), null);
	assert.equal(keptPageView(nodes, firefox, firefox, undefined), null);
	// Not where the browser's window is listed: a page view it lacks is its own to say.
	const listed = parseHierarchy(captured('firefox-136-menu-end.xml'));
	assert.equal(keptPageView(listed, firefox, firefox, last), null);
	// An empty tree, as Android 9 gave once too: kept.
	assert.deepEqual(keptPageView([], firefox, firefox, last), last);
	// Not with anything listed over the swipe's stretch: the shade, a dialog of the system's or another app's.
	const over = (pkg: string, id: string, bounds: string) =>
		parseHierarchy(`<hierarchy><node package="${pkg}" class="android.widget.FrameLayout" resource-id="${id}" bounds="${bounds}" /></hierarchy>`);
	for (const extra of [
		over('com.android.systemui', 'com.android.systemui:id/notification_panel', '[0,0][720,1280]'),
		over('android', 'android:id/aerr_wait', '[60,500][660,800]'),
		over('com.android.packageinstaller', 'com.android.packageinstaller:id/dialog_container', '[60,500][660,900]')
	])
		assert.equal(keptPageView([...nodes, ...extra], firefox, firefox, last), null);
});

test("Firefox 115's menu list never says it scrolls, and is still scrolled (a captured dump)", () => {
	const nodes = parseHierarchy(captured('firefox-115-menu-landscape.xml'));
	assert.deepEqual(scrollables(nodes, 'org.mozilla.firefox'), []);
	const found = lists(nodes, 'org.mozilla.firefox');
	assert.deepEqual(
		found.map((n) => [n.id, n.cls]),
		[['org.mozilla.firefox:id/mozac_browser_menu_recyclerView', 'androidx.recyclerview.widget.RecyclerView']]
	);
	// Run off the bottom of the landscape screen: Settings is under the last row shown, where no
	// scroll reaches (browserUi.ts `withMenuUpright`).
	assert.equal(found[0].bounds.bottom, 720);
	assert.equal(named(nodes, javaPattern('(?i)^(settings|impostazioni)$')).length, 0);
	assert.ok(named(nodes, /^add to shortcuts$/i)[0].bounds.bottom >= 720);
	// Its desktop site item is a switch of its own, which says whether it is on.
	const desktop = named(nodes, /^desktop site$/i)[0];
	assert.equal(checkedState(nodes, desktop), false);
});

test("Chrome 159's desktop site item says its state only in its description (a captured dump)", () => {
	const nodes = parseHierarchy(captured('chrome-159-menu-desktop-site.xml'));
	const desktop = named(nodes, /^sito desktop$/i)[0];
	// Off: the description is the tap's action, to turn it on.
	assert.equal(desktop.desc, 'Attiva Richiedi sito desktop');
	assert.equal(checkedState(nodes, desktop), false);
	// On, as the same item says it then (modelled, not captured), in Italian and in English.
	const on = parseHierarchy(captured('chrome-159-menu-desktop-site.xml').replace('Attiva Richiedi', 'Disattiva Richiedi'));
	assert.equal(checkedState(on, named(on, /^sito desktop$/i)[0]), true);
	const english = parseHierarchy(
		captured('chrome-159-menu-desktop-site.xml').replace('text="Sito desktop" content-desc="Attiva Richiedi sito desktop"', 'text="Desktop site" content-desc="Turn off Request desktop site"')
	);
	assert.equal(checkedState(english, named(english, /^desktop site$/i)[0]), true);
	// A description that says neither leaves it unknown.
	const silent = parseHierarchy(captured('chrome-159-menu-desktop-site.xml').replace('Attiva Richiedi sito desktop', 'Sito desktop'));
	assert.equal(checkedState(silent, named(silent, /^sito desktop$/i)[0]), null);
});

test("Firefox 152's desktop site item says its state in its tag (a captured dump, a tablet where it is on)", () => {
	const xml = captured('firefox-152-menu-desktop-site-on.xml');
	const nodes = parseHierarchy(xml);
	const found = reachable(nodes, DESKTOP_SITE, 'org.mozilla.firefox');
	assert.deepEqual(found.map((n) => [n.desc, n.id]), [['Sito desktop Attiva', 'mainMenu.desktop.site.on']]);
	assert.equal(checkedState(nodes, found[0]), true);
	// Off, as the tag would say it then (the tag modelled, not captured; Firefox's Italian word for off,
	// "Disattivata", is one word too, browser_feature_desktop_site_off).
	const off = parseHierarchy(xml.replace('mainMenu.desktop.site.on', 'mainMenu.desktop.site.off'));
	assert.equal(checkedState(off, reachable(off, DESKTOP_SITE, 'org.mozilla.firefox')[0]), false);
	// The name alone, as Chrome writes it, still matches; a longer phrase does not.
	assert.ok(DESKTOP_SITE.test('Sito desktop'));
	assert.ok(!DESKTOP_SITE.test('Attiva Richiedi sito desktop'));
	assert.ok(!DESKTOP_SITE.test('Sito desktop per tutti i siti web'));
});

test("Android 10's one-time explanation of its dark theme, and its OK alone (a captured dump)", () => {
	const xml = captured('android-29-dark-theme-explained.xml');
	const ok = darkThemeExplained(parseHierarchy(xml));
	assert.equal(ok?.id, 'android:id/button1');
	assert.equal(ok?.text, 'OK');
	assert.deepEqual(ok?.bounds, { left: 811, top: 557, right: 955, bottom: 643 });
	// Not another app's dialog, not one with a switch still in sight, not one without its message.
	assert.equal(darkThemeExplained(parseHierarchy(xml), 'com.android.chrome'), undefined);
	const withSwitch = xml.replace('</hierarchy>', '<node class="android.widget.Switch" package="com.android.settings" checkable="true" bounds="[900,300][980,360]"/></hierarchy>');
	assert.equal(darkThemeExplained(parseHierarchy(withSwitch)), undefined);
	assert.equal(darkThemeExplained(parseHierarchy(xml.replace('resource-id="android:id/message"', ''))), undefined);
});

test('a list by its class or id alone; one that says it scrolls comes first', () => {
	// The captured dump's list, with its id or its class taken away (modelled, not captured).
	const xml = captured('firefox-115-menu-landscape.xml');
	const byClass = parseHierarchy(xml.replace(' resource-id="org.mozilla.firefox:id/mozac_browser_menu_recyclerView"', ''));
	assert.deepEqual(lists(byClass, 'org.mozilla.firefox').map((n) => n.cls), ['androidx.recyclerview.widget.RecyclerView']);
	const byId = parseHierarchy(xml.replace(/class="androidx\.recyclerview\.widget\.RecyclerView"/, 'class="android.view.ViewGroup"'));
	assert.deepEqual(lists(byId, 'org.mozilla.firefox').map((n) => n.id), ['org.mozilla.firefox:id/mozac_browser_menu_recyclerView']);
	assert.equal(lists(parseHierarchy(LEGACY_MENU), 'org.mozilla.firefox').length, 1);
});

test("the tabs Firefox says are open, from its toolbar's tab counter", () => {
	// As Firefox 162 describes it (CI run 50965071702's kept screens, the API 28 emulator's too).
	const counter = (desc: string, pkg = 'org.mozilla.firefox') =>
		parseHierarchy(`<hierarchy><node class="android.view.View" resource-id="TabCounterTestTags.tabCounter" content-desc="${desc}" package="${pkg}" bounds="[2674,156][2755,250]"/></hierarchy>`);
	assert.equal(tabsOpen(counter('Non-private Tabs Open: 13. Tap to switch tabs.'), 'org.mozilla.firefox'), 13);
	assert.equal(tabsOpen(counter('Non-private Tabs Open: 1. Tap to switch tabs.'), 'org.mozilla.firefox'), 1);
	// In Italian, the emulators' language: Firefox 152 with two tabs, as dumped on API 34.
	assert.equal(tabsOpen(parseHierarchy(captured('firefox-152-two-tabs.xml')), 'org.mozilla.firefox'), 2);
	assert.equal(tabsOpen(counter('Schede aperte: 13. Tocca per cambiare scheda.'), 'org.mozilla.firefox'), 13);
	// As Firefox 115 to 128 word it.
	assert.equal(tabsOpen(counter('Aperte 7 schede. Tocca per cambiare scheda.'), 'org.mozilla.firefox'), 7);
	assert.equal(tabsOpen(counter('7 open tabs. Tap to switch tabs.'), 'org.mozilla.firefox'), 7);
	assert.equal(tabsOpen(counter('Tabs Open: 3', 'com.android.chrome'), 'org.mozilla.firefox'), null);
	assert.equal(tabsOpen(parseHierarchy(LEGACY_MENU), 'org.mozilla.firefox'), null);
});

test("a dialog of the browser's own hides the page: Firefox 162's long-press menu (a captured dump)", () => {
	const nodes = parseHierarchy(captured('firefox-162-link-menu.xml'));
	// The browser's window is not in the dump while its dialog is up: no page view at all.
	assert.equal(pageView(nodes, 'org.mozilla.firefox'), null);
	assert.deepEqual(ownDialog(nodes, 'org.mozilla.firefox')?.slice(1, 3), ['Open link in new tab', 'Open link in private tab']);
	// Not with the page's view there, nor for another app's dialog.
	assert.equal(ownDialog(parseHierarchy(FIREFOX), 'org.mozilla.firefox'), null);
	assert.equal(ownDialog(nodes, 'com.android.chrome'), null);
});

test("a preference's switch, in its row though level with neither its title nor its summary", () => {
	// Modelled on AndroidX Preference's layout (a tappable row: title, summary, and the switch in its
	// widget frame), not captured from a run: a long summary puts the switch below the title's bottom.
	const xml = `<hierarchy><node class="androidx.recyclerview.widget.RecyclerView" package="org.mozilla.firefox" bounds="[0,200][720,1280]">
<node class="android.widget.LinearLayout" package="org.mozilla.firefox" clickable="true" bounds="[0,200][720,420]">
<node class="android.widget.RelativeLayout" package="org.mozilla.firefox" bounds="[40,210][560,410]">
<node class="android.widget.TextView" resource-id="android:id/title" text="Automatic font sizing" package="org.mozilla.firefox" bounds="[40,210][560,260]"/>
<node class="android.widget.TextView" resource-id="android:id/summary" text="Font size will match your Android settings. Disable to manage font size here." package="org.mozilla.firefox" bounds="[40,260][560,410]"/></node>
<node class="android.widget.LinearLayout" resource-id="android:id/widget_frame" package="org.mozilla.firefox" bounds="[580,200][700,420]">
<node class="android.widget.Switch" resource-id="org.mozilla.firefox:id/switch_widget" checkable="true" checked="false" package="org.mozilla.firefox" bounds="[600,280][680,340]"/></node></node>
<node class="android.widget.LinearLayout" package="org.mozilla.firefox" clickable="true" bounds="[0,420][720,560]">
<node class="android.widget.TextView" text="Zoom on all websites" package="org.mozilla.firefox" bounds="[40,430][560,480]"/>
<node class="android.widget.Switch" checkable="true" checked="true" package="org.mozilla.firefox" bounds="[600,460][680,520]"/></node></node></hierarchy>`;
	const nodes = parseHierarchy(xml);
	assert.equal(checkedState(nodes, nodes.find((n) => n.text === 'Automatic font sizing')!), false);
	assert.equal(checkedState(nodes, nodes.find((n) => n.text === 'Zoom on all websites')!), true);
	// With no tappable row around the label, a switch elsewhere in its container is not its own.
	const loose = parseHierarchy(`<hierarchy><node class="android.widget.LinearLayout" package="org.mozilla.firefox" bounds="[0,200][720,600]">
<node class="android.widget.TextView" text="Automatic font sizing" package="org.mozilla.firefox" bounds="[40,210][560,260]"/>
<node class="android.widget.Switch" checkable="true" checked="true" package="org.mozilla.firefox" bounds="[600,500][680,560]"/></node></hierarchy>`);
	assert.equal(checkedState(loose, loose[1]), null);
});

// The system's ANR dialog, modelled on AOSP's app_anr_dialog layout (ids aerr_close and aerr_wait)
// with the texts CI run 50856409011 showed ("Pixel Launcher isn't responding | Close app | Wait");
// the nesting and bounds are invented. Replace with the dump `unblock` keeps on the next one
// (`not-responding-<n>-screen.xml`).
const ANR = (app: string) => `<hierarchy><node class="android.widget.FrameLayout" package="android" bounds="[100,800][980,1400]">
<node class="android.widget.TextView" resource-id="android:id/alertTitle" text="${app} isn't responding" package="android" bounds="[140,840][940,900]"/>
<node class="android.widget.Button" resource-id="android:id/aerr_close" text="Close app" package="android" clickable="true" bounds="[140,1000][940,1100]"/>
<node class="android.widget.Button" resource-id="android:id/aerr_wait" text="Wait" package="android" clickable="true" bounds="[140,1120][940,1220]"/>
</node></hierarchy>`;

test('the system\'s "isn\'t responding" dialog: another app closed; the browser, the launcher and System UI waited on', () => {
	// Closed, the launcher came back to the front over the browser just started (CI run 51320866412).
	const launcher = notResponding(parseHierarchy(ANR('Pixel Launcher')), ['firefox']);
	assert.equal(launcher?.node.text, 'Wait');
	assert.equal(launcher?.title, "Pixel Launcher isn't responding");
	assert.equal(notResponding(parseHierarchy(ANR('System UI')), ['firefox'])?.node.text, 'Wait');
	assert.equal(notResponding(parseHierarchy(ANR('Gmail')), ['firefox'])?.node.text, 'Close app');
	assert.equal(notResponding(parseHierarchy(ANR('Firefox')), ['firefox'])?.node.text, 'Wait');
	assert.equal(notResponding(parseHierarchy(ANR('Chrome')), ['chrome', 'Chrome'])?.node.text, 'Wait');
	assert.equal(notResponding(parseHierarchy(LEGACY_MENU), ['firefox']), null);
	// In Italian, with API 28's framework and System UI words: System UI is "UI sistema".
	const italian = (app: string) =>
		ANR(app).replace(`${app} isn't responding`, `L'app ${app} non risponde`).replace('"Close app"', '"Chiudi app"').replace('"Wait"', '"Attendi"');
	// As API 28 to 35 name System UI, and as 36 and 37 do.
	for (const bars of ['UI sistema', 'UI di sistema']) assert.equal(notResponding(parseHierarchy(italian(bars)), ['firefox'])?.node.text, 'Attendi', bars);
	// The Pixel Launcher's name on Android 15 (CI run 53030168855).
	assert.equal(notResponding(parseHierarchy(italian('Avvio app Pixel')), ['firefox'])?.node.text, 'Attendi');
	assert.equal(notResponding(parseHierarchy(italian('Gmail')), ['firefox'])?.node.text, 'Chiudi app');
});

test("the system's own dialogs in Italian, as dumped on API 34: its launcher waited on, a stopped app closed", () => {
	const launcher = notResponding(parseHierarchy(captured('android-34-launcher-not-responding.xml')), ['firefox']);
	assert.deepEqual([launcher?.title, launcher?.node.text, launcher?.crashed], ["L'app Avvio app Pixel non risponde", 'Attendi', false]);
	const settings = notResponding(parseHierarchy(captured('android-34-settings-stopped.xml')), ['firefox']);
	assert.deepEqual([settings?.title, settings?.node.text, settings?.crashed], ["L'app Impostazioni si è interrotta", 'Chiudi app', true]);
});

// Firefox 136's menu on a turned 1080×2340 phone, bar at the bottom, text 1.15 (android-34-phone-firefox-2),
// dumped by hand on a local API 34 emulator: its list scrolled so that Settings sits under the row of
// Back | Forward | Share | Refresh the menu keeps over the list's bottom, then scrolled to its end.
test("an item under Firefox's pinned menu row is not reachable until scrolled clear of it", () => {
	const settings = javaPattern('(?i)^(settings|impostazioni)$');
	const under = parseHierarchy(captured('firefox-136-menu-under-row.xml'));
	// The dump places the row and its title under the pinned row: their middles are on Share and Forward.
	assert.deepEqual(
		named(under, settings).map((n) => coveredBy(under, n.bounds, 'org.mozilla.firefox')?.desc),
		['Share', 'Forward']
	);
	assert.deepEqual(reachable(under, settings, 'org.mozilla.firefox'), []);
	// Items clear of the row stay reachable, a row's own title and switch never cover it.
	assert.equal(reachable(under, /^print$/i, 'org.mozilla.firefox')[0]?.desc, 'Print');
	const end = parseHierarchy(captured('firefox-136-menu-end.xml'));
	assert.equal(reachable(end, settings, 'org.mozilla.firefox')[0]?.desc, 'Settings');
	// Another app's control is not the browser's to cover its items, nor are another app's items its own.
	assert.deepEqual(named(under, settings).map((n) => coveredBy(under, n.bounds, 'com.android.chrome')), [undefined, undefined]);
	assert.deepEqual(reachable(under, settings, 'com.android.chrome'), []);
});

// Firefox's menu popup over its toolbar, all windows dumped: android-33-phone-firefox-3, CI run 51976516744.
test("Firefox's toolbar under its menu popup covers none of the menu's items; the popup covers what is under it", () => {
	const nodes = parseHierarchy(captured('firefox-menu-over-toolbar.xml'));
	const firefox = 'org.mozilla.firefox';
	// The windows, topmost first: the navigation bar, the status bar, the menu, Firefox's own window.
	const toolbar = nodes.find((n) => n.id.endsWith(':id/toolbar'));
	const refresh = nodes.find((n) => n.desc === 'Aggiorna');
	assert.deepEqual([refresh?.window, toolbar?.window], [2, 3]);
	// The toolbar's box holds the middles of Refresh and Forward, in the row at the menu's top: both reachable.
	assert.equal(reachable(nodes, javaPattern('(?i)^(reload|refresh|ricarica|aggiorna)$'), firefox)[0]?.desc, 'Aggiorna');
	assert.equal(reachable(nodes, javaPattern('(?i)^(forward|avanti)$'), firefox)[0]?.desc, 'Avanti');
	assert.equal(coveredBy(nodes, refresh!.bounds, firefox), undefined);
	// In the menu's own window the dump lists the pinned row over the list's first rows; it draws the row later
	// (its drawing order 16, Download's 2): the row covers Download's middle, Download covers none of the row.
	const download = nodes.find((n) => n.desc === 'Download');
	assert.equal(coveredBy(nodes, download!.bounds, firefox)?.desc, 'Condividi');
	// The other way round a window above still covers: a popup's row over a button of the window under it.
	const two = parseHierarchy(
		'<hierarchy><node package="p" bounds="[0,0][800,800]"><node package="p" clickable="true" content-desc="Row" bounds="[100,100][500,200]"/></node>' +
		'<node package="p" bounds="[0,0][800,800]"><node package="p" clickable="true" content-desc="Button" bounds="[250,120][650,180]"/></node></hierarchy>'
	);
	assert.equal(coveredBy(two, { left: 250, top: 120, right: 650, bottom: 180 }, 'p')?.desc, 'Row');
	assert.equal(coveredBy(two, { left: 100, top: 100, right: 500, bottom: 200 }, 'p'), undefined);
	// A box the dump does not list is judged against every window, as before: the toolbar covers it.
	assert.equal(coveredBy(nodes, { left: 131, top: 200, right: 169, bottom: 470 }, firefox)?.id, toolbar?.id);
});

test("a browser's bar that does not show yet is waited for, and its place is not taken for another", async () => {
	const watch = async (looks: ('top' | 'bottom' | undefined)[]) => {
		let now = 0;
		let i = 0;
		return barOnceShown(async () => looks[Math.min(i++, looks.length - 1)], async (ms) => void (now += ms), () => now);
	};
	assert.deepEqual(await watch(['bottom']), { at: 'bottom', ms: 0 });
	assert.deepEqual(await watch([undefined, undefined, 'top']), { at: 'top', ms: 1000 });
	assert.deepEqual(await watch([undefined]), { at: undefined, ms: 15_000 });
});

// Kept by the start of android-28-phone-chrome-3, text at twice its size, CI run 52878852159: the tap on the menu
// button landed on the notification, and the browser counted as not started.
test('a button of the browser under a notification of Android\'s is not reachable until that is gone', () => {
	const nodes = parseHierarchy(captured('android-28-notice-over-toolbar.xml'));
	const chrome = 'com.android.chrome';
	const button = nodes.find((n) => n.id === `${chrome}:id/menu_button`)!;
	assert.deepEqual(noticeOver(nodes, button.bounds)?.bounds, { left: 14, top: 108, right: 1426, bottom: 634 });
	assert.deepEqual(reachable(nodes, javaPattern(MENU_LABEL), chrome), []);
	// What the notification leaves free is reachable, and so is the button with only the status bar above it.
	assert.equal(noticeOver(nodes, { left: 0, top: 700, right: 1440, bottom: 900 }), undefined);
	const gone = nodes.map((n) => (n.id.endsWith(':id/notification_stack_scroller') ? { ...n, id: '' } : n));
	assert.equal(reachable(gone, javaPattern(MENU_LABEL), chrome)[0]?.id, button.id);
});

test('the system\'s "keeps stopping" dialog: another app\'s closed, the browser\'s own left as its failure', () => {
	// Kept by the start of android-34-phone-firefox-2 on a local API 34 emulator: Bluetooth crashed over Firefox.
	const crash = notResponding(parseHierarchy(captured('android-34-keeps-stopping.xml')), ['firefox']);
	assert.equal(crash?.node.text, 'Close app');
	assert.equal(crash?.node.id, 'android:id/aerr_close');
	assert.equal(crash?.title, 'Bluetooth keeps stopping');
	assert.equal(notResponding(parseHierarchy(captured('android-34-keeps-stopping.xml')), ['bluetooth']), null);
});

// Firefox 144 on: android-components' Compose toolbar, whose test tags are its resource ids.
const COMPOSE_TOOLBAR = (top: number) => `<hierarchy rotation="0"><node class="android.widget.FrameLayout" package="org.mozilla.firefox" bounds="[0,0][720,1280]">
<node class="android.view.View" resource-id="org.mozilla.firefox:id/engineView" package="org.mozilla.firefox" bounds="[0,${top === 0 ? 112 : 0}][720,${top === 0 ? 1280 : 1168}]"/>
<node class="android.view.View" package="org.mozilla.firefox" bounds="[0,${top}][720,${top + 112}]">
<node class="android.view.View" resource-id="ADDRESSBAR_URL_BOX" package="org.mozilla.firefox" bounds="[100,${top + 8}][560,${top + 104}]"><node class="android.widget.TextView" resource-id="ADDRESSBAR_URL" text="127.0.0.1" package="org.mozilla.firefox" bounds="[160,${top + 30}][500,${top + 80}]"/></node>
<node class="android.widget.Button" content-desc="More options" package="org.mozilla.firefox" bounds="[640,${top + 20}][710,${top + 90}]"/>
</node></node></hierarchy>`;

test("Firefox's Compose toolbar is found by its test tags, at the top or the bottom", () => {
	const top = addressBar(parseHierarchy(COMPOSE_TOOLBAR(0)), 'org.mozilla.firefox');
	assert.equal(top?.id, 'ADDRESSBAR_URL_BOX');
	assert.equal(barPosition(top!.bounds, 1280), 'top');
	const bottom = addressBar(parseHierarchy(COMPOSE_TOOLBAR(1168)), 'org.mozilla.firefox');
	assert.equal(barPosition(bottom!.bounds, 1280), 'bottom');
	// A page's own element named so is not the browser's bar.
	assert.equal(addressBar(parseHierarchy(`<hierarchy><node class="android.webkit.WebView" package="org.mozilla.firefox" bounds="[0,0][720,1280]"><node resource-id="ADDRESSBAR_URL_BOX" class="android.view.View" package="org.mozilla.firefox" bounds="[0,0][720,100]"/></node></hierarchy>`), 'org.mozilla.firefox'), undefined);
});

test('menu items by name: a merged Compose row by its title, never the page\'s text', () => {
	const nodes = parseHierarchy(FIREFOX_MENU);
	assert.equal(named(nodes, javaPattern('(?i)^(settings|impostazioni)$')).length, 0);
	assert.equal(named(nodes, /^(desktop site|sito desktop)$/i)[0]?.text, 'Desktop site, Off');
	assert.equal(named(nodes, javaPattern('(?i)^(sign in|accedi)$'))[0]?.bounds.top, 600);
	assert.equal(named(nodes, javaPattern('(?i)^close menu$'))[0]?.desc, 'Close menu');
});

test('a Java pattern for UiAutomator reads the same in JavaScript', () => {
	assert.ok(javaPattern('(?i)^(settings|impostazioni)$').test('Impostazioni'));
	assert.ok(!javaPattern('^(Settings)$').test('settings'));
	assert.ok(javaPattern('(?i)^(top|in alto)$').test('In alto'));
});

test("what the browser shows instead, for an item's error", () => {
	assert.deepEqual(shownNames(parseHierarchy(FIREFOX_MENU)), [
		'Close menu',
		'Bookmark this page',
		'Desktop site, Off',
		'Sign in, Sync passwords, tabs, and more'
	]);
});

// `dumpsys display`, cut down: a power controller's own `mDisplayId=0` before the logical displays.
const DISPLAYS = (base: string, override: string) => `DISPLAY POWER CONTROLLER (mDisplayId=0):
  mDisplayId=0
  mBaseDisplayInfo=nothing of a display
Logical Displays: size=2
  Display 0:
    mDisplayId=0
    mLayerStack=0
    mBaseDisplayInfo=DisplayInfo{"Built-in Screen", displayId 0", real 1080 x 2340, largest app 1080 x 2340, ${base}, state ON, installOrientation 0}
    mOverrideDisplayInfo=${override}
  Display 2:
    mDisplayId=2
    mBaseDisplayInfo=DisplayInfo{"Virtual", displayId 2", real 800 x 600, rotation 0, state ON}
    mOverrideDisplayInfo=DisplayInfo{"Virtual", displayId 2", real 600 x 800, rotation 3, state ON}
`;

test("the default display's rotation from `dumpsys display`, not another display's", () => {
	const turned = 'DisplayInfo{"Built-in Screen", displayId 0", real 2340 x 1080, largest app 2340 x 2340, rotation 1, state ON, installOrientation 0}';
	assert.equal(displayRotation(DISPLAYS('rotation 0', turned)), 1);
	// No override yet: the base display's own.
	assert.equal(displayRotation(DISPLAYS('rotation 0', 'null')), 0);
	assert.equal(displayRotation('Logical Displays: size=0'), null);
});

test("a foldable's shown physical display, for `screencap -d`, follows the default display", () => {
	const unfolded = 'DisplayInfo{"Built-in Screen", displayId 0", displayGroupId 0, real 2208 x 1840, uniqueId "local:4619827259835644672", app 2208 x 1840, rotation 0, state ON}';
	const folded = 'DisplayInfo{"Built-in Screen", displayId 0", displayGroupId 0, real 1080 x 2092, uniqueId "local:4619827551948147201", app 1080 x 2092, rotation 0, state ON}';
	assert.equal(defaultPhysicalDisplay(DISPLAYS('rotation 0, uniqueId "local:4619827259835644672"', unfolded)), '4619827259835644672');
	assert.equal(defaultPhysicalDisplay(DISPLAYS('rotation 0, uniqueId "local:4619827259835644672"', folded)), '4619827551948147201');
	// No override yet: the base display's own.
	assert.equal(defaultPhysicalDisplay(DISPLAYS('rotation 0, uniqueId "local:11"', 'null')), '11');
	assert.equal(defaultPhysicalDisplay(DISPLAYS('rotation 0', 'null')), null);
});

test("screencap's warning about several displays, written ahead of its image", () => {
	const warning = Buffer.concat([
		Buffer.from('[Warning] Multiple displays were found, but no display id was specified! Defaulting to the first display found.\n'),
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
	]);
	assert.equal(severalDisplays(warning), true);
	assert.equal(severalDisplays(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13])), false);
});

test('a list is scrolled in its middle, away from the navigation bar at its bottom edge', () => {
	assert.deepEqual(swipeArea({ left: 0, top: 1000, right: 1080, bottom: 2000 }), { left: 0, top: 1200, width: 1080, height: 600 });
});

test("Chrome's suggestions are listed over the page while its address bar is being edited, by their id", () => {
	// Chrome 159 with its address bar in edit mode (CI, android-32-phone-chrome), as Appium dumps it.
	assert.ok(parseHierarchy(captured('chrome-159-address-bar-editing.xml')).some((n) => n.id === `com.android.chrome:id/${SUGGESTIONS_ID}`));
});

test("Opera 105's welcome is gone past declining what it offers, a step at a time", () => {
	const step = (name: string) => welcomeStep(parseHierarchy(captured(`opera-105-welcome-${name}.xml`)), 'com.opera.browser')?.label;
	assert.equal(step('terms'), 'Next');
	// Its data consent: "Customize", never "Allow"; there everything deselected before "Confirm".
	assert.equal(step('consent'), 'Customize');
	assert.equal(step('collection'), 'Deselect all');
	assert.equal(step('collection-deselected'), 'Confirm');
	assert.equal(step('setup'), 'Start browsing');
	// Another browser's screen, or another package's "Next", is no step of Opera's welcome.
	assert.equal(welcomeStep(parseHierarchy(captured('opera-105-welcome-terms.xml')), 'com.android.chrome'), null);
	assert.equal(welcomeStep(parseHierarchy(CHROME), 'com.android.chrome'), null);
});

test("Opera 105's welcome in Italian, its captured screens given the words of Opera's own Italian resources", () => {
	const step = (name: string, from: string, to: string) => {
		const xml = captured(`opera-105-welcome-${name}.xml`);
		assert.ok(xml.includes(from), `${name} holds ${from}`);
		return welcomeStep(parseHierarchy(xml.replace(from, to)), 'com.opera.browser')?.label;
	};
	assert.equal(step('terms', 'text="Next"', 'text="Successivo"'), 'Successivo');
	assert.equal(step('terms', 'text="Next"', 'text="Avanti"'), 'Avanti');
	assert.equal(step('collection', 'content-desc="Deselect all"', 'content-desc="Deseleziona tutti"'), 'Deselect all');
	assert.equal(step('collection-deselected', 'content-desc="Select all"', 'content-desc="Seleziona tutti"'), 'Confirm');
	assert.equal(step('setup', 'text="Start browsing"', 'text="Inizia a navigare"'), 'Inizia a navigare');
});

test('the activity in front, from dumpsys, on API 28, 30 and 34', () => {
	// Opera30 locally; the launcher as android-34-phone-firefox-2 started behind it.
	assert.equal(resumedPackage('    mResumedActivity: ActivityRecord{c7b8069 u0 com.opera.browser/com.opera.android.startup.WelcomeActivity t10}'), 'com.opera.browser');
	// Real lines from local emulators just past boot (24 Dec): API 34 phone and tablet, API 28 tablet.
	assert.equal(resumedPackage(' topResumedActivity=ActivityRecord{c885e7d u0 com.android.settings/.FallbackHome t5}'), 'com.android.settings');
	assert.equal(resumedPackage(' topResumedActivity=ActivityRecord{8602cc3 u0 com.google.android.apps.nexuslauncher/.NexusLauncherActivity t7}'), 'com.google.android.apps.nexuslauncher');
	assert.equal(resumedPackage(' mResumedActivity: ActivityRecord{94a94ed u0 com.google.android.sdksetup/.DefaultActivity t4}'), 'com.google.android.sdksetup');
	assert.equal(resumedPackage('nothing resumed'), null);
});

test('a browser behind another app is brought forward after two looks agree, at most twice', () => {
	const firefox = 'org.mozilla.firefox';
	const launcher = 'com.google.android.apps.nexuslauncher';
	// One look is not enough: a slow start may still be drawing.
	assert.equal(bringForward([launcher], firefox, 0), false);
	assert.equal(bringForward([launcher, launcher], firefox, 0), true);
	// The browser in front at either look, or nothing read: left alone.
	assert.equal(bringForward([launcher, firefox], firefox, 0), false);
	assert.equal(bringForward([null, launcher], firefox, 0), false);
	// Twice at most.
	assert.equal(bringForward([launcher, launcher], firefox, 2), false);
});

test('a system dialog that keeps coming back ends the start, named', () => {
	const stuck = (title: string): Answer => ({ kind: 'not-responding', title, said: `android: "Attendi" to "${title}"` });
	const [launcher, bars] = [stuck("L'app Avvio app Pixel non risponde"), stuck("L'app UI sistema non risponde")];
	const next: Answer = { kind: 'question', said: 'firefox\'s welcome: "Avanti"' };
	// Answered in two looks: still waited on, however often in each.
	assert.equal(repeatedDialog([[launcher, launcher, launcher], [next], [launcher, launcher]]), null);
	// In a third: the start's failure, with the dialog's words.
	assert.equal(repeatedDialog([[launcher], [next, launcher], [], [launcher]]), "L'app Avvio app Pixel non risponde");
	// Different dialogs are counted apart, and a question answered three times is no such dialog.
	assert.equal(repeatedDialog([[launcher], [bars], [launcher]]), null);
	assert.equal(repeatedDialog([[next], [next], [next]]), null);
});

test("a text's edges count only strictly inside the page's view, where a clipped box ends", () => {
	const view = { left: 0, top: 100, right: 720, bottom: 1500 };
	assert.deepEqual(edgesShown({ left: 40, top: 300, right: 680, bottom: 400 }, view), { top: true, bottom: true });
	// Taller than the rest of the view: its top shows, its end lies below.
	assert.deepEqual(edgesShown({ left: 40, top: 1400, right: 680, bottom: 1700 }, view), { top: true, bottom: false });
	// Clipped by the view: the box ends exactly at its edges, which are not the text's.
	assert.deepEqual(edgesShown({ left: 40, top: 1470, right: 680, bottom: 1500 }, view), { top: true, bottom: false });
	assert.deepEqual(edgesShown({ left: 40, top: 100, right: 680, bottom: 160 }, view), { top: false, bottom: true });
	// Across the view only: cut at its right edge, or in no view at all.
	assert.deepEqual(edgesShown({ left: 40, top: 300, right: 720, bottom: 400 }, view), { top: false, bottom: false });
	assert.deepEqual(edgesShown({ left: 40, top: 300, right: 680, bottom: 400 }, null), { top: false, bottom: false });
});

// A described content view wins over the compositor's own child that holds a surface too, whatever their order.
const holder = (inner: string, id = '', b = '[0,74][720,1184]', desc = '') => `<android.widget.FrameLayout package="com.android.chrome" class="android.widget.FrameLayout" ${id ? `resource-id="com.android.chrome:id/${id}"` : ''} content-desc="${desc}" bounds="${b}">${inner}</android.widget.FrameLayout>`;
const drawn = '<android.view.SurfaceView package="com.android.chrome" class="android.view.SurfaceView" bounds="[0,0][720,1280]"/>';
const dump = (s: string) => parseHierarchy(`<?xml version="1.0"?><hierarchy rotation="0">${s}</hierarchy>`);
test("the described content view is the page's, before one holding a surface", () => {
	const nodes = dump(holder(holder(drawn, '', '[0,0][720,1280]') + holder('', '', '[0,74][720,1184]', 'Web View'), 'compositor_view_holder'));
	assert.deepEqual(pageView(nodes, 'com.android.chrome'), { left: 0, top: 74, right: 720, bottom: 1184 });
});

test("Android's full-screen hint and its one button, only from the system", () => {
	const hint = (pkg: string, title: string, button: string) =>
		`<hierarchy><node class="android.widget.TextView" text="${title}" package="${pkg}" bounds="[400,100][1600,200]"/>` +
		'<node class="android.widget.TextView" text="Per uscire, scorri verso il basso dalla parte superiore dello schermo" package="' + pkg + '" bounds="[400,250][1600,320]"/>' +
		`<node class="android.widget.Button" text="${button}" package="${pkg}" clickable="true" bounds="[1400,380][1520,480]"/></hierarchy>`;
	// As on the turned Pixel 5 of API 36 (System UI) and API 31 (android), CI run 51870874659.
	const found = fullScreenHint(parseHierarchy(hint('com.android.systemui', 'Visualizzazione a schermo intero', 'Ok')));
	assert.equal(found?.title, 'Visualizzazione a schermo intero');
	assert.equal(found?.node.text, 'Ok');
	assert.equal(fullScreenHint(parseHierarchy(hint('android', 'Viewing full screen', 'Got it')))?.node.text, 'Got it');
	// The same words from the browser or the page are no hint of the system's, and a hint without its button is not answered.
	assert.equal(fullScreenHint(parseHierarchy(hint('com.android.chrome', 'Visualizzazione a schermo intero', 'Ok'))), null);
	assert.equal(fullScreenHint(parseHierarchy(hint('android', 'Visualizzazione a schermo intero', 'Annulla'))), null);
	assert.equal(fullScreenHint(parseHierarchy('<hierarchy></hierarchy>')), null);
	// Another window's "Ok" of System UI above the hint's title is not its button; nor is one that cannot be pressed or has no area.
	const other =
		'<node class="android.widget.Button" text="Ok" package="com.android.systemui" clickable="true" bounds="[100,10][200,60]"/>';
	const two = hint('com.android.systemui', 'Visualizzazione a schermo intero', 'Ok').replace('<hierarchy>', '<hierarchy>' + other);
	assert.deepEqual(fullScreenHint(parseHierarchy(two))?.node.bounds, { left: 1400, top: 380, right: 1520, bottom: 480 });
	const flat = hint('com.android.systemui', 'Visualizzazione a schermo intero', 'Ok').replace('bounds="[1400,380][1520,480]"', 'bounds="[1400,380][1400,380]"');
	assert.equal(fullScreenHint(parseHierarchy(flat)), null);
	const unpressable = hint('com.android.systemui', 'Visualizzazione a schermo intero', 'Ok').replace('clickable="true" ', '');
	assert.equal(fullScreenHint(parseHierarchy(unpressable)), null);
});

test("on an unfolded foldable, the launcher's taskbar icon of the same name is never the browser's item (the leg's screen)", () => {
	// android-34-foldable-firefox-2 in CI run 51976516744: Firefox's menu item "Impostazioni" was looked for, and the
	// tap went to the taskbar's icon, which opened Android's settings, the screen this dump kept.
	const nodes = parseHierarchy(captured('android-34-foldable-taskbar-settings.xml'));
	const settings = /^(settings|impostazioni)$/i;
	const icon = named(nodes, settings).find((n) => n.pkg === 'com.google.android.apps.nexuslauncher')!;
	assert.deepEqual(icon.bounds, { left: 1400, top: 2065, right: 1527, bottom: 2192 }, 'the icon tapped at 1464,2129');
	assert.deepEqual(reachable(nodes, settings, 'org.mozilla.firefox'), [], 'nothing of Firefox is named so here');
	assert.deepEqual(reachable(nodes, settings, 'com.android.chrome'), []);
	// A step that means a system window names its package, and finds its own there.
	assert.deepEqual(reachable(nodes, settings, 'com.android.settings').map((n) => n.id), ['com.android.settings:id/homepage_title']);
	assert.equal(ownedBy(icon, 'org.mozilla.firefox'), false);
	assert.equal(ownedBy(icon, 'com.google.android.apps.nexuslauncher'), true);
});

test("UiAutomator's own search looks in the browser's windows alone", () => {
	assert.deepEqual(ownSelectors('(?i)^(settings|impostazioni)$', 'org.mozilla.firefox'), [
		'new UiSelector().packageName("org.mozilla.firefox").textMatches("(?i)^(settings|impostazioni)$")',
		'new UiSelector().packageName("org.mozilla.firefox").descriptionMatches("(?i)^(settings|impostazioni)$")'
	]);
	// Quotes and backslashes of the pattern stay Java's own.
	assert.deepEqual(ownSelectors('a "b" \\d', 'p')[0], 'new UiSelector().packageName("p").textMatches("a \\"b\\" \\\\d")');
});

/** Chrome's own screens, one shown at a time: a tap on a name goes to the screen it leads to, Back up again. */
function chromeScreens(screens: Record<string, Record<string, string>>, first = 'page') {
	const at = [first];
	const taps: string[] = [];
	const node = (text: string, i: number): UiNode => ({
		cls: text === '(page)' ? 'android.webkit.WebView' : 'android.widget.TextView',
		text: text === '(page)' ? '' : text,
		desc: '',
		id: '',
		pkg: 'com.android.chrome',
		bounds: text === '(page)' ? { left: 0, top: 400, right: 720, bottom: 1200 } : { left: 0, top: 40 * i, right: 300, bottom: 40 * i + 30 },
		clickable: text !== '(page)',
		checkable: false,
		checked: false,
		scrollable: false,
		inPage: false
	});
	const tree = () => Object.keys(screens[at.at(-1)!]).map(node);
	const ui = {
		browser: 'chrome',
		pkg: 'com.android.chrome',
		native: async () => undefined,
		tree: async () => tree(),
		sleep: async () => {},
		keep: async () => '',
		turned: () => false,
		upright: async () => assert.fail('the screen is upright'),
		e: {
			tap: async (_x: number, y: number) => {
				const name = Object.keys(screens[at.at(-1)!])[Math.floor(y / 40)];
				taps.push(name);
				const to = screens[at.at(-1)!][name];
				if (to) at.push(to);
			},
			keyevent: async () => void at.pop()
		}
	} as unknown as BrowserUi;
	return { ui, taps, now: () => at.at(-1), go: (to: string) => void at.push(to) };
}

test("Chrome's own theme is set in its settings, and the page is in front again", async () => {
	const screens = {
		page: { 'More options': 'menu', '(page)': '' },
		menu: { 'New tab': '', Settings: 'settings' },
		settings: { Settings: '', Theme: 'theme' },
		theme: { Theme: '', 'System default': '', Light: '', Dark: '' }
	};
	const dark = chromeScreens(screens);
	await chromeTheme(dark.ui, true);
	assert.deepEqual(dark.taps, ['More options', 'Settings', 'Theme', 'Dark']);
	assert.equal(dark.now(), 'page');
	const light = chromeScreens(screens);
	await chromeTheme(light.ui, false);
	assert.equal(light.taps.at(-1), 'Light');
	const without = chromeScreens({ ...screens, settings: { Settings: '' } });
	await assert.rejects(chromeTheme(without.ui, true), /shows no .*theme.* in its settings/);
});

test('the menu of a bar that was folded away: a finger brings the bar back first', async () => {
	const screens = { folded: { '(page)': '' }, page: { 'More options': 'menu', '(page)': '' }, menu: { Reload: 'page' } };
	const scrolled = (after: number) => {
		const on = chromeScreens(screens, 'folded');
		let times = 0;
		on.ui.barBack = async () => {
			if (on.now() !== 'folded') return false;
			if (++times === after) on.go('page');
			return true;
		};
		return { ...on, times: () => times };
	};
	for (const after of [1, 2]) {
		const on = scrolled(after);
		await menu(on.ui, 'Reload');
		assert.deepEqual([on.taps, on.times()], [['More options', 'Reload'], after]);
	}
	// The first tap opens its menu late, its popup over the button: no finger over it.
	const late = chromeScreens({ page: { 'More options': '', '(page)': '' }, menu: { Reload: 'page' } });
	const tree = late.ui.tree;
	let looks = 0;
	late.ui.tree = () => {
		// After three looks for the menu and one before the second tap.
		if (late.taps.length === 1 && late.now() === 'page' && ++looks === 5) late.go('menu');
		return tree();
	};
	late.ui.barBack = async () => assert.fail('the menu is open');
	await menu(late.ui, 'Reload');
	assert.deepEqual(late.taps, ['More options', 'Reload']);
	// Nothing to scroll: no finger, and the failure as it was.
	const clock = mock.method(Date, 'now', () => 1_000_000 + 1000 * clock.mock.callCount());
	const still = chromeScreens(screens, 'folded');
	still.ui.barBack = async () => false;
	await assert.rejects(menu(still.ui, 'Reload'), /shows no menu button/);
	clock.mock.restore();
	const shown = chromeScreens(screens);
	shown.ui.barBack = async () => assert.fail('the bar is there');
	await menu(shown.ui, 'Reload');
	assert.deepEqual(shown.taps, ['More options', 'Reload']);
});

test('the settings are visited and left for the page', async () => {
	const screens = { page: { 'More options': 'menu', '(page)': '' }, menu: { Settings: 'settings' }, settings: { Settings: '' } };
	const on = chromeScreens(screens);
	await throughSettings(on.ui);
	assert.deepEqual([on.taps, on.now()], [['More options', 'Settings'], 'page']);
	// The settings slide in late, the page still there after the tap: no Back before.
	const late = chromeScreens({ ...screens, menu: { Settings: 'sliding' }, sliding: { '(page)': '' } });
	let waits = 0;
	late.ui.sleep = async () => {
		if (late.now() === 'sliding' && ++waits === 5) late.go('settings');
	};
	const back = mock.method(late.ui.e, 'keyevent', async () => late.go('page'));
	await throughSettings(late.ui);
	assert.deepEqual([back.mock.callCount(), late.now()], [1, 'page']);
	const never = chromeScreens({ ...screens, menu: { Settings: 'page' } });
	never.ui.e.keyevent = async () => assert.fail('the page is still there');
	await assert.rejects(throughSettings(never.ui), /settings do not open/);
	const stuck = chromeScreens(screens);
	stuck.ui.e.keyevent = async () => {};
	await assert.rejects(throughSettings(stuck.ui), /settings do not close/);
});

test("Chrome's own zoom: the step nearest to the size asked", () => {
	assert.deepEqual([0.77, 1, 1.15, 1.3, 1.5, 2, 4].map(chromeZoomFor), [75, 100, 110, 133, 150, 200, 300]);
});

test("the X of a free window's frame answers no question, one in the window is still answered", () => {
	const button = (id: string, label: string, bounds: string) => `<node class="android.widget.Button" package="com.android.chrome" resource-id="${id}" content-desc="${label}" clickable="true" bounds="${bounds}"/>`;
	// As Android 13 lists them (android-33-tablet-chrome-2, CI run 53129632384).
	const frame = button('android:id/maximize_window', 'Ingrandisci', '[1054,522][1118,586]') + button('android:id/close_window', 'Chiudi', '[1138,522][1202,586]');
	assert.equal(answerable(parseHierarchy(`<hierarchy>${frame}</hierarchy>`), ['com.android.chrome']), null);
	const asked = button('com.android.chrome:id/negative_button', 'Chiudi', '[500,900][700,980]');
	assert.equal(answerable(parseHierarchy(`<hierarchy>${frame}${asked}</hierarchy>`), ['com.android.chrome'])?.node.bounds.top, 900);
});
