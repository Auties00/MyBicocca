import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decode, encode, type Picture } from '../picture/picture.ts';
import { Frame } from './frame.ts';
import { taken } from './timing.ts';

const picture = (width: number, height: number): Picture => ({ width, height, data: Buffer.from(Array.from({ length: width * height * 4 }, (_, i) => (i % 4 === 3 ? 255 : i))) });

test('a picture already upright is the simulator\'s own, decoded only when it is looked at, and once', async () => {
	taken();
	for (const [made, landscape] of [[picture(3, 5), false], [picture(5, 3), true]] as const) {
		const png = await encode(made);
		const frame = new Frame(png, landscape, 3);
		assert.equal(await frame.png(), png);
		assert.equal(taken()['decode']!.calls, 0);
		assert.deepEqual(await frame.picture(), made);
		assert.equal(await frame.picture(), await frame.picture());
		assert.equal(taken()['decode']!.calls, 1);
		assert.deepEqual([frame.size, frame.scale], [{ width: made.width, height: made.height }, 3]);
	}
});

test('one of a simulator on its side is turned upright, its PNG too', async () => {
	const frame = new Frame(await encode(picture(3, 5)), true, 2);
	assert.deepEqual(frame.size, { width: 5, height: 3 });
	const upright = await frame.picture();
	assert.deepEqual([upright.width, upright.height], [5, 3]);
	assert.deepEqual(await decode(await frame.png()), upright);
	// The sensor's top-right corner (its third pixel) comes first.
	assert.deepEqual([...upright.data.subarray(0, 3)], [8, 9, 10]);
});
