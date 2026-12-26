import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';

// Reading every component can take 5 s from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const web = fileURLToPath(new URL('../../../', import.meta.url));

/*
 * The build gives a style sheet's `translate`, `rotate` and `scale` a `transform` for Chrome before 104
 * (legacyStyles.ts), but not what a component writes on the element: there it is dropped, and what it
 * placed stands in the corner. An inline style takes `transform`, or a custom property a rule reads.
 * Not looked at: what a script animates (`animate()`, a transition's `css`), and a style over several lines.
 */
const DROPPED =
	/\bstyle:(translate|rotate|scale)\b|\bstyle=(?:"[^"]*|'[^']*|\{`[^`]*)(?<![\w-])(translate|rotate|scale)\s*:|\.style\.(translate|rotate|scale)\b|setProperty\(\s*['"](translate|rotate|scale)['"]/;

it('finds the separate transforms in an inline style', () => {
	for (const dropped of [
		'<div style:translate="{x}px {y}px">',
		'<div style="color: red; rotate: 4deg">',
		'<div style={`translate: ${x}px`}>',
		"box.style.scale = '2'",
		"box.style.setProperty('translate', '1px')"
	])
		expect(dropped).toMatch(DROPPED);
	for (const kept of ['<div style:transform="translate(1px)">', '<div style="--fab-scale: 1">'])
		expect(kept).not.toMatch(DROPPED);
});

it('writes no separate transform on an element: Chrome before 104 drops it', () => {
	const files = globSync(
		['apps/consumer/src/**/*.{svelte,ts}', 'packages/*/src/**/*.{svelte,ts}'],
		{
			cwd: web
		}
	);
	const found = files
		.filter((path) => !path.endsWith('.test.ts'))
		.flatMap((path) =>
			readFileSync(web + path, 'utf8')
				.split('\n')
				.flatMap((line, at) => (DROPPED.test(line) ? [`${path}:${at + 1} ${line.trim()}`] : []))
		);
	expect(files.length).toBeGreaterThan(200);
	expect(found).toEqual([]);
});
