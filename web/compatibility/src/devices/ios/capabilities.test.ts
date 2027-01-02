import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FIREFOX_ARGUMENTS, IDLE_WAIT, WEBVIEW_TIMEOUT, bundleOf, capabilities, launchArguments, openUrl, slotPorts } from './capabilities.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { needsTurn, videoSize } from '../../ffmpeg.ts';
import { encodeArgs } from './film.ts';
import { Abandoned } from '../device.ts';
import { checkpoint, lease } from '../../core/lease.ts';
import { checked } from './lease.ts';
import { underKeyboard } from './marks.ts';
import { crashSummary, siteOptions, tempFolder } from './provision.ts';
import { targets } from '../../config/matrix.ts';
import { CAMERA_REFUSED, POPUPS, PageError, buttons, died, lostContext, pickContext, tabMissing } from './popups.ts';
import { BLUR, FOCUSED_VALUE } from './scripts.ts';
import { until } from './shell.ts';
import type { IosTarget } from './versions.ts';

const target = (browser: IosTarget['browser']): IosTarget => ({
	kind: 'ios',
	id: 'ios-15-5-iphone-se',
	runner: 'macos-15',
	reportOnly: false,
	browser,
	version: '15.5',
	family: 'phone',
	device: 'iPhone SE (3rd generation)',
	screen: { text: 1, dark: false, turned: false }
});
const inputs = { udid: 'UDID', version: '15.5', wda: '/tmp/wda', blank: 'http://127.0.0.1:4000/__ci/blank' };

test("Safari on iOS 26 and later lists every app's web views, for Home Screen web apps", () => {
	assert.equal(capabilities(target('safari'), inputs)['appium:additionalWebviewBundleIds'], undefined);
	assert.deepEqual(capabilities(target('safari'), { ...inputs, version: '26.0.1' })['appium:additionalWebviewBundleIds'], ['*']);
});

test("every browser's console is kept on every iOS, and the system log's stream does not start", () => {
	for (const browser of ['safari', 'firefox', 'wkwebview', 'sfsafariviewcontroller'] as const) {
		for (const version of ['15.5', '17.5', '18.6', '26.0.1', '26.5', '27.2']) {
			const caps = capabilities(target(browser), { ...inputs, version });
			assert.equal(caps['appium:skipLogCapture'], false, `${browser} ${version}`);
			assert.equal(caps['appium:iosSimulatorLogsPredicate'], 'no system log is asked for', `${browser} ${version}`);
			assert.equal(caps['appium:showSafariConsoleLog'], false, `${browser} ${version}`);
		}
	}
});

test('no touch waits 10 s for an app that never says its animations are over', () => {
	assert.equal(IDLE_WAIT, 1);
	for (const browser of ['safari', 'firefox', 'wkwebview', 'sfsafariviewcontroller'] as const)
		for (const version of ['15.5', '17.5', '26.5'])
			assert.equal(capabilities(target(browser), { ...inputs, version })['appium:waitForIdleTimeout'], IDLE_WAIT, `${browser} ${version}`);
});

test("Safari is driven through Appium's web context with a long connect timeout", () => {
	const caps = capabilities(target('safari'), inputs);
	assert.equal(caps.browserName, 'Safari');
	assert.equal(caps['appium:automationName'], 'XCUITest');
	assert.equal(WEBVIEW_TIMEOUT, 600000);
	assert.equal(caps['appium:webviewConnectTimeout'], WEBVIEW_TIMEOUT);
	assert.equal(caps['appium:safariInitialUrl'], inputs.blank);
	// Safari's first page is waited for as long as any cold start took, not Appium's 10 s (iOS 17.5).
	assert.equal(caps['appium:webviewConnectRetries'], 1200);
	assert.equal(caps['appium:usePrebuiltWDA'], true);
	assert.equal(caps['appium:derivedDataPath'], '/tmp/wda');
	assert.equal(caps['appium:noReset'], true);
	assert.equal(caps['appium:connectHardwareKeyboard'], false);
	assert.equal(caps['appium:forceSimulatorSoftwareKeyboardPresence'], true);
	assert.equal(caps['appium:autoAcceptAlerts'], false);
	assert.equal(caps['appium:fullContextList'], true);
	assert.equal(caps['appium:bundleId'], undefined);
});

