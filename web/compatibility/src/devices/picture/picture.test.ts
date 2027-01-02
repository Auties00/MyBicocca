import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PNG } from 'pngjs';
import sharp from 'sharp';
import { cut, decode, decodeTurned, encode, pngSize, type Picture } from './picture.ts';

/** A picture whose every pixel says where it is: red = x, green = y; see-through at its right edge. */
function picture(width: number, height: number): Picture {
	const data = Buffer.alloc(width * height * 4);
	for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([x, y, 7, x === width - 1 ? 90 : 255], (y * width + x) * 4);
	return { width, height, data };
}
const pixel = ({ width, data }: Picture, x: number, y: number) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 2)];

test('a picture is the same once encoded and decoded, here and by another reader', async () => {
	const made = picture(9, 5);
	const png = await encode(made);
	assert.deepEqual(pngSize(png), { width: 9, height: 5 });
	assert.deepEqual(await decode(png), made);
	assert.deepEqual(PNG.sync.read(png).data, made.data);
});

test("a file's colour profile changes no colour, and one without transparency is read as opaque", async () => {
	const made = picture(40, 30);
	const opaque = sharp(made.data, { raw: { width: 40, height: 30, channels: 4 } }).removeAlpha();
	const wide = await opaque.clone().withIccProfile('p3', { attach: true }).png().toBuffer();
	assert.ok(wide.includes('iCCP'), 'the file has a profile');
	const read = await decode(wide);
	// What another reader gives, which knows nothing of profiles.
	assert.deepEqual(read.data, PNG.sync.read(wide).data);
	assert.equal(read.data[3], 255);
});

test('a picture on its side is turned a quarter counter-clockwise', async () => {
	const upright = await decodeTurned(await encode(picture(3, 5)));
	assert.deepEqual([upright.width, upright.height], [5, 3]);
	// The portrait's top-right corner is the landscape's top-left.
	assert.deepEqual([pixel(upright, 0, 0), pixel(upright, 4, 0), pixel(upright, 0, 2), pixel(upright, 4, 2)], [[2, 0], [2, 4], [0, 0], [0, 4]]);
});

test('cut keeps the box, inside the picture, and scales it when asked', async () => {
	const source = picture(10, 10);
	const part = await decode(await cut(source, { x: 2, y: 3, width: 4, height: 5 }));
	assert.deepEqual([part.width, part.height], [4, 5]);
	assert.deepEqual([pixel(part, 0, 0), pixel(part, 3, 4)], [[2, 3], [5, 7]]);
	assert.deepEqual(pngSize(await cut(source, { x: -3, y: 6, width: 30, height: 30 })), { width: 10, height: 4 });
	await assert.rejects(cut(source, { x: 10, y: 0, width: 5, height: 5 }), /Nothing to crop/);
	const half = await decode(await cut({ ...source, data: Buffer.from(source.data.map((v, i) => (i % 4 === 3 ? 255 : v * 20))) }, { x: 0, y: 0, width: 8, height: 8 }, { width: 4, height: 4 }));
	assert.deepEqual([half.width, half.height], [4, 4]);
	// Each pixel is the mean of what it stands for: 0 and 1 at the near end (times 20), 3 and 4 in the middle.
	for (const [x, mean] of [[0, 10], [1, 50], [2, 90], [3, 130]]) assert.ok(Math.abs(pixel(half, x!, 1)[0]! - mean!) <= 8, `${x}: ${pixel(half, x!, 1)[0]}, not about ${mean}`);
});
