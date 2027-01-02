import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

/** The code the browser gets: the app's, and of the workspace's packages those it takes code from. */
const SOURCES = [
	'src',
	...['data-api', 'relay', 'telemetry'].map((name) => `../../packages/${name}/src`)
];

/** Brought by no import of the app's own. */
const NOT_IMPORTED = [
	// Svelte's and Kit's runtime.
	'clsx',
	'esm-env',
	'devalue',
	// Writes its runtime into the app's sources.
	'@inlang/paraglide-js',
	// Copied to static/fonts.
	'@fontsource-variable/instrument-sans',
	'@fontsource-variable/newsreader'
];

/** What a file imports, types aside: `from '…'`, `import '…'` and `import('…')`. */
const IMPORTS = [
	/^\s*(?:import|export)\b(?!\s+type\b)[^'"`;]*?\bfrom\s*['"]([^'"\n]+)['"]/gm,
	/^\s*import\s*['"]([^'"\n]+)['"]/gm,
	/\bimport\(\s*['"]([^'"\n]+)['"]/g
];

/** The package an import names; undefined for the app's own files, and what Kit and the build make up. */
function packageOf(specifier: string): string | undefined {
	const icons = /^~icons\/([^/]+)\//.exec(specifier);
	if (icons) return `@iconify-json/${icons[1]}`;
	if (/^[./#$]|^(node|virtual):|^@mybicocca\//.test(specifier)) return undefined;
	return /^(@[^/]+\/)?[^/]+/.exec(specifier)?.[0];
}

/**
 * The packages whose code reaches the browser, as the app's sources import them; those only
 * MapLibre brings (`BUNDLED`) are not among them.
 */
export function shippedPackages(): string[] {
	const names = new Set(NOT_IMPORTED);
	for (const source of SOURCES) {
		const dir = path.join(root, source);
		for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
			if (!/\.(ts|js|svelte)$/.test(file) || /\.(test|d)\.ts$/.test(file)) continue;
			if (/[\\/](testing|paraglide)[\\/]/.test(file)) continue;
			const code = readFileSync(path.join(dir, file), 'utf8');
			for (const pattern of IMPORTS)
				for (const [, specifier] of code.matchAll(pattern)) {
					const name = packageOf(specifier);
					if (name) names.add(name);
				}
		}
	}
	return [...names];
}

/** Shipped as one bundle, with all it depends on inside. */
export const BUNDLED = 'maplibre-gl';
