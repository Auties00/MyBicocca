// The test site (see contract.ts): both builds of the app on loopback ports, on hono and
// @hono/node-server, with the suite's injections, network shaping, the university stand-in, the
// recorded stream, error and request collection, the service worker's notes, redeploys, and the probe.
//
// Paths of its own, on both ports, never shaped by the network:
//   /__ci/setup.js                         `window.__ciSetup` for the document loading it (no-store)
//   /__ci/blank, /__ci/reset, /__ci/wide   the suite's pages, with the same injections as the app's
//   /__ci/axe.js                           axe-core, loaded by the page's audit when asked for
//   /__ci/ui-strings.json                  the app's Italian interface strings (src/page/strings.ts)
//   POST /__ci/error                       errors from pages: one JSON ErrorReport (src/page/options.ts)
//   /__ci/sw?<what>                        what the service worker says (its notes are put before it)
//   /__ci/probe                            the probe's WebSocket, when `probe` was asked for
// and, shaped like the app's own files:
//   /__ci/stream/…                         the recording made here (the demo built with
//                                          VITE_DEMO_STREAM=/__ci/stream plays it)
//   /relay/…                               the university stand-in, Moodle's sign-in socket
//                                          (/relay/x/moodle-browser/ws) included
//
// What the lists hold. Every entry starts with `#<generation>`, the scenario it belongs to: `reset()`
// starts the next one.
// - `requests`: every request but the suite's own traffic (setup, reports, worker notes), as
//   `#3 demo 200 GET /path`; `cut` when the site cut it, `aborted` when the browser gave up on it, and
//   `#2 late …` for one that ended after the scenario it began in. The newest 2,000 are kept.
// - `errors`: same-origin answers of 4xx and 5xx; a page the browser gave up on with no other document
//   asked for within 2 s after (a page that never loaded); and what the pages reported. Other aborts
//   (scripts, styles, fetches, a player's segments, a map's tiles) are only in `requests`, as `aborted`,
//   or `aborted by navigation` when a new document was asked for (on any build) within 2 s before: a
//   script that matters fails visibly in the page, which reports it. Not either: the university's
//   refusals (they are its answers, relayed), the site's own cuts, icons browsers look for by
//   themselves, and anything from an earlier scenario. The newest 1,000 are kept; past that the first
//   entry says how many earlier ones were dropped.
// - `worker`: what the service worker said, the newest 200; a note repeated in a row is counted on
//   the entry before rather than added.
// - `answers`: how many answers the university stand-in gave (`/relay/…`), refusals included; the old
//   server counted every request.
//
// The network applies to everything that reaches the network: a page the service worker controls
// answers from its cache without asking, so a scenario that means to test the network checks for a
// `cut` entry in `requests`.
import { once } from 'node:events';
import { realpathSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
	createAdaptorServer,
	upgradeWebSocket,
	type HttpBindings,
	type WebSocketServerLike
} from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { RESPONSE_ALREADY_SENT } from '@hono/node-server/utils/response';
import { Hono, type Context, type Next } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { WebSocketServer } from 'ws';
import { z } from 'zod';
import { appPath } from '../config/app.ts';
import { bundle as pageBundle } from '../page/build.ts';
import {
	AXE_PATH,
	ERROR_PATH,
	PROBE_DOC_PARAM,
	PROBE_PATH,
	UI_STRINGS_PATH,
	type ErrorReport
} from '../page/options.ts';
import { uiStrings } from '../page/strings.ts';
import { NOW, type Fixture, type Network, type Site, type SiteOptions } from './contract.ts';
import { inject, SETUP_PATH, setupScript, type Bundles, type CiSetup } from './inject.ts';
import { ProbeServer } from './probe.ts';
import { Recording, STREAM_PATH } from './stream.ts';
import { MOODLE_BROWSER, signIn } from './moodle.ts';
import { PASSWORD, RELAY, University, USERNAME } from './university.ts';

export { PASSWORD, USERNAME } from './university.ts';
export type { CiSetup } from './inject.ts';
export { SETUP_PATH } from './inject.ts';
export { STREAM_PATH } from './stream.ts';
export {
	AXE_PATH,
	ERROR_PATH,
	PROBE_DOC_PARAM,
	PROBE_PATH,
	UI_STRINGS_PATH
} from '../page/options.ts';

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
type Env = { Bindings: HttpBindings };

