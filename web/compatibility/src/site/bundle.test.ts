// The page's bundles as esbuild makes them: built once, only syntax and builtins the oldest supported
// browsers have, and the rewrites the bundle check relies on.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Linter } from 'eslint';
import esx from 'eslint-plugin-es-x';
import { bundle, check, lower } from './bundle.ts';

describe('bundles', () => {
	for (const which of ['page', 'setup'] as const)
		test(`the ${which} bundle is syntax and builtins of Chrome 91, Firefox 115 and Safari 15.5`, async () => {
			const code = await bundle(which);
			assert.equal(await bundle(which), code, 'built once and kept');
			check(code, which);
			// Parsed as the classic script the server injects. Newer than ES2021 is refused, except what all three already run: class fields, private
			// methods and `#x in` (Chrome 91, Safari 15, Firefox 90).
			const rules = { ...esx.configs['flat/restrict-to-es2021'].rules };
			for (const allowed of [
				'es-x/no-class-instance-fields',
				'es-x/no-class-private-fields',
				'es-x/no-class-private-methods',
				'es-x/no-class-static-fields',
				'es-x/no-private-in'
			])
				delete rules[allowed];
			const messages = new Linter({ configType: 'flat' }).verify(code, [
				{ plugins: { 'es-x': esx }, languageOptions: { ecmaVersion: 2022, sourceType: 'script' }, rules }
			]);
			assert.deepEqual(
				messages.map((m) => `${m.ruleId}: ${m.message} (${m.line}:${m.column})`),
				[]
			);
		});

	test('the check refuses what a target lacks, as property reads and calls', () => {
		for (const [code, what] of [
			['[1].at(-1)', /Array.prototype.at/],
			['list.findLast(f)', /findLast/],
			['list.findLastIndex(f)', /findLast/],
			['list.toSorted()', /toSorted/],
			['list.toReversed()', /toReversed/],
			['list.toSpliced(0, 1)', /toSpliced/],
			['list.with(0, 1)', /Array.prototype.with/],
			['Object.hasOwn(o, k)', /Object.hasOwn/],
			['Object.groupBy(list, f)', /groupBy/],
			['Map.groupBy(list, f)', /groupBy/],
			['structuredClone(x)', /structuredClone/],
			['crypto.randomUUID()', /randomUUID/],
			['AbortSignal.timeout(5)', /AbortSignal/],
			['AbortSignal.any([a])', /AbortSignal/],
			['new Intl.Segmenter()', /Segmenter/],
			['Array.fromAsync(x)', /fromAsync/],
			['Promise.withResolvers()', /withResolvers/],
			['text.isWellFormed()', /isWellFormed/],
			['new RegExp("[a]", "v")', /flag v/],
			['/(?<=a)b/', /lookbehind/],
			['new RegExp("(?<!a)b")', /lookbehind/],
			['a.union(b)', /Set methods/],
			['a.isDisjointFrom(b)', /Set methods/],
			['Iterator.from(x)', /Iterator helpers/],
			['it.take(3)', /Iterator helpers/],
			['map.values().map(f)', /Iterator helpers/],
			['text.matchAll(/a/g).filter(f)', /Iterator helpers/],
			['URL.canParse(u)', /URL.canParse/],
			['URL.parse(u)', /URL.canParse/],
			['Promise.try(f)', /Promise.try/],
			['RegExp.escape(s)', /RegExp.escape/],
			['list.group(f)', /group/]
		] as const)
			assert.throws(() => check(code, 'page'), what, code);
		// What the targets have, and look-alikes.
		check(
			's.replaceAll("a", "b"); s.startsWith("x"); xhr.withCredentials; o.attribute; /(?<name>a)/; ' +
				'Object.entries(o).map(f); Object.values(o).find(f); list.map(f); "structuredClone" in window',
			'page'
		);
	});

	test('package builtins are rewritten word for word, and anything else fails the build', () => {
		const shifts = '/x/node_modules/web-vitals/dist/modules/lib/LayoutShiftManager.js';
		assert.equal(
			lower(shifts, 'const last = this._sessionEntries.at(-1);'),
			'const last = this._sessionEntries[this._sessionEntries.length - 1];'
		);
		assert.throws(() => lower(shifts, 'const last = this._entries.at(-1);'), /no longer has/);
		assert.throws(() => lower(shifts, 'this._sessionEntries.at(-1); other.at(-2);'), /does not rewrite/);
		assert.throws(() => lower('C:\\x\\node_modules\\web-vitals\\dist\\modules\\onINP.js', 'a.at(-1)'), /does not rewrite/);
		const rpc = '/x/node_modules/birpc/dist/index.mjs';
		const both = 'Object.hasOwn(builtinMethods, method); Object.hasOwn(broadcastBuiltin, method);';
		assert.doesNotMatch(lower(rpc, both), /hasOwn\(/);
		assert.throws(() => lower(rpc, both + ' Object.hasOwn(other, key);'), /does not rewrite/);
		assert.equal(lower('/x/node_modules/web-vitals/dist/modules/onCLS.js', 'plain();'), 'plain();');
	});
});