test('the apps start with their page, Firefox with its onboarding skipped', () => {
	const firefox = capabilities(target('firefox'), inputs);
	assert.equal(firefox['appium:bundleId'], 'org.mozilla.ios.Fennec');
	assert.deepEqual(firefox['appium:processArguments'], { args: FIREFOX_ARGUMENTS });
	// Its survey off, by the pair Mozilla's own picture tests start it with.
	for (const argument of ['LOAD_EXPERIMENTdefaultEnabledOff', 'EXPERIMENT_FEATURE_NAMEmicrosurvey-feature']) assert.ok(FIREFOX_ARGUMENTS.includes(argument));
	assert.equal(firefox.browserName, undefined);
	const web = capabilities(target('wkwebview'), inputs);
	assert.deepEqual(web['appium:processArguments'], { args: ['-url', inputs.blank] });
	// No app waits for its page inside session creation: the device does, for as long as it takes.
	for (const browser of ['firefox', 'wkwebview', 'sfsafariviewcontroller'] as const)
		assert.equal(capabilities(target(browser), inputs)['appium:autoWebview'], false, browser);
	const sheet = capabilities(target('sfsafariviewcontroller'), inputs);
	assert.deepEqual(sheet['appium:additionalWebviewBundleIds'], ['com.apple.SafariViewService', '*']);
	assert.deepEqual(launchArguments(target('safari'), inputs.blank), []);
});

test('addresses that open a page from outside the browser', () => {
	const url = 'http://127.0.0.1:4000/a?b=c';
	assert.equal(openUrl(target('safari'), url), url);
	assert.equal(openUrl(target('firefox'), url), 'fennec://open-url?url=http%3A%2F%2F127.0.0.1%3A4000%2Fa%3Fb%3Dc');
	assert.equal(openUrl(target('wkwebview'), url), 'ci-wkwebview://open?url=http%3A%2F%2F127.0.0.1%3A4000%2Fa%3Fb%3Dc');
	assert.equal(bundleOf(target('sfsafariviewcontroller')), 'ci.compat.sfsafariviewcontroller');
});

test('popups are found and declined in iOS 15 and later wordings', () => {
	const camera = POPUPS.find((p) => p.name === 'Refusing the camera')!;
	assert.match(camera.find, /Access the Camera/);
	assert.match(camera.find, /use your camera/);
	assert.equal(buttons(camera), 'type == "XCUIElementTypeButton" AND label IN {"Don\u2019t Allow", "Don\'t Allow", "Cancel"}');
	// Declined right after the scanner opened, the button is taken from the question itself: no other window's.
	assert.equal(
		CAMERA_REFUSED,
		'**/XCUIElementTypeAlert[`label CONTAINS[c] "Access the Camera" OR label CONTAINS[c] "use your camera"`]/**/XCUIElementTypeButton[`label IN {"Don\u2019t Allow", "Don\'t Allow", "Cancel"}`]'
	);
	const password = POPUPS.find((p) => p.name === 'Declining to save the password')!;
	assert.match(password.find, /Save Password\?/);
	assert.match(password.find, /Would you like to save this password/);
	// iOS 18.6 (CI run 51320866412).
	assert.match(password.find, /Do you want to save your password/);
	assert.equal(POPUPS.find((p) => p.name.includes('strong password'))!.keyboardDown, true);
	// iOS 26.5's sheet in the keyboard's place: declined, never "Use Passwords".
	const passwords = POPUPS.find((p) => /Never Forget a Password Again/.test(p.find))!;
	assert.equal(buttons(passwords), 'type == "XCUIElementTypeButton" AND label IN {"Not Now"}');
	assert.equal(passwords.keyboardDown, undefined);
	const translation = POPUPS.find((p) => p.name === "Declining Safari's translation")!;
	assert.match(translation.find, /Enable Translation/);
	assert.equal(buttons(translation), 'type == "XCUIElementTypeButton" AND label IN {"Not Now"}');
});

/** Runs one of the page scripts against a stand-in document. */
const inPage = (source: string, document: unknown) => new Function('document', source)(document) as unknown;

