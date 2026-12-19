import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import sirv from 'sirv';
import { stream, STREAM } from './stream.ts';
import { university } from './university.ts';
import type { Bridge } from './bridge.ts';

declare global {
	interface Window {
		/** WebGL draw calls so far. */
		__ciDraws: number;
		/** What a page load depended on and what of it went wrong. */
		__ciTrace: string[];
		/** The last presses and focus changes. */
		__ciInputs: string[];
	}
}

/** What the browser is set up with before the app's own scripts run. */
type Setup = { now: number | false; language: string; loseStorage?: number; noWebGL?: boolean };

/** Both builds' servers, and what a test changes in them. */
export type Site = {
	network: 'ok' | 'slow' | 'flaky' | 'offline';
	language: string;
	errors: string[];
	requests: string[];
	answers: number;
	worker: string[];
	loseStorage?: number;
	noWebGL?: boolean;
	/** The production build's port. */
	prod: number;
	/** The demo build's port. */
	demo: number;
	close: () => void;
};

/** Tuesday, 27 October 2026 at 10:15 in Rome, as in the app's own screenshots. */
export const NOW = Date.parse('2026-10-27T10:15:00+01:00');

/* Runs before the app's own scripts, on every browser and phone alike. */
function setup({ now, language, loseStorage, noWebGL }: Setup) {
	if (now) {
		const RealDate = Date;
		const offset = now - RealDate.now();
		const FixedDate = class extends RealDate {
			constructor(...args: (number | string | Date)[]) {
				super(...((args.length ? args : [RealDate.now() + offset]) as [number]));
			}
			static now() {
				return RealDate.now() + offset;
			}
		};
		// Called without new, Date gives the time as text; a class alone would throw.
		window.Date = new Proxy(FixedDate, {
			apply: () => new RealDate(RealDate.now() + offset).toString()
		}) as DateConstructor;
	}
	// The iOS simulator draws WebGL through a stand-in for Metal that aborts Safari's GPU process on
	// the runners' virtual Macs. There the map shows what it shows any browser without WebGL.
	if (noWebGL) {
		const { getContext } = HTMLCanvasElement.prototype;
		HTMLCanvasElement.prototype.getContext = function (
			this: HTMLCanvasElement,
			kind: string,
			...rest: [options?: unknown]
		) {
			return /webgl/i.test(kind) ? null : getContext.call(this, kind, ...rest);
		} as typeof getContext;
	}
	// What WebGL draws, so a map that did not crash is also known to have drawn.
	window.__ciDraws = 0;
	for (const kind of [window.WebGLRenderingContext, window.WebGL2RenderingContext] as (
		| { prototype: Record<'drawElements' | 'drawArrays', (...args: number[]) => void> }
		| undefined
	)[])
		for (const call of ['drawElements', 'drawArrays'] as const) {
			const original = kind?.prototype[call];
			if (original)
				kind.prototype[call] = function (...args: number[]) {
					window.__ciDraws++;
					return original.apply(this, args);
				};
		}
	if (language) {
		// Only at first: a test may change it, as a student does.
		for (const key of ['mybicocca:language', 'PARAGLIDE_LOCALE'])
			if (localStorage.getItem(key) === null) localStorage.setItem(key, language);
	}
	// What a page load depends on, noted as it goes wrong: the app shows "500" and no more.
	const trace: string[] = (window.__ciTrace = []);
	// Anything at all: an error, a message, or whatever a script threw.
	const note = (what: string, error: any) =>
		trace.push(
			`${Math.round(performance.now())} ms ${what}: ${error?.name ?? ''} ${error?.message ?? error}`
		);
	// A recording that would not play: the player says only that something went wrong.
	addEventListener(
		'error',
		(event) => {
			const media = event.target;
			if (media instanceof HTMLMediaElement)
				note(
					'media',
					`${media.error?.code} ${media.error?.message} (${media.currentSrc.slice(0, 80)})`
				);
		},
		true
	);
	// The last presses and where the focus went, for a press that did nothing.
	const inputs: string[] = (window.__ciInputs = []);
	for (const type of [
		'pointerdown',
		'pointerup',
		'pointercancel',
		'mousedown',
		'mouseup',
		'click',
		'change',
		'focusin',
		'focusout',
		'cancel',
		'close',
		'scroll',
		'resize'
	])
		addEventListener(
			type,
			(event: Event | MouseEvent) => {
				const e = event.target;
				const what =
					e instanceof Element
						? e.tagName +
							(e.getAttribute('name')
								? `[${e.getAttribute('name')}=${e.getAttribute('value')}]`
								: '') +
							(e.closest('label') && e.tagName !== 'LABEL' ? ' in a label' : '') +
							' ' +
							(e.getAttribute('aria-label') ?? e.textContent ?? '').trim().slice(0, 24)
						: '';
				const at =
					'clientY' in event ? ` at ${Math.round(event.clientX)},${Math.round(event.clientY)}` : '';
				inputs.push(
					`${Math.round(performance.now())} ${type} ${what}${at} (${innerHeight} high, scrolled ${Math.round(scrollY)})`
				);
				if (inputs.length > 60) inputs.shift();
			},
			{ capture: true, passive: true }
		);
	addEventListener('vite:preloadError', (event: Event & { payload?: unknown }) =>
		note('code', event.payload)
	);
	const { error: log } = console;
	console.error = (...args) => {
		for (const one of args) if (one instanceof Error) note('caught', one.stack ?? one);
		log.apply(console, args);
	};
	if (window.IDBFactory) {
		const { open } = IDBFactory.prototype;
		let uses = 0;
		IDBFactory.prototype.open = function (...args) {
			const request = open.apply(this, args);
			request.addEventListener('error', () => note('storage did not open', request.error));
			request.addEventListener('blocked', () => note('storage', 'blocked'));
			request.addEventListener('success', () => {
				request.result.addEventListener('versionchange', () => note('storage', 'asked to close'));
				request.result.addEventListener('close', () => note('storage', 'closed by the browser'));
			});
			return request;
		};
		const { transaction } = IDBDatabase.prototype;
		IDBDatabase.prototype.transaction = function (...args) {
			// As when another tab takes it away between two reads.
			if (++uses === loseStorage) this.close();
			try {
				const started = transaction.apply(this, args);
				started.addEventListener('abort', () => note('storage gave up', started.error));
				return started;
			} catch (error) {
				note('storage refused', error);
				throw error;
			}
		};
	}
	// Some browsers let a recording start by itself and some don't. Where it plays, its controls fade
	// after three seconds, before a slow device has found them: here it waits for a press everywhere.
	const { play } = HTMLMediaElement.prototype;
	let pressed = false;
	for (const type of ['pointerdown', 'keydown'])
		addEventListener(type, () => (pressed = true), { capture: true, passive: true });
	HTMLMediaElement.prototype.play = function () {
		if (pressed) return play.call(this);
		return Promise.reject(new DOMException('Not allowed before a press', 'NotAllowedError'));
	};
	// A draft asks before it lets its page go. Nobody is there to answer.
	addEventListener('beforeunload', (event) => event.stopImmediatePropagation(), true);
	const report = (message: unknown) =>
		navigator.sendBeacon('/__ci/error', location.pathname + ' ' + String(message).slice(0, 2000));
	let deferred: number[] = [];
	addEventListener('error', (event) => {
		if (!event.message) return;
		// A ResizeObserver that answers a frame late is reported as an error, and older browsers do so
		// a few times over one resize. Only a loop goes on.
		if (event.message.startsWith('ResizeObserver loop')) {
			deferred = [...deferred, performance.now()].filter((at) => performance.now() - at < 1000);
			if (deferred.length < 20) return;
		}
		report(event.message + '\n' + (event.error?.stack ?? ''));
	});
	// After the page's own listeners: one that recovers (a reload) takes the rejection from the report.
	addEventListener('unhandledrejection', (event) =>
		setTimeout(() => event.defaultPrevented || report('Unhandled ' + event.reason))
	);
}

