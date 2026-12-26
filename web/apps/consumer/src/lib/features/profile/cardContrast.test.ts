import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (component: string) =>
	readFileSync(new URL(`./components/${component}.svelte`, import.meta.url), 'utf8').replaceAll(
		'\r\n',
		'\n'
	);
const [card, front, back] = ['StudentCard', 'CardFront', 'CardBack'].map(read);

type Rgb = readonly number[];
const rgb = (hex: string): Rgb =>
	[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
/** A colour of the card in the light theme and in the dark one. */
const both = (name: string): [string, string] => {
	const [, light, dark] = new RegExp(
		`${name}: light-dark\\((#[0-9a-f]{6}), (#[0-9a-f]{6})\\);`
	).exec(card)!;
	return [light, dark];
};

const over = (top: Rgb, alpha: number, under: Rgb) =>
	under.map((value, at) => value * (1 - alpha) + top[at] * alpha);
const luminance = (colour: Rgb) => {
	const [r, g, b] = colour.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => {
	const [dark, light] = [luminance(a), luminance(b)].toSorted((x, y) => x - y);
	return (light + 0.05) / (dark + 0.05);
};

/** The rules of a selector of its own. */
const rules = (css: string, selector: string) =>
	new RegExp(`\\n\\t${selector.replaceAll('.', '\\.')} \\{\\n([^}]*)\\}`).exec(css)![1];

describe.each([
	['light', 0],
	['dark', 1]
] as const)("the student card's text in the %s theme", (_, theme) => {
	const fill = rgb(both('--fill')[theme]);
	const mark = rgb(both('--mark')[theme]);
	const ink = rgb(/--ink: (#[0-9a-f]{6});/.exec(card)![1]);
	const strongest = Math.max(
		Number(/opacity: ([\d.]+);/.exec(rules(front, '.art'))![1]),
		...[...back.matchAll(/alpha: ([\d.]+)/g)].map(([, alpha]) => Number(alpha))
	);

	it('has 4.5:1 on the card and where a mark lies under it', () => {
		expect(contrast(ink, fill)).toBeGreaterThanOrEqual(4.5);
		expect(strongest).toBeGreaterThan(0);
		expect(contrast(ink, over(mark, strongest, fill))).toBeGreaterThanOrEqual(4.5);
	});
});

it('no two marks lie over each other under the text, wherever the pointer is on the card', () => {
	const marks = [...back.matchAll(/\{ (x: [^}]*) \}/g)].map(
		([, mark]) =>
			Object.fromEntries(
				mark.split(', ').map((entry) => entry.split(': ').map((part) => Number(part) || part))
			) as Record<'x' | 'y' | 'size' | 'turn' | 'dx' | 'dy', number>
	);
	expect(marks).toHaveLength(6);
	const under = (x: number, y: number, tiltX: number, tiltY: number) =>
		marks.filter((mark) => {
			const [dx, dy] = [x - mark.x - tiltX * mark.dx, y - mark.y - tiltY * mark.dy];
			const [cos, sin] = [Math.cos, Math.sin].map((of) => of((mark.turn * Math.PI) / 180));
			const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
			return Math.max(Math.abs(u), Math.abs(v)) <= mark.size / 2;
		}).length;
	let most = 0;
	// Where "Firma" and the email address stand, in the card's own units.
	for (const y of [92, 100, 188, 194, 200, 206, 212, 218])
		for (let x = 14; x < (y > 100 ? 280 : 50); x += 3)
			for (const tiltX of [-0.5, -0.25, 0, 0.25, 0.5])
				for (const tiltY of [-0.5, -0.25, 0, 0.25, 0.5])
					most = Math.max(most, under(x, y, tiltX, tiltY));
	expect(most).toBe(1);
});

it('the washes, which only darken, lie under the text and not on it', () => {
	expect(card.match(/mix-blend-mode: \w+/g)).toEqual(['mix-blend-mode: multiply']);
	for (const [face, selector] of [
		[front, '.heading'],
		[front, '.holder'],
		[back, '.label,\n\t.address']
	])
		expect(rules(face, selector)).toContain('z-index: 1;');
	expect(rules(card, '.face::after,\n\t.foil')).not.toContain('z-index');
});

it('no text of the card is let through', () => {
	for (const [face, selector] of [
		[front, '.name'],
		[front, '.number'],
		[front, '.university'],
		[back, '.address']
	])
		expect(rules(face, selector)).not.toMatch(/opacity|color:/);
	for (const selector of ['.art']) expect(rules(front, selector)).toContain('color: var(--mark);');
	expect(rules(back, '.scatter')).toContain('color: var(--mark);');
});