test("the focused field's text is read from form fields and editable elements", () => {
	assert.equal(inPage(FOCUSED_VALUE, { activeElement: { value: '3330000000' } }), '3330000000');
	assert.equal(inPage(FOCUSED_VALUE, { activeElement: { isContentEditable: true, innerText: 'Relazione di prova\n' } }), 'Relazione di prova');
	assert.equal(inPage(FOCUSED_VALUE, { activeElement: { isContentEditable: false, innerText: 'Servizi' } }), null);
	assert.equal(inPage(FOCUSED_VALUE, { activeElement: null }), null);
	// The mirrored sign-in page: the page has its frame focused, the frame the field.
	assert.equal(inPage(FOCUSED_VALUE, { activeElement: { contentDocument: { activeElement: { value: 'm.rossi99' } } } }), 'm.rossi99');
	assert.equal(inPage(FOCUSED_VALUE, { activeElement: { contentDocument: { activeElement: { isContentEditable: false } } } }), null);
});

test('no iOS simulator draws the map: every target serves the map without WebGL, its fallback checked', () => {
	for (const t of targets) if (t.kind === 'ios') assert.equal(siteOptions(t).noWebGL, true, t.id);
});

test("a test app's crash report says why it ended, or its start when it is not one", () => {
	const header = JSON.stringify({ app_name: 'WKWebView', bug_type: '309' });
	const body = JSON.stringify({
		exception: { type: 'EXC_CRASH', signal: 'SIGABRT' },
		termination: { namespace: 'DYLD', indicator: 'Library missing' },
		asi: { dyld: ['Library not loaded: @rpath/libswiftCompatibilitySpan.dylib'] },
		faultingThread: 1,
		threads: [{ frames: [{ imageIndex: 0, symbol: 'idle' }] }, { frames: [{ imageIndex: 1, symbol: '__abort_with_payload' }, { imageIndex: 1, imageOffset: 42 }] }],
		usedImages: [{ name: 'UIKitCore' }, { name: 'dyld' }]
	});
	const summary = crashSummary(`${header}\n${body}`);
	assert.match(summary, /Library not loaded/);
	assert.match(summary, /SIGABRT/);
	assert.match(summary, /"frames":\["dyld __abort_with_payload","dyld \+42"\]/);
	assert.doesNotMatch(summary, /idle/);
	assert.equal(crashSummary('not\n a  report'), 'not a report');
});

test('the field the keyboard types into loses the focus, inside a frame too, the body never', () => {
	const left: string[] = [];
	const body = { blur: () => left.push('body') };
	const field = (name: string) => ({ blur: () => left.push(name), ownerDocument: { body } });
	inPage(BLUR, { activeElement: field('pin') });
	inPage(BLUR, { activeElement: { contentDocument: { activeElement: field('framed') } } });
	inPage(BLUR, { activeElement: Object.assign(body, { ownerDocument: { body } }) });
	assert.deepEqual(left, ['pin', 'framed']);
});

test('a control is under the keyboard when its middle is outside the visual viewport', () => {
	const viewport = (offsetTop: number, height: number) => ({
		innerWidth: 667,
		innerHeight: 314,
		devicePixelRatio: 2,
		visual: { offsetLeft: 0, offsetTop, width: 667, height, scale: 1 },
		scrollX: 0,
		scrollY: 0
	});
	// iPhone SE turned, the keys up: 96 CSS pixels of the page show.
	assert.equal(underKeyboard({ rect: { y: 40, height: 44 }, viewport: viewport(0, 96) }), false);
	assert.equal(underKeyboard({ rect: { y: 180, height: 44 }, viewport: viewport(0, 96) }), true);
	assert.equal(underKeyboard({ rect: { y: 180, height: 44 }, viewport: viewport(150, 96) }), false);
	assert.equal(underKeyboard({ rect: { y: 100, height: 20 }, viewport: viewport(150, 96) }), true);
	// iOS 26.0 turned, the keys up, the visible part placed by pageTop less scrollY (0, 99 high): the
	// PIN field the screen showed whole is in view, and "Accedi", which the keys covered, is still under them.
	assert.equal(underKeyboard({ rect: { y: 48, height: 44 }, viewport: viewport(0, 99) }), false);
	assert.equal(underKeyboard({ rect: { y: 188, height: 44 }, viewport: viewport(0, 99) }), true);
});

