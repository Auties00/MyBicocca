import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { DeviceDied, DeviceFault, isDeviceFault, type DeviceInfo } from '../device.ts';
import { Token } from './lease.ts';
import { BLUR, TYPING_ROOM, type TypingRoom } from './scripts.ts';
import { SheetKeys } from './sheetKeys.ts';
import { internals } from './device.ts';
import type { IosTarget } from './versions.ts';

const page: TypingRoom = { typing: false, width: 402, height: 680, ratio: 3 };
const keys = { ...page, typing: true, height: 428 };

test('the page has the keyboard: a text field focused and clearly less room than before the tap, said once', () => {
	const sheet = new SheetKeys();
	sheet.beforeTap(page);
	assert.deepEqual(sheet.shown({ ...page, typing: true }), { up: false }, 'the keys still on their way');
	const first = sheet.shown(keys);
	assert.equal(first.up, true);
	assert.match(first.said!, /428 px of the page show, 680 before the tap/);
	assert.deepEqual(sheet.shown(keys), { up: true });
	// Left, the field is without the focus at once, the keys are gone with the page's room back.
	assert.deepEqual(sheet.shown({ ...keys, typing: false }), { up: true });
	assert.deepEqual(sheet.shown(page), { up: false });
	assert.ok(sheet.shown(keys).said, 'said again the next time');
});

test('a page that keeps the keyboard\u2019s height after the field was left has no keyboard', () => {
	const sheet = new SheetKeys();
	sheet.beforeTap(page);
	assert.equal(sheet.shown(keys, 1000).up, true);
	const left = { ...keys, typing: false };
	assert.equal(sheet.shown(left, 3900).up, true, 'the keys on their way');
	assert.equal(sheet.shown(left, 4100).up, false);
	assert.equal(sheet.shown(left, 4200).up, false);
	assert.equal(sheet.shown(keys, 5000).up, true, 'a field again');
});

test('no keyboard: a focused field alone, a zoomed page, a small window, the bars, a turned page, nothing to compare with', () => {
	const shown = (before: TypingRoom, now: TypingRoom) => {
		const sheet = new SheetKeys();
		sheet.beforeTap(before);
		return sheet.shown(now).up;
	};
	assert.equal(shown(page, keys), true);
	assert.equal(shown(page, { ...page, typing: true }), false);
	assert.equal(shown({ ...page, height: 300 }, { ...page, height: 300, typing: true }), false, 'a small window');
	assert.equal(shown(page, { ...keys, height: 680 - 110 }), false, 'the bars back');
	assert.equal(shown(page, { ...keys, width: 750 }), false, 'turned');
	assert.equal(shown(page, { ...keys, width: 201, ratio: 6 }), false, 'another page zoom');
	assert.equal(shown(page, { ...keys, typing: false }), false, 'less room, no field');
	assert.equal(new SheetKeys().shown(keys).up, false);
});

test('a field the page focused itself, its keys up before the tap: compared with the last tap without one', () => {
	const sheet = new SheetKeys();
	sheet.beforeTap(page);
	sheet.beforeTap(keys);
	assert.equal(sheet.shown(keys).up, true);
});

test("the page's room is told without its pinch zoom, and only a field that takes text counts", () => {
	const room = (activeElement: object | null, visualViewport?: object) =>
		vm.runInNewContext(`(function () {${TYPING_ROOM}\n})()`, { window: { visualViewport }, document: { activeElement }, innerWidth: 402, innerHeight: 680, devicePixelRatio: 3 }) as TypingRoom;
	const field = { tagName: 'INPUT', type: 'text' };
	assert.deepEqual({ ...room(field, { width: 201, height: 340, scale: 2 }) }, { ...page, typing: true });
	assert.deepEqual({ ...room(null) }, page);
	for (const [element, typing] of [
		[{ tagName: 'TEXTAREA' }, true],
		[{ tagName: 'DIV', isContentEditable: true }, true],
		[{ tagName: 'IFRAME', contentDocument: { activeElement: field } }, true],
		[{ ...field, readOnly: true }, false],
		[{ tagName: 'INPUT', type: 'date' }, false],
		[{ tagName: 'BUTTON', type: 'button', value: '' }, false],
		[{ tagName: 'BODY' }, false]
	] as const)
		assert.equal(room(element).typing, typing, JSON.stringify(element));
});

