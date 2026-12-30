// The two builds as the host serves them: the files under each build's folder, with the host's
// caching; the unhashed entry points kept in memory so a redeploy can change the build id; the
// service worker with the suite's notes put before it; and the suite's own small pages.
import { realpathSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { appPath } from '../config/app.ts';
import { WORKER_VERSION } from '../page/options.ts';
import { policy } from './outside.ts';

/** Where the service worker's notes go. */
export const WORKER_PATH = '/__ci/sw';

/** The builds' folders. */
export interface Builds {
	prod: string;
	demo: string;
}

/**
 * The builds the site serves: the web app's build and build-demo, or the folders `MYBICOCCA_PROD_BUILD`
 * and `MYBICOCCA_DEMO_BUILD` name (relative to the working folder). CI points the demo at its own
 * build made with `VITE_DEMO_STREAM=/__ci/stream`, so the public demo preview keeps the open stream.
 */
export function defaultBuilds(): Builds {
	const folder = (variable: string, name: string) => {
		const named = process.env[variable];
		return named ? resolve(named) : appPath(name);
	};
	return {
		prod: folder('MYBICOCCA_PROD_BUILD', 'build'),
		demo: folder('MYBICOCCA_DEMO_BUILD', 'build-demo')
	};
}

type Name = keyof Builds;

/**
 * What the host sends: files whose name carries a content hash are kept for good. But the bundles the
 * service worker keeps are asked for each time, so that a scenario can hold them (`Site.hold`): the
 * browser's own cache would answer for those it has had before.
 */
export function cacheControl(path: string) {
	if (path.startsWith('/_app/immutable/bundles/')) return 'no-cache';
	return path.startsWith('/_app/immutable/') || path.startsWith('/map-assets/')
		? 'public, max-age=31536000, immutable'
		: 'no-cache';
}

/**
 * Put before the service worker: whether its install settles, and whether it still runs meanwhile.
 * Safari on iOS has left one "installing" for good with all it had cached. It also says which
 * `version` it is to a page that asks (`workerVersion`), whose question the app's worker never sees.
 */
const workerNotes = (version: string, host: string) => `(() => {
	self.addEventListener('message', (event) => {
		if (event.data !== '${WORKER_VERSION}') return;
		event.stopImmediatePropagation();
		if (event.ports[0]) event.ports[0].postMessage(${JSON.stringify(version)});
	});
	const note = (what) => fetch('${WORKER_PATH}?' + what).catch(() => {});
	let settled = false;
	// Which worker is alive, in what state, and which pages it controls: a waiting worker that never
	// takes over says what still holds the old one.
	const alive = setInterval(async () => {
		if (settled) return clearInterval(alive);
		const state = (self.serviceWorker && self.serviceWorker.state) || 'unknown';
		const held = await clients.matchAll({ type: 'window' }).then(
			(list) => list.map((client) => new URL(client.url).pathname + ' ' + (client.frameType || '') + (client.visibilityState ? ' ' + client.visibilityState : '')),
			(error) => ['unknown: ' + error]
		);
		note('alive ' + state + (held.length ? ' controlling ' + held.join(', ') : ''));
	}, 5000);
	const waitUntil = ExtendableEvent.prototype.waitUntil;
	ExtendableEvent.prototype.waitUntil = function (promise) {
		if (this.type === 'install' || this.type === 'activate') {
			const type = this.type;
			note(type);
			Promise.resolve(promise).then(
				() => { settled = type === 'activate'; note(type + '-settled'); },
				(error) => { settled = true; note(type + '-failed-' + encodeURIComponent(String(error))); }
			);
		}
		return waitUntil.call(this, promise);
	};
	// A worker's script unpacked from what is kept comes without the site's headers, so without its policy.
	const respondWith = FetchEvent.prototype.respondWith;
	FetchEvent.prototype.respondWith = function (answer) {
		if (this.request.destination !== 'worker') return respondWith.call(this, answer);
		return respondWith.call(this, Promise.resolve(answer).then((response) => {
			const headers = new Headers(response.headers);
			headers.set('Content-Security-Policy', ${JSON.stringify(policy(host))});
			return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
		}));
	};
})();
`;

/**
 * The suite's own pages: as small as a document gets, with an icon so none is looked for. They cover the
 * screen as the app's pages do: without it a turned iPhone 15 gives the page 734 of its 852 pixels, and
 * a width read as the blank page came, still the app's, made Page Zoom 200% look wrong (rented Mac, iOS
 * 17.5, 25 Dec 2026: 367 pixels, "not about 426").
 */
function suitePage(title: string, body = '<body>') {
	return (
		'<!doctype html><html lang="en"><head><meta charset="utf-8">' +
		'<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">' +
		`<link rel="icon" href="data:,"><title>${title}</title></head>${body}</html>`
	);
}
export const SUITE_PAGES: Record<string, string> = {
	'/__ci/blank': suitePage('blank'),
	// A long text, a bar fixed at the top and one at the bottom, and nothing of the app: what is wrong here
	// too is the browser's own (suite/safariShift.ts).
	'/__ci/plain': suitePage(
		'plain',
		'<body style="margin:0;font:17px sans-serif">' +
			'<header style="position:fixed;top:0;left:0;right:0;height:56px;background:#a5002d;color:#fff">Top</header>' +
			`<main style="padding:72px 16px 96px">${'<p>A line of plain text to scroll through.</p>'.repeat(60)}</main>` +
			'<nav style="position:fixed;bottom:10px;left:16px;right:16px;height:64px;background:#a5002d;color:#fff">Bottom</nav>'
	),
	// Where a scenario starts: nothing of the app is loaded (no PDF, no map, nothing holding storage).
	'/__ci/reset': suitePage('reset'),
	// Broken on purpose, for the test that the sweep sees what is broken.
	'/__ci/wide': suitePage('wide', '<body style="margin:0"><h1 style="width:500px">Wide</h1></body>')
};

/**
 * The file a path names inside `root` (given as its real path), or undefined: missing, a folder,
 * outside it, or named otherwise than on disk. The host's names are case-sensitive, so on a file
 * system that is not, `/INDEX.HTML`, `/secret.txt.` or `/secret.txt::$DATA` name no file here either.
 */
export function fileIn(root: string, path: string) {
	let decoded: string;
	try {
		decoded = decodeURIComponent(path);
	} catch {
		return undefined;
	}
	if (/[\0\\:]/.test(decoded) || decoded.split('/').includes('..')) return undefined;
	const file = join(root, decoded);
	if (!file.startsWith(root + sep)) return undefined;
	try {
		if (!statSync(file).isFile()) return undefined;
		return realpathSync.native(file) === file ? file : undefined;
	} catch {
		return undefined;
	}
}

/** One build: its unhashed entry points kept in memory, rewritten for each redeploy. */
export class Build {
	readonly name: Name;
	readonly #given: string;
	root = '';
	shell = '';
	#worker?: string;
	/** SvelteKit's build id (`_app/version.json`), in the shell and the service worker too. */
	#version?: string;
	#deploys = 0;

	constructor(name: Name, root: string) {
		this.name = name;
		this.#given = resolve(root);
	}

	async load() {
		const shell = await readFile(join(this.#given, 'index.html'), 'utf8').catch(() => {
			throw Error(`No ${this.name} build at ${this.#given}: build the web app first`);
		});
		const worker = await readFile(join(this.#given, 'service-worker.js'), 'utf8').catch(
			() => undefined
		);
		const version = await readFile(join(this.#given, '_app/version.json'), 'utf8')
			.then((text) => (JSON.parse(text) as { version?: unknown }).version)
			.catch(() => undefined);
		// Names on disk are compared with names asked for: both from the real path.
		this.root = realpathSync.native(this.#given);
		this.shell = shell;
		this.#worker = worker;
		this.#version = typeof version === 'string' && version ? version : undefined;
	}

	/**
	 * A newer deploy of the same build: the build id changes in the shell, the service worker and
	 * `_app/version.json`, exactly the files whose name carries no hash. Hashed files stay as they are,
	 * as they do across a real deploy that kept them. The service worker's bytes change, so the browser
	 * installs it as an update; the app's `updated.check()` sees the new id.
	 */
	async redeploy() {
		await this.load();
		this.#deploys++;
	}

	#deployed(text: string) {
		return this.#deploys && this.#version
			? text.replaceAll(this.#version, `${this.#version}-ci${this.#deploys}`)
			: text;
	}

	page(html = this.shell) {
		return this.#deployed(html);
	}

	worker(host: string) {
		if (this.#worker === undefined) return undefined;
		let code = this.#deployed(this.#worker);
		// A build with no id to change still gets a worker with other bytes.
		if (this.#deploys && code === this.#worker) code += `\n// deploy ${this.#deploys}\n`;
		return workerNotes(this.#deployed(this.#version ?? ''), host) + code;
	}

	/** The id it was built with, whatever has been deployed since. */
	get version() {
		return this.#version;
	}

	versionJson() {
		return this.#version === undefined
			? undefined
			: this.#deployed(JSON.stringify({ version: this.#version }));
	}
}

