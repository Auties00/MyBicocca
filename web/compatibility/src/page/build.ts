// Placeholder until the page module is written. The real one bundles with esbuild, once per
// process, targets chrome91, firefox115, safari15.5 (as Vite's build): `page` from src/page/index.ts as an IIFE that
// sets `window.__ci = api`; `setup` from src/page/setup.ts as an IIFE that reads its options from
// `window.__ciSetup` (set by the server just before it) and runs before the app's scripts.
export async function bundle(which: 'page' | 'setup'): Promise<string> {
	throw Error('Not written yet: ' + which);
}
