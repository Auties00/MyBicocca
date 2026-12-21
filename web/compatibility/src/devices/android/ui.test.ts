import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeviceDied } from '../device.ts';
import { classify, isUnloaded } from './page.ts';
import { swipeArea } from './browserUi.ts';
import { addressBar, answerable, displayRotation, hingeAngle, barPosition, checkedState, javaPattern, named, otherWindows, pageView, parseHierarchy, scrollables, sheets, shellCommands, shownNames, taskOf } from './ui.ts';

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

test("the browser's own scrolling lists, largest first, never the page's", () => {
	const nodes = parseHierarchy(FIREFOX_MENU);
	assert.deepEqual(
		scrollables(nodes).map((n) => n.bounds),
		[
			{ left: 300, top: 80, right: 980, bottom: 720 },
			{ left: 300, top: 40, right: 980, bottom: 70 }
		]
	);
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

test('a list is scrolled in its middle, away from the navigation bar at its bottom edge', () => {
	assert.deepEqual(swipeArea({ left: 0, top: 1000, right: 1080, bottom: 2000 }), { left: 0, top: 1200, width: 1080, height: 600 });
});
