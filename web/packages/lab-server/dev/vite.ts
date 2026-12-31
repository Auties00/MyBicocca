import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import type { Plugin } from 'vite';
import { API } from '../src/protocol.ts';
import { bundleWorker } from './bundle.ts';

const PORT = 8788;
export const DEV_USER = 'editor@example.org';

/**
 * Runs the Lab server beside `vite dev`, signed in as a test owner, or as LAB_DEV_USER.
 * Its data stays in `persistTo` between runs.
 */
export function labServer(persistTo: string): Plugin {
	let server: Miniflare | undefined;
	return {
		name: 'mybicocca-lab-server',
		apply: 'serve',
		// The Host header is passed on as it is: the server compares it with the page's origin.
		config: () => ({
			server: { proxy: { [API]: { target: `http://127.0.0.1:${PORT}`, ws: true } } }
		}),
		async configureServer(vite) {
			if (process.env.VITEST) return;
			server = new Miniflare(
				convertV4MiniflareOptions({
					modules: true,
					script: await bundleWorker(),
					port: PORT,
					compatibilityDate: '2026-10-01',
					durableObjects: {
						BUILDINGS: { className: 'LabBuilding', useSQLite: true },
						REGISTRY: { className: 'LabRegistry', useSQLite: true }
					},
					r2Buckets: ['FILES'],
					resourcePersistencePath: persistTo,
					bindings: {
						LAB_BUILDINGS: 'U14',
						CI_PAGES: 'https://pub-ee724e454d1e46b286c9af72466df74c.r2.dev/web-compatibility',
						LAB_EDITORS: DEV_USER,
						LAB_DEV_USER: process.env.LAB_DEV_USER ?? DEV_USER
					}
				})
			);
			await server.ready;
			vite.httpServer?.once('close', () => void server?.dispose());
		}
	};
}
