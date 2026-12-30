// Prints the scenarios each target registers (parts.test.ts), as JSON by its id (a scenario not chosen as
// "not chosen: <name>"): its real areas, with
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
		if (specifier === 'node:test') return module("export const test = (name, options) => globalThis.listed((options && options.todo ? 'not chosen: ' : '') + name)");
		if (specifier === '../context.ts' && context.parentURL?.includes('/suite/areas/'))
			return module(`
				import { start as begun } from '${CONTEXT}';
				export * from '${CONTEXT}';
				export const area = (define) => globalThis.defined(define);
				export const start = (name) => globalThis.defined(() => begun(name));`);
		return next(specifier, context);
	}
});

const { targets: matrix } = await import('../../config/matrix.ts');
// MYBICOCCA_LISTED_SET=small: the small set's jobs, as its run's matrix gives them, on a day all its devices hold.
const { select } = await import('../../config/selection.ts');
const targets = process.env.MYBICOCCA_LISTED_SET === 'small' ? select(matrix, 'small', '2027-01-01').targets : matrix;
const { whole, wholes } = await import('../../config/parts.ts');
const { findTarget, screenOf, suiteFiles } = await import('../../cli/common.ts');
const { begin, registerLast } = await import('../context.ts');

const areas = new Map<string, typeof defines>();
const out: Record<string, string[]> = {};
for (const id of new Set([...targets.map((t) => t.id), ...wholes(targets)])) {
	// A whole of the small set as one job: its parts' own settings and choice, unsplit.
	const part = targets.find((t) => whole(t) === id);
	const target = targets.find((t) => t.id === id) ?? (part ? { ...part, id, part: undefined } : findTarget(id));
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
