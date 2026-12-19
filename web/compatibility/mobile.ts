import { bridge, type PageError } from './bridge.ts';
import { paint, erase } from './markers.ts';
import { remote } from 'webdriverio';
import { writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { serve, url } from './server.ts';
import { cancel, check, dialog, inspectPage, invalid, openPin, pin, submit } from './checks.ts';
import { adb, markTarget, nativeTap, orient, run, screen, swipe } from './device.ts';
import {
	closeSheet,
	depth,
	focused,
	forget,
	hasCamera,
	workerState,
	mapDrawn,
	mapState,
	layer,
	openSheet,
	pending,
	playsVideo,
	reachable,
	written
} from './page.ts';
import { pages } from './pages.ts';
import { record } from './record.ts';
import { Report, RESULTS } from './report.ts';
import { flows, layers } from './scenarios.ts';
import { audit, runSteps, until, type Driver, type Step } from './steps.ts';

/** What the probe's own `inspectPage` answers: that of checks.ts, with the layout's size and turn. */
interface PageState {
	url: string;
	left: number;
	top: number;
	width: number;
	height: number;
	scale: number;
	scrollWidth: number;
	clientWidth: number;
	/** The control's middle and edges, when one was asked about and found. */
	selector?: string;
	x?: number;
	y?: number;
	rect?: number[];
	violation?: string;
	scroll: number;
	title: string;
	landscape: boolean;
	layoutWidth: number;
	layoutHeight: number;
}
/** A layer of scenarios.ts, as far as a device opens it. */
interface Layer {
	name: string;
	route: string;
	open: Step[];
	fill?: Step;
	needs?: string;
}
/** What ends the run and starts it again once: the browser or its driver died. */
type Death = Error & { died?: boolean };

// Everything a student does, on one phone or tablet: the browser's own bars, keyboard and rotation
// first, then every page, layer and flow. Usage: node mobile.ts <ios|chrome|firefox|samsung>
const name = process.argv[2];
const ios = name === 'ios',
	firefox = name === 'firefox',
	samsung = name === 'samsung';
const SAMSUNG = 'com.sec.android.app.sbrowser';
const tablet = process.env.FAMILY !== 'phone' && !process.env.DEVICE?.startsWith('iPhone');
const only = process.env.ONLY && new RegExp(process.env.ONLY);
const probe = bridge();
const site = await serve(probe);
// Simulators on macOS 15 hosts (Darwin 24) lose the host's stand-in for the GPU on the map's WebGL 2
// uniform blocks, and Safari's GPU process aborts. Newer hosts draw the map.
// The iPad Pro's large canvas brings the host's stand-in for the GPU down on newer hosts too
// (SimMetalHost, under the hosted Mac's paravirtual GPU), Safari with it: there the map's own fallback is
// checked. Real iPads have no such stand-in.
site.noWebGL =
	ios &&
	(Number(release().split('.')[0]) < 25 || (process.env.DEVICE ?? '').startsWith('iPad Pro'));
const report = new Report(process.env.TARGET ?? name, {
	browser: ios ? 'safari' : name,
	device: process.env.DEVICE ?? process.env.FAMILY,
	version: process.env.VERSION ?? process.env.API,
	screen: process.env.SCREEN,
	browserVersion: process.env.BROWSER_VERSION
});
process.on('unhandledRejection', (error) =>
	site.errors.push('Driver: ' + (error as Error).message)
);
// Most checks talk to the page alone. After this many seconds without a command Appium closes the
// browser, which looked like a crash: longer than any run.
const QUIET = 4 * 60 * 60;
const capabilities = ios
	? {
			platformName: 'iOS',
			'appium:automationName': 'XCUITest',
			'appium:udid': process.env.UDID,
			'appium:deviceName': process.env.DEVICE,
			// simctl already booted a fresh device. Avoid a second UI launch and
			// locale reset during the session's startup budget.
			'appium:noReset': true,
			'appium:isHeadless': true,
			'appium:simulatorStartupTimeout': 420000,
			'appium:forceSimulatorSoftwareKeyboardPresence': true,
			'appium:connectHardwareKeyboard': false,
			'appium:wdaLaunchTimeout': 300000,
			'appium:wdaStartupRetries': 1,
			'appium:showXcodeLog': true,
			'appium:usePrebuiltWDA': true,
			'appium:derivedDataPath': process.env.WDA_BUILD,
			'appium:newCommandTimeout': QUIET
		}
	: {
			platformName: 'Android',
			browserName: 'Chrome',
			'appium:automationName': 'UiAutomator2',
			'appium:deviceName': 'emulator',
			// With more than one device attached, adb and Appium must mean the same one.
			...(process.env.ANDROID_SERIAL && { 'appium:udid': process.env.ANDROID_SERIAL }),
			'appium:newCommandTimeout': QUIET,
			'appium:chromeOptions': {
				args: [
					// Translate until Chrome 137, TranslateTrigger in the newest; in between only the policy
					// the job sets turns the offer off.
					'--disable-features=Translate,TranslateTrigger',
					'--disable-fre',
					// No tips in bubbles over the page.
					'--propagate-iph-for-testing',
					'--no-default-browser-check',
					'--no-first-run'
				]
			}
		};
/** Only Safari and Chrome are driven through Appium: Firefox and Samsung Internet have none. */
let session: WebdriverIO.Browser | undefined;
// EX_TEMPFAIL. The device scripts run a device again, once, when its browser or driver died. A
// failed check exits with 1 and is never repeated, and a page that always kills the browser kills
// the second run too.
const BROWSER_DIED = 75;
async function browserDied() {
	try {
		// A page on its way to another one is alive: the next document answers.
		await probe.waitFor(() => probe.ask('frame', undefined, 20000), 'a frame', 20000);
		return false;
	} catch {
		return true;
	}
}

/** Runs one of the probe's own functions. A document that unloads meanwhile hands over to the next. */
async function evaluate(fn: typeof inspectPage, arg?: string): Promise<PageState>;
async function evaluate<T, A>(fn: (arg: A) => T, arg?: A): Promise<Awaited<T>>;
async function evaluate(fn: (arg: never) => unknown, arg?: unknown) {
	for (const end = Date.now() + 30000; ;) {
		try {
			return await probe.ask(fn.name, arg);
		} catch (error) {
			if (!(error as PageError).unloaded || Date.now() > end) throw error;
			await delay(200);
		}
	}
}
const execute = evaluate;
async function wait(selector: string, present = true) {
	await probe.waitFor(
		async () => (await probe.ask('exists', selector)) === present,
		selector + ' present=' + present
	);
}
async function inspect(selector?: string) {
	return check(await execute(inspectPage, selector));
}
// Rotation, the keyboard and the browser's bars resize the page over several frames, for longer on
// a loaded simulator. Continue once the visible area has kept still rather than after a delay.
async function settled() {
	let last: string | undefined,
		since = Date.now();
	await probe.waitFor(
		async () => {
			const { left, top, width, height, scale } = await probe.ask('inspectPage');
			const shape = [left, top, width, height, scale].map(Math.round).join();
			if (shape !== last) since = Date.now();
			last = shape;
			return Date.now() - since >= 900;
		},
		() => 'a still viewport, last ' + last,
		30000
	);
}
async function hideKeyboard() {
	await probe.ask('blur');
	await probe.waitFor(async () => !(await keyboard()), 'hidden keyboard', 20000);
	await settled();
}
async function rotate(landscape: boolean) {
	if (ios) {
		try {
			await session!.setOrientation(landscape ? 'LANDSCAPE' : 'PORTRAIT');
		} catch (e) {
			// WDA can report a failed rotation before UIKit updates its orientation.
			// Always require the physical display and the page to turn below.
			if (!(e as Error).message.includes('Unable To Rotate Device')) throw e;
			console.warn('Verifying rotation after a delayed orientation change');
		}
	}
	// The emulator now and then lets a turn asked through the settings go by: it is asked again, also
	// through the window manager, before the turn counts as missing.
	for (let attempt = 1; ; attempt++) {
		if (!ios) {
			await adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
			await adb('shell', 'settings', 'put', 'system', 'user_rotation', landscape ? '1' : '0');
			if (attempt > 1)
				await adb('shell', 'wm', 'user-rotation', 'lock', landscape ? '1' : '0').catch(() => {});
		}
		await delay(1200);
		try {
			await turned(landscape, ios || attempt === 2 ? 30000 : 15000);
			break;
		} catch (error) {
			if (ios || attempt === 2) throw error;
			console.warn('The screen did not turn: asking again');
		}
	}
	await settled();
}
async function turned(landscape: boolean, patience: number) {
	let seen = 'nothing yet';
	await probe.waitFor(
		async () => {
			// simctl writes the raw portrait pixel buffer even after rotating.
			const png = ios ? null : await screen(false);
			const physical = ios
				? await session!.getWindowRect()
				: { width: png!.readUInt32BE(16), height: png!.readUInt32BE(20) };
			const state = await probe.ask('inspectPage');
			seen = `screen ${physical.width}x${physical.height}, page ${state.layoutWidth}x${state.layoutHeight}, orientation ${state.landscape ? 'landscape' : 'portrait'}`;
			const shape = state.layoutWidth > state.layoutHeight;
			// Firefox with the keyboard up can go on naming the orientation it had: the page's own shape
			// then says it turned.
			return (
				physical.width > physical.height === landscape &&
				(ios ? shape === landscape : state.landscape === landscape || shape === landscape)
			);
		},
		() => (landscape ? 'landscape' : 'portrait') + ' (' + seen + ')',
		patience
	);
}
// The browser's generated password suggestion replaces the keyboard in Safari
// and Firefox. Decline that suggestion before testing actual keyboard visibility.
/*
 * The browser's own offers are turned off before it starts. Those still answered here are said once,
 * as a warning at the end: a setting that stopped working, or a new offer to turn off.
 */
const unprevented = new Set<string>();
function answered(what: string) {
	console.log(what);
	unprevented.add(what);
}

/** Safari's "Save Password?" stays over the page after a password is sent, and takes every press. */
async function declineSavingPassword() {
	if (!ios) return;
	// Safari before 16 asks for the camera in an alert over the whole page, which dims every mark.
	// The simulator has no camera to give: the scanner's own answer to a refusal is what is checked.
	const camera = await session!.findElements(
		'-ios predicate string',
		'type == "XCUIElementTypeAlert" AND label CONTAINS "Access the Camera"'
	);
	if (camera.length) {
		const refuse = await session!.findElements(
			'-ios predicate string',
			'type == "XCUIElementTypeButton" AND label IN {"Cancel", "Don�t Allow", "Don\'t Allow"}'
		);
		if (refuse.length) {
			answered('Refusing the camera');
			await session!.elementClick(Object.values(refuse[0])[0]);
			await delay(800);
		}
	}
	// "Save Password?" from iOS 17; before, "Would you like to save this password to use with apps and
	// websites?".
	const asked = await session!.findElements(
		'-ios predicate string',
		'label == "Save Password?" OR label BEGINSWITH[c] "Would you like to save this password"'
	);
	if (!asked.length) return;
	const never = await session!.findElements(
		'-ios predicate string',
		'type == "XCUIElementTypeButton" AND label IN {"Never for This Website", "Not Now"}'
	);
	if (!never.length) return;
	answered('Declining to save the password');
	await session!.elementClick(Object.values(never[0])[0]);
	await delay(800);
}
/**
 * Samsung Internet's own questions: its welcome, saving a password, translating, being the default.
 * Answered from the accessibility tree with what declines or goes on, never inside the page.
 */
async function answerSamsung() {
	if (!samsung) return false;
	const view = '/data/local/tmp/mybicocca-window.xml';
	await adb('shell', 'rm', '-f', view).catch(() => {});
	const result = await adb('shell', 'uiautomator', 'dump', view).catch((e) => e.message);
	if (!result.includes(view)) return false;
	const xml = await adb('exec-out', 'cat', view);
	const wanted =
		/^(continue|agree|accept|start|got it|ok|not now|later|no thanks|skip|never|never save|don.t allow|close)$/i;
	// What lies inside the page's own view is the app: its buttons are not the browser's to answer.
	let web = 0;
	const found: [string, number[]][] = [];
	for (const tag of xml.matchAll(/<node\b[^>]*?(\/?)>|<\/node>/g)) {
		if (tag[0] === '</node>') {
			if (web) web--;
			continue;
		}
		const inside = web > 0 || /class="android\.webkit\.WebView"/.test(tag[0]);
		if (!tag[1] && inside) web++;
		if (inside) continue;
		const label =
			tag[0].match(/ text="([^"]*)"/)?.[1] || tag[0].match(/content-desc="([^"]*)"/)?.[1];
		const bounds = tag[0].match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
		if (label && bounds && wanted.test(label.trim()))
			found.push([label, bounds.slice(1).map(Number)]);
	}
	if (!found.length) return false;
	const [label, [left, top, right, bottom]] = found[0];
	answered('Answering Samsung Internet: ' + label);
	await adb(
		'shell',
		'input',
		'tap',
		String(Math.round((left + right) / 2)),
		String(Math.round((top + bottom) / 2))
	);
	await delay(900);
	return true;
}
async function dismissPasswordSuggestion() {
	if (samsung) {
		await answerSamsung();
		return;
	}
	if (firefox) {
		const view = '/data/local/tmp/mybicocca-window.xml';
		await adb('shell', 'rm', '-f', view);
		const result = await adb('shell', 'uiautomator', 'dump', view);
		if (!result.includes(view)) {
			console.warn('Android accessibility tree unavailable', result);
			return;
		}
		const xml = await adb('exec-out', 'cat', view);
		if (!/strong password|translate from|private translations|save password/i.test(xml)) return;
		const node = xml.match(/<node [^>]*(?:text|content-desc)="(?:Not now|Never save)"[^>]*>/i)?.[0];
		const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
		if (!bounds) return;
		answered('Dismissing Firefox suggestion');
		const [, left, top, right, bottom] = bounds.map(Number);
		await adb(
			'shell',
			'input',
			'tap',
			String(Math.round((left + right) / 2)),
			String(Math.round((top + bottom) / 2))
		);
		await delay(800);
		return;
	}
	if (!ios) return;
	const ids = async (using: string, value: string) =>
		(await session!.findElements(using, value)).map((element) => Object.values(element)[0]);
	const buttons = await ids(
		'-ios predicate string',
		'type == "XCUIElementTypeButton" AND label IN[c] {"Not Now", "Close", "Dismiss"}'
	);
	// Above the keys it is one more suggestion and covers nothing. Only its own sheet is in the way.
	if (!buttons.length || (await keyboard())) return;
	const suggested = await ids('-ios predicate string', 'label CONTAINS[c] "strong password"');
	if (!suggested.length) return;
	// The app's dialog has a Close button too. Only the browser's own sheet may be dismissed.
	const page = await ids('-ios class chain', '**/XCUIElementTypeWebView/**/XCUIElementTypeButton');
	const sheet = buttons.find((id) => !page.includes(id));
	if (!sheet) throw Error('The password suggestion has no button to dismiss it');
	answered('Dismissing the iOS strong password suggestion');
	await session!.elementClick(sheet);
	await delay(800);
}
async function keyboard() {
	if (ios) return session!.isKeyboardShown();
	return /mInputShown=true|isInputViewShown=true/.test(
		await adb('shell', 'dumpsys', 'input_method')
	);
}
// Android 13 and later: Chrome's own sheet about notifications lies over the page until it is answered.
async function dismissWelcome() {
	if (name === 'chrome' && Number(process.env.API) >= 33) {
		await session!.switchContext('NATIVE_APP');
		const notices = await session!.findElements(
			'-android uiautomator',
			'new UiSelector().textContains("Chrome notifications")'
		);
		if (notices.length) {
			answered('Declining Chrome notification onboarding');
			await session!.$('android=new UiSelector().text("No thanks")').click();
			await delay(500);
		}
	}
}
/**
 * Chrome offers to translate the Italian pages in a bar over the top of the page, search and account
 * buttons included. The flag that turns it off needs a debuggable build, which the store's images are
 * not: it is swiped away, as a person does.
 */
async function dismissTranslate() {
	if (name !== 'chrome' || !session) return;
	await session.switchContext('NATIVE_APP').catch(() => {});
	const offers = await session
		.findElements('-android uiautomator', 'new UiSelector().textStartsWith("Translate page")')
		.catch(() => []);
	if (!offers.length) return;
	const rect = await session.getElementRect(Object.values(offers[0])[0]).catch(() => undefined);
	if (!rect) return;
	answered("Swiping away Chrome's offer to translate");
	const x = String(Math.round(rect.x + rect.width / 2)),
		y = Math.round(rect.y + rect.height / 2);
	await adb('shell', 'input', 'swipe', x, String(y), x, String(Math.max(0, y - 400)), '250');
	await delay(700);
}
async function toolbar() {
	await visit('services');
	await delay(600);
	if (firefox || samsung) await dismissPasswordSuggestion();
	const nav = '[data-shell-tabbar] a[data-shell-destination]:not([aria-current])';
	const hasTabs = await probe.ask('exists', nav);
	if (!hasTabs && (await inspect()).layoutWidth < 600)
		throw Error('Missing phone tab bar on Services');
	const states: { direction: string; height: number; offset: number; scroll: number }[] = [];
	for (const direction of ['initial', 'up', 'down'] as const) {
		if (direction !== 'initial') await swipe(session, ios, direction);
		// Pulling a short page down can make the browser load it again.
		await probe.waitFor(async () => (await probe.ask('pending')) === true, 'the page', 30000);
		const state = await inspect(hasTabs ? nav : undefined);
		states.push({
			direction,
			height: state.height,
			offset: state.top,
			scroll: state.scroll
		});
		writeFileSync(RESULTS + '/toolbar-' + direction + '.png', await screen(ios));
	}
	console.log('Toolbar geometry', states);
	if (states.every((s) => s.height === states[0].height))
		console.log('Fixed viewport during swipe. Toolbar collapse not confirmed on this device.');
	if (hasTabs) {
		const destination = await probe.ask('destination', nav);
		await nativeTap(session, ios, execute, nav, 'tabbar');
		await probe.waitFor(
			async () => new URL((await inspect()).url).pathname === destination,
			destination,
			30000
		);
	}
}
async function visit(route: string, port = site.demo) {
	await probe.goto(url(port, route), () => evaluate(forget));
	let state: unknown;
	await probe.waitFor(
		async () => {
			state = await probe.ask('pending');
			return state === true;
		},
		() => route + (state ? ', ' + state : ''),
		45000
	);
	// Give the map time to create its canvas and workers before unloading it.
	if (route.split(/[/?]/)[0] === 'map') await delay(2500);
}
const capture = async () => {
	const image = await screen(ios);
	const rect = ios && (await session!.getWindowRect());
	return rect ? orient(image, rect.width > rect.height) : image;
};
/** Enlarged by the browser, the window shows a part of the page: drags it over to the control. */
async function pan(selector: string) {
	for (let i = 0; i < 4; i++) {
		// Enlarged, or under a browser bar that only a finger's scroll folds away (Firefox's, whose page
		// stops scrolling a bar's height short of its end while the bar shows): a person swipes.
		const state = await evaluate(inspectPage, selector);
		if (state.violation !== 'Control outside visible viewport') return;
		const image = await screen(ios);
		const k = image.readUInt32BE(16) / state.width;
		const [w, h] = [image.readUInt32BE(16), image.readUInt32BE(20)];
		const reach = (way: number, size: number) =>
			Math.round(Math.max(-size, Math.min(size, way * k)));
		const dx = reach(state.left + state.width / 2 - state.x!, w * 0.35),
			dy = reach(state.top + state.height / 2 - state.y!, h * 0.2);
		const from = [w / 2 - dx / 2, h * 0.45 - dy / 2].map(Math.round);
		const to = [from[0] + dx, from[1] + dy];
		await adb('shell', 'input', 'swipe', ...[...from, ...to].map(String), '700');
		await settled();
	}
}
let taps = 0;
/** What the shared scenarios need of a device. Every press is a finger at the control's place. */
const driver: Driver = {
	evaluate,
	// An emulator drawing in software can take this long to lay out a page it has just filled.
	patience: 12000,
	path: async () => new URL(await probe.ask('url')).pathname,
	key: async () => {
		throw Error('A phone has no such key');
	},
	async tap(selector) {
		await declineSavingPassword();
		await dismissTranslate();
		// All of it must show, not only its middle: a bar over one edge would take part of the presses.
		const { violation } = await evaluate(inspectPage, selector);
		if (violation) {
			console.log('Centering ' + selector + ': ' + violation);
			await probe.ask('center', selector);
		}
		// Under the keyboard, and the page has no further to scroll: put the keyboard away, as a
		// person does.
		if (!(await evaluate(reachable, selector)) && (await keyboard())) {
			await hideKeyboard();
			if (!(await evaluate(reachable, selector))) await probe.ask('center', selector);
		}
		if (!ios) await pan(selector);
		await settled();
		await nativeTap(session, ios, execute, selector, 'tap-' + (taps++ % 6));
	},
	async type(selector, text) {
		// Firefox asks to keep the password of the last sign-in, over the next page as well.
		if (firefox || samsung) await dismissPasswordSuggestion();
		await this.tap(selector);
		await probe.waitFor(keyboard, 'software keyboard', 20000);
		// It may still be up for the field before: the first letter would go there.
		await probe.waitFor(() => evaluate(focused, selector), 'the focus in ' + selector, 10000);
		if (ios) {
			// Not found, the driver answers with an error instead of an element. Safari on iPadOS 27 marks no
			// field as focused: then the letters go to whatever has the focus, as a keyboard's would.
			const field: Record<string, string> = await session!
				.findElement('-ios predicate string', 'hasKeyboardFocus == true')
				.catch(() => ({}));
			const id = field.error ? undefined : Object.values(field)[0];
			if (id) await session!.elementSendKeys(id, text);
			else {
				const answer = await fetch(`http://127.0.0.1:4723/session/${session!.sessionId}/keys`, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ value: [...text] })
				});
				if (!answer.ok) throw Error('The keys did not reach the field: ' + (await answer.text()));
			}
			await delay(500);
			const value = await evaluate(written, selector);
			if (value !== undefined && value !== text)
				throw Error(`Typed "${text}", the field holds "${value}"`);
		} else {
			// Typed at once, a slow device puts the letters in the wrong order. One by one it keeps up.
			// Even so one gets lost now and then: look at the field, as a person does, and write it again.
			for (let turn = 1; ; turn++) {
				for (const letter of text) {
					await adb('shell', 'input', 'text', letter === ' ' ? '%s' : letter).catch(() => {});
					await delay(60 * turn);
				}
				await delay(500);
				const value = await evaluate(written, selector);
				if (value === undefined || value === text) break;
				if (turn === 3) throw Error(`Typed "${text}", the field holds "${value}"`);
				console.warn(`Typed "${text}", the field holds "${value}"`);
				await adb('shell', 'input', 'keyevent', 'KEYCODE_MOVE_END');
				for (let i = 0; i < value.length; i++)
					await adb('shell', 'input', 'keyevent', 'KEYCODE_DEL');
				await delay(300);
			}
		}
		await delay(500);
	}
};
const openDialog = async (label: string) => {
	await visit('settings/security');
	await wait(openPin);
	// The illustration can exceed the landscape viewport. Tap the card's
	// actual radio label, which remains a complete visible action.
	const caption = openPin + ' + .caption';
	await probe.ask('center', caption);
	await settled();
	await nativeTap(session, ios, execute, caption, label + '-open');
	await wait(pin);
	await delay(700);
	await dismissPasswordSuggestion();
};
async function openKeyboard(label: string) {
	if (!(await keyboard())) {
		await nativeTap(session, ios, execute, pin, label + '-pin');
		await delay(900);
		await dismissPasswordSuggestion();
	}
	await probe.waitFor(keyboard, 'software keyboard', 20000);
	await settled();
}
async function testDialog(label: string, withKeyboard: boolean) {
	await openDialog(label);
	const before = await inspect();
	if (withKeyboard) {
		await openKeyboard(label);
		await inspect(pin);
	} else await hideKeyboard();
	await inspect(cancel);
	await inspect(submit);
	await wait(invalid, false);
	await nativeTap(session, ios, execute, submit, label + '-submit');
	await wait(invalid);
	await dismissPasswordSuggestion();
	await hideKeyboard();
	const after = await inspect();
	// A keyboard that left its gap behind would show as a page shorter than before it opened.
	// Firefox enlarges a small field and leaves the page so: the window then shows less of it, not
	// because of the keyboard. Compare at the zoom the page is at.
	const whole = after.layoutHeight * Math.min(1, after.width / after.layoutWidth);
	if (withKeyboard && after.height < whole - 60)
		throw Error('The page stayed ' + after.height + 'px high after the keyboard closed');
	if (withKeyboard) {
		await rotate(true);
		await probe.ask('center', cancel);
		await settled();
	}
	await nativeTap(session, ios, execute, cancel, label + '-cancel');
	await wait(dialog, false);
	await inspect();
}
/** What is typed must show. Some keyboards leave hardly more than the field's own height. */
async function seesField() {
	const { height } = await probe.ask('inspectPage');
	if (height >= 60) return inspect(pin);
	// Large text, a low phone and the keyboard: not even the field's own height is left.
	if (height < 36) return;
	if (!(await evaluate(reachable, pin)))
		throw Error('The field is hidden in the ' + height + 'px left');
}
async function rotateWhileTyping() {
	await openDialog('typing');
	await openKeyboard('typing');
	await rotate(true);
	if (await keyboard()) await seesField();
	await rotate(false);
	if (await keyboard()) await seesField();
	await hideKeyboard();
	await inspect(submit);
	await nativeTap(session, ios, execute, cancel, 'typing-cancel');
	await wait(dialog, false);
}
async function swipeBehindDialog() {
	await openDialog('swipe');
	await hideKeyboard();
	for (const direction of ['up', 'down'] as const) {
		await swipe(session, ios, direction);
		await settled();
		// Browser bars that fold or return behind the dialog must not take its buttons away.
		await inspect(submit);
		await inspect(cancel);
	}
	await nativeTap(session, ios, execute, cancel, 'swipe-cancel');
	await wait(dialog, false);
}
/** Opens a layer, checks it all, proves its lowest control is not under a bar, then closes it. */
async function testLayer(spec: Layer) {
	if (spec.needs === 'video' && !(await evaluate(playsVideo)))
		return 'This browser cannot play the lessons';
	if (spec.needs === 'camera' && !(await evaluate(hasCamera))) return 'No camera here';
	await visit(spec.route);
	// A menu that closed again under a slow emulator's press leaves the next step nothing to press:
	// open it once more from the start. One that never stays open fails the second time too.
	await runSteps(driver, spec.open).catch(async (error) => {
		if (!/"rect":\[0,0,0,0\]/.test(error.message)) throw error;
		console.warn('The layer closed before its control was pressed: opening it again');
		await visit(spec.route);
		await runSteps(driver, spec.open);
	});
	await until(async () => !!(await evaluate(layer)), 'a layer');
	if (spec.fill) await runSteps(driver, [spec.fill]);
	// Filled in or not, a person puts the keyboard away before reaching for the layer's buttons; then
	// a narrow screen goes back to its own size, which Firefox leaves enlarged while a field is used.
	if (await keyboard()) await hideKeyboard();
	await settled();
	// What the layer asked of the system (the camera) comes in over it a moment later.
	if (spec.needs === 'camera') {
		await delay(1500);
		await declineSavingPassword();
	}
	await dismissTranslate();
	await audit(driver, 'open');
	const open = await evaluate(depth);
	const lowest = await probe.ask('lowest');
	if (lowest) {
		// Firefox zooms in on a field it finds small, on a narrow screen: a person pans back.
		if (!ios) await pan(lowest);
		writeFileSync(RESULTS + '/layer-' + spec.name + '.png', await screen(ios));
		await markTarget(execute, lowest, () => capture());
	}
	if (!(await probe.ask('closer'))) return;
	if (!ios) await pan('[data-ci-closer]');
	await nativeTap(session, ios, execute, '[data-ci-closer]', 'layer-' + spec.name + '-close');
	await until(async () => (await evaluate(depth)) < open, 'it to close', 8000);
}
async function testPage(route: string) {
	await visit(route);
	// The check-in gives its code field the focus, and Safari on iPadOS 27 raises the keyboard for it.
	// The page's own layout is what is checked here: put it away, as the student would.
	if (await keyboard()) {
		console.log('The keyboard opened with ' + route);
		await hideKeyboard();
	}
	const problems: string[] = [];
	const look = (label: string) =>
		audit(driver, label).catch((error) => problems.push(error.message));
	await look('as it opens');
	// Where the browser offers WebGL, the map must have drawn. Chrome on the emulators offers none (their
	// only GPU draws in software): there the app's own fallback is what is checked.
	if (route.split(/[/?]/)[0] === 'map' && !site.noWebGL && (await evaluate(mapState)).webgl2)
		await probe
			.waitFor(() => evaluate(mapDrawn), 'the map drawn', 20000)
			.catch(async () =>
				problems.push('The map drew nothing: ' + JSON.stringify(await evaluate(mapState)))
			);
	if (await evaluate(openSheet)) {
		await delay(900);
		await look('sheet');
		await evaluate(closeSheet);
	}
	const path = new URL(await probe.ask('url')).pathname;
	const wanted = new URL(url(site.demo, route)).pathname;
	if (path !== wanted && !(route === 'settings' && path === '/settings/appearance'))
		problems.push('Redirect to ' + path);
	if (problems.length) throw Error(problems.join(' || '));
}
async function offline() {
	// The app keeps its shell: without a network the sign-in page opens and says so.
	if (ios) {
		// Safari on iOS may run a site's worker in an older process of the same site (both builds are
		// served from 127.0.0.1) that it has since suspended, and the install then never ends. A
		// student's Safari has one process for the app: start it afresh with only this page.
		await session!.execute('mobile: terminateApp', { bundleId: 'com.apple.mobilesafari' });
		await delay(1500);
		await run('xcrun', ['simctl', 'openurl', process.env.UDID!, url(site.prod, 'login')]);
		await probe.goto();
		await declineSavingPassword();
	} else await probe.goto(url(site.prod, 'login'));
	await probe
		.waitFor(() => probe.ask('controlled'), 'the service worker', 90000)
		.catch(async (e) => {
			throw Error(
				e.message +
					': ' +
					JSON.stringify(await evaluate(workerState).catch((x) => x.message)) +
					' worker: ' +
					site.worker.slice(-8).join(', ')
			);
		});
	// A slow device may still be loading the page: cutting it off there tests something else.
	await probe.waitFor(async () => (await probe.ask('pending')) === true, 'the sign-in page', 45000);
	let asked = site.answers,
		since = Date.now();
	await probe.waitFor(
		async () => {
			if (asked !== site.answers) since = Date.now();
			asked = site.answers;
			return Date.now() - since > 2500;
		},
		'the last of its code',
		45000
	);
	site.network = 'offline';
	await probe.ask('go', url(site.prod, 'login')).catch(() => {});
	await delay(1500);
	await probe.waitFor(
		async () =>
			(await probe.ask('pending')) === true && (await probe.ask('exists', 'input[name=username]')),
		'the sign-in page from the cache',
		30000
	);
	await audit(driver, 'offline');
}
const stopRecording = record(ios ? 'ios' : 'android');
try {
	if (!ios)
		for (const port of [site.prod, site.demo]) await adb('reverse', 'tcp:' + port, 'tcp:' + port);
	if (firefox) {
		const pkg = 'org.mozilla.firefox';
		await adb('shell', 'am', 'force-stop', pkg);
		// Firefox reads these only as the device's debug app. Drawn through the emulator's graphics it
		// stops painting sooner or later and takes the whole screen with it, so it draws in software.
		const settings = RESULTS + '/geckoview.yaml';
		writeFileSync(
			settings,
			'prefs:\n  gfx.webrender.software: true\n  browser.translations.enable: false\n' +
				'  intl.accept_languages: "it"\n  signon.generation.enabled: false\n  signon.rememberSignons: false\n' +
				'  signon.autofillForms: false\n  browser.translations.automaticallyPopup: false\n' +
				'  extensions.formautofill.addresses.enabled: false\n  extensions.formautofill.creditCards.enabled: false\n' +
				// The emulator's own video decoder needs the host's GPU, which these hosts lack: every
				// lesson failed to decode. Android's software decoder is what a phone without one uses.
				'  media.hardware-video-decoding.enabled: false\n'
		);
		await adb('push', settings, `/data/local/tmp/${pkg}-geckoview-config.yaml`);
		await adb('shell', 'am', 'set-debug-app', '--persistent', pkg);
		await adb(
			'shell',
			'am',
			'start',
			'-W',
			'-a',
			'android.intent.action.VIEW',
			'-d',
			url(site.prod, 'login'),
			'--ez',
			'automationtest',
			'true',
			'--ez',
			'performancetest',
			'true',
			'-p',
			pkg
		);
	} else if (samsung) {
		await adb('shell', 'am', 'force-stop', SAMSUNG);
		await adb(
			'shell',
			'am',
			'start',
			'-W',
			'-a',
			'android.intent.action.VIEW',
			'-d',
			url(site.prod, 'login'),
			'-p',
			SAMSUNG
		);
	} else {
		// Nothing has been tested yet: a session that cannot start is the driver's failure.
		session = await remote({
			hostname: '127.0.0.1',
			port: 4723,
			path: '/',
			// Appium advertises BiDi before all navigation commands are available.
			capabilities: { ...capabilities, 'wdio:enforceWebDriverClassic': true },
			connectionRetryCount: 0,
			connectionRetryTimeout: ios ? 1200000 : 240000,
			logLevel: 'warn'
		}).catch((error) => {
			throw Object.assign(error, { died: true });
		});
		console.log(session.capabilities);
		report.data.browserVersion ??= session.capabilities.browserVersion;
		if (ios) await run('xcrun', ['simctl', 'openurl', process.env.UDID!, url(site.prod, 'login')]);
		else await session.url(url(site.prod, 'login'));
	}
	// Samsung Internet's welcome comes first, and the page only once it is answered.
	let waiting = samsung;
	const answering = (async () => {
		for (let i = 0; waiting && i < 40; i++)
			if (!(await answerSamsung().catch(() => false))) await delay(2000);
	})();
	try {
		await probe.goto();
	} finally {
		waiting = false;
		await answering;
	}
	if (await browserDied())
		throw Object.assign(Error('The browser opened the page but draws no frames'), { died: true });
	await wait('input[name=username]');
	// It comes a moment after the page. Every press would land on it.
	for (let i = 0; i < 3; i++) {
		await delay(1500);
		await dismissWelcome();
	}
	// A page that stops answering says nothing about itself: keep the stack of Safari's busiest page
	// process. The device script keeps the crash reports.
	async function hung(file: string) {
		if (
			!ios ||
			(await probe.ask('url', undefined, 8000).then(
				() => true,
				() => false
			))
		)
			return;
		const { stdout } = await run('ps', ['-Ao', 'pid,pcpu,comm']);
		const busy = stdout
			.split('\n')
			.filter((line) => line.includes('WebKit.WebContent'))
			.map((line) => line.trim().split(/\s+/))
			// The CPU column, which the subtraction reads as a number.
			.sort((x: any[], y: any[]) => y[1] - x[1])[0];
		if (busy) await run('sample', [busy[0], '3', '-file', file + '-stack.txt']).catch(() => {});
	}
	// Failures are collected. Only a dead browser ends the run, which then starts again once.
	async function scenario(label: string, test: () => Promise<unknown>) {
		if (only && !only.test(label)) return;
		site.errors.length = 0;
		await declineSavingPassword().catch(() => {});
		await answerSamsung().catch(() => {});
		await dismissTranslate().catch(() => {});
		site.network = 'ok';
		// "Pixel Launcher keeps stopping", over whatever is being tested.
		if (!ios)
			await adb(
				'shell',
				'am',
				'broadcast',
				'-a',
				'android.intent.action.CLOSE_SYSTEM_DIALOGS'
			).catch(() => {});
		const passed = await report.scenario(
			label,
			async () => {
				const skipped = await test();
				if (site.errors.length) throw Error('Exceptions: ' + site.errors.join(' | '));
				return skipped;
			},
			async (failed) => {
				const file = RESULTS + '/' + failed.replace(/[^\w.-]+/g, '_') + '-failure';
				writeFileSync(file + '.png', await screen(ios));
				await hung(file).catch((e) => console.warn('No stack:', e.message));
				const traces = await probe.ask('trace', undefined, 5000).catch(() => ({}));
				const state = await probe
					.ask('inspectPage', undefined, 5000)
					.catch((e) => ({ error: e.message }));
				writeFileSync(
					file + '.json',
					JSON.stringify(
						{ ...state, ...traces, errors: site.errors, requests: site.requests.slice(-60) },
						null,
						'\t'
					)
				);
			}
		);
		site.network = 'ok';
		if (!passed && (await browserDied()))
			throw Object.assign(Error('The browser died during ' + label), { died: true });
	}
	await scenario('login', async () => {
		await delay(500);
		await audit(driver, 'login');
	});
	await scenario('toolbar', async () => {
		await rotate(false);
		await toolbar();
	});
	await scenario('portrait', () => testDialog('portrait', false));
	await scenario('keyboard', () => testDialog('keyboard', true));
	await scenario('rotation while typing', async () => {
		await rotate(false);
		await rotateWhileTyping();
	});
	await scenario('swipe behind a dialog', async () => {
		await rotate(false);
		await swipeBehindDialog();
	});
	await scenario('landscape', async () => {
		await rotate(true);
		await testDialog('landscape', false);
	});
	// Each page once per device. Every second device turns first, so a family sees both ways.
	const turned = process.env.TURNED === '1';
	await rotate(turned);
	for (const route of pages)
		await scenario((turned ? 'landscape ' : 'page ') + route, () => testPage(route));
	await rotate(false);
	for (const spec of layers)
		if (!spec.wide && !(spec.phone && tablet))
			await scenario('layer ' + spec.name, () => testLayer(spec));
	for (const flow of flows)
		await scenario('flow ' + flow.name, async () => {
			await visit(flow.route, flow.prod ? site.prod : site.demo);
			await runSteps(driver, flow.steps);
		});
	await scenario('login without a network', offline);
	// Each iPhone already exercised the system default. Split alternative
	// positions across models so a missing preference is visible in CI.
	if (ios && !tablet) {
		const version = parseInt(process.env.VERSION!);
		const model = process.env.DEVICE!;
		const layout = model.includes('Max')
			? 'Top'
			: model.endsWith('e') || model.includes('SE')
				? 'Bottom'
				: version >= 26
					? 'Compact'
					: 'Bottom';
		const { setPhoneToolbar } = await import('./safari.ts');
		await scenario('safari-' + layout, async () => {
			await setPhoneToolbar(session!, version, layout);
			await testDialog('safari-' + layout, false);
		});
	}
} catch (error) {
	try {
		writeFileSync(RESULTS + '/failure.png', await screen(ios));
	} catch (e) {
		console.error(e);
	}
	report.data.died = (error as Death).message;
	if (!(error as Death).died) throw error;
	console.error('The browser or its driver died.', error);
	process.exitCode = BROWSER_DIED;
} finally {
	await stopRecording();
	const died = process.exitCode;
	report.finish();
	if (died) process.exitCode = died;
	if (unprevented.size)
		console.log('::warning title=Popups::Still answered over the page: ' + [...unprevented].join('; '));
	site.close();
	// A dead driver cannot end its session either.
	await session?.deleteSession().catch((e) => console.error(e.message));
}
// As in desktop.ts: nothing may keep the process once the report is written.
process.exit();
