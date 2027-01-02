import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import postcss, { type AtRule, type Rule } from 'postcss';
import { expect, it, vi } from 'vitest';

// Reading every style sheet can take 5 s from a slow disk.
vi.setConfig({ testTimeout: 60_000 });

const web = fileURLToPath(new URL('../../../', import.meta.url));
const WITHOUT_MIXES = /^not \(color: color-mix\(/;

/** The parts of a value between the separators that stand outside every bracket. */
function parts(value: string, separator: ' ' | ','): string[] {
	const found = [''];
	let depth = 0;
	for (const letter of value.replaceAll(/\s+/g, ' ')) {
		if (letter === '(') depth++;
		if (letter === ')') depth--;
		if (letter === separator && depth === 0) found.push('');
		else found[found.length - 1] += letter;
	}
	return found.map((part) => part.trim()).filter(Boolean);
}

/** The custom properties that say how much of a colour the mixes in a value hold. */
function shares(value: string): string[] {
	return value.split('color-mix(').flatMap((mix, index) => {
		if (index === 0) return [];
		let end = 0;
		for (let depth = 0; end < mix.length && !(mix[end] === ')' && depth === 0); end++)
			depth += mix[end] === '(' ? 1 : mix[end] === ')' ? -1 : 0;
		return parts(mix.slice(0, end), ',')
			.slice(1)
			.flatMap((colour) => parts(colour, ' ').slice(1))
			.flatMap((share) => [...share.matchAll(/var\((--[\w-]+)/g)].map(([, name]) => name));
	});
}

it('finds the share of a mix, not its colours', () => {
	expect(shares('color-mix(in oklch, var(--a) calc(var(--f, 1) * 100%), var(--b))')).toEqual([
		'--f'
	]);
	expect(shares('0 1px color-mix(in oklch, var(--a, var(--b)) var(--f), red) 0%')).toEqual(['--f']);
	expect(shares('color-mix(in oklch, var(--a) 20%, transparent), var(--b) 1px')).toEqual([]);
});

/*
 * Where color-mix() is unknown (Chrome before 111, Safari before 16.2) the build draws the first colour
 * whole (`unmixed`): what the page fades out by its share would stay, as the selected weekday's pill did
 * over the month. It asks for a rule of the style sheet's own, not whether that rule is right, and does
 * not know a share moved by the style sheet itself.
 */
it('leaves no colour whose share the page moves to a browser that mixes none', () => {
	const files = globSync(['apps/consumer/src/**/*.{svelte,css,ts}', 'packages/*/src/**/*.css'], {
		cwd: web,
		exclude: ['**/*.test.ts']
	}).map((path) => ({ path, text: readFileSync(web + path, 'utf8') }));
	// Set on an element, or in an animation's frames.
	const moved = new Set(
		files.flatMap(({ text }) =>
			[...text.matchAll(/style:(--[\w-]+)=|'(--[\w-]+)':/g)].map(
				([, style, frame]) => style ?? frame
			)
		)
	);
	const missing: string[] = [];
	let seen = 0;
	for (const { path, text } of files) {
		if (path.endsWith('.ts') || !text.includes('color-mix(')) continue;
		const root = postcss.parse(
			path.endsWith('.css') ? text : (/<style[^>]*>([\s\S]*?)<\/style>/.exec(text)?.[1] ?? '')
		);
		const own: { selector: string; prop: string }[] = [];
		root.walkAtRules('supports', (rule: AtRule) => {
			if (!WITHOUT_MIXES.test(rule.params)) return;
			rule.walkDecls(({ prop, parent }) => {
				for (const selector of (parent as Rule).selectors) own.push({ selector, prop });
			});
		});
		root.walkDecls(({ prop, value, parent }) => {
			if (!shares(value).some((name) => moved.has(name))) return;
			seen++;
			for (const selector of (parent as Rule).selectors)
				if (!own.some((rule) => rule.prop === prop && ` ${rule.selector}`.endsWith(` ${selector}`)))
					missing.push(`${path}: ${selector} { ${prop}: ${value} }`);
		});
	}
	expect(seen).toBeGreaterThan(2);
	expect(missing).toEqual([]);
});
