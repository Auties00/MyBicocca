import { bridge } from './bridge.js';
import { paint, erase } from './markers.js';
import { remote } from 'webdriverio';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { serve, url, routes } from './server.js';
import { inspectPage, check, openPin, submit, cancel, pin, invalid, dialog } from './checks.js';
import { nativeTap, screen, swipe } from './device.js';

const name = process.argv[2];
const ios = name === 'ios',
	desktop = name === 'safari',
	firefox = name === 'firefox';
const adb = (...args) =>
	execFileSync('adb', args, {
		encoding: 'utf8',
		timeout: 45000,
		maxBuffer: 8 * 1024 * 1024
	}).trim();
const probe = desktop ? undefined : bridge();
const site = await serve(probe);
const capabilities = desktop
	? { browserName: 'safari' }
	: ios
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
				'appium:newCommandTimeout': 900
			}
		: {
				platformName: 'Android',
				browserName: 'Chrome',
				'appium:automationName': 'UiAutomator2',
				'appium:deviceName': 'emulator',
				'appium:newCommandTimeout': 900,
				'appium:chromeOptions': {
					args: [
						'--disable-features=Translate',
						'--disable-fre',
						'--no-default-browser-check',
						'--no-first-run'
					]
				}
			};
mkdirSync('results', { recursive: true });
let session;

