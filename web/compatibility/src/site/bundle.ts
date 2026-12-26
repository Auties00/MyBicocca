// Bundles the page's code with esbuild, once per process: `page` (entry.ts) sets `window.__ci = api`,
// `setup` (setup.ts) reads `window.__ciSetup` and runs before the app's own scripts. Both are IIFEs for
// the oldest browsers run, as Vite's build targets them.
//
// esbuild lowers syntax but adds no builtins. The page's own code is kept to ES2021 by es-x with type
// information (src/page/eslint.config.js) and its tsconfig; what comes from packages is checked here,
// on the bundle, and the build fails if a builtin newer than the targets is left in it.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build, type Plugin } from 'esbuild';
import { appLocales } from './strings.ts';

/** As Vite's build: Chrome 91, Firefox 115, Safari 15.5. */
export const TARGETS = ['chrome91', 'firefox115', 'safari15.5'];

const ENTRIES = {
	page: join(import.meta.dirname, '../page/entry.ts'),
	setup: join(import.meta.dirname, '../page/setup.ts')
};

/**
 * Builtins and syntax some target lacks, which esbuild cannot lower, as they appear in code: property
 * reads and calls. What esbuild could not keep as a regular expression literal it writes as
 * `new RegExp(source, flags)`, so flags and lookbehind are looked for there too.
 */