test("once the driver has seen the keyboard its no counts too, until the next tap", () => {
	const sheet = new SheetKeys();
	sheet.beforeTap(page);
	sheet.driverSees();
	assert.equal(sheet.shown(keys).up, false, 'the keys gone, the page a moment behind');
	sheet.beforeTap(keys);
	assert.equal(sheet.shown(keys).up, true);
});

/**
 * A stand-in session over a page whose keys go down with its field's focus or by the driver, the page having
 * its room back `late` ms after them. `seen`: whether the driver sees keys that are up. The screen has a "Done".
 */
function session(browser: IosTarget['browser'], seen: boolean, late = 0) {
	const target = { kind: 'ios', id: 'x', runner: 'macos', reportOnly: false, browser, version: '27.2', family: 'phone', device: 'iPhone 17 Pro', screen: { text: 1, dark: false, turned: false } } as unknown as IosTarget;
	const info: DeviceInfo = { platform: 'ios', browser, browserVersion: '27.2', system: 'iOS 27.2', device: 'iPhone 17 Pro', screen: '', touch: true };
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: '27.2', wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	const did: string[] = [];
	let up = true,
		focused = true,
		gone = 0;
	const down = () => {
		if (up) gone = Date.now();
		up = false;
	};
	core.browser = {
		sessionId: 'S',
		isKeyboardShown: async () => seen && up,
		hideKeyboard: async () => {
			did.push('hidden by the driver');
			if (!seen) throw Error('no keyboard');
			down();
		},
		switchAppiumContext: async () => {},
		getAppiumContexts: async () => [],
		findElements: async (_: string, value: string) => (value.includes('"Done"') ? [{ ELEMENT: 'done' }] : []),
		isElementDisplayed: async () => true,
		elementClick: async (id: string) => void did.push(`pressed ${id}`),
		execute: async (source: string) => {
			if (source === BLUR) {
				did.push('left the field');
				focused = false;
				down();
			}
			if (source !== TYPING_ROOM) return null;
			did.push('asked the page');
			return { ...(up || Date.now() - gone < late ? keys : page), typing: focused };
		}
	} as unknown as WebdriverIO.Browser;
	const device = new internals.IosDevice(core, info, () => true, new Token());
	// The page is in reach: nothing of its web context is looked for.
	device.toWeb = async () => {};
	core.sheetKeys?.beforeTap(page);
	return { core, device, did };
}

test("the page is asked in Safari's in-app sheet alone, and only where the driver has said no", async () => {
	const blind = session('sfsafariviewcontroller', false);
	assert.equal(await blind.device.keyboardShown(), true);
	assert.equal(blind.device.actionNotes!().filter((note) => /the driver saw no keyboard/.test(note)).length, 1);
	const seeing = session('sfsafariviewcontroller', true);
	assert.equal(await seeing.device.keyboardShown(), true);
	assert.deepEqual(seeing.did, []);
	assert.deepEqual(seeing.device.actionNotes!(), []);
	for (const browser of ['safari', 'firefox', 'wkwebview'] as const) {
		const other = session(browser, false);
		assert.equal(await other.device.keyboardShown(), false, browser);
		assert.deepEqual(other.did, [], browser);
	}
});

test("a scenario whose first tap is on a field focused already knows the page's room from the one before", async () => {
	const { core, device } = session('sfsafariviewcontroller', false);
	const next = device.lease() as typeof device;
	next.toWeb = async () => {};
	assert.notEqual(next, device);
	core.sheetKeys!.beforeTap(keys);
	assert.equal(await next.keyboardShown(), true);
});

