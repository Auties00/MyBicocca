// The sizes a scenario asked for and those it got (boxes.ts): each real one judged once, the others told.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Device } from '../devices/device.ts';
import { notGiven, SizesGot, type Box } from './boxes.ts';

/** A window no lower than `lowest`, as iPadOS makes them, whose size may be a pixel off. */
const windowed = (lowest: number, off = 0) =>
	({ window: { resize: async (width: number, height: number) => ({ width: width + off, height: Math.max(lowest, height) }), min: { width: 320, height: 320 }, emulated: false } }) as unknown as Device;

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
