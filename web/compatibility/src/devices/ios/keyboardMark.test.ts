// The mark a keyboard leaves on Safari 26.0 until it ends (config/ios.ts `keepsKeyboardMark`): the next page is
// opened in Safari started anew; and the iPad's keyboard minimized to its bar, which is no keyboard to the driver.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { targets } from '../../config/matrix.ts';
import type { DeviceInfo } from '../device.ts';
import { internals } from './device.ts';
import { BLUR, FIELD_COVER } from './scripts.ts';
import { keepsKeyboardMark } from '../../config/ios.ts';
import type { IosTarget } from './versions.ts';

/** A device over a page; `keys`: whether the driver sees a keyboard, `missing`: the px of the page out of sight. */
function session(of: Partial<IosTarget>, page: { keys: boolean; typing?: boolean; missing?: number; history?: number }) {
	const target = { kind: 'ios', id: 'x', browser: 'safari', version: '26.0', family: 'phone', device: 'iPhone 16e', screen: { text: 1, dark: false, turned: false }, ...of } as unknown as IosTarget;
	const info: DeviceInfo = { platform: 'ios', browser: target.browser, browserVersion: target.version, system: `iOS ${target.version}`, device: target.device, screen: '', touch: true };
	const core = new internals.Core(target, target.screen, { udid: 'UDID', version: target.version, wda: '/wda' }, 'http://127.0.0.1:4000/__ci/blank', '/tmp/results');
	const did: string[] = [];
	core.browser = {
		sessionId: 'S',
		isKeyboardShown: async () => page.keys,
		getAppiumContexts: async () => [],
		switchAppiumContext: async () => {},
		execute: async (source: string) => {
			if (source === FIELD_COVER) return { typing: page.typing ?? false, missing: page.missing ?? 0 };
			if (source === 'return history.length') return page.history ?? 1;
			if (source !== BLUR) return null;
			did.push('left the field');
			Object.assign(page, { typing: false, missing: 0 });
			return null;
		}
	} as unknown as WebdriverIO.Browser;
	const make = (app: string) => {
		const device = new internals.IosDevice(core, info, () => true, app);
		device.toWeb = async () => {};
		Object.assign(device, {
			navigate: async (_: string, _go: unknown, url: string) => void did.push(`opened ${url}`),
			reopenNow: async (url: string) => {
				did.push(`Safari afresh at ${url}`);
				core.keyboardSeen = false;
			}
		});
		return device;
	};
	return { core, did, page, device: make(core.bundle), app: make('com.apple.WebApp') };
}

test('only an iPhone\u2019s Safari on 26.0 keeps the mark', () => {
	const ids = targets.filter((target) => target.kind === 'ios' && keepsKeyboardMark(target)).map((target) => target.id);
	assert.ok(ids.length > 0);
	for (const id of ids) assert.match(id, /^ios-26\.0-phone-\d/);
	for (const other of [{ version: '26.5' }, { family: 'tablet', device: 'iPad (A16)' }, { browser: 'wkwebview' }] as const)
		assert.equal(session(other, { keys: false }).device.openUnmarked, undefined, JSON.stringify(other));
});

test('the page after a keyboard is opened in Safari started anew, once, and the report says so', async () => {
	const { device, did, page, app } = session({}, { keys: false });
	assert.equal(await device.keyboard!.shown(), false);
	await device.openUnmarked!('a');
	page.keys = true;
	assert.equal(await device.keyboard!.shown(), true);
	page.keys = false;
	// A web app installed runs outside Safari: that one's end would not help it.
	await app.openUnmarked!('b');
	await device.openUnmarked!('c');
	await device.openUnmarked!('d');
	assert.deepEqual(did, ['opened a', 'opened b', 'Safari afresh at c', 'opened d']);
	assert.deepEqual(device.actionNotes!().map((note) => /^Safari was started afresh first/.test(note)), [true]);
});

test('a keyboard only a fill waited for counts too', async () => {
	const { core, device, did } = session({}, { keys: true });
	await (device as unknown as { keysUp(css: string): Promise<unknown> }).keysUp('#field');
	assert.equal(core.keyboardSeen, true);
	await device.openUnmarked!('a');
	assert.deepEqual(did, ['Safari afresh at a']);
	assert.equal(core.afresh, 1);
});

test('Safari is started afresh between scenarios once its history is long, from iOS 18 on, and not before', async (t) => {
	t.mock.method(console, 'log', () => {});
	const blank = 'http://127.0.0.1:4000/__ci/blank';
	const opens = async (of: Partial<IosTarget>, history: number) => {
		const { device, did } = session(of, { keys: false, history });
		await (device as unknown as { openBlank(): Promise<void> }).openBlank();
		return did;
	};
	for (const version of ['18.6', '26.0', '27.2']) {
		assert.deepEqual(await opens({ version }, 60), [`Safari afresh at ${blank}`], version);
		assert.deepEqual(await opens({ version }, 59), [`opened ${blank}`], version);
	}
	assert.deepEqual(await opens({ version: '17.5' }, 100), [`opened ${blank}`]);
	assert.deepEqual(await opens({ browser: 'wkwebview', version: '27.2' }, 100), [`opened ${blank}`]);
});

test('on 26.0 a long history with a keyboard seen counts the restart as one for the keyboard', async (t) => {
	t.mock.method(console, 'log', () => {});
	const { core, device, did } = session({}, { keys: false, history: 60 });
	core.keyboardSeen = true;
	await (device as unknown as { openBlank(): Promise<void> }).openBlank();
	assert.deepEqual(did, ['Safari afresh at http://127.0.0.1:4000/__ci/blank']);
	assert.equal(core.afresh, 1);
});

test('the iPad\u2019s keyboard minimized to its bar is left as a keyboard is; a page shown whole keeps its field', async () => {
	const ipad = { version: '18.6', family: 'tablet', device: 'iPad (10th generation)' } as const;
	const bar = session(ipad, { keys: false, typing: true, missing: 69 });
	assert.equal(await bar.device.keyboard!.shown(), false);
	assert.equal(await bar.device.keyboard!.minimized!(), true);
	await bar.device.keyboard!.hide();
	assert.deepEqual(bar.did, ['left the field']);
	for (const page of [{ keys: false, typing: true, missing: 0 }, { keys: false, typing: false, missing: 69 }, { keys: true, typing: true, missing: 300 }])
		assert.equal(await session(ipad, page).device.keyboard!.minimized!(), false, JSON.stringify(page));
	const whole = session(ipad, { keys: false, typing: true });
	await whole.device.keyboard!.hide();
	assert.deepEqual(whole.did, []);
	assert.equal(session({}, { keys: false }).device.keyboard!.minimized, undefined);
});
