import { expect, it } from 'vitest';
import { SHAPES, shapeOf } from './shapes.ts';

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