/**
 * Put before the service worker: whether its install settles, and whether it still runs meanwhile.
 * Safari on iOS has left one "installing" for good with all it had cached.
 */
const WORKER_NOTES = `(() => {
	const note = (what) => fetch('/__ci/sw?' + what).catch(() => {});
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

const sources = new Map<string, string | false>();
/** The script with the address of the demo's recordings, which are played from here instead. */
function recordings(file: string) {
	if (!sources.has(file)) {
		const source = existsSync(file) ? readFileSync(file, 'utf8') : '';
		sources.set(file, source.includes(STREAM) && source);
	}
	return sources.get(file);
}

/**
 * Serves both builds on the loopback interface. What a test changes lives here rather than in a
 * browser's own tools, so it works the same everywhere:
 * - `network`: ok, slow (each answer late), flaky (code fails the first time it is asked for) or
 *   offline (connections are cut);
 * - `requests`: the last answers given, and `answers` how many there were;
 * - `language` of both builds. The demo's clock is always pinned;
 * - `loseStorage`: closes the app's storage just before its nth use;
 * - `noWebGL`: canvases offer no WebGL;
 * - `errors`: the exceptions the pages threw.
 */
export async function serve(probe?: Bridge): Promise<Site> {
	// The ports and `close` are added below, before it is returned.
	const site: Omit<Site, 'prod' | 'demo' | 'close'> & Partial<Site> = {
		network: 'ok',
		language: 'it',
		errors: [],
		requests: [],
		answers: 0,
		worker: []
	};
	const servers: Server[] = [];
	const asked = new Set<string>();
	async function host(folder: string) {
		const root = '../web-app/' + folder;
		const assets = sirv(root, { single: true, dev: true, dotfiles: true });
		const shell = readFileSync(root + '/index.html', 'utf8');
		const html = () => {
			const config: Setup = {
				now: folder === 'build-demo' && NOW,
				language: site.language,
				loseStorage: site.loseStorage,
				noWebGL: site.noWebGL
			};
			const scripts =
				`<script>(${setup})(${JSON.stringify(config)})</script>` +
				(probe ? '<script type="module" src="/__ci/probe.ts"></script>' : '');
			return shell.replace('<head>', () => '<head>' + scripts);
		};
		const server = createServer(async (req, res) => {
			const path = req.url!.split('?')[0];
			// What the service worker says of its install: apart from the answers the page waits on.
			if (path === '/__ci/sw') {
				site.worker.push(`${Math.round(performance.now() / 1000)} s ${req.url!.split('?')[1]}`);
				if (site.worker.length > 40) site.worker.shift();
				return res.writeHead(204).end();
			}
			res.on('close', () => {
				site.answers++;
				site.requests.push(`${folder} ${res.statusCode} ${req.method} ${req.url}`);
				if (site.requests.length > 400) site.requests.shift();
			});
			if (path === '/__ci/error') {
				let body = '';
				for await (const part of req) body += part;
				site.errors.push(body);
				return res.writeHead(204).end();
			}
			if (probe?.serve(req, res)) return;
			if (path === '/__ci/blank') {
				res.setHeader('Content-Type', 'text/html');
				return res.end('<!doctype html><meta name="viewport" content="width=device-width">');
			}
			if (path === '/__ci/wide') {
				// Broken on purpose, for the test that the sweep sees what is broken.
				res.setHeader('Content-Type', 'text/html');
				return res.end('<!doctype html><body style="margin:0"><h1 style="width:500px">Wide</h1>');
			}
			if (site.network === 'offline') return req.socket.destroy();
			if (site.network === 'slow') await delay(400);
			if (site.network === 'flaky' && path.includes('/immutable/') && !asked.has(path)) {
				asked.add(path);
				return req.socket.destroy();
			}
			if (stream(req, res) || university(req, res)) return;
			// A page is the app's shell whatever its address looks like, as on the host: a room named
			// "U-BERGAMO-0.AU.10" is no file.
			const page =
				(['document', 'iframe'] as (string | undefined)[]).includes(
					req.headers['sec-fetch-dest']
				) ||
				req.headers.accept?.includes('text/html') ||
				path === '/';
			if (page) {
				res.setHeader('Content-Type', 'text/html');
				res.setHeader('Cache-Control', 'no-store');
				return res.end(html());
			}
			if (path === '/service-worker.js' && existsSync(root + path)) {
				res.setHeader('Content-Type', 'text/javascript');
				res.setHeader('Cache-Control', 'no-store');
				return res.end(WORKER_NOTES + readFileSync(root + path, 'utf8'));
			}
			const source = /\.js$/.test(path) && recordings(root + path);
			if (source) {
				res.setHeader('Content-Type', 'text/javascript');
				// The recording made here has the same AAC-LC sound at every quality: the demo's lowest says
				// HE-AAC, and switching to it would change decoders for nothing.
				return res.end(
					source
						.replaceAll(STREAM, `http://${req.headers.host}/__ci/stream`)
						.replaceAll('mp4a.40.5,', 'mp4a.40.2,')
				);
			}
			assets(req, res);
		});
		probe?.attach(server);
		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		servers.push(server);
		return (server.address() as AddressInfo).port;
	}
	site.prod = await host('build');
	site.demo = await host('build-demo');
	site.close = () => {
		probe?.close();
		for (const s of servers) {
			s.close();
			s.closeAllConnections();
		}
	};
	return site as Site;
}

export const url = (port: number, route: string) => 'http://127.0.0.1:' + port + '/' + route;

