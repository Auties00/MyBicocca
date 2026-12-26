import { describe, expect, test } from 'vitest';
import { decode, rasterise, type FloorPlan } from './rasterise.ts';

/** A room over a corridor, a door between them, a lift and some steps. */
const plan: FloorPlan = {
	level: 1,
	bounds: [0, 0, 6, 4],
	lines: [
		{ layer: 'walls', points: [0, 0, 6, 0, 6, 4, 0, 4, 0, 0] },
		{ layer: 'walls', points: [0, 2, 2, 2] },
		{ layer: 'walls', points: [3, 2, 6, 2] },
		{ layer: 'openings', points: [2, 2, 2.4, 2.9, 3, 2] },
		{ layer: 'stairs', points: [5, 0.2, 5, 1.8] }
	],
	rooms: [
		{ number: '1001', use: 'office', x: 4.5, y: 3 },
		{ number: '', use: 'corridor', x: 1, y: 1 },
		{ number: 'L1', use: 'lift', x: 3.5, y: 1 }
	],
	areas: []
};

const LETTERS = '.crsl';

function at(plan: FloorPlan, x: number, y: number): string {
	const { grid } = rasterise(plan);
	const cells = decode(grid);
	const col = Math.trunc((x - grid.x0) / grid.cell);
	const row = Math.trunc((y - grid.y0) / grid.cell);
	return LETTERS[cells[row * grid.width + col]];
}

describe('walkable areas', () => {
	test('each spot gets the class of the place it is in', () => {
		expect(at(plan, 1, 1)).toBe('c');
		expect(at(plan, 4.5, 3)).toBe('r');
		expect(at(plan, 5, 1)).toBe('s');
		expect(at(plan, 3.5, 1)).toBe('l');
		expect(at(plan, 1, 2)).toBe('.');
		expect(at(plan, -0.3, 1)).toBe('.');
	});

	test('one can walk through a door, not through a wall', () => {
		expect(at(plan, 2.5, 2)).not.toBe('.');
		expect(at(plan, 4, 2)).toBe('.');
	});

	test('corrections win over the drawing, later ones over earlier ones', () => {
		const square = (x: number, y: number) => [x, y, x + 1, y, x + 1, y + 1, x, y + 1];
		const corrected: FloorPlan = {
			...plan,
			areas: [
				{ use: 'corridor', points: square(3.5, 1.5) },
				{ use: 'blocked', points: square(4, 1.5) }
			]
		};
		expect(at(corrected, 3.75, 2)).toBe('c');
		expect(at(corrected, 4.5, 2.2)).toBe('.');
		expect(at(corrected, 4.75, 3)).toBe('r');
	});

	test('the rows equal those of the Python script this replaced', () => {
		const { grid } = rasterise(plan);
		expect([grid.x0, grid.y0, grid.width, grid.rows.length]).toEqual(EXPECTED.slice(0, 4));
		expect(grid.rows).toEqual(EXPECTED[4]);
	});
});

/** Written by export_walkable.py from the plan above. */
const EXPECTED: [number, number, number, number, string[]] = [
	-0.5,
	-0.5,
	71,
	51,
	[
		'71.',
		'71.',
		'71.',
		'71.',
		'71.',
		'71.',
		'6.30c9l8c5s7c6.',
		'6.28c12l7c5s7c6.',
		'6.27c15l5c5s7c6.',
		'6.26c16l5c5s7c6.',
		'6.26c17l4c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.25c19l3c5s7c6.',
		'6.26c17l4c5s7c6.',
		'6.26c16l5c5s7c6.',
		'6.27c15l5c5s7c6.',
		'6.29c11l8c3s8c6.',
		'6.30c9l10c1s9c6.',
		'26.9c36.',
		'6.20r9c30r6.',
		'6.20r8c31r6.',
		'6.21r6c32r6.',
		'6.21r6c32r6.',
		'6.21r5c33r6.',
		'6.22r3c34r6.',
		'6.22r2c35r6.',
		'6.22r2c35r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'6.59r6.',
		'71.',
		'71.',
		'71.',
		'71.',
		'71.',
		'71.'
	]
];
