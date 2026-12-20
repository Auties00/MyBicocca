import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { PNG } from 'pngjs';
import { restored } from './pixels.ts';

const png = (width: number, height: number, mark = 0) => {
	const p = new PNG({ width, height });
	p.data.fill(255);
	for (let i = 0; i < mark; i++) {
		p.data[4 * i] = 0;
		p.data[4 * i + 1] = 0;
	}
	return PNG.sync.write(p);
};
describe('restored after turning (pixelmatch)', () => {
	test('the same page is restored, a changed one is not, another size is not', () => {
		assert.equal(restored(png(50, 50), png(50, 50)).same, true);
		const changed = restored(png(50, 50), png(50, 50, 50));
		assert.equal(changed.same, false);
		assert.equal(changed.share, 50 / 2500);
		assert.deepEqual(restored(png(50, 50), png(40, 50)), { same: false, share: 1, otherSize: true });
	});
});
