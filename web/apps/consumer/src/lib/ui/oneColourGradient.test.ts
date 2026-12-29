import { describe, expect, it } from 'vitest';

const sources = import.meta.glob<string>(['/src/**/*.svelte', '/src/**/*.css'], {
	query: '?raw',
	import: 'default',
	eager: true
});

/** Where a gradient runs or starts, before its colours. */
const DIRECTION =
	/^(?:to|from|at|in|circle|ellipse|closest-\w+|farthest-\w+|-?[\d.]+(?:deg|g?rad|turn))\b/;

/** The colours of every gradient in a source, split at the commas outside brackets. */
function gradients(source: string): string[][] {
	return [...source.matchAll(/(?:linear|radial|conic)-gradient\(/g)].map(({ index, 0: name }) => {
		const found = [''];
		for (let at = index + name.length, depth = 1; at < source.length; at++) {
			const letter = source[at]!;
			if (letter === '(') depth++;
			if (letter === ')' && --depth === 0) break;
			if (letter === ',' && depth === 1) found.push('');
			else found[found.length - 1] += letter;
		}
		return found.map((stop) => stop.trim()).filter((stop) => stop && !DIRECTION.test(stop));
	});
}

describe('a fill drawn as a gradient', () => {
	it('is read out of a source', () => {
		expect(
			gradients('a: linear-gradient(90deg, var(--x)); b: linear-gradient(rgb(0, 0, 0), red);')
		).toEqual([['var(--x)'], ['rgb(0, 0, 0)', 'red']]);
		expect(Object.values(sources).flatMap(gradients).length).toBeGreaterThan(20);
	});

	// Chrome 90 and Firefox 115 draw nothing for a gradient of one colour.
	it('names two colours', () => {
		const single = Object.entries(sources).flatMap(([path, source]) =>
			gradients(source)
				.filter((stops) => stops.length < 2)
				.map((stops) => `${path}: ${stops[0]}`)
		);
		expect(single).toEqual([]);
	});
});