const UNSUPPORTED: [RegExp, string][] = [
	[/\.at\(/, 'Array.prototype.at / String.prototype.at (Chrome 92)'],
	[/\.findLast(Index)?\(/, 'Array.prototype.findLast (Chrome 97, Safari 15.4)'],
	[/\.toSorted\(/, 'Array.prototype.toSorted (Chrome 110)'],
	[/\.toReversed\(/, 'Array.prototype.toReversed (Chrome 110)'],
	[/\.toSpliced\(/, 'Array.prototype.toSpliced (Chrome 110)'],
	[/\.with\(\s*-?\w+\s*,/, 'Array.prototype.with (Chrome 110)'],
	[/\bObject\.hasOwn\b/, 'Object.hasOwn (Chrome 93)'],
	[/\b(Object|Map)\.groupBy\b/, 'Object.groupBy / Map.groupBy (Chrome 117)'],
	// A call, not the name in a string (axe.ts lends one by that name while axe runs).
	[/(?<![\w'"])structuredClone\s*\(/, 'structuredClone (Chrome 98)'],
	[/\.randomUUID\b/, 'crypto.randomUUID (Chrome 92)'],
	[/\bAbortSignal\.(timeout|any)\b/, 'AbortSignal.timeout / any (Chrome 103, 116)'],
	[/\bIntl\.Segmenter\b/, 'Intl.Segmenter (Chrome 87, Firefox 125)'],
	[/\bArray\.fromAsync\b/, 'Array.fromAsync (Chrome 121)'],
	[/\bPromise\.withResolvers\b/, 'Promise.withResolvers (Chrome 119)'],
	[/\.(isWellFormed|toWellFormed)\(/, 'String.prototype.isWellFormed (Chrome 111)'],
	[
		/\.(union|intersection|difference|symmetricDifference|isSubsetOf|isSupersetOf|isDisjointFrom)\(/,
		'Set methods (Chrome 122, Safari 17)'
	],
	// Iterator helpers share their names with Array's: caught where called on an iterator a call makes
	// (`map.values().map(`, never `Object.values(o).map(`) and by the names Array lacks; the typed lint catches the rest in the page's code.
	[/\bIterator\.(from|prototype)\b/, 'Iterator helpers (Chrome 122)'],
	[/\.(take|drop|toArray)\(/, 'Iterator helpers (Chrome 122)'],
	[
		/(\.(keys|values|entries)\(\)|\.matchAll\([^()]*\))\s*\.(map|filter|flatMap|reduce|forEach|some|every|find)\(/,
		'Iterator helpers (Chrome 122)'
	],
	[/\bURL\.(canParse|parse)\b/, 'URL.canParse / URL.parse (Chrome 120, 126)'],
	[/\bPromise\.try\b/, 'Promise.try (Chrome 128)'],
	[/\bRegExp\.escape\b/, 'RegExp.escape (Chrome 136)'],
	[/\.(group|groupToMap)\(/, 'Array.prototype.group (never shipped)'],
	[/\bnew RegExp\([^)]*,\s*["'`][a-z]*v[a-z]*["'`]\s*\)/, 'regular expression flag v (Chrome 112)'],
	[/\(\?<[=!]/, 'regular expression lookbehind (Safari 16.4)']
];

/** What in a bundle (or a package's file) some target cannot run, by name. */
export function unsupported(code: string): string[] {
	return UNSUPPORTED.filter(([pattern]) => pattern.test(code)).map(([, what]) => what);
}

/** Fails when a bundle holds something a target cannot run. */
export function check(code: string, which: string) {
	const found = unsupported(code);
	if (found.length) throw Error(`The ${which} bundle uses ${found.join(', ')}`);
}

/**
 * Builtins newer than Chrome 91 in the packages bundled, each rewritten where it stands, word for word
 * (a polyfill would hide the same gap in the app). A form not listed here fails the build, so a package
 * update is looked at rather than rewritten blindly.
 * - web-vitals 6's own `onCLS` (the published API shift.ts uses) reads the last layout shift with
 *   `.at(-1)` in its internal LayoutShiftManager; Chrome 91 reports layout shifts and lacks `.at`, so
 *   left as it is, every shift there would throw in the page;
 * - birpc 4 calls `Object.hasOwn` in its proxies, unused with `proxify: false` but left in its code.
 */
const REWRITES: Record<string, [from: string, to: string][]> = {
	'web-vitals/dist/modules/lib/LayoutShiftManager.js': [
		['this._sessionEntries.at(-1)', 'this._sessionEntries[this._sessionEntries.length - 1]']
	],
	'birpc/dist/index.mjs': [
		['Object.hasOwn(builtinMethods, method)', 'Object.prototype.hasOwnProperty.call(builtinMethods, method)'],
		['Object.hasOwn(broadcastBuiltin, method)', 'Object.prototype.hasOwnProperty.call(broadcastBuiltin, method)']
	]
};

/** A package file's source with its listed rewrites made; throws on a form not listed. */
export function lower(path: string, source: string): string {
	const file = path.replace(/\\/g, '/');
	const key = Object.keys(REWRITES).find((suffix) => file.endsWith('/node_modules/' + suffix));
	let out = source;
	for (const [from, to] of key ? REWRITES[key] : []) {
		if (!out.includes(from)) throw Error(`${key} no longer has \`${from}\`: look at the package update`);
		out = out.split(from).join(to);
	}
	const left = unsupported(out);
	if (left.length) throw Error(`${file} uses ${left.join(', ')}, which bundle.ts does not rewrite`);
	return out;
}

const packages: Plugin = {
	name: 'lower-package-builtins',
	setup(context) {
		context.onLoad({ filter: /[\\/]node_modules[\\/](web-vitals|birpc)[\\/].*\.m?js$/ }, async ({ path }) => ({
			contents: lower(path, await readFile(path, 'utf8')),
			loader: 'js'
		}));
	}
};

/** `ci:locales`: the app's locales (strings.ts), made at bundle time for language seeding (setup.ts). */
const locales: Plugin = {
	name: 'app-locales',
	setup(context) {
		context.onResolve({ filter: /^ci:locales$/ }, () => ({ path: 'locales', namespace: 'ci' }));
		context.onLoad({ filter: /.*/, namespace: 'ci' }, async () => ({
			contents: JSON.stringify(await appLocales()),
			loader: 'json'
		}));
	}
};

async function make(which: 'page' | 'setup') {
	const result = await build({
		entryPoints: [ENTRIES[which]],
		bundle: true,
		format: 'iife',
		target: TARGETS,
		platform: 'browser',
		write: false,
		// Readable: stacks in the trace and reports point at code a person can follow.
		minify: false,
		legalComments: 'none',
		charset: 'utf8',
		logLevel: 'silent',
		plugins: [packages, locales]
	});
	const code = result.outputFiles[0].text;
	check(code, which);
	return code;
}

const built = new Map<'page' | 'setup', Promise<string>>();

export function bundle(which: 'page' | 'setup'): Promise<string> {
	let code = built.get(which);
	if (!code) {
		code = make(which);
		// A failed build is not kept: the next call tries again and says why.
		code.catch(() => built.delete(which));
		built.set(which, code);
	}
	return code;
}