/** How late each answer is on a slow network. */
const SLOW = 400;
const REQUESTS_KEPT = 2000;
const ERRORS_KEPT = 1000;
/** How long after a new document's request the aborts it causes may still end. */
const NAVIGATION_WINDOW = 2000;
const WORKER_KEPT = 200;
/** The suite's own traffic: neither the page's requests nor its failures. */
const QUIET = new Set([SETUP_PATH, ERROR_PATH, WORKER_PATH, UI_STRINGS_PATH]);
/** Icons browsers look for by themselves: a 404 there is no failure of the page's. */
const ICON_PROBE = /^\/(favicon\.ico|apple-touch-icon(-precomposed)?(-\d+x\d+)?\.png)$/;

/** What the host sends: files whose name carries a content hash are kept for good. */
function cacheControl(path: string) {
	return path.startsWith('/_app/immutable/') || path.startsWith('/map-assets/')
		? 'public, max-age=31536000, immutable'
		: 'no-cache';
}

/**
 * What a request is for: `Sec-Fetch-Dest`, or where a browser sends none (Safari before 16.4) a guess
 * from what it accepts and the file's extension. A request that says `empty` but asks for HTML is a
 * page too: in Firefox, the service worker passes a controlled page's navigations on as such fetches.
 */
function destination(c: Context<Env>) {
	const sent = c.req.header('sec-fetch-dest');
	const html = (c.req.header('accept') ?? '').includes('text/html');
	if (sent && !(sent === 'empty' && html)) return sent;
	if (html) return 'document';
	if (/\.m?js$/.test(c.req.path)) return 'script';
	if (/\.css$/.test(c.req.path)) return 'style';
	return 'empty';
}

/**
 * Requests whose abort can matter by itself: a page that never loaded. Scripts and styles are left to
 * the page (an import that fails throws, and the page reports it); SvelteKit drops preloads on every
 * client-side navigation, which no document request marks.
 */
const PAGES = new Set(['document', 'iframe', 'frame']);

/**
 * Put before the service worker: whether its install settles, and whether it still runs meanwhile.
 * Safari on iOS has left one "installing" for good with all it had cached.
 */
const WORKER_NOTES = `(() => {
	const note = (what) => fetch('${WORKER_PATH}?' + what).catch(() => {});
	let settled = false;
	const alive = setInterval(() => (settled ? clearInterval(alive) : note('alive')), 5000);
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
})();
`;

/**
 * An error report from a page, as src/page/setup.ts sends it, typed against `ErrorReport` so the two
 * cannot drift; `generation`, when the page echoes `__ciSetup.generation`, names the scenario of the
 * document that sent it. Lengths are clipped here rather than refused: a long error is still an error.
 */
const Report: z.ZodType<ErrorReport & { generation?: number }> = z.object({
	kind: z.enum(['exception', 'rejection', 'console', 'setup']),
	page: z.string(),
	message: z.string(),
	stack: z.string().optional(),
	at: z.number(),
	generation: z.number().int().optional()
});

const clip = (text: string, length: number) =>
	text.length > length ? text.slice(0, length) + '…' : text;

let strings: Promise<string> | undefined;
/** The app's interface strings for the page's English check (src/page/strings.ts), once per process. */
function uiStringsJson() {
	strings ??= uiStrings().then((found) => JSON.stringify(found));
	// A read that failed is tried again next time.
	strings.catch(() => (strings = undefined));
	return strings;
}

/** Adds to a list that keeps only its newest entries. */
function keep(list: string[], entry: string, most: number) {
	list.push(entry);
	if (list.length > most) list.splice(0, list.length - most);
}