test('a keyboard only the page knows of is put away by leaving the field, and waited for until the page has its room back', async () => {
	const { device, did } = session('sfsafariviewcontroller', false, 700);
	const began = Date.now();
	await device.hideKeyboard();
	assert.ok(Date.now() - began >= 690, `after ${Date.now() - began} ms`);
	assert.deepEqual(did.filter((step) => step !== 'asked the page'), ['left the field']);
});

test('a keyboard the driver sees is put away as in every other browser, whatever the page says then', async () => {
	const { device, did } = session('sfsafariviewcontroller', true, 60_000);
	await device.hideKeyboard();
	assert.deepEqual(did.filter((step) => step !== 'asked the page'), ['hidden by the driver']);
});

/** An iPad's Safari with an empty tab over the page, its address field with the focus: only a start of the browser takes it away. */
function emptyTab(stays = false, typing = false) {
	const kept = session('safari', true);
	const { core, did } = kept;
	const device = kept.device as unknown as { keysAway(): Promise<void>; inSight(): Promise<void>; covers(): Promise<string[]>; reopenNow(url: string): Promise<void> };
	let over = true;
	Object.assign(core.browser!, {
		isKeyboardShown: async () => over,
		hideKeyboard: async () => {},
		execute: async (source: string) => (source === TYPING_ROOM ? { typing, width: 820, height: 1000, ratio: 2 } : null),
		getElementAttribute: async () => 'Address',
		findElements: async (_: string, value: string) => (value.includes('hasKeyboardFocus') ? [{ ELEMENT: 'address' }] : [])
	});
	device.covers = async () => [];
	device.reopenNow = async (url) => {
		did.push(`started again at ${url}`);
		over = stays;
	};
	return { device, did, clear: () => (over = false), cover: (what: string) => (device.covers = async () => [what]) };
}

test('keys that do not go down before a scenario: it fails with what had the focus, and the browser is started again for the next', { timeout: 60_000 }, async () => {
	const { device, did } = emptyTab();
	await assert.rejects(device.keysAway(), (error: Error) => error instanceof DeviceFault && /20 s waiting for the keyboard to go down; the focus is on "Address": the browser was started again for the next/.test(error.message));
	assert.deepEqual(did, ['started again at http://127.0.0.1:4000/__ci/blank']);
	await device.keysAway();
	assert.equal(did.length, 1);
});

test("a field of the page that keeps the focus is no fault of the device's: the page may have taken it back", { timeout: 60_000 }, async () => {
	const { device, did } = emptyTab(false, true);
	await assert.rejects(device.keysAway(), (error: Error) => !isDeviceFault(error) && /^a field of the page kept the focus: Timed out/.test(error.message));
	assert.equal(did.length, 1);
});

test('keys still up with the browser started again are its death, which restarts the simulator', { timeout: 60_000 }, async () => {
	await assert.rejects(emptyTab(true).device.keysAway(), (error: Error) => error instanceof DeviceDied && /nor with the browser started again/.test(error.message));
});

test('a browser that starts with something over the page, or its keyboard up, is started again before the first scenario', async () => {
	const keys = emptyTab();
	await keys.device.inSight();
	assert.equal(keys.did.length, 1);
	await keys.device.inSight();
	assert.equal(keys.did.length, 1, 'once: the page is in sight now');
	const sheet = emptyTab();
	sheet.clear();
	sheet.cover('something over the page, which takes no touch');
	await sheet.device.inSight();
	assert.equal(sheet.did.length, 1);
});

test("The camera question is declined by itself in Safari's in-app sheet and in Firefox alone, and left be where it does not stand there", async () => {
	const { device, did } = session('sfsafariviewcontroller', true);
	assert.equal(await device.popups!.refuseCamera!(), false);
	assert.deepEqual(did, []);
	for (const browser of ['safari', 'wkwebview'] as const) assert.equal(session(browser, true).device.popups!.refuseCamera, undefined, browser);
	assert.ok(session('firefox', true).device.popups!.refuseCamera);
});
