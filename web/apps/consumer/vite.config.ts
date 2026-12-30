import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { relayPlugin } from '@mybicocca/relay/vite';
import { bareLayers } from '@mybicocca/styles/bareLayers';
import { legacyStyles } from '@mybicocca/styles/legacyStyles';
import { iconGrowth } from '@mybicocca/styles/iconGrowth';
import { smallText } from '@mybicocca/styles/smallText';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import Icons from 'unplugin-icons/vite';
import type { Manifest, Plugin, Rolldown } from 'vite';
import { defineConfig } from 'vitest/config';
import { type BasemapTiles, unpackBasemap } from './scripts/basemapTiles.ts';
import { type BundleFile, joinBundle, packIndex } from './src/lib/offline/bundle.ts';
import { codeFiles, contentType, namedStatics } from './src/lib/offline/plan.ts';

/** The Android app's offline basemap: PMTiles archive, style, glyphs and sprite. */
const MAP_ASSETS = fileURLToPath(
	new URL('../../../android/feature/map/src/main/assets/map', import.meta.url)
);
const MAP_ARCHIVE = 'basemap.pmtiles';

const MAP_TYPES: Record<string, string> = {
	'.json': 'application/json',
	'.pbf': 'application/x-protobuf',
	'.png': 'image/png'
};

function listFiles(root: string, dir = ''): string[] {
	return readdirSync(path.join(root, dir), { withFileTypes: true })
		.flatMap((entry) => {
			const relative = dir ? `${dir}/${entry.name}` : entry.name;
			return entry.isDirectory() ? listFiles(root, relative) : [relative];
		})
		.sort();
}

/** The basemap's files, and the path they are served at, which changes with any of them. */
function mapAssets() {
	const all = existsSync(MAP_ASSETS) ? listFiles(MAP_ASSETS) : [];
	const hash = createHash('sha256');
	for (const file of all) hash.update(file).update(readFileSync(path.join(MAP_ASSETS, file)));
	return {
		base: `/map-assets/${hash.digest('hex').slice(0, 12)}/`,
		files: all.filter((file) => file !== MAP_ARCHIVE)
	};
}

/**
 * Serves the Android basemap at `/map-assets/<content hash>/` without copying it into the app: the
 * style, glyphs and sprite as they are, and the archive unpacked into `tiles/{z}/{x}/{y}.pbf`,
 * decompressed so hosts compress them like any file (static hosts can't answer the byte ranges an
 * archive is read by). The hashed path lets hosts cache it forever. The app reads the path and the
 * tiles' extent from `virtual:map-assets`, the service worker the path.
 */
function mapAssetsPlugin(): Plugin {
	const { base, files } = mapAssets();
	const virtualId = 'virtual:map-assets';

	let unpacked: Promise<BasemapTiles> | undefined;
	const basemap = () => (unpacked ??= unpackBasemap(path.join(MAP_ASSETS, MAP_ARCHIVE)));

	const middleware = (request: IncomingMessage, response: ServerResponse, next: () => void) => {
		const url = request.url?.split('?')[0] ?? '';
		if (!url.startsWith(base)) return next();
		const file = decodeURIComponent(url.slice(base.length));
		const tile = /^tiles\/(\d+\/\d+\/\d+)\.pbf$/.exec(file)?.[1];
		void (tile ? basemap().then(({ tiles }) => tiles.get(tile)) : Promise.resolve(undefined))
			.then((body) => {
				if (!body && !files.includes(file)) {
					response.statusCode = 404;
					return response.end();
				}
				response.setHeader(
					'Content-Type',
					MAP_TYPES[path.extname(file)] ?? 'application/octet-stream'
				);
				response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
				if (body) return response.end(body);
				createReadStream(path.join(MAP_ASSETS, file)).pipe(response);
			})
			.catch(next);
	};

	return {
		name: 'mybicocca-map-assets',
		resolveId: (id) => (id === virtualId ? `\0${virtualId}` : undefined),
		async load(id) {
			if (id !== `\0${virtualId}`) return;
			const { minzoom, maxzoom, bounds } = await basemap();
			return (
				`export const mapAssetsBase = ${JSON.stringify(base)};\n` +
				`export const mapTiles = ${JSON.stringify({ minzoom, maxzoom, bounds })};`
			);
		},
		configureServer: (server) => void server.middlewares.use(middleware),
		async generateBundle() {
			if (this.environment.name !== 'client') return;
			for (const file of files) {
				this.emitFile({
					type: 'asset',
					fileName: `${base.slice(1)}${file}`,
					source: readFileSync(path.join(MAP_ASSETS, file))
				});
			}
			for (const [tile, source] of (await basemap()).tiles) {
				this.emitFile({ type: 'asset', fileName: `${base.slice(1)}tiles/${tile}.pbf`, source });
			}
		}
	};
}

