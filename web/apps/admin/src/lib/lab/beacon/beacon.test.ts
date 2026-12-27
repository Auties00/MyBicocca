import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ease } from './flight.svelte.ts';
import { haloOf, haloPath, haloShare, javaHash, radiusAt, TWELVE } from './halo.ts';
import { legible } from './label.ts';
import { parseMesh } from './mesh.ts';
import { fit, framingAt, matrices, poseAt, rotation, THREE_QUARTER, UPRIGHT } from './pose.ts';

const file = readFileSync(new URL('./viking-slim.mesh', import.meta.url));
const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);

describe('the mesh', () => {
	const mesh = parseMesh(bytes);

	it('is the whole case in millimetres', () => {
		expect(mesh.vertices.length / 6).toBe(6741);
		expect(mesh.indices.length).toBe(24732);
		expect(Math.max(...mesh.indices)).toBe(6740);
		const [x, y] = [0, 1].map((axis) => mesh.vertices.filter((_, i) => i % 6 === axis));
		expect(Math.max(...x) - Math.min(...x)).toBeCloseTo(32, 0);
		expect(Math.max(...y) - Math.min(...y)).toBeCloseTo(74.6, 0);
	});

	it('has its label on the front', () => {
		const { z, halfWidth, halfHeight } = mesh.plateau;
		expect(z).toBeGreaterThan(5);
		expect(halfWidth).toBeLessThan(16.2);
		expect(halfHeight).toBeLessThan(37.5);
	});

	it('refuses a file that was cut short', () => {
		expect(() => parseMesh(bytes.slice(0, 5000))).toThrow();
	});
});

describe('the pose', () => {
	it('starts upright and ends three quarters turned', () => {
		expect(poseAt(0)).toEqual(UPRIGHT);
		expect(poseAt(1)).toEqual(THREE_QUARTER);
		rotation(UPRIGHT).forEach((v, i) => expect(v).toBeCloseTo(i % 4 ? 0 : 1, 9));
	});

	it.each([0, 0.25, 0.5, 0.75, 1])('keeps the case inside its square at %d', (t) => {
		const { model, view } = matrices(t, 100);
		for (const x of [-16, 16])
			for (const y of [-37.3, 37.3])
				for (const z of [-7, 7]) {
					const p = [0, 1, 2, 3].map(
						(i) => model[i] * x + model[4 + i] * y + model[8 + i] * z + model[12 + i]
					);
					const c = [0, 1, 3].map(
						(i) => view[i] * p[0] + view[4 + i] * p[1] + view[8 + i] * p[2] + view[12 + i]
					);
					// Halfway it may reach over a little, as on the phone.
					expect(Math.abs(c[0] / c[2])).toBeLessThan(1.15);
					expect(Math.abs(c[1] / c[2])).toBeLessThan(1.15);
				}
	});

	it('scales the case evenly on the way', () => {
		const [a, b, c] = [0, 0.5, 1].map((t) => framingAt(t, 200).pxPerMm);
		expect(b).toBeCloseTo((a + c) / 2, 6);
		expect(a).toBeCloseTo(fit(rotation(UPRIGHT), 200).pxPerMm, 6);
	});
});

describe('the halo', () => {
	it('is chosen as on the phone, by the parity of the id in Java', () => {
		expect(javaHash('b1')).toBe(3087);
		expect(javaHash('hello')).toBe(99162322);
		expect(javaHash('a much longer id that overflows')).toBe(
			[...'a much longer id that overflows'].reduce(
				(h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0,
				0
			)
		);
		expect(haloOf('b1').lobes).toBe(8);
		expect(haloOf('b2').lobes).toBe(6);
	});

	it('stays between its dip and its edge, and melts into twelve lobes', () => {
		for (let a = 0; a < 6.3; a += 0.1) {
			expect(radiusAt(TWELVE, a)).toBeLessThanOrEqual(1);
			expect(radiusAt(TWELVE, a)).toBeGreaterThanOrEqual(0.9 - 1e-9);
		}
		expect(haloPath(haloOf('b1'), 50, 1)).toBe(haloPath(TWELVE, 50));
		expect([haloShare(0), haloShare(1)]).toEqual([0.86, 1]);
	});
});

it('eases like the phone app', () => {
	expect([ease(0), ease(1)]).toEqual([0, 1]);
	expect(ease(0.5)).toBeCloseTo(0.7756, 3);
	expect(ease(0.2)).toBeCloseTo(0.1339, 3);
});

it('leaves the label out where it is too small to read', () => {
	expect([legible(40), legible(164)]).toEqual([0, 1]);
});
