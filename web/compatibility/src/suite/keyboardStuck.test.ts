import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { afreshIfStuck, KEYBOARD, stuck } from './keyboardStuck.ts';

test('short by a keyboard with none up is Safari stuck; a keyboard up, a little short, or unknown is not', () => {
	// The iPhone of iOS 27.2 after "Back while turned" (another Mac, 29 Dec 2026): 216 of 651 shown.
	assert.equal(stuck({ inner: 651, shown: 216, keyboard: false }), true);
	assert.equal(stuck({ inner: 651, shown: 216, keyboard: true }), false);
	assert.equal(stuck({ inner: 651, shown: 216, keyboard: undefined }), false);
	assert.equal(stuck({ inner: 651, shown: 651, keyboard: false }), false);
	// Safari 26.0's 24 points are another fault, not a keyboard's height.
	assert.equal(stuck({ inner: 651, shown: 627, keyboard: false }), false);
	assert.equal(stuck({ inner: 651, shown: 651 - KEYBOARD, keyboard: false }), true);
	assert.equal(stuck({ inner: 651, shown: 652 - KEYBOARD, keyboard: false }), false);
});

const safari = { kind: 'ios', browser: 'safari', family: 'phone', version: '27.2' } as unknown as Target;
const site = { url: (_build: 'prod' | 'demo', route: string) => `http://127.0.0.1:1/${route}` };

/** A device whose page shows `shown` in turn, and what it was asked to reopen. */
function phone(shown: number[], keyboard = false, reopen?: () => Promise<void>) {
	const reopened: string[] = [];
	const device = {
		info: { platform: 'ios' },
		keyboard: { shown: async () => keyboard },
		call: async (name: string) => (name === 'windowShown' ? { width: 402, inner: 651, shown: shown.shift(), top: null } : { innerWidth: 402, innerHeight: 651, visual: { offsetLeft: 0, offsetTop: 0, width: 402, height: 651, scale: 1 }, scrollX: 0, scrollY: 0 }),
		reopen: async (url: string) => {
			reopened.push(url);
			await reopen?.();
		}
	} as unknown as Device;
	return { device, reopened };
}

test('Safari stuck at the keyboard\u2019s height is started afresh on the blank page, and the report says so', async () => {
	const { device, reopened } = phone([216, 651]);
	const line = await afreshIfStuck(safari, device, site, () => {});
	assert.deepEqual(reopened, ['http://127.0.0.1:1/__ci/blank']);
	assert.match(line ?? '', /^Safari was started afresh after "Back while turned": .*\(216 of 651 px shown\).*on its blank page then 651 of 651 px shown$/);
	// Still short after it: said so.
	assert.match((await afreshIfStuck(safari, phone([216, 216]).device, site, () => {})) ?? '', /216 of 651 px shown, still short$/);
});

test('nothing is started afresh with the window whole, a keyboard up, or elsewhere than Safari on iOS', async () => {
	for (const [target, p] of [
		[safari, phone([651])],
		[safari, phone([216], true)],
		[{ ...safari, browser: 'firefox' } as Target, phone([216])],
		[{ kind: 'android', browser: 'chrome' } as unknown as Target, phone([216])]
	] as const) {
		assert.equal(await afreshIfStuck(target, p.device, site, () => {}), undefined);
		assert.deepEqual(p.reopened, []);
	}
});

test('a start that fails is said, and does not fail the scenario', async () => {
	const { device } = phone([216], false, async () => {
		throw Error('Safari did not start');
	});
	assert.match((await afreshIfStuck(safari, device, site, () => {})) ?? '', /could not be looked at, or Safari not started afresh: Safari did not start$/);
});