/** The client build, written before the service worker is built. */
const CLIENT = fileURLToPath(new URL('.svelte-kit/output/client/', import.meta.url));
const STATIC = fileURLToPath(new URL('static/', import.meta.url));
const TEMPLATE = fileURLToPath(new URL('src/app.html', import.meta.url));

/** The largest file Cloudflare serves. */
const LARGEST_FILE = 25 * 1024 * 1024;

/**
 * The size from which a script the app starts from is kept as an entry of its own. Chromium keeps the
 * compiled code of a script saved while the worker installs, and none of one cut out of a bundle:
 * without any, Edge's first button came about 0.1 s later in a new process. Every entry in turn costs
 * a slow phone's install up to most of a second. 50 kB takes the three that hold 96% of that code
 * (676, 153 and 71 kB; the next has 31): with them alone the start is as quick as with every file an
 * entry. A script that crosses the size changes sides at the next build, and an update finds it on
 * whichever side the older version kept it (offline/offlineFiles.ts).
 */
const OWN_ENTRY_FROM = 50_000;

/**
 * The most cache entries a version may be kept as; now 8, with the page, the mark that it is complete
 * and three bundles. More undo what bundles are for: raise the size above first.
 */
const MOST_ENTRIES = 12;

/**
 * `virtual:offline`: what the service worker keeps for offline use (offline/offlineFiles.ts says how).
 * The large scripts the app starts from are listed, to be kept one by one. The rest goes into bundles
 * this emits: what else the app starts from, the pages' code, and the static files with the map's
 * style, glyphs and sprite. These last apart from the code, which changes with nearly every deploy.
 * They are named by their content, in the folder hosts let browsers keep forever.
 */
function offlinePlugin(demo: boolean): Plugin {
	const virtualId = 'virtual:offline';
	return {
		name: 'mybicocca-offline',
		resolveId: (id) => (id === virtualId ? `\0${virtualId}` : undefined),
		load(id) {
			if (id !== `\0${virtualId}`) return;
			const offline = {
				scripts: [] as string[],
				statics: [] as string[],
				onDemand: [] as string[],
				bundles: [] as {
					file: string;
					index: string;
					size: number;
					integrity: string;
					first: boolean;
					inMemory: boolean;
				}[]
			};
			if (this.environment.config.command === 'build') {
				const manifest = JSON.parse(
					readFileSync(path.join(CLIENT, '.vite/manifest.json'), 'utf8')
				) as Manifest;
				const code = codeFiles(manifest, demo);
				// Not the licences, the host's own files, nor what only other sites ask for.
				offline.statics = listFiles(STATIC).filter((file) => !/^[_.]|\.txt$/.test(file));
				const text = (file: string) => readFileSync(file, 'utf8');
				const startStatics = namedStatics(offline.statics, [
					text(TEMPLATE),
					...code.start
						.filter((file) => /\.(js|css)$/.test(file))
						.map((file) => text(path.join(CLIENT, file)))
				]);

				offline.scripts = code.start.filter(
					(file) => file.endsWith('.js') && statSync(path.join(CLIENT, file)).size >= OWN_ENTRY_FROM
				);

				const bundled = new Set([...code.start, ...code.pages]);
				offline.onDemand = listFiles(path.join(CLIENT, '_app/immutable'))
					.map((file) => `_app/immutable/${file}`)
					.filter((file) => !bundled.has(file));

				const emit = (
					name: 'start' | 'pages' | 'media',
					files: [served: string, source: string][]
				) => {
					const contents = files.map(([served, source]): BundleFile => {
						const body = readFileSync(source);
						return {
							// As a request's address spells it (the glyphs' folders have spaces).
							path: encodeURI(served),
							type: contentType(served),
							body,
							// The build's own files have one in their name.
							hash: served.startsWith('_app/immutable/')
								? undefined
								: createHash('sha256').update(body).digest('hex').slice(0, 16)
						};
					});
					const index = packIndex(contents);
					const bundle = joinBundle(
						index,
						contents.map(({ body }) => body)
					);
					if (bundle.length > LARGEST_FILE)
						this.error(`The ${name} bundle is ${bundle.length} bytes: over the host's limit`);
					const hash = createHash('sha256').update(bundle).digest();
					const file = `_app/immutable/bundles/${name}-${hash.toString('hex').slice(0, 12)}`;
					this.emitFile({ type: 'asset', fileName: `${file}.bundle`, source: bundle });
					this.emitFile({ type: 'asset', fileName: `${file}.json`, source: index });
					offline.bundles.push({
						file: `${file}.bundle`,
						index: `${file}.json`,
						first: name === 'start',
						inMemory: name !== 'media',
						size: bundle.length,
						integrity: `sha256-${hash.toString('base64')}`
					});
				};
				emit('start', [
					...code.start
						.filter((file) => !offline.scripts.includes(file))
						.map((file): [string, string] => [file, path.join(CLIENT, file)]),
					...startStatics.map((file): [string, string] => [file, path.join(STATIC, file)])
				]);
				emit(
					'pages',
					code.pages.map((file) => [file, path.join(CLIENT, file)])
				);
				const map = mapAssets();
				emit('media', [
					...offline.statics
						.filter((file) => !startStatics.includes(file))
						.map((file): [string, string] => [file, path.join(STATIC, file)]),
					...map.files.map((file): [string, string] => [
						map.base.slice(1) + file,
						path.join(MAP_ASSETS, file)
					])
				]);
				const entries = 2 + offline.scripts.length + offline.bundles.length;
				if (entries > MOST_ENTRIES)
					this.error(`A version is kept as ${entries} cache entries: over ${MOST_ENTRIES}`);
			}
			return Object.entries(offline)
				.map(([name, value]) => `export const ${name} = ${JSON.stringify(value)};`)
				.join('\n');
		}
	};
}

