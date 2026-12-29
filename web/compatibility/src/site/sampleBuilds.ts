// Two small builds in a temp folder, shaped like SvelteKit's (shell, build id, hashed files, and a
// service worker that keeps the shell for offline starts as the app's does), and the page's real
// bundles: what the site's tests serve, and the pages the Android driver prototype adds its own to.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { bundle } from './bundle.ts';
import type { CiSetup } from './inject.ts';
import type { Builds } from './builds.ts';

export const VERSION = '1000';

function write(root: string, files: Record<string, string>) {
	for (const [path, content] of Object.entries(files)) {
		const file = join(root, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, content);
	}
}

const shell = (name: string) => `<!doctype html>
<html lang="it">
	<head data-build="${name}">
		<meta charset="utf-8" />
		<script>globalThis.__sveltekit_test = { version: "${VERSION}" };</script>
		<script type="module" src="/_app/immutable/entry/app.js"></script>
	</head>
	<body><header>${name}</header></body>
</html>
`;

/** As the app's: the shell kept per build id, pages from the network and from the shell when offline. */
const worker = `const version = "${VERSION}";
const SHELL = 'shell-' + version;
self.addEventListener('install', (event) => {
	self.skipWaiting();
	event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(['/'])));
});
self.addEventListener('activate', (event) => {
	event.waitUntil((async () => {
		for (const name of await caches.keys()) if (name !== SHELL) await caches.delete(name);
		await self.clients.claim();
	})());
});
self.addEventListener('message', (event) => {
	if (event.data === 'away') fetch('https://service-worker.invalid/away').catch(() => {});
});
self.addEventListener('fetch', (event) => {
	// A worker's script made here, as the app's worker unpacks its own.
	if (event.request.url.endsWith('/kept/worker.js'))
		return event.respondWith(new Response("fetch('https://worker.invalid/away').catch(() => {})", { headers: { 'Content-Type': 'text/javascript' } }));
	if (event.request.mode !== 'navigate') return;
	event.respondWith(fetch(event.request).catch(() => caches.open(SHELL).then((cache) => cache.match('/'))));
});
`;

/** Both builds in a new temp folder; `remove` deletes it. */
export function makeBuilds(): Builds & { remove(): void } {
	const root = mkdtempSync(join(tmpdir(), 'site-test-'));
	const builds = { prod: join(root, 'build'), demo: join(root, 'build-demo') };
	for (const [name, folder] of Object.entries(builds))
		write(folder, {
			'index.html': shell(name),
			'_app/version.json': JSON.stringify({ version: VERSION }),
			'service-worker.js': worker,
			'_app/immutable/entry/app.js': `window.__app = '${name}';\nif (location.search.includes('worker')) navigator.serviceWorker.register('/service-worker.js');\n`,
			'assets/style.css': 'body { color: black }\n',
			'map-assets/abc123/tiles/0/0/0.pbf': 'tile',
			'secret.txt': 'inside'
		});
	writeFileSync(join(root, 'outside.txt'), 'outside');
	return { ...builds, remove: () => rmSync(root, { recursive: true, force: true }) };
}

/**
 * With SITE_BUNDLE_STAND_IN=1, stand-ins for the page bundles, for a quick run while src/page cannot
 * bundle; the real-browser tests skip then.
 */
export const STAND_IN = process.env.SITE_BUNDLE_STAND_IN === '1';

/** The page's real bundles (src/site/bundle.ts): a bundle that cannot be built fails the tests. */
export async function bundles(): Promise<(which: 'page' | 'setup') => Promise<string>> {
	if (STAND_IN)
		return async (which) =>
			which === 'setup'
				? '/* setup stand-in </script> <!-- */ window.__ciTrace = [];'
				: '/* page stand-in */ window.__ci = { url: function () { return location.href; } };';
	await Promise.all([bundle('setup'), bundle('page')]);
	return bundle;
}

/** `window.__ciSetup` as `/__ci/setup.js` gives it. */
export function setupOf(script: string): CiSetup {
	const found = /^window\.__ciSetup=(.*);\n$/.exec(script);
	if (!found) throw Error('Not a setup script:\n' + script.slice(0, 500));
	return JSON.parse(found[1]) as CiSetup;
}