/** The suite's own pages: as small as a document gets, with an icon so none is looked for. */
function suitePage(title: string, body = '<body>') {
	return (
		'<!doctype html><html lang="en"><head><meta charset="utf-8">' +
		'<meta name="viewport" content="width=device-width, initial-scale=1">' +
		`<link rel="icon" href="data:,"><title>${title}</title></head>${body}</html>`
	);
}
const SUITE_PAGES: Record<string, string> = {
	'/__ci/blank': suitePage('blank'),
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
function fileIn(root: string, path: string) {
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
class Build {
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

	worker() {
		if (this.#worker === undefined) return undefined;
		let code = this.#deployed(this.#worker);
		// A build with no id to change still gets a worker with other bytes.
		if (this.#deploys && code === this.#worker) code += `\n// deploy ${this.#deploys}\n`;
		return WORKER_NOTES + code;
	}

	versionJson() {
		return this.#version === undefined
			? undefined
			: this.#deployed(JSON.stringify({ version: this.#version }));
	}
}

/** What tests replace: other builds, a stand-in for the page bundles, another recording. */
export interface Using {
	builds?: Builds;
	bundle?: (which: 'page' | 'setup') => Promise<string>;
	recording?: Recording;
}

class TestSite implements Site {
	network: Network = 'ok';
	fixture: Fixture = 'normal';
	now: number | false;
	language: string;
	loseStorage?: number;
	blockStorage = false;
	seedLanguage = false;
	noWebGL: boolean;
	noWindows = false;

	readonly errors: string[] = [];
	readonly requests: string[] = [];
	readonly worker: string[] = [];
	readonly probe?: ProbeServer;

	readonly #initial: { now: number | false; language: string; noWebGL: boolean };
	readonly #builds: Record<Name, Build>;
	readonly #ports: Record<Name, number> = { prod: 0, demo: 0 };
	readonly #servers: Server[] = [];
	readonly #recording: Recording;
	#university?: University;
	readonly #bundle: NonNullable<Using['bundle']>;
	#bundles: Bundles = { setup: '', page: '' };
	#axe?: Promise<string>;
	/** Errors dropped from the front of `errors` since the last reset. */
	#droppedErrors = 0;
	/** When recent documents were asked for (performance.now()), any build. */
	readonly #navigations: number[] = [];
	#answers = 0;
	#closing?: Promise<void>;
	/** The scenario: one more at every `reset()`. */
	#generation = 1;
	/** The last worker note, to count repeats instead of adding them. */
	#lastNote?: { what: string; times: number };
	/** Scripts already asked for on a flaky network, by build and path. */
	readonly #asked = new Set<string>();
	/** Requests whose connection the site cut on purpose. */
	readonly #cut = new WeakSet<IncomingMessage>();
	readonly #started = performance.now();

	private constructor(options: SiteOptions, using: Using) {
		this.#initial = {
			now: options.now ?? NOW,
			// The app's own language, as the old suite gave every page.
			language: options.language ?? 'it',
			noWebGL: options.noWebGL ?? false
		};
		this.now = this.#initial.now;
		this.language = this.#initial.language;
		this.noWebGL = this.#initial.noWebGL;
		if (options.probe) this.probe = new ProbeServer();
		const builds = using.builds ?? defaultBuilds();
		this.#builds = { prod: new Build('prod', builds.prod), demo: new Build('demo', builds.demo) };
		this.#recording = using.recording ?? new Recording();
		this.#bundle = using.bundle ?? pageBundle;
	}

	static async open(options: SiteOptions, using: Using) {
		const site = new TestSite(options, using);
		try {
			await site.#open();
		} catch (error) {
			await site.close();
			throw error;
		}
		return site;
	}

	async #open() {
		const [university] = await Promise.all([
			University.load(),
			this.#builds.prod.load(),
			this.#builds.demo.load()
		]);
		this.#university = university;
		const [setup, page] = await Promise.all([this.#bundle('setup'), this.#bundle('page')]);
		this.#bundles = { setup, page };
		for (const name of ['prod', 'demo'] as const) this.#ports[name] = await this.#listen(name);
	}

	async #listen(name: Name) {
		// The probe's sockets, and Moodle's sign-in (src/site/moodle.ts).
		const sockets = new WebSocketServer({
			noServer: true,
			maxPayload: 16 * 1024 * 1024
		}) as unknown as WebSocketServerLike;
		const server = createAdaptorServer({
			fetch: this.#app(this.#builds[name]).fetch,
			// The suite shares this process: its Request and Response stay Node's own.
			overrideGlobalObjects: false,
			websocket: { server: sockets }
		}) as Server;
		this.#servers.push(server);
		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		return (server.address() as AddressInfo).port;
	}

	get prod() {
		return this.#ports.prod;
	}

	get demo() {
		return this.#ports.demo;
	}

	get answers() {
		return this.#answers;
	}

	url(build: Name, route: string) {
		return `http://127.0.0.1:${this.#ports[build]}/${route.replace(/^\/+/, '')}`;
	}

	reset() {
		this.network = 'ok';
		this.fixture = 'normal';
		this.now = this.#initial.now;
		this.language = this.#initial.language;
		this.loseStorage = undefined;
		this.blockStorage = false;
		this.seedLanguage = false;
		this.noWebGL = this.#initial.noWebGL;
		this.noWindows = false;
		this.errors.length = 0;
		this.#droppedErrors = 0;
		this.#asked.clear();
		this.#university?.forgetTickets();
		this.#generation++;
		this.#lastNote = undefined;
	}

	redeploy() {
		return this.#builds.demo.redeploy();
	}

	close() {
		this.#closing ??= (async () => {
			this.probe?.close();
			this.#recording.stop();
			await Promise.all(
				this.#servers.map(
					(server) =>
						new Promise<void>((done) => {
							if (!server.listening) return done();
							server.close(() => done());
							server.closeAllConnections();
						})
				)
			);
		})();
		return this.#closing;
	}

	/** `window.__ciSetup` for a document served now. */
	#setup(build: Name): CiSetup {
		return {
			build,
			now: build === 'demo' ? this.now : false,
			language: this.language,
			seedLanguage: this.seedLanguage,
			...(this.loseStorage === undefined ? {} : { loseStorage: this.loseStorage }),
			blockStorage: this.blockStorage,
			noWebGL: this.noWebGL,
			noWindows: this.noWindows,
			probe: this.probe !== undefined,
			fixture: this.fixture,
			generation: this.#generation
		};
	}

	#document(c: Context<Env>, html: string) {
		return c.body(inject(html, this.#bundles), 200, {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store'
		});
	}

	/** Notes every request as it ends, and each one that failed. */
	#watch(build: Name, c: Context<Env>) {
		const { incoming, outgoing } = c.env ?? {};
		if (!outgoing || QUIET.has(c.req.path)) return;
		const url = new URL(c.req.url);
		const shown = clip(url.pathname + url.search, 300);
		const method = c.req.method;
		const kind = destination(c);
		const page = PAGES.has(kind);
		const generation = this.#generation;
		const started = performance.now();
		if (kind === 'document') {
			this.#navigations.push(started);
			if (this.#navigations.length > 20) this.#navigations.shift();
		}
		outgoing.once('close', () => {
			const late = generation !== this.#generation;
			const cut = this.#cut.has(incoming);
			const finished = outgoing.writableFinished;
			const status = outgoing.statusCode;
			const ended = performance.now();
			// Asked for before a new document was, and given up on soon after: the browser left the page.
			const navigated =
				!cut &&
				!finished &&
				this.#navigations.some((at) => at > started && ended - at <= NAVIGATION_WINDOW);
			const tag = `#${generation}${late ? ' late' : ''}`;
			const outcome = cut
				? 'cut'
				: finished
					? status
					: navigated
						? 'aborted by navigation'
						: 'aborted';
			keep(this.requests, `${tag} ${build} ${outcome} ${method} ${shown}`, REQUESTS_KEPT);
			const relay = url.pathname.startsWith(RELAY);
			if (relay && finished) this.#answers++;
			if (late || cut || navigated || relay || ICON_PROBE.test(url.pathname)) return;
			// A page given up on counts unless another document follows (the browser went elsewhere).
			if (!finished && page)
				setTimeout(() => {
					const followed = this.#navigations.some((at) => at > started);
					if (!followed && generation === this.#generation)
						this.#error(`${tag} aborted request: ${build} ${method} ${shown}`);
				}, NAVIGATION_WINDOW).unref();
			else if (finished && status >= 400)
				this.#error(`${tag} failed request: ${build} ${status} ${method} ${shown}`);
		});
	}

	/** Cuts the connection, as a network that is gone does. */
	#cutOff(c: Context<Env>) {
		const { incoming } = c.env;
		this.#cut.add(incoming);
		incoming.socket.destroy();
		return RESPONSE_ALREADY_SENT;
	}

	/** The network as the scenario set it, for everything but the suite's own paths. */
	async #shape(build: Name, c: Context<Env>, next: Next) {
		switch (this.network) {
			case 'offline':
				return this.#cutOff(c);
			case 'slow':
				await delay(SLOW);
				break;
			case 'flaky': {
				// The page's code fails the first time the page asks for it; the service worker's own
				// fetches (precaching) are left alone, or the page would never see the failure.
				const key = build + ' ' + c.req.path;
				if (destination(c) === 'script' && !this.#asked.has(key)) {
					this.#asked.add(key);
					return this.#cutOff(c);
				}
				break;
			}
			case 'ok':
				break;
		}
		await next();
		return undefined;
	}

	async #report(c: Context<Env>) {
		let report;
		try {
			report = Report.safeParse(JSON.parse(await c.req.text()));
		} catch {
			report = undefined;
		}
		if (!report?.success)
			return c.text('Expected one JSON ErrorReport {kind, page, message, stack?, at}', 400);
		const { kind, page, message, stack, at, generation = this.#generation } = report.data;
		// A document of an earlier scenario, reporting as it goes: not this scenario's error.
		if (generation < this.#generation) return c.body(null, 204);
		this.#error(
			`#${generation} ${kind}: ${clip(message, 2000)} (${clip(page, 300)}, ${Math.round(at)} ms)` +
				(stack ? '\n' + clip(stack, 4000) : '')
		);
		return c.body(null, 204);
	}

	#note(build: Name, what: string) {
		const seconds = Math.round((performance.now() - this.#started) / 1000);
		const last = this.#lastNote;
		const said = `${build} ${clip(what, 500)}`;
		if (last?.what === said && this.worker.length) {
			last.times++;
			const entry = this.worker[this.worker.length - 1].replace(/ ×\d+ \(last at \d+ s\)$/, '');
			this.worker[this.worker.length - 1] = `${entry} ×${last.times} (last at ${seconds} s)`;
			return;
		}
		this.#lastNote = { what: said, times: 1 };
		keep(this.worker, `#${this.#generation} ${seconds} s ${said}`, WORKER_KEPT);
	}

	/** Adds an error; past ERRORS_KEPT the oldest go, and the first entry says how many did. */
	#error(entry: string) {
		this.errors.push(entry);
		if (this.errors.length <= ERRORS_KEPT) return;
		if (this.#droppedErrors === 0) {
			this.errors.splice(0, 2, '');
			this.#droppedErrors = 2;
		} else {
			this.errors.splice(1, 1);
			this.#droppedErrors++;
		}
		this.errors[0] = `${this.#droppedErrors} earlier errors dropped`;
	}

	#axeSource() {
		this.#axe ??= readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
		// A read that failed is tried again next time.
		this.#axe.catch(() => (this.#axe = undefined));
		return this.#axe;
	}

	#app(build: Build) {
		const app = new Hono<Env>();
		const name = build.name;

		app.use('*', async (c, next) => {
			this.#watch(name, c);
			await next();
		});

		// The suite's own paths: never shaped by the network.
		app.get(SETUP_PATH, (c) =>
			c.body(setupScript(this.#setup(name)), 200, {
				'Content-Type': 'text/javascript; charset=utf-8',
				'Cache-Control': 'no-store'
			})
		);
		app.post(ERROR_PATH, bodyLimit({ maxSize: 256 * 1024 }), (c) => this.#report(c));
		app.get(WORKER_PATH, (c) => {
			let what = new URL(c.req.url).search.slice(1);
			try {
				what = decodeURIComponent(what);
			} catch {
				// Kept as sent.
			}
			this.#note(name, what);
			return c.body(null, 204);
		});
		for (const [path, html] of Object.entries(SUITE_PAGES))
			app.get(path, (c) => this.#document(c, html));
		app.get(UI_STRINGS_PATH, async (c) =>
			c.body(await uiStringsJson(), 200, {
				'Content-Type': 'application/json; charset=utf-8',
				'Cache-Control': 'no-cache'
			})
		);
		app.get(AXE_PATH, async (c) =>
			c.body(await this.#axeSource(), 200, {
				'Content-Type': 'text/javascript; charset=utf-8',
				'Cache-Control': 'no-cache'
			})
		);
		const probe = this.probe;
		if (probe)
			app.get(
				PROBE_PATH,
				async (c, next) => {
					// Only this site's own pages, on the loopback address: nothing else on the machine.
					const host = c.req.header('host') ?? '';
					const allowed =
						/^(127\.0\.0\.1|localhost):\d+$/.test(host) &&
						c.req.header('origin') === `http://${host}`;
					if (!allowed) return c.text('Forbidden', 403);
					await next();
					return undefined;
				},
				upgradeWebSocket((c) => probe.events(c.req.query(PROBE_DOC_PARAM)))
			);

		// Moodle's sign-in page, mirrored into the sign-in tab as the relay's browser does; the student is
		// the stand-in's own (src/site/university.ts).
		app.get(
			MOODLE_BROWSER.ws,
			async (c, next) => {
				// As the relay does: no socket without a ticket its session handed out.
				const refused = this.#university?.refusesSocket(c.req.query('ticket'));
				if (refused) return refused;
				await next();
				return undefined;
			},
			upgradeWebSocket(() => signIn({ username: USERNAME, password: PASSWORD }))
		);

		app.use('*', (c, next) => this.#shape(name, c, next));

		app.get(
			`${STREAM_PATH}/*`,
			async (c) => (await this.#recording.answer(c.req.path)) ?? c.notFound()
		);
		app.all(`${RELAY}*`, async (c) => {
			const asked = ['GET', 'HEAD'].includes(c.req.method) ? '' : await c.req.text();
			const answer = await this.#university?.answer(
				{
					method: c.req.method,
					path: c.req.path,
					search: new URL(c.req.url).search,
					headers: new Headers(c.req.header()),
					body: asked
				},
				this.fixture
			);
			return answer ?? c.notFound();
		});

		app.get('/service-worker.js', (c) => {
			const code = build.worker();
			if (code === undefined) return c.notFound();
			return c.body(code, 200, {
				'Content-Type': 'text/javascript; charset=utf-8',
				'Cache-Control': 'no-store'
			});
		});
		app.get('/_app/version.json', (c) => {
			const json = build.versionJson();
			if (json === undefined) return c.notFound();
			return c.body(json, 200, {
				'Content-Type': 'application/json',
				'Cache-Control': 'no-store'
			});
		});
		app.get('/', (c) => this.#document(c, build.page()));
		app.get('/index.html', (c) => this.#document(c, build.page()));

		const statics = serveStatic<Env>({
			root: build.root,
			onFound: (_path, c) => {
				const path = c.req.path;
				c.header('Cache-Control', cacheControl(path));
				// As the host: protocol buffers get no type from their extension.
				if (/^\/map-assets\/[^/]+\/(tiles|glyphs)\//.test(path))
					c.header('Content-Type', 'application/x-protobuf');
			}
		});
		app.get('*', async (c, next) => {
			const file = fileIn(build.root, c.req.path);
			if (file?.endsWith('.html'))
				return this.#document(c, build.page(await readFile(file, 'utf8')));
			if (file) {
				const answer = await statics(c, async () => {});
				if (answer) return answer;
			}
			// A page is the app's shell whatever its address looks like, as in the host's single-page
			// mode: whatever asks for HTML (a room named "U-BERGAMO-0.AU.10" is no file), and any address
			// without a file extension outside the build's own folders and the site's. A missing file with
			// an extension is a 404.
			const path = c.req.path;
			const extension = path.slice(path.lastIndexOf('/') + 1).includes('.');
			const own = /^\/(_app|__ci|relay)\//.test(path);
			if (['document', 'iframe', 'frame'].includes(destination(c)) || (!extension && !own))
				return this.#document(c, build.page());
			await next();
			return undefined;
		});

		app.notFound((c) => c.text('Not found', 404));
		app.onError((error, c) => c.text(`The test site failed: ${String(error)}`, 500));
		return app;
	}
}

/** Serves both builds of the app (its build and build-demo) on loopback ports. */
export function serve(options: SiteOptions = {}): Promise<Site> {
	return TestSite.open(options, {});
}

/** `serve`, with what tests replace. */
export function serveWith(options: SiteOptions, using: Using): Promise<Site> {
	return TestSite.open(options, using);
}