/** The generated SDK's sources. */
const SDK = /[\\/]data-api[\\/]src[\\/]/;

/** A file's module id as the bundler writes it: absolute, with forward slashes. */
const moduleId = (file: string) =>
	fileURLToPath(new URL(file, import.meta.url)).replaceAll('\\', '/');

/** Resolves a package file whether installed locally or hoisted to the workspace root. */
const kitModuleId = (subpath: string) => {
	const local = fileURLToPath(new URL(`node_modules/@sveltejs/kit/${subpath}`, import.meta.url));
	const resolved = existsSync(local)
		? local
		: fileURLToPath(new URL(`../../node_modules/@sveltejs/kit/${subpath}`, import.meta.url));
	return resolved.replaceAll('\\', '/');
};

/** Kit's start file: it sets the page's payload, then loads the client. */
const KIT_START = kitModuleId('src/runtime/client/entry.js');

/** What every page runs once the payload is set: Kit's client, and the app's routes and hooks. */
const BOOT = [
	kitModuleId('src/runtime/client/client-entry.js'),
	moduleId('.svelte-kit/generated/build/client-optimized/app.js')
];

/** The modules `roots` import statically, short of the SDK. */
function staticImports(context: Rolldown.ChunkingContext, roots: string[]): Set<string> {
	const modules = new Set<string>();
	const pending = [...roots];
	for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
		// The SDK's index modules re-export every client: a group takes only the SDK modules its
		// other modules use, as their dependencies.
		if (modules.has(id) || SDK.test(id)) continue;
		const info = context.getModuleInfo(id);
		if (!info) continue;
		modules.add(id);
		pending.push(...info.importedIds);
	}
	return modules;
}

/**
 * Fewer files for a first visit. Left to itself the bundler gives each set of modules shared by a
 * different set of routes its own file, which comes to about 250 requests on a signed-in route.
 * Grouped, a route makes a few dozen:
 * - start: what Kit's start file imports, in a file of its own. Kit's client reads the payload as
 *   its modules load, so none of them may share a file with what loads before the payload is set;
 * - boot: what the client and the app's entry import (Svelte, Kit, the data layer, i18n);
 * - ui and shell: the kit and the shell, each with its styles and the icons and messages only it uses;
 * - icons: those of eight routes or more; the others stay with the routes that use them.
 * A group also takes the static imports of what it captures, so what only a dynamic import reaches
 * (the SDK clients, MapLibre, PDF.js, hls.js, the demo) still loads when it is first used.
 */
function chunkGroups(): Rolldown.CodeSplittingOptions {
	const graphs = new WeakMap<Rolldown.ChunkingContext, { start: Set<string>; boot: Set<string> }>();
	const graph = (context: Rolldown.ChunkingContext) => {
		let found = graphs.get(context);
		if (!found) {
			found = { start: staticImports(context, [KIT_START]), boot: staticImports(context, BOOT) };
			graphs.set(context, found);
		}
		return found;
	};
	return {
		groups: [
			{
				name: (id, context) => (id !== KIT_START && graph(context).start.has(id) ? 'start' : null),
				priority: 5
			},
			{
				name: (id, context) =>
					graph(context).boot.has(id) && !context.getModuleInfo(id)?.isEntry ? 'boot' : null,
				priority: 4
			},
			{ name: 'ui', test: /[\\/]src[\\/]lib[\\/]ui[\\/]/, tags: ['$initial'], priority: 3 },
			{ name: 'shell', test: /[\\/]src[\\/]lib[\\/]shell[\\/]/, tags: ['$initial'], priority: 2 },
			{ name: 'icons', test: /^~icons[\\/]/, tags: ['$initial'], minShareCount: 8, priority: 1 }
		]
	};
}