test('a page whose query changed is still told apart from a window opened beside it', () => {
	const welcome = { id: 'WEBVIEW_1', url: 'http://127.0.0.1:4/login?step=welcome' };
	const remote = { id: 'WEBVIEW_2', url: 'http://127.0.0.1:4/login/moodle-remote?state=x' };
	assert.equal(pickContext([welcome, remote], 'http://127.0.0.1:4/login'), welcome);
	assert.throws(() => pickContext([welcome, { ...welcome, id: 'WEBVIEW_3' }], 'http://127.0.0.1:4/login'), /2 pages could be the browser/);
});

test('which errors mean the browser died: driver and transport errors only', () => {
	assert.equal(died(Error('invalid session id')), true);
	assert.equal(died(Error('connect ECONNREFUSED 127.0.0.1:4723')), true);
	assert.equal(died(Error('A session is either terminated or not started')), true);
	assert.equal(died(Error("No targets could be matched for the app 'PID:73225' and page '1' after 30000ms")), true);
	assert.equal(died(Error('no such element')), false);
	// What the page threw never is, whatever it says.
	assert.equal(died(new PageError('seek threw in the page: invalid session id')), false);
	assert.equal(died(Object.assign(Error('crashed: ECONNRESET in my app'), { name: 'javascript error' })), false);
	assert.equal(died(Error('javascript error: socket hang up')), false);
	assert.equal(died('invalid session id'), false);
});

test('a page that went away is told apart from other failures', () => {
	assert.equal(lostContext(Error('No such context found')), true);
	assert.equal(lostContext(Error('Remote debugger is not connected')), true);
	assert.equal(lostContext(Error('invalid session id')), false);
	assert.equal(lostContext(new PageError('not connected')), false);
	assert.equal(lostContext(Error('no such element')), false);
});

test("the browser's page is the only one, or the one at the address opened; never a guess", () => {
	const blank = { id: 'WEBVIEW_1', url: 'http://127.0.0.1:4000/__ci/blank' };
	const home = { id: 'WEBVIEW_2', url: 'internal://local/about/home' };
	const other = { id: 'WEBVIEW_3', url: 'http://127.0.0.1:4001/login#top' };
	assert.equal(pickContext([]), undefined);
	assert.equal(pickContext([home]), home);
	assert.equal(pickContext([home, blank]), blank);
	assert.equal(pickContext([blank, other], 'http://127.0.0.1:4001/login'), other);
	assert.throws(() => pickContext([blank, other]), /2 pages could be/);
	assert.throws(() => pickContext([blank, other], 'http://127.0.0.1:4002/'), /0 of them/);
});

test('a tab that closed itself is missing from a list that has its opener, not from an empty one', () => {
	const page = { id: 'WEBVIEW_7.1', url: 'http://127.0.0.1:4/login' };
	const tab = { id: 'WEBVIEW_7.2', url: 'http://127.0.0.1:4/idp' };
	assert.equal(tabMissing([page, tab], tab.id, undefined, 5), undefined);
	assert.equal(tabMissing([page], tab.id, undefined, 5), 5);
	assert.equal(tabMissing([page], tab.id, 5, 900), 5);
	assert.equal(tabMissing([page, tab], tab.id, 5, 900), undefined);
	assert.equal(tabMissing([], tab.id, 5, 900), undefined);
	assert.equal(tabMissing([page], undefined, undefined, 5), undefined);
});

test('films are made small and turned upright when simctl kept the portrait shape', () => {
	const said = "Input #0, mov,mp4: Duration: 00:00:03.00\n  Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 1170x2532, 1543 kb/s, 60 fps";
	assert.deepEqual(videoSize(said), { width: 1170, height: 2532 });
	assert.equal(videoSize('no video'), undefined);
	assert.equal(needsTurn({ width: 1170, height: 2532 }, true), true);
	assert.equal(needsTurn({ width: 2532, height: 1170 }, true), false);
	assert.equal(needsTurn({ width: 1170, height: 2532 }, false), false);
	const args = encodeArgs('raw.mp4', 'film.mp4', true);
	assert.deepEqual(args.slice(args.indexOf('-r'), args.indexOf('-r') + 2), ['-r', '8']);
	assert.match(args[args.indexOf('-vf') + 1], /^transpose=2,scale=/);
	assert.doesNotMatch(encodeArgs('raw.mp4', 'film.mp4', false)[encodeArgs('raw.mp4', 'film.mp4', false).indexOf('-vf') + 1], /transpose/);
	assert.equal(args.at(-1), 'film.mp4');
});

