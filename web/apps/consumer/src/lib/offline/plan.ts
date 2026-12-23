import type { Manifest } from 'vite';

/*
 * Which of the build's files are kept for offline use, and how (vite.config.ts builds the service
 * worker's lists from here): those the app starts from, and those the pages add.
 */

/** The nodes every page has: the root layout (0) and the error page (1), as SvelteKit numbers them. */
const ROOT_NODE = /\/nodes\/[01]\.js$/;
const NODE = /\/nodes\/\d+\.js$/;

/** The demo's own modules (its transport, fixtures and seeds), as the manifest names them. */
const DEMO_MODULE = /^src\/(?:lib\/demo\/|.*\/demo[A-Z]?\w*\.ts$)/;

export interface CodeFiles {
	/** What every page starts from: SvelteKit's entries, the root layout, the error page. */
	start: string[];
	/** What the pages add to it. */
	pages: string[];
}

/**
 * The app's code by the client manifest, each chunk with its static imports, styles and assets. What
 * pages import on demand (MapLibre, PDF.js, hls.js, the SDK) is in neither list: it is kept the
 * first time it is used. The demo build also counts its own modules among the pages' code, though
 * they too are imported on demand: the demo works offline, and a page first opened offline
 * (E-Learning seeding the demo's calendars) has its data there.
 */
export function codeFiles(manifest: Manifest, demo: boolean): CodeFiles {
	const reach = (keys: string[], withDemo: boolean) => {
		const files = new Set<string>();
		const visit = (key: string) => {
			const chunk = manifest[key];
			if (files.has(chunk.file)) return;
			files.add(chunk.file);
			for (const file of [...(chunk.css ?? []), ...(chunk.assets ?? [])]) files.add(file);
			chunk.imports?.forEach(visit);
			if (withDemo) chunk.dynamicImports?.filter((next) => DEMO_MODULE.test(next)).forEach(visit);
		};
		keys.forEach(visit);
		return files;
	};
	const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry);
	const start = reach(
		entries.filter((key) => ROOT_NODE.test(key) || !NODE.test(key)),
		false
	);
	const all = reach(entries, demo);
	return { start: [...start].sort(), pages: [...all].filter((file) => !start.has(file)).sort() };
}

/** The static files that `sources` (the page's markup, the start's code and styles) name. */
export function namedStatics(statics: readonly string[], sources: readonly string[]): string[] {
	return statics.filter((path) => sources.some((source) => source.includes(`/${path}`)));
}

const TYPES: Record<string, string> = {
	css: 'text/css',
	js: 'text/javascript',
	json: 'application/json',
	pbf: 'application/x-protobuf',
	png: 'image/png',
	svg: 'image/svg+xml',
	webmanifest: 'application/manifest+json',
	webp: 'image/webp',
	woff2: 'font/woff2'
};

/** The Content-Type a bundled file is answered with. An unknown one stops the build. */
export function contentType(path: string): string {
	const type = TYPES[path.slice(path.lastIndexOf('.') + 1)];
	if (!type) throw new Error(`No Content-Type known for ${path}: add it to offline/plan.ts`);
	return type;
}
