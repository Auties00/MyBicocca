import { Miniflare, convertV4MiniflareOptions, fetch, type Request } from 'miniflare';
import type { Plugin } from 'vite';
import { API } from '../src/protocol.ts';
import { bundleWorker } from './bundle.ts';
import { demoElsewhere } from './elsewhere.ts';

const PORT = 8788;
export const DEV_USER = 'editor@example.org';

/**
 * Runs the Lab server beside `vite dev`, signed in as a test admin, or as LAB_DEV_USER.
 * Its data stays in `persistTo` between runs. What Cloudflare and Google know about the apps is made
 * up, so nothing that is announced here reaches a student. The web app's own dev server shows it, though.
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
			const elsewhere = demoElsewhere();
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
						PUBLIC_URL: `http://localhost:${PORT}`,
						WEB_ORIGIN: 'http://localhost:5173',
						CI_PAGES: 'https://pub-ee724e454d1e46b286c9af72466df74c.r2.dev/web-compatibility',
						LAB_EDITORS: DEV_USER,
						LAB_DEV_USER: process.env.LAB_DEV_USER ?? DEV_USER,
						...elsewhere.bindings
					},
					outboundService: async (request: Request) =>
						(await elsewhere.answer(request)) ?? fetch(request)
				})
			);
			await server.ready;
			vite.httpServer?.once('close', () => void server?.dispose());
		}
	};
}
