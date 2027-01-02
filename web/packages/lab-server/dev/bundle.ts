import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** The Worker as one script, for the local runtime. */
export async function bundleWorker(): Promise<string> {
	const result = await build({
		entryPoints: [fileURLToPath(new URL('../src/worker.ts', import.meta.url))],
		bundle: true,
		format: 'esm',
		target: 'es2023',
		conditions: ['workerd', 'worker', 'browser'],
		external: ['cloudflare:*'],
		write: false
	});
	return result.outputFiles[0].text;
}
