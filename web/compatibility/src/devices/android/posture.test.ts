import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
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

test('the dumps are compared once, as the screen leaves a turn, never between a turn and what follows it', async (t) => {
	const lines: string[] = [];
	t.mock.method(console, 'log', (line: string) => void lines.push(line));
	const { h } = tablet({ width: 1200, height: 1920 });
	await turn(h, true);
	assert.deepEqual(lines, []);
	await turn(h, false);
	assert.equal(lines.length, 1);
	assert.match(lines[0], /^Dumps compared, the screen turned, .*rotation DIFFERS: text 1,/);
	await turn(h, true);
	await turn(h, false);
	assert.equal(lines.length, 1);
});

test('the natural shape is the size override, which Android lays out unturned, else the panel', async () => {
	assert.deepEqual(await naturalShape(tablet({ width: 1200, height: 1920 }).h), { width: 1200, height: 1920 });
	assert.deepEqual(await naturalShape(tablet().h), { width: 2560, height: 1600 });
});

test('a closed fold is read from the outer panel it shows, upright by nature, not from the inner one (CI run 51780356296)', async () => {
	// A Pixel Fold that started open (2208x1840) and was folded: Android shows the outer panel.
	const outer = { width: 1080, height: 2092 };
	let rotation = 1;
	const e = {
		sh: async (args: string[]) => (args.join(' ') === 'wm size' ? `Physical size: ${outer.width}x${outer.height}\n` : ''),
		rotation: async () => rotation,
		setting: async (_namespace: string, key: string, value: string | number) => {
			if (key === 'user_rotation') rotation = Number(value);
		},
		screenshot: async () => {
			const png = Buffer.alloc(24);
			png.writeUInt32BE(rotation % 2 ? outer.height : outer.width, 16);
			png.writeUInt32BE(rotation % 2 ? outer.width : outer.height, 20);
			return png;
		}
	};
	const h: Hinged = { e: e as unknown as Emulator, physical: { width: 2208, height: 1840 }, sleep: async () => {} };
	assert.deepEqual(await naturalShape(h), outer);
	assert.equal(await orientation(h), 'landscape');
	await turn(h, false);
	assert.equal(rotation, 0);
	assert.equal(await orientation(h), 'portrait');
	await turn(h, true);
	assert.equal(rotation, 1);
});

test('a fold whose outer panel shows only after the first reading is turned at the second attempt', async () => {
	// Folded a moment ago: the first `wm size` still names the inner panel, the next ones the outer.
	const inner = { width: 2208, height: 1840 };
	const outer = { width: 1080, height: 2092 };
	let reads = 0;
	let rotation = 0;
	const e = {
		sh: async (args: string[]) => {
			if (args.join(' ') !== 'wm size') return '';
			const panel = reads++ === 0 ? inner : outer;
			return `Physical size: ${panel.width}x${panel.height}\n`;
		},
		rotation: async () => rotation,
		setting: async (_namespace: string, key: string, value: string | number) => {
			if (key === 'user_rotation') rotation = Number(value);
		},
		screenshot: async () => {
			const png = Buffer.alloc(24);
			png.writeUInt32BE(rotation % 2 ? outer.height : outer.width, 16);
			png.writeUInt32BE(rotation % 2 ? outer.width : outer.height, 20);
			return png;
		}
	};
	// The first attempt's 15 s pass on a mocked clock, each pause moving it on.
	mock.timers.enable({ apis: ['Date'] });
	try {
		const h: Hinged = { e: e as unknown as Emulator, physical: inner, sleep: async (ms) => mock.timers.tick(ms) };
		await turn(h, true);
	} finally {
		mock.timers.reset();
	}
	assert.equal(rotation, 1);
	assert.equal(reads > 2, true);
});

test('a size that names no panel leaves the one the device started on', async () => {
	const e = { sh: async () => 'nothing', rotation: async () => 0 };
	const h: Hinged = { e: e as unknown as Emulator, physical: { width: 2560, height: 1600 }, sleep: async () => {} };
	assert.deepEqual(await naturalShape(h), { width: 2560, height: 1600 });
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
