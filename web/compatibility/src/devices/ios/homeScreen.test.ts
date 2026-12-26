// The web app added to the Home Screen, against a stand-in Safari.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { IDLE_WAIT } from './capabilities.ts';
import { addToHomeScreen } from './ui.ts';

test('the form that adds the web app is waited for, as it slides in, and its icon as long as XCTest does by itself', async () => {
	let looks = 0;
	const done: string[] = [];
	const browser = {
		execute: async (command: string) => void done.push(command),
		updateSettings: async (settings: { defaultActiveApplication: string; waitForIdleTimeout: number }) =>
			void done.push(`${settings.defaultActiveApplication} ${settings.waitForIdleTimeout} s`),
		findElements: async (_using: string, predicate: string) => {
			const found = ['Share', 'Add to Home Screen', 'Add', 'MyBicocca'].find((label) => predicate.includes(`"${label}"`));
			// The field is not there on the first look, as on iOS 26.5 under load.
			if (predicate.includes('XCUIElementTypeTextField')) return looks++ ? [{ ELEMENT: 'field' }] : [];
			return found ? [{ ELEMENT: found }] : [];
		},
		isElementDisplayed: async () => true,
		getElementRect: async () => ({ x: 10, y: 100, width: 100, height: 40 }),
		getElementAttribute: async () => 'MyBicocca',
		elementClear: async () => {},
		elementSendKeys: async (id: string, text: string) => void done.push(`${id}: ${text}`),
		elementClick: async (id: string) => void done.push(id)
	} as unknown as WebdriverIO.Browser;
	await addToHomeScreen({ browser, bundle: 'com.apple.mobilesafari', native: async () => {}, window: async () => ({ width: 440, height: 956 }) }, 'MyBicocca');
	assert.deepEqual(done.filter((d) => !d.startsWith('mobile: ')), ['Share', 'Add to Home Screen', 'field: MyBicocca', 'Add', 'com.apple.springboard 10 s', 'MyBicocca', `auto ${IDLE_WAIT} s`]);
});
