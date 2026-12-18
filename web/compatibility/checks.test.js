import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { targets } from './matrix.js';
import { widths, check } from './checks.js';
import { locate } from './device.js';

test('all widths run exactly once per engine', () => {
	for (const browser of ['chromium', 'firefox', 'webkit']) {
		const shards = targets.filter((t) => t.kind === 'sweep' && t.browser === browser);
		assert.deepEqual(
			shards.flatMap((s) => widths(s.shard, s.count)),
			Array.from({ length: 3521 }, (_, i) => 320 + i)
		);
	}
});
test('unique jobs cover every generation and device family', () => {
	assert.equal(new Set(targets.map((t) => t.id)).size, targets.length);
	assert.ok(targets.length < 256);
	for (const version of [15, 16, 17, 18, 26, 27]) {
		const devices = targets
			.filter((t) => t.kind === 'ios' && parseInt(t.version) === version)
			.flatMap((t) => t.devices);
		assert.equal(devices.filter((d) => d.startsWith('iPhone')).length, 3);
		assert.equal(devices.filter((d) => d.startsWith('iPad')).length, 2);
	}
	for (let api = 31; api <= 37; api++)
		assert.deepEqual(
			targets
				.filter((t) => parseInt(t.api) === api)
				.map((t) => t.family)
				.sort(),
			['foldable', 'phone', 'tablet']
		);
});
test('a toolbar hiding even one edge fails before tapping', () => {
	const image = new PNG({ width: 100, height: 100 });
	for (const [y, color] of [
		[30, [255, 0, 165]],
		[50, [0, 255, 109]],
		[70, [70, 0, 255]]
	]) {
		for (let dy = -2; dy <= 2; dy++)
			for (let dx = -3; dx <= 3; dx++)
				image.data.set([...color, 255], ((y + dy) * 100 + 50 + dx) * 4);
	}
	const point = locate(PNG.sync.write(image));
	assert.equal(point.x, 50);
	assert.equal(point.y, 50);
	image.data.fill(0, 68 * 400);
	assert.throws(() => locate(PNG.sync.write(image)), /missing/);
	assert.throws(() => check({ error: 'Control covered' }), /covered/);
});
