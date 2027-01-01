// What becomes of the device's own tab as the browser builds it again, or as it is put in another's place.
import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { DeviceDied } from '../../device.ts';
import type { Common } from '../parts.ts';
import type { Handles, Reached } from '../start/reached.ts';
import { Tabs } from './tabs.ts';

/** The driver's tabs, the one it is on, and what the device knows of them. */
let there: string[];
let on: string;
let handles: Handles;
let opened: { url: string; known: Handles }[];
let tabs: Tabs;

afterEach(() => mock.restoreAll());
beforeEach(async () => {
	there = ['first'];
	on = 'first';
	handles = {};
	opened = [];
	mock.method(console, 'log', () => {});
	const browser = {
		getWindowHandle: async () => on,
		getWindowHandles: async () => [...there],
		switchToWindow: async (handle: string) => void (on = handle),
		createWindow: async () => (there.push('second'), { handle: 'second' }),
		closeWindow: async () => void (there = there.filter((handle) => handle !== on))
	} as unknown as WebdriverIO.Browser;
	tabs = new Tabs({ setup: { target: { browser: 'firefox' } }, info: { browser: 'Firefox' }, notes: {} } as unknown as Common, {
		reached: () => ({ by: 'webdriver', tabs: handles }) as Reached,
		web: (work: (browser: WebdriverIO.Browser) => Promise<unknown>) => work(browser),
		socket: () => undefined,
		sleep: async () => {},
		open: async (url: string) => void opened.push({ url, known: { ...handles } })
	} as unknown as ConstructorParameters<typeof Tabs>[1]);
	await tabs.adoptWindows();
});

test("the tab put in the place of the device's own is its own from then on, and the driver is still to go there", async () => {
	await tabs.replaceTab('http://127.0.0.1:4002/');
	assert.deepEqual(there, ['second']);
	assert.deepEqual(opened, [{ url: 'http://127.0.0.1:4002/', known: { main: 'second', current: undefined } }]);
});

test('a tab the browser built again is followed', async () => {
	there = ['again'];
	await tabs.followRebuiltTab('the font size changed');
	assert.equal(on, 'again');
	assert.deepEqual(handles, { main: 'again', current: 'again' });
});

test('where two are there instead, the device is lost, and its own tab is still the one it had', async () => {
	there = ['one', 'other'];
	await assert.rejects(tabs.followRebuiltTab('the font size changed'), DeviceDied);
	assert.equal(handles.main, 'first');
});