async function execute(fn, selector) {
	if (desktop) return session.execute(fn, selector);
	if (fn === inspectPage) return probe.ask('inspectPage', selector);
	if (fn === paint) return probe.ask('paint', selector);
	if (fn === erase) return probe.ask('erase', selector);
	throw Error('Unsupported mobile operation');
}
async function wait(selector, present = true) {
	if (desktop)
		return session.waitUntil(
			async () => (await session.execute((s) => !!document.querySelector(s), selector)) === present,
			{ timeout: 30000 }
		);
	await probe.waitFor(
		async () => (await probe.ask('exists', selector)) === present,
		selector + ' present=' + present
	);
}
async function inspect(selector) {
	return check(await execute(inspectPage, selector));
}
async function rotate(landscape) {
	if (ios) {
		try {
			await session.setOrientation(landscape ? 'LANDSCAPE' : 'PORTRAIT');
		} catch (e) {
			// WDA can report a failed rotation before UIKit updates its orientation.
			// Always require the physical display and the page to turn below.
			if (!e.message.includes('Unable To Rotate Device')) throw e;
			console.warn('Verifying rotation after a delayed orientation change');
		}
	} else {
		adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
		adb('shell', 'settings', 'put', 'system', 'user_rotation', landscape ? '1' : '0');
	}
	await delay(1200);
	await probe.waitFor(
		async () => {
			// simctl writes the raw portrait pixel buffer even after rotating.
			const png = ios ? null : screen(false);
			const physical = ios
				? await session.getWindowRect()
				: { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
			const state = await probe.ask('inspectPage');
			return (
				physical.width > physical.height === landscape &&
				(ios ? state.layoutWidth > state.layoutHeight : state.landscape) === landscape
			);
		},
		landscape ? 'landscape' : 'portrait',
		15000
	);
}
// The browser's generated password suggestion replaces the keyboard in Safari
// and Firefox. Decline that suggestion before testing actual keyboard visibility.
async function dismissPasswordSuggestion() {
	if (firefox) {
		const view = '/data/local/tmp/mybicocca-window.xml';
		adb('shell', 'rm', '-f', view);
		const result = adb('shell', 'uiautomator', 'dump', view);
		if (!result.includes(view)) {
			console.warn('Android accessibility tree unavailable', result);
			return;
		}
		const xml = adb('exec-out', 'cat', view);
		if (!/strong password|translate from|private translations/i.test(xml)) return;
		const node = xml.match(/<node [^>]*(?:text|content-desc)="Not now"[^>]*>/i)?.[0];
		const bounds = node?.match(/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/);
		if (!bounds) return;
		console.log('Dismissing Firefox suggestion');
		const [, left, top, right, bottom] = bounds.map(Number);
		adb(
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
	const suggestion = await session.findElements(
		'-ios predicate string',
		'label CONTAINS[c] "strong password"'
	);
	const predicate = suggestion.length
		? 'label == "Not Now" OR (type == "XCUIElementTypeButton" AND (label == "Close" OR label == "Dismiss"))'
		: 'label == "Not Now"';
	const buttons = await session.$$('-ios predicate string:' + predicate);
	// The system sheet is above Safari's web content. Prefer its final Close
	// button to any earlier control in the page itself.
	for (const button of [...buttons].reverse()) {
		if (await button.isDisplayed()) {
			console.log('Dismissing the iOS strong password suggestion');
			await button.click();
			await delay(800);
			break;
		}
	}
}
async function keyboard() {
	if (ios) return session.isKeyboardShown();
	return /mInputShown=true|isInputViewShown=true/.test(adb('shell', 'dumpsys', 'input_method'));
}
async function toolbar() {
	await probe.goto(url(site.demo, 'services'));
	await wait('main h1');
	await wait('.sk', false);
	await delay(600);
	if (firefox) await dismissPasswordSuggestion();
	if (name === 'chrome' && Number(process.env.API) >= 33) {
		// Android 13+ system images may ask to enable notifications on first launch.
		await session.switchContext('NATIVE_APP');
		const notices = await session.findElements(
			'-android uiautomator',
			'new UiSelector().textContains("Chrome notifications")'
		);
		if (notices.length) {
			console.log('Declining Chrome notification onboarding');
			await session.$('android=new UiSelector().text("No thanks")').click();
			await delay(500);
		}
	}
	const nav = '[data-shell-tabbar] a[data-shell-destination]:not([aria-current])';
	const hasTabs = await probe.ask('exists', nav);
	if (!hasTabs && (await inspect()).layoutWidth < 600)
		throw Error('Missing phone tab bar on Services');
	const states = [];
	for (const direction of ['initial', 'up', 'down']) {
		if (direction !== 'initial') await swipe(session, ios, direction);
		const state = await inspect(hasTabs ? nav : undefined);
		states.push({
			direction,
			height: state.height,
			offset: state.top,
			scroll: state.scroll
		});
		writeFileSync('results/toolbar-' + direction + '.png', screen(ios));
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
			15000
		);
	}
}
async function navigate(route) {
	if (!desktop) return probe.goto(url(site.demo, route));
	// A map or file viewer can schedule a final redirect. Confirm the old document
	// unloaded before allowing its heading to satisfy the next route's check.
	await session.waitUntil(
		async () => {
			await session.url('about:blank');
			return session.execute(() => location.href === 'about:blank');
		},
		{ timeout: 20000, interval: 1000 }
	);
	await session.url(url(site.demo, route));
	await session.waitUntil(
		async () => {
			const path = await session.execute(() => location.pathname);
			return (
				path === new URL(url(site.demo, route)).pathname ||
				(route === 'settings' && path === '/settings/appearance')
			);
		},
		{ timeout: 30000 }
	);
}
async function testDialog(label, withKeyboard) {
	await navigate('settings/security');
	await wait(openPin);
	if (desktop) {
		const card = await session.$(openPin);
		await card.scrollIntoView({ block: 'center' });
		await card.click();
	} else {
		// The illustration can exceed the landscape viewport. Tap the card's
		// actual radio label, which remains a complete visible action.
		const caption = openPin + ' + .caption';
		await probe.ask('center', caption);
		await delay(750);
		await nativeTap(session, ios, execute, caption, label + '-open');
	}
	await wait(pin);
	await delay(700);
	if (!desktop) {
		await dismissPasswordSuggestion();
		if (withKeyboard) {
			if (!(await keyboard())) {
				await nativeTap(session, ios, execute, pin, label + '-pin');
				await delay(900);
				await dismissPasswordSuggestion();
			}
			try {
				await probe.waitFor(keyboard, 'software keyboard', 10000);
			} catch (error) {
				if (ios) writeFileSync('results/keyboard.xml', await session.getPageSource());
				throw error;
			}
			await delay(500);
			await inspect(pin);
		} else if (await keyboard()) {
			await probe.ask('blur');
			await probe.waitFor(async () => !(await keyboard()), 'hidden keyboard', 10000);
		}
		await delay(500);
	}
	await inspect(cancel);
	await inspect(submit);
	await wait(invalid, false);
	if (desktop) await session.$(submit).click();
	else await nativeTap(session, ios, execute, submit, label + '-submit');
	await wait(invalid);
	if (!desktop) {
		await dismissPasswordSuggestion();
		await probe.ask('blur');
		await delay(650);
		if (withKeyboard) await rotate(true);
		await nativeTap(session, ios, execute, cancel, label + '-cancel');
	} else await session.$(cancel).click();
	await wait(dialog, false);
	await inspect();
}
try {
	if (!desktop && !ios)
		for (const port of [site.prod, site.demo]) adb('reverse', 'tcp:' + port, 'tcp:' + port);
	if (firefox) {
		const pkg = 'org.mozilla.firefox';
		adb('shell', 'am', 'force-stop', pkg);
		adb(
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
	} else {
		session = await remote({
			hostname: '127.0.0.1',
			port: desktop ? 4444 : 4723,
			path: '/',
			// Appium advertises BiDi before all navigation commands are available.
			capabilities: { ...capabilities, 'wdio:enforceWebDriverClassic': true },
			connectionRetryCount: 0,
			connectionRetryTimeout: ios ? 1200000 : 240000,
			logLevel: 'warn'
		});
		console.log(session.capabilities);
		if (ios)
			execFileSync('xcrun', ['simctl', 'openurl', process.env.UDID, url(site.prod, 'login')]);
		else await session.url(url(site.prod, 'login'));
	}
	if (probe) await probe.goto();
	await wait('input[name=username]');
	// Keep collecting independent failures even when a native control intercepts a tap.
	const failures = [];
	async function scenario(label, run) {
		console.log('Scenario', label);
		try {
			await run();
		} catch (error) {
			failures.push(error);
			console.error(label, error);
			const file = 'results/' + label + '-failure.png';
			if (desktop) await session.saveScreenshot(file);
			else writeFileSync(file, screen(ios));
		}
	}
	await scenario('login', async () => {
		if (desktop) await session.execute(() => document.fonts.ready.then(() => true));
		await delay(500);
		await inspect();
	});
	if (!desktop)
		await scenario('toolbar', async () => {
			await rotate(false);
			await toolbar();
		});
	await scenario('portrait', () => testDialog('portrait', false));
	if (!desktop) {
		await scenario('keyboard', () => testDialog('keyboard', true));
		await scenario('landscape', async () => {
			await rotate(true);
			await testDialog('landscape', false);
		});
		await rotate(false);
	}
	await scenario('routes', async () => {
		for (const route of routes) {
			console.log(route);
			// Do not match the previous document's heading while Safari is navigating.
			// Unload any active file viewer, timers and pending client-side redirects.
			// Unlike a new tab this also works in a single mobile WebDriver context.
			await navigate(route);
			await wait('main h1');
			await wait('.sk', false);
			// Give the map time to create its canvas and workers before unloading it.
			if (route.split(/[/?]/)[0] === 'map') await delay(2500);
			const state = await inspect();
			if (
				!(route === 'settings' && new URL(state.url).pathname === '/settings/appearance') &&
				new URL(state.url).pathname !== new URL(url(site.demo, route)).pathname
			)
				throw Error('Redirect to ' + state.url);
		}
	});
	// Each iPhone already exercised the system default. Split alternative
	// positions across models so a missing preference is visible in CI.
	if (ios && process.env.DEVICE.startsWith('iPhone')) {
		const version = parseInt(process.env.VERSION);
		const model = process.env.DEVICE;
		const layout = model.includes('Max')
			? 'Top'
			: model.endsWith('e') || model.includes('SE')
				? 'Bottom'
				: version >= 26
					? 'Compact'
					: 'Bottom';
		const { setPhoneToolbar } = await import('./safari.js');
		await scenario('safari-' + layout, async () => {
			await setPhoneToolbar(session, version, layout);
			await testDialog('safari-' + layout, false);
		});
	}
	if (failures.length)
		throw new AggregateError(failures, 'Failed ' + failures.length + ' compatibility scenarios');
} catch (error) {
	try {
		if (!desktop) writeFileSync('results/failure.png', screen(ios));
		else if (session) await session.saveScreenshot('results/failure.png');
	} catch (e) {
		console.error(e);
	}
	throw error;
} finally {
	site.close();
	await session?.deleteSession();
}