/** A stand-in for the driver that logs the commands that reach it. */
function fakeDriver() {
	const sent: string[] = [];
	const driver = {
		sessionId: 'S',
		async getUrl() {
			sent.push('getUrl');
			return 'http://x/';
		},
		async execute(script: string) {
			sent.push(script);
			return 1;
		}
	};
	return { driver, sent };
}

test('an abandoned lease sends no further command, wherever its code is', async () => {
	const { driver, sent } = fakeDriver();
	const { within, abandon } = lease({});
	const leased = checked(() => driver);
	assert.equal(await within(() => leased.getUrl()), 'http://x/');
	assert.equal(within(() => leased.sessionId), 'S');
	// Code still running from the abandoned scenario: a loop that would go on to the next page.
	const running = within(async () => {
		for (;;) {
			await leased.execute('poll');
			await delay(5);
		}
	});
	// Nor does any other command of its, or a question about the session.
	const later = within(async () => {
		await delay(30);
		assert.throws(() => leased.getUrl(), Abandoned);
		assert.throws(() => leased.sessionId, Abandoned);
	});
	await delay(20);
	abandon('given up');
	await assert.rejects(running, Abandoned);
	const count = sent.length;
	await later;
	await delay(20);
	assert.equal(sent.length, count);
	// Another lease of the same driver goes on.
	assert.equal(await lease({}).within(() => leased.execute('next')), 1);
	assert.equal(sent.at(-1), 'next');
});

test('a method taken before abandonment still checks when it is called', async () => {
	const { driver, sent } = fakeDriver();
	const { within, abandon } = lease({});
	within(() => {
		const execute = checked(() => driver).execute;
		abandon('given up');
		assert.throws(() => execute('late'), Abandoned);
	});
	assert.equal(sent.length, 0);
});

test('the driver is looked up on every use, so a restart’s new session is the one used', async () => {
	let current = fakeDriver();
	const leased = checked(() => current.driver);
	await leased.execute('one');
	const old = current;
	current = fakeDriver();
	await leased.execute('two');
	assert.deepEqual(old.sent, ['one']);
	assert.deepEqual(current.sent, ['two']);
});

test('waits stop at once when the lease is abandoned or the browser died', async () => {
	const { within, abandon } = lease({});
	const started = Date.now();
	await assert.rejects(
		within(() =>
			until('never', 10000, async () => {
				abandon('given up');
				checkpoint();
				return false;
			})
		),
		Abandoned
	);
	assert.ok(Date.now() - started < 1000);
	// Other errors are waited through until the time is up.
	let tries = 0;
	await assert.rejects(
		until('flaky', 300, async () => {
			tries++;
			throw Error('not yet');
		}, 50),
		/Timed out .* flaky: not yet/
	);
	assert.ok(tries > 1);
});

test('runs side by side on one Mac (MYBICOCCA_IOS_SLOT): each its own WDA and MJPEG ports and temporary folder; none set, as on CI', () => {
	for (const browser of ['safari', 'wkwebview'] as const) {
		const alone = capabilities(target(browser), inputs, undefined);
		assert.equal(alone['appium:wdaLocalPort'], undefined, browser);
		assert.equal(alone['appium:mjpegServerPort'], undefined, browser);
	}
	const [a, b] = [0, 1].map((slot) => capabilities(target('safari'), inputs, slot));
	assert.deepEqual([a['appium:wdaLocalPort'], a['appium:mjpegServerPort']], [8200, 9200]);
	assert.deepEqual([b['appium:wdaLocalPort'], b['appium:mjpegServerPort']], [8201, 9201]);
	assert.deepEqual(slotPorts(undefined), {});
	// No slot's port is WDA's own default, which a run without a slot uses.
	for (let slot = 0; slot < 50; slot++) assert.notEqual(slotPorts(slot)['appium:wdaLocalPort'], 8100);
	assert.equal(tempFolder({ RUNNER_TEMP: '/t' }), '/t');
	assert.equal(tempFolder({ RUNNER_TEMP: '/t', MYBICOCCA_IOS_SLOT: '1' }).replace(/\\/g, '/'), '/t/slot-1');
	assert.notEqual(tempFolder({ RUNNER_TEMP: '/t', MYBICOCCA_IOS_SLOT: '0' }), tempFolder({ RUNNER_TEMP: '/t', MYBICOCCA_IOS_SLOT: '1' }));
});
