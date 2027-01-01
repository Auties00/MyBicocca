// A control no finger can press now, and one something else lies over: each a class of its own, before any tap.
import '../../jumpingClock.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import { MARKERS } from '../../page/contract.ts';
import { NotPressable, PressCovered } from '../device.ts';
import { IosDevice } from './device.ts';
import { shot } from './fixtures/shot.ts';

/** The screen with a control's three marks, one above the other. */
function marked() {
	const png = new PNG({ width: 200, height: 300 });
	png.data.fill(255);
	MARKERS.forEach((hex, i) => {
		const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
		for (let y = 100 + i * 24; y < 112 + i * 24; y++) for (let x = 90; x < 102; x++) png.data.set([...rgb, 255], (y * 200 + x) * 4);
	});
	return png;
}

/** The real press(), whose page answers as `page` says, and a driver that counts its taps. */
function pressing(page: Record<string, unknown>) {
	let taps = 0;
	const answers: Record<string, unknown> = { target: { rect: { x: 80, y: 90, width: 40, height: 60 }, viewport: { visual: { width: 200, height: 300 }, innerWidth: 200, innerHeight: 300 } }, ...page };
	const device = Object.assign(Object.create(IosDevice.prototype) as object, {
		token: { abandoned: false, check() {} },
		core: { firstTap: { take: () => false }, sim: { version: '18.6' }, target: { browser: 'safari', family: 'phone', device: 'iPhone 16' }, state: { orientation: 'portrait' }, mappings: new Map() },
		guard: (_: string, work: () => unknown) => work(),
		mapping: async () => undefined,
		keyboardShown: async () => false,
		frame: async () => shot(marked()),
		call: async (name: string) => answers[name],
		driver: { execute: async () => void taps++ }
	}) as unknown as IosDevice;
	return { press: () => device.press({ css: 'button', text: 'OK' }), taps: () => taps };
}

test('what the page says keeps a control from a press arrives as a class, in the words the reports know', async () => {
	for (const [page, message, why, unseen] of [
		[{ seek: 'missing', unseen: 'opacity 0 on dialog' }, 'button "OK": not pressable: opacity 0 on dialog', 'missing', 'opacity 0 on dialog'],
		[{ seek: 'missing', unseen: '' }, 'button "OK": not found', 'missing', ''],
		[{ seek: 'disabled' }, 'button "OK": disabled', 'disabled', '']
	] as const) {
		const { press, taps } = pressing(page);
		await assert.rejects(press(), (error: unknown) => {
			assert.ok(error instanceof NotPressable, String(error));
			assert.deepEqual([error.message, error.why, error.unseen], [message, why, unseen]);
			return true;
		});
		assert.equal(taps(), 0);
	}
});

test('what lies over the place to be pressed arrives as a class too', async () => {
	const { press, taps } = pressing({ seek: 'found', aimed: 'div.surface' });
	await assert.rejects(press(), (error: unknown) => {
		assert.ok(error instanceof PressCovered, String(error));
		assert.deepEqual([error.message, error.by], ['button "OK": the page says a press where it is marked meets div.surface, not the control', 'div.surface']);
		return true;
	});
	assert.equal(taps(), 0);
});

test('a control found but not marked stays an error of no such class: it is not waited for', async () => {
	await assert.rejects(pressing({ seek: 'found', target: null }).press(), (error: unknown) => !(error instanceof NotPressable) && /^Error: button "OK": nothing marked$/.test(String(error)));
});
