import { remote } from 'webdriverio';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { serve, url, routes } from './server.js';
import { inspectPage, check, openPin, submit, cancel, pin, invalid, dialog } from './checks.js';
import { nativeTap, screen } from './device.js';

const name = process.argv[2];
const ios = name === 'ios',
	desktop = name === 'safari',
	firefox = name === 'firefox';
const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8' }).trim();
const capabilities = desktop
	? { browserName: 'safari' }
	: ios
		? {
				platformName: 'iOS',
				browserName: 'Safari',
				'appium:automationName': 'XCUITest',
				'appium:udid': process.env.UDID,
				'appium:deviceName': process.env.DEVICE,
				'appium:forceSimulatorSoftwareKeyboardPresence': true,
				'appium:connectHardwareKeyboard': false,
				'appium:wdaLaunchTimeout': 120000,
				'appium:newCommandTimeout': 180
			}
		: firefox
			? {
					browserName: 'firefox',
					'moz:firefoxOptions': {
						androidPackage: 'org.mozilla.firefox',
						prefs: { 'browser.shell.checkDefaultBrowser': false }
					}
				}
			: {
					platformName: 'Android',
					browserName: 'Chrome',
					'appium:automationName': 'UiAutomator2',
					'appium:deviceName': 'emulator',
					'appium:newCommandTimeout': 180,
					'appium:goog:chromeOptions': {
						args: ['--disable-fre', '--no-default-browser-check', '--no-first-run']
					}
				};
const site = await serve();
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
	await session.waitUntil(
		() => session.execute((l) => screen.width > screen.height === l, landscape),
		{ timeout: 10000 }
	);
}
async function keyboard() {
	if (ios) return session.isKeyboardShown();
	return /mInputShown=true|isInputViewShown=true/.test(adb('shell', 'dumpsys', 'input_method'));
}
async function testDialog(label, withKeyboard) {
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
		capabilities,
		connectionRetryCount: 0,
		connectionRetryTimeout: 240000,
		logLevel: 'warn'
	});
	console.log(session.capabilities);
	await session.url(url(site.prod, 'login'));
	await wait('input[name=username]');
	await inspect();
	if (!desktop) await rotate(false);
	await testDialog('portrait', false);
	if (!desktop) {
		await testDialog('keyboard', true);
		await testDialog('landscape', false);
		await rotate(false);
	}
	for (const route of routes) {
		console.log(route);
		await session.url(url(site.demo, route));
		await wait('main h1');
		await wait('.sk', false);
		const state = await inspect();
		if (
			!(route === 'settings' && new URL(state.url).pathname === '/settings/appearance') &&
			new URL(state.url).pathname !== new URL(url(site.demo, route)).pathname
		)
			throw Error('Redirect to ' + state.url);
	}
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
