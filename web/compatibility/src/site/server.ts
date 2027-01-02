// The test site (see contract.ts): both builds of the app on loopback ports, on hono and
// @hono/node-server, with the suite's injections, network shaping, the university stand-in, the
// recorded stream, error and request collection, the service worker's notes, redeploys, and the probe.
//
// Paths of its own, on both ports, never shaped by the network:
//   /__ci/setup.js                         `window.__ciSetup` for the document loading it (no-store)
//   /__ci/blank, /__ci/plain, /__ci/reset, /__ci/wide   the suite's pages, with the same injections as the app's
//   /__ci/axe.js                           axe-core, loaded by the page's audit when asked for
//   /__ci/ui-strings.json                  the app's Italian interface strings (src/site/strings.ts)
//   POST /__ci/error                       errors from pages: one JSON ErrorReport (src/page/options.ts)
//   POST /__ci/policy                      what the site's policy stopped (src/site/outside.ts)
//   /__ci/sw?<what>                        what the service worker says (its notes are put before it)
//   /__ci/probe                            the probe's WebSocket, when `probe` was asked for
// and, shaped like the app's own files:
//   /__ci/outside/<host>/…                 plain pictures in place of other hosts' (src/site/outside.ts)
//   /__ci/stream/…                         the recording made here (the demo built with
//                                          VITE_DEMO_STREAM=/__ci/stream plays it)
//   /relay/…                               the university stand-in, Moodle's sign-in socket
//                                          (/relay/x/moodle-browser/ws) included
//
// What the lists hold. Every entry starts with `#<generation>`, the scenario it belongs to: `reset()`
// starts the next one.
// - `requests`: every request but the suite's own traffic (setup, reports, worker notes), as
//   `#3 demo 200 GET /path`; `cut` when the site cut it, `aborted` when the browser gave up on it, and
//   `#2 late …` for one that ended after the scenario it began in. The newest 2,000 are kept. Of the sign-in's
//   sockets both the start, as `101` or what refused it, and the end: its code and reason, after how long. None after
//   the session's 200: the browser's request for the socket never came here.
// - `errors`: same-origin answers of 4xx and 5xx; a page the browser gave up on with no other document
//   asked for within 2 s after, nor the same address answered since (a page that never loaded); and what the pages reported. Other aborts
//   (scripts, styles, fetches, a player's segments, a map's tiles) are only in `requests`, as `aborted`,
//   or `aborted by navigation` when a new document was asked for (on any build) within 2 s before, or
//   within 1 s after: a script that matters fails visibly in the page, which reports it. Not either:
//   the university's refusals (they are its answers, relayed), the site's own cuts, icons browsers look
//   for by themselves, and anything from an earlier scenario. The newest 1,000 are kept; past that the
//   first entry says how many earlier ones were dropped.
// - `worker`: what the service worker said, the newest 200; a note repeated in a row is counted on
//   the entry before rather than added. The list is full after a few scenarios and its length then
//   stays the same, so what a scenario waits for is read with `listenToWorker()`, never by position.
// - `answers`: how many answers the university stand-in gave (`/relay/…`), refusals included.
//
// The network applies to everything that reaches the network: a page the service worker controls
// answers from its cache without asking, so a scenario that means to test the network checks for a
// `cut` entry in `requests`.
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { IncomingMessage, Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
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
import { bundle as pageBundle } from './bundle.ts';
import {
	AXE_PATH,
	ERROR_PATH,
	NO_SOURCE,
	OUTSIDE_PATH,
	POLICY_PATH,
	PROBE_DOC_PARAM,
	PROBE_PATH,
	UI_STRINGS_PATH,
	type Fixture
} from '../page/options.ts';
import { uiStrings } from './strings.ts';
import { Build, type Builds, cacheControl, defaultBuilds, fileIn, SUITE_PAGES, WORKER_PATH } from './builds.ts';
import { NOW, type Network, type Site, type SiteOptions, type SourcelessError } from './contract.ts';
import { inject, SETUP_PATH, setupScript, type Bundles, type CiSetup } from './inject.ts';
import { leftPageIcon, picture, policy, stopped } from './outside.ts';
import { ProbeServer } from './probe.ts';
import { clip, keep, Report } from './recording.ts';
import { Recording, STREAM_PATH } from './stream.ts';
import type { WSEvents } from 'hono/ws';
import { messageOf } from '../errors.ts';
import { MOODLE_BROWSER, signIn } from './moodle.ts';
import { PASSWORD, USERNAME } from '../config/scenarios.ts';
import { isPage } from '../../../packages/relay/src/pages.ts';
import { RELAY, University } from './university.ts';

type Name = keyof Builds;
type Env = { Bindings: HttpBindings };

/** How late each answer is on a slow network. */
const SLOW = 400;
const REQUESTS_KEPT = 2000;
const PAGES_KEPT = 20;
const ERRORS_KEPT = 1000;
/** How long after a new document's request the aborts it causes may still end. */
const NAVIGATION_WINDOW = 2000;
/** How long before it they may: Firefox closes the old page's connections first, then asks. */
const NAVIGATION_LEAD = 1000;
const WORKER_KEPT = 200;
interface WorkerNote {
	readonly number: number;
	readonly generation: number;
	text: string;
}
/** The suite's own traffic: neither the page's requests nor its failures. */
const QUIET = new Set([SETUP_PATH, ERROR_PATH, POLICY_PATH, WORKER_PATH, UI_STRINGS_PATH]);
/** Icons browsers look for by themselves: a 404 there is no failure of the page's. */
const ICON_PROBE = /^\/(favicon\.ico|apple-touch-icon(-\d+x\d+)?(-precomposed)?\.png)$/;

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

let strings: Promise<string> | undefined;
/** The app's interface strings for the page's English check (src/site/strings.ts), once per process. */
function uiStringsJson() {
	strings ??= uiStrings().then((found) => JSON.stringify(found));
	// A read that failed is tried again next time.
	strings.catch(() => (strings = undefined));
	return strings;
}

/** What tests replace: other builds, a stand-in for the page bundles, another recording. */
export interface Using {
	builds?: Builds;
	bundle?: (which: 'page' | 'setup') => Promise<string>;
	recording?: Recording;
}

class TestSite implements Site {
	network!: Network;
	fixture!: Fixture;
	now!: number | false;
	language!: string;
	loseStorage?: number;
	silentStorage?: boolean;
	leave?: { after?: number; to: string };
	blockStorage!: boolean;
	noWebGL!: boolean;
	noWindows!: boolean;
	remoteBrowserDown!: boolean;
	faults?: Readonly<Record<string, string>>;
	hold?: RegExp;

	readonly errors: string[] = [];
	readonly sourceless: SourcelessError[] = [];
	readonly left: string[] = [];
	readonly requests: string[] = [];
	readonly probe?: ProbeServer;

	readonly #options: SiteOptions;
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
	/** Requests the browser gave up on with no new document asked for yet, as `requests` has them. */
	#aborted: { entry: string; ended: number }[] = [];
	/** The newest pages answered whole. */
	#answered: { what: string; ended: number }[] = [];
	#answers = 0;
	/** Documents served: each asks for its settings by its number (inject.ts). */
	#documents = 0;
	#closing?: Promise<void>;
	/** The scenario: one more at every `reset()`. */
	#generation = 1;
	/** What the service worker said, each with its number (every note ever has its own) and scenario. */
	readonly #notes: WorkerNote[] = [];
	#noted = 0;
	#holding = 0;
	/** The last worker note, to count repeats instead of adding them. */
	#lastNote?: { what: string; times: number };
	/** Scripts already asked for on a flaky network, by build and path. */
	readonly #asked = new Set<string>();
	/** Requests whose connection the site cut on purpose. */
	readonly #cut = new WeakSet<IncomingMessage>();
	readonly #started = performance.now();

	private constructor(options: SiteOptions, using: Using) {
		this.#options = options;
		Object.assign(this, this.#defaults());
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

	get versions() {
		return { prod: this.#builds.prod.version, demo: this.#builds.demo.version };
	}

	get answers() {
		return this.#answers;
	}

	url(build: Name, route: string) {
		return `http://127.0.0.1:${this.#ports[build]}/${route.replace(/^\/+/, '')}`;
	}

	/** Each scenario's settings as it starts: what the options gave, the rest off. */
	#defaults(): Pick<
		Site,
		| 'network'
		| 'fixture'
		| 'now'
		| 'language'
		| 'loseStorage'
		| 'silentStorage'
		| 'leave'
		| 'blockStorage'
		| 'noWebGL'
		| 'noWindows'
		| 'remoteBrowserDown'
		| 'faults'
		| 'hold'
	> {
		return {
			network: 'ok',
			fixture: 'normal',
			now: this.#options.now ?? NOW,
			// Italian: the app's base locale, and what students see first.
			language: this.#options.language ?? 'it',
			loseStorage: undefined,
			silentStorage: undefined,
			leave: undefined,
			blockStorage: false,
			noWebGL: this.#options.noWebGL ?? false,
			noWindows: false,
			remoteBrowserDown: false,
			faults: undefined,
			hold: undefined
		};
	}

	reset() {
		Object.assign(this, this.#defaults());
		this.errors.length = 0;
		this.sourceless.length = 0;
		this.left.length = 0;
		this.#droppedErrors = 0;
		this.#asked.clear();
		this.#university?.reset();
		this.#generation++;
		this.#lastNote = undefined;
	}

	redeploy() {
		return this.#builds.demo.redeploy();
	}

	async move(build: Name) {
		this.#ports[build] = await this.#listen(build);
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
			...(this.loseStorage === undefined ? {} : { loseStorage: this.loseStorage }),
			...(this.silentStorage ? { silentStorage: true } : {}),
			...(this.leave ? { leave: this.leave } : {}),
			blockStorage: this.blockStorage,
			noWebGL: this.noWebGL,
			noWindows: this.noWindows,
			probe: this.probe !== undefined,
			fixture: this.fixture,
			...(this.faults ? { faults: this.faults } : {}),
			generation: this.#generation
		};
	}

	#document(c: Context<Env>, html: string) {
		return c.body(inject(html, this.#bundles, ++this.#documents), 200, {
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
			this.#leaveFor(started);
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
			const entry = `${tag} ${build} ${outcome} ${method} ${shown}`;
			keep(this.requests, entry, REQUESTS_KEPT);
			if (outcome === 'aborted') this.#aborted.push({ entry, ended });
			const what = `${build} ${method} ${shown}`;
			if (finished && status === 200 && String(outgoing.getHeader('content-type')).startsWith('text/html')) keep(this.#answered, { what, ended }, PAGES_KEPT);
			const relay = url.pathname.startsWith(RELAY);
			if (relay && finished) this.#answers++;
			if (late || cut || navigated || relay || ICON_PROBE.test(url.pathname)) return;
			// A page given up on counts unless another document follows (the browser went elsewhere). The suite's
			// own pages are left out, as they say nothing of the app: Safari asks for one more often than it was
			// told to, and gives one up (iOS 18.6, CI run 51976516744).
			if (!finished && page && !url.pathname.startsWith('/__ci/'))
				setTimeout(() => {
					// The app's worker asks for a slow page a second time and drops the one that loses (consumer's
					// lib/offline/navigation.ts): the page came by the other (iPadOS 27.2, CI run 52878852159).
					const followed = this.#navigations.some((at) => at > started) || this.#answered.some((one) => one.what === what && one.ended > started);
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
		if (!(await this.#held(c))) return RESPONSE_ALREADY_SENT;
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
		const { kind, page, message, stack, at, thrown, generation = this.#generation } = report.data;
		// A document of an earlier scenario, reporting as it goes: not this scenario's error.
		if (generation < this.#generation) return c.body(null, 204);
		if (kind === 'outside') {
			this.#outside(message, page, stack ?? '', c.req.header('user-agent'));
			return c.body(null, 204);
		}
		if (kind === 'left') {
			keep(this.left, `#${generation} ${clip(message, 2000)} (${clip(page, 300)}, ${Math.round(at)} ms)`, ERRORS_KEPT);
			return c.body(null, 204);
		}
		const entry =
			`#${generation} ${kind}: ${clip(message, 2000)} (${clip(page, 300)}, ${Math.round(at)} ms)` +
			(stack ? '\n' + clip(stack, 4000) : '');
		if (kind === 'exception' && message === 'Script error.' && stack === NO_SOURCE && this.sourceless.length < ERRORS_KEPT)
			this.sourceless.push({ entry, at: thrown ?? Date.now() });
		this.#error(entry);
		return c.body(null, 204);
	}

	/** Something was asked of another host: once per address, as the page and the browser both say it. */
	#outside(address: string, page: string, by: string, agent?: string) {
		// An older Chromium's own request for the icon of the app's page that left, from the suite's blank page: a note.
		const hosts = [new URL(this.url('prod', '')).host, new URL(this.url('demo', '')).host];
		if (leftPageIcon({ address, page }, agent, hosts)) {
			const note = `#${this.#generation} the browser asked the icon of the page that left, stopped by the blank page's policy: ${address} `;
			if (!this.requests.some((request) => request.startsWith(note))) keep(this.requests, `${note}(${page})`, REQUESTS_KEPT);
			return;
		}
		const entry = `#${this.#generation} asked another host, stopped: ${clip(address, 500)} `;
		if (!this.errors.some((error) => error.startsWith(entry))) this.#error(`${entry}(${clip(page, 300)}, ${by})`);
	}

	get worker() {
		return this.#notes.map((note) => note.text);
	}

	listenToWorker() {
		const after = this.#noted;
		const generation = this.#generation;
		// The next note is one of its own, even where it repeats the last one said before.
		this.#lastNote = undefined;
		return () =>
			this.#notes
				.filter((note) => note.number > after && note.generation === generation)
				.map((note) => note.text);
	}

	get holding() {
		return this.#holding;
	}

	/** Leaves a request without an answer while it is held; false once the browser has given up on it. */
	async #held(c: Context<Env>) {
		const { incoming } = c.env;
		if (!this.hold?.test(c.req.path)) return true;
		this.#holding++;
		while (this.hold?.test(c.req.path) && !incoming.socket.destroyed) await delay(100);
		this.#holding--;
		return !incoming.socket.destroyed;
	}

	/**
	 * A socket whose start and end are kept with the requests. Edge once gave the sign-in up in its first moments, its
	 * socket lost by all that could be concluded, and nothing said how (windows-2025, CI run 53256142926). This site never
	 * closes one itself: the code is the page's, or of a fault in the protocol; 1006 is an end without a word.
	 */
	#told(build: Name, path: string, events: WSEvents): WSEvents {
		const generation = this.#generation;
		let opened = performance.now();
		const say = (what: string) =>
			keep(this.requests, `#${generation}${generation === this.#generation ? '' : ' late'} ${build} ${what} GET ${path} (a socket)`, REQUESTS_KEPT);
		return {
			...events,
			onOpen: (event, socket) => {
				opened = performance.now();
				say('101');
				events.onOpen?.(event, socket);
			},
			onClose: (event, socket) => {
				say(`closed with ${event.code}${event.reason ? ` "${clip(event.reason, 100)}"` : ''} after ${Math.round(performance.now() - opened)} ms`);
				events.onClose?.(event, socket);
			},
			onError: (event, socket) => {
				say(`failed (${clip(messageOf('error' in event ? event.error : event), 200)})`);
				events.onError?.(event, socket);
			}
		};
	}

	#note(build: Name, what: string) {
		const seconds = Math.round((performance.now() - this.#started) / 1000);
		const last = this.#lastNote;
		const before = this.#notes.at(-1);
		const said = `${build} ${clip(what, 500)}`;
		if (last?.what === said && before) {
			last.times++;
			const entry = before.text.replace(/ ×\d+ \(last at \d+ s\)$/, '');
			before.text = `${entry} ×${last.times} (last at ${seconds} s)`;
			return;
		}
		this.#lastNote = { what: said, times: 1 };
		const generation = this.#generation;
		keep(this.#notes, { number: ++this.#noted, generation, text: `#${generation} ${seconds} s ${said}` }, WORKER_KEPT);
	}

	/** A new document is asked for: what was given up on just before it was given up on for it. */
	#leaveFor(started: number) {
		for (const { entry, ended } of this.#aborted) {
			const at = started - ended <= NAVIGATION_LEAD ? this.requests.lastIndexOf(entry) : -1;
			if (at >= 0) this.requests[at] = entry.replace(' aborted ', ' aborted by navigation ');
		}
		this.#aborted = [];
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
			// No answer to a socket's request.
			(c.env as Partial<HttpBindings>).outgoing?.setHeader('Content-Security-Policy', policy(new URL(c.req.url).host));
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
		app.post(POLICY_PATH, bodyLimit({ maxSize: 256 * 1024 }), async (c) => {
			const report = stopped(await c.req.text());
			if (!report) return c.text('Expected a report of the policy', 400);
			this.#outside(report.address, report.page, report.by, c.req.header('user-agent'));
			return c.body(null, 204);
		});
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
				if (refused) {
					keep(this.requests, `#${this.#generation} ${name} ${refused.status} GET ${c.req.path} (a socket)`, REQUESTS_KEPT);
					return refused;
				}
				await next();
				return undefined;
			},
			upgradeWebSocket((c) => this.#told(name, c.req.path, signIn({ username: USERNAME, password: PASSWORD }, { down: this.remoteBrowserDown })))
		);

		app.use('*', (c, next) => this.#shape(name, c, next));

		app.get(`${OUTSIDE_PATH}*`, (c) =>
			c.body(picture(c.req.path), 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400' })
		);
		app.get(
			`${STREAM_PATH}/*`,
			async (c) => (await this.#recording.answer(c.req.path)) ?? c.notFound()
		);
		app.all(`${RELAY}*`, async (c) => {
			const asked = ['GET', 'HEAD'].includes(c.req.method) ? '' : await c.req.arrayBuffer();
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
			const code = build.worker(new URL(c.req.url).host);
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
				// On a flaky network nothing is kept unasked: the scenario run again must meet the site once more.
				c.header('Cache-Control', this.network === 'flaky' ? 'no-cache' : cacheControl(path));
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
			// What no file has is the app's shell or a 404, by the rule of the host's own Worker. The
			// site's own folders have pages only where a document is asked for.
			const own = /^\/(__ci|relay)\//.test(c.req.path);
			if (own ? PAGES.has(destination(c)) : isPage(c.req.raw))
				return this.#document(c, build.page());
			await next();
			return undefined;
		});

		app.notFound((c) => {
			const other = !['GET', 'HEAD'].includes(c.req.method) && !/^\/(__ci|relay)\//.test(c.req.path);
			if (other) return c.body(null, 405, { Allow: 'GET, HEAD' });
			return c.text('Not found', 404, { 'Cache-Control': 'no-store' });
		});
		app.onError((error, c) => c.text(`The test site failed: ${String(error)}`, 500));
		return app;
	}
}

/**
 * Serves both builds of the app (its build and build-demo) on loopback ports. The recording is made
 * from the start: begun at the first lesson's request it took longer than the 20 s Safari waits for an
 * answer (iOS 26.5, CI run 52091081027).
 */
export function serve(options: SiteOptions = {}): Promise<Site> {
	const recording = new Recording();
	// A failure is told to whoever asks for the recording, which tries once more.
	recording.ready().catch(() => undefined);
	return TestSite.open(options, { recording });
}

/** `serve`, with what tests replace. */
export function serveWith(options: SiteOptions, using: Using): Promise<Site> {
	return TestSite.open(options, using);
}
