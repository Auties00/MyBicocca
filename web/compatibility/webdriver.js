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
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();
const site = await serve();
const capabilities = desktop
	? { browserName: 'safari' }
	: ios
		? {
				platformName: 'iOS',
				browserName: 'Safari',
				'appium:automationName': 'XCUITest',
				'appium:udid': process.env.UDID,
				'appium:deviceName': process.env.DEVICE,
				// simctl already booted a fresh device. Avoid a second UI launch and
				// locale reset during the session's startup budget.
				'appium:noReset': true,
				'appium:isHeadless': true,
				'appium:forceAppLaunch': true,
				'appium:simulatorStartupTimeout': 420000,
				'appium:forceSimulatorSoftwareKeyboardPresence': true,
				'appium:connectHardwareKeyboard': false,
				'appium:wdaLaunchTimeout': 300000,
				'appium:wdaStartupRetries': 1,
				'appium:showXcodeLog': true,
				'appium:usePrebuiltWDA': true,
				'appium:derivedDataPath': process.env.WDA_BUILD,
				'appium:webviewConnectTimeout': 120000,
				'appium:webviewConnectRetries': 50,
				'appium:safariInitialUrl': url(site.prod, 'login'),
				'appium:newCommandTimeout': 180
			}
		: firefox
			? {
					browserName: 'firefox',
					'moz:firefoxOptions': {
						androidPackage: 'org.mozilla.firefox',
						// Fenix's automation launch mode suppresses the first-run carousel.
						androidIntentArguments: [
							'--ez',
							'automationtest',
							'true',
							'--ez',
							'performancetest',
							'true'
						],
						prefs: { 'browser.shell.checkDefaultBrowser': false }
					}
				}
			: {
					platformName: 'Android',
					browserName: 'Chrome',
					'appium:automationName': 'UiAutomator2',
					'appium:deviceName': 'emulator',
					'appium:newCommandTimeout': 180,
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
async function wait(selector, present = true) {
	await session.waitUntil(
		async () => (await session.execute((s) => !!document.querySelector(s), selector)) === present,
		{ timeout: 30000, interval: 250, timeoutMsg: 'Waiting for ' + selector + ' present=' + present }
	);
}
async function inspect(selector) {
	return check(await session.execute(inspectPage, selector));
}
async function rotate(landscape) {
	if (ios) await session.setOrientation(landscape ? 'LANDSCAPE' : 'PORTRAIT');
	else {
		adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
		adb('shell', 'settings', 'put', 'system', 'user_rotation', landscape ? '1' : '0');
	}
	await delay(1200);
	await session.waitUntil(() => session.execute((l) => innerWidth > innerHeight === l, landscape), {
		timeout: 10000
	});
}
async function keyboard() {
	if (ios) return session.isKeyboardShown();
	return /mInputShown=true|isInputViewShown=true/.test(adb('shell', 'dumpsys', 'input_method'));
}
async function toolbar() {
	await session.url(url(site.demo, 'services'));
	await wait('main h1');
	await wait('.sk', false);
	await delay(600);
	const nav = '[data-shell-tabbar] a[data-shell-destination]:not([aria-current])';
	const hasTabs = await session.execute((s) => !!document.querySelector(s), nav);
	const states = [];
	for (const direction of ['initial', 'up', 'down']) {
		if (direction !== 'initial') await swipe(session, ios, direction);
		const state = await inspect(hasTabs ? nav : undefined);
		states.push({
			direction,
			height: state.height,
			offset: state.top,
			scroll: await session.execute(() => scrollY)
		});
		writeFileSync('results/toolbar-' + direction + '.png', screen(ios));
	}
	console.log('Toolbar geometry', states);
	if (states.every((s) => s.height === states[0].height))
		console.log('Fixed viewport during swipe. Toolbar collapse not confirmed on this device.');
	if (hasTabs) {
		const destination = await session.execute((s) => document.querySelector(s).pathname, nav);
		await nativeTap(session, ios, nav, 'tabbar');
		await session.waitUntil(() => session.execute((p) => location.pathname === p, destination), {
			timeout: 10000
		});
	}
}
// A same-origin HTML document keeps the Safari debugger connected across navigations.
async function resetPage() {
	await session.url(url(site.demo, '__blank'));
	await session.waitUntil(() => session.execute(() => document.title === 'Reset'), {
		timeout: 15000
	});
}
async function testDialog(label, withKeyboard) {
	await resetPage();
	await session.url(url(site.demo, 'settings/security'));
	await wait(openPin);
	const card = await session.$(openPin);
	await card.scrollIntoView({ block: 'center' });
	await card.click();
	await wait(pin);
	await delay(700);
	if (!desktop) {
		if (withKeyboard) {
			if (!(await keyboard())) await session.$(pin).click();
			await session.waitUntil(keyboard, {
				timeout: 8000,
				timeoutMsg: 'Software keyboard did not open'
			});
			await delay(500);
			await inspect(pin);
		} else if (await keyboard()) {
			await session.execute(() => document.activeElement.blur());
			await session.waitUntil(async () => !(await keyboard()), { timeout: 8000 });
		}
		await delay(500);
	}
	await inspect(cancel);
	await inspect(submit);
	await wait(invalid, false);
	if (desktop) await session.$(submit).click();
	else await nativeTap(session, ios, submit, label + '-submit');
	await wait(invalid);
	if (!desktop) {
		await session.execute(() => document.activeElement.blur());
		await delay(650);
		if (withKeyboard) await rotate(true);
		await nativeTap(session, ios, cancel, label + '-cancel');
	} else await session.$(cancel).click();
	await wait(dialog, false);
	await inspect();
}
try {
	if (!desktop && !ios)
		for (const port of [site.prod, site.demo]) adb('reverse', 'tcp:' + port, 'tcp:' + port);
	session = await remote({
		hostname: '127.0.0.1',
		port: desktop ? 4444 : firefox ? 4445 : 4723,
		path: '/',
		// Appium advertises BiDi before all navigation commands are available.
		capabilities: { ...capabilities, 'wdio:enforceWebDriverClassic': true },
		connectionRetryCount: 0,
		connectionRetryTimeout: ios ? 1200000 : 240000,
		logLevel: 'warn'
	});
	console.log(session.capabilities);
	await session.url(url(site.prod, 'login'));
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
		await session.execute(() => document.fonts.ready.then(() => true));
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
			await resetPage();
			await session.url(url(site.demo, route));
			await session.waitUntil(
				async () => {
					const path = await session.execute(() => location.pathname);
					return (
						path === new URL(url(site.demo, route)).pathname ||
						(route === 'settings' && path === '/settings/appearance')
					);
				},
				{ timeout: 30000, timeoutMsg: 'Did not reach ' + route }
			);
			await wait('main h1');
			await wait('.sk', false);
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
