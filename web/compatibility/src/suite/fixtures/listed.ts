// Prints the scenarios each target registers (parts.test.ts), as JSON by its id: its real areas, with
// node:test out of the way, so that nothing runs. An area is loaded once and defines its scenarios
// anew for every target.
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { Context } from '../context.ts';

const names: string[] = [];
let defines: ((c: Context) => void)[] = [];
Object.assign(globalThis, { listed: (name: string) => names.push(name), defined: (define: (c: Context) => void) => defines.push(define) });

const CONTEXT = new URL('../context.ts', import.meta.url).href;
const module = (code: string) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
registerHooks({
	resolve(specifier, context, next) {
		if (specifier === 'node:test') return module("export const test = (name) => globalThis.listed(name)");
		if (specifier === '../context.ts' && context.parentURL?.includes('/suite/areas/'))
			return module(`
				import { start as begun } from '${CONTEXT}';
				export * from '${CONTEXT}';
				export const area = (define) => globalThis.defined(define);
				export const start = (name) => globalThis.defined(() => begun(name));`);
		return next(specifier, context);
	}
});

const { targets } = await import('../../config/matrix.ts');
const { wholes } = await import('../../config/parts.ts');
const { findTarget, screenOf } = await import('../../cli/common.ts');
const { suiteFiles } = await import('../files.ts');
const { begin, registerLast } = await import('../context.ts');

const areas = new Map<string, typeof defines>();
const out: Record<string, string[]> = {};
for (const id of new Set([...targets.map((t) => t.id), ...wholes(targets)])) {
	const target = findTarget(id);
	const context = { target, screen: screenOf(target, 0) } as Context;
	begin(context);
	names.length = 0;
	for (const file of suiteFiles(target)) {
		if (!areas.has(file)) {
			defines = [];
			await import(pathToFileURL(file).href);
			areas.set(file, defines);
		}
		for (const define of areas.get(file)!) define(context);
	}
	registerLast();
	out[id] = [...names];
}
process.stdout.write(JSON.stringify(out));
