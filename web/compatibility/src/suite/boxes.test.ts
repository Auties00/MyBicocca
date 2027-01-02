// The sizes a scenario asked for and those it got (boxes.ts): each real one judged once, the others told.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Device } from '../devices/device.ts';
import { atDesktop, DESKTOP, isWide, notGiven, SizesGot, type Box } from './boxes.ts';

/** A window no lower than `lowest`, as iPadOS makes them, whose size may be a pixel off. */
const windowed = (lowest: number, off = 0) =>
	({ window: { resize: async (width: number, height: number) => ({ width: width + off, height: Math.max(lowest, height) }), min: { width: 320, height: 320 }, emulated: false } }) as unknown as Device;

test("a desktop's size is asked of a window that can have it, and of no other", async () => {
	const asked = async (min?: number) => {
		const sizes: number[][] = [];
		const resize = async (width: number, height: number) => (sizes.push([width, height]), { width, height });
		await atDesktop((min === undefined ? {} : { window: { resize, min: { width: min, height: min }, emulated: false } }) as unknown as Device);
		return sizes;
	};
	assert.deepEqual(await asked(320), [[...DESKTOP]]);
	assert.deepEqual(await asked(2000), []);
	assert.deepEqual(await asked(), [], 'a phone has no window');
});

async function judged(d: Device, asked: Box[]) {
	const sizes = new SizesGot();
	const got: Box[] = [];
	for (const box of asked) {
		const one = await sizes.next(d, box);
		if (one) got.push(one);
	}
	return { got, note: sizes.note };
}

test('one size alone: told where the system gave another, not for a pixel', () => {
	assert.equal(notGiven([1280, 800], [820, 800]), 'Not given by the system: 1280x800, so tested at 820x800');
	assert.equal(notGiven([360, 640], [361, 639]), undefined);
});

test('every size given as asked is judged, and there is nothing to tell', async () => {
	assert.deepEqual(await judged(windowed(100), [[700, 300], [700, 350]]), { got: [[700, 300], [700, 350]], note: undefined });
	assert.deepEqual(await judged(windowed(100, 1), [[700, 300]]), { got: [[701, 300]], note: undefined });
});

test('sizes the system does not give are judged once at what it gives, and told', async () => {
	assert.deepEqual(await judged(windowed(398), [[700, 300], [700, 350], [700, 397], [700, 450]]), {
		got: [[700, 398], [700, 450]],
		note: 'Not given by the system, so not tested; the size it gave instead: 700x300 (700x398), 700x350 (700x398)'
	});
});

test('a width that is no whole number of the screen\'s pixels is given as the whole ones beside it, and no further off', () => {
	const given = (asked: number, devicePixelRatio: number) =>
		Array.from({ length: 21 }, (_, i) => asked - 10 + i).filter((innerWidth) => isWide(asked, { innerWidth, devicePixelRatio }));
	// 491.25 pixels of the screen: 491 are 392.8, 492 are 393.6. At 1.5, 589.5: 392.67 and 393.33.
	assert.deepEqual(given(393, 1.25), [393, 394]);
	assert.deepEqual(given(393, 1.5), [393]);
	assert.deepEqual(given(390, 1.25), [390]);
	// Whole numbers of pixels, the last by a ratio that is rounded itself.
	for (const ratio of [1, 2, 3]) assert.deepEqual(given(393, ratio), [393]);
	assert.deepEqual(given(1280, 1.25), [1280]);
	assert.deepEqual(given(390, 1.100000023841858), [390]);
});

test('a page beside the width asked is judged under the size asked', async () => {
	const page = { innerWidth: 394, innerHeight: 852, devicePixelRatio: 1.25, visual: { width: 393.6 } };
	const d = { window: { resize: async () => ({ width: 393, height: 852 }), min: { width: 1, height: 1 }, emulated: true }, call: async () => page } as unknown as Device;
	assert.deepEqual(await judged(d, [[393, 852]]), { got: [[393, 852]], note: undefined });
});