/**
 * The stream the demo plays its lessons from, where a build names one (`VITE_DEMO_STREAM`): a path
 * on the site or an http(s) address. Git Bash turns a path given on its command line into one under
 * its own folder (`/__ci/stream` became `C:/Program Files/Git/__ci/stream`), and the demo then
 * played nothing: refused here rather than built in.
 */
const demoStream = process.env.VITE_DEMO_STREAM;
if (demoStream && !/^(\/(?!\/)|https?:\/\/)/.test(demoStream))
	throw Error(
		`VITE_DEMO_STREAM is "${demoStream}": give a path on the site (/__ci/stream) or an http(s) address. From Git Bash, set MSYS_NO_PATHCONV=1, which keeps a path as it is written.`
	);

export default defineConfig(({ mode }) => ({
	css: { postcss: { plugins: [smallText(), iconGrowth(), legacyStyles()] } },
	// The oldest browsers a student may have, from one file the compatibility suite reads too. Vite's
	// own default is Safari 16.4: one newer piece of syntax and a browser refuses the whole file.
	build: {
		target: JSON.parse(readFileSync(new URL('browser-support.json', import.meta.url), 'utf8'))
			.targets
	},
	worker: { format: 'es' },
	define: { __DEMO__: JSON.stringify(mode === 'demo') },
	plugins: [
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// The demo build goes apart from the one hosts serve.
			adapter: adapter({
				pages: mode === 'demo' ? 'build-demo' : 'build',
				assets: mode === 'demo' ? 'build-demo' : 'build',
				fallback: 'index.html'
			}),
			// The time of the build, unless the screenshots, the same whenever they are taken, name one.
			...(process.env.BUILD_ID && { version: { name: process.env.BUILD_ID } }),
			// Registered by the root layout once the first page has settled (shell/serviceWorker.ts).
			serviceWorker: { register: false }
		}),
		paraglideVitePlugin({
			project: './project.inlang',
			outdir: './src/lib/paraglide',
			emitTsDeclarations: true,
			strategy: ['custom-language', 'preferredLanguage', 'baseLocale'],
			// One module per locale in dev, as `npm run i18n` writes; one per message in builds.
			outputStructure: process.env.NODE_ENV === 'production' ? 'message-modules' : 'locale-modules'
		}),
		Icons({ compiler: 'svelte' }),
		relayPlugin(),
		mapAssetsPlugin(),
		bareLayers(),
		offlinePlugin(mode === 'demo')
	],
	environments: {
		client: {
			build: {
				rolldownOptions: {
					/*
					 * The generated SDK runs nothing as it loads, which its package.json doesn't declare.
					 * Said here, a chunk loads only the SDK modules it uses: otherwise the error classes
					 * the boot code imports through the SDK's index modules bring every client and
					 * decoder (over half a megabyte) into the first download.
					 */
					treeshake: {
						moduleSideEffects: (id) => (SDK.test(id) ? false : undefined)
					},
					output: { codeSplitting: chunkGroups() }
				}
			}
		}
	},
	test: {
		expect: { requireAssertions: true },
		setupFiles: ['src/lib/testing/dom.ts'],
		// The shared styles, where a test asks for them as the build writes them (`?inline`).
		css: { include: [/[\\/]packages[\\/]styles[\\/]src[\\/]\w+\.css\?inline/] },
		projects: [
			{
				extends: true,
				test: {
					name: 'node',
					include: [
						'src/**/*.test.ts',
						'tools/**/*.test.ts',
						'../../packages/relay/**/*.test.ts',
						'../../packages/styles/**/*.test.ts'
					],
					exclude: ['**/node_modules/**', '**/*.svelte.test.ts', '**/*.demo.test.ts']
				}
			},
			{
				// The app as the demo builds it.
				extends: true,
				define: { __DEMO__: 'true' },
				test: { name: 'demo', include: ['src/**/*.demo.test.ts'] }
			},
			{
				// Runes: built as for a browser, where effects run and state is reactive.
				extends: true,
				// Else `svelte` is its server build, where effects do nothing.
				environments: {
					client: { resolve: { conditions: ['module', 'browser', 'development|production'] } }
				},
				test: {
					name: 'runes',
					include: ['src/**/*.svelte.test.ts'],
					environment: './src/lib/testing/clientEnvironment.ts',
					server: { deps: { inline: [/[\\/]svelte[\\/]/] } }
				}
			}
		]
	}
}));
