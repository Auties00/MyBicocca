import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Emulator } from './adb.ts';
import { naturalShape, orientation, orientationOf, turn, type Hinged } from './posture.ts';

/**
 * A Pixel Tablet as the emulator shows it: a panel wide by nature (2560x1600), overridden by
 * `wm size` or not, turned by `user_rotation`. The screenshot is the display as turned now.
 */
function tablet(override?: { width: number; height: number }) {
	const panel = { width: 2560, height: 1600 };
	let rotation = 0;
	const shape = () => {
		const unturned = override ?? panel;
		return rotation % 2 ? { width: unturned.height, height: unturned.width } : unturned;
	};
	const set: string[] = [];
	const e = {
		sh: async (args: string[]) => {
			if (args.join(' ') === 'wm size')
				return `Physical size: ${panel.width}x${panel.height}\n` + (override ? `Override size: ${override.width}x${override.height}\n` : '');
			return '';
		},
		rotation: async () => rotation,
		setting: async (_namespace: string, key: string, value: string | number) => {
			set.push(`${key}=${value}`);
			if (key === 'user_rotation') rotation = Number(value);
		},
		screenshot: async () => {
			const png = Buffer.alloc(24);
			png.writeUInt32BE(shape().width, 16);
			png.writeUInt32BE(shape().height, 20);
			return png;
		}
	};
	const h: Hinged = { e: e as unknown as Emulator, physical: panel, sleep: async () => {} };
	return { h, set, rotation: () => rotation };
}

test('the natural shape is the size override, which Android lays out unturned, else the panel', async () => {
	assert.deepEqual(await naturalShape(tablet({ width: 1200, height: 1920 }).h), { width: 1200, height: 1920 });
	assert.deepEqual(await naturalShape(tablet().h), { width: 2560, height: 1600 });
});

test('an overridden upright tablet is upright unturned, and turning it upright turns nothing (CI run 51320866412)', async () => {
	const t = tablet({ width: 1200, height: 1920 });
	assert.equal(await orientation(t.h), 'portrait');
	await turn(t.h, false);
	assert.equal(t.rotation(), 0);
	await turn(t.h, true);
	assert.equal(t.rotation(), 1);
	assert.equal(await orientation(t.h), 'landscape');
});

test('a tablet left at its panel size is wide unturned, upright a quarter turn on', async () => {
	const t = tablet();
	assert.equal(await orientation(t.h), 'landscape');
	await turn(t.h, false);
	assert.equal(t.rotation(), 1);
	assert.equal(await orientation(t.h), 'portrait');
});

test('orientation counts quarter turns from the natural shape', () => {
	const tall = { width: 1080, height: 2340 };
	const wide = { width: 2560, height: 1600 };
	assert.equal(orientationOf(0, tall), 'portrait');
	assert.equal(orientationOf(1, tall), 'landscape');
	assert.equal(orientationOf(0, wide), 'landscape');
	assert.equal(orientationOf(3, wide), 'portrait');
});
