import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const tokens = readFileSync(fileURLToPath(new URL('./tokens.css', import.meta.url)), 'utf8');

type Rgb = readonly number[];

/** A token's grey in the light theme and in the dark one, through the tokens it names. */
function greys(name: string): [Rgb, Rgb] {
	const value = new RegExp(`\\s--${name}: ([^;]+);`).exec(tokens)![1];
	const sides = value.startsWith('light-dark(')
		? /^light-dark\(\s*((?:[^(),]|\([^()]*(?:\([^()]*\))?\))+),\s*(.+?)\s*\)$/s
				.exec(value)!
				.slice(1, 3)
		: [value, value];
	return sides.map((side, theme) => {
		const other = /^var\(--([\w-]+)\)$/.exec(side.trim());
		return other ? greys(other[1])[theme] : rgb(side);
	}) as [Rgb, Rgb];
}

/** Linear sRGB from oklch(L% C var(--hue)): the greys' chroma is too small for the hue to matter. */
function rgb(oklch: string): Rgb {
	const [, l, chroma] = /oklch\(([\d.]+)% ([\d.]+) /.exec(oklch)!.map(Number);
	const angle = (17 * Math.PI) / 180;
	const [L, a, b] = [l / 100, chroma * Math.cos(angle), chroma * Math.sin(angle)];
	const [x, y, z] = [
		L + 0.3963377774 * a + 0.2158037573 * b,
		L - 0.1055613458 * a - 0.0638541728 * b,
		L - 0.0894841775 * a - 1.291485548 * b
	].map((part) => part ** 3);
	return [
		4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
		-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
		-0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z
	].map((part) => Math.min(1, Math.max(0, part)));
}

const luminance = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const contrast = (one: Rgb, two: Rgb) => {
	const [dark, light] = [luminance(one), luminance(two)].toSorted((x, y) => x - y);
	return (light + 0.05) / (dark + 0.05);
};

describe.each([
	['light', 0],
	['dark', 1]
] as const)('in the %s theme', (_, theme) => {
	const on = (ink: string, ground: string) => contrast(greys(ink)[theme], greys(ground)[theme]);
	const grounds = ['bg', 'surface', 'surface-raised', 'surface-sunken', 'surface-hover'];

	it.each(['text', 'text-muted', 'text-subtle'])('--%s can be read on every ground', (ink) => {
		for (const ground of grounds) expect(on(ink, ground), ground).toBeGreaterThanOrEqual(4.5);
	});

	it('--icon-subtle can be seen on every ground', () => {
		for (const ground of grounds) expect(on('icon-subtle', ground), ground).toBeGreaterThan(3);
	});
});
