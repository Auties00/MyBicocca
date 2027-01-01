import { expect, it } from 'vitest';
import { pathOf, ringOf, SHAPES, shapeOf, type ShapeName } from './shapes.ts';

/** The ends of a path's lines and arcs. */
const ends = (d: string) =>
	[...d.matchAll(/(?:[ML]|A\S+ \S+ 0 0 [01] )(-?[\d.]+) (-?[\d.]+)/g)].map(([, x, y]) => [+x, +y]);

it('draws every shape around its middle, within its box', () => {
	for (const [name, d] of Object.entries(SHAPES)) {
		expect(d, name).not.toContain('NaN');
		const points = ends(d);
		const far = points.map(([x, y]) => Math.hypot(x, y));
		expect(Math.max(...far), name).toBeLessThanOrEqual(50.01);
		expect(Math.max(...far), name).toBeGreaterThan(38);
		// Turned about its middle, it doesn't wobble.
		const mean = (i: number) => points.reduce((sum, p) => sum + p[i], 0) / points.length;
		expect(Math.hypot(mean(0), mean(1)), name).toBeLessThan(0.05);
	}
});

it('gives every device its own shape, the same one each time', () => {
	const names = Object.keys(SHAPES).map((_, i) => `Phone A${i}`);
	const shapes = names.map(shapeOf);
	expect(new Set(shapes).size).toBe(names.length);
	expect(names.map(shapeOf)).toEqual(shapes);
	expect(shapeOf('a3')).toBe(shapeOf('Phone A3'));
	expect(SHAPES).toHaveProperty(shapeOf('One more than there are shapes'));
});

it('traces every shape with points that can turn into those of any other', () => {
	for (const [name, d] of Object.entries(SHAPES)) {
		const ring = ringOf(name as ShapeName);
		expect(ring, name).toHaveLength(180);
		const far = ring.map(([x, y]) => Math.hypot(x, y));
		expect(Math.min(...far), name).toBeGreaterThan(20);
		expect(Math.max(...far), name).toBeLessThanOrEqual(50.01);
		// The furthest place of the real outline is met too.
		const real = Math.max(...ends(d).map(([x, y]) => Math.hypot(x, y)));
		expect(Math.max(...far), name).toBeGreaterThan(real - 0.1);
		expect(pathOf(name as ShapeName).match(/[ML]/g), name).toHaveLength(180);
		expect(d, name).not.toBe(pathOf(name as ShapeName));
	}
});
