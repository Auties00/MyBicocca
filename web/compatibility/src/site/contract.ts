// The test site: both builds of the app (production and demo) on loopback ports, a stand-in for the
// university's API, a recorded video stream, and what a scenario changes in them. The server injects
// the setup bundle (src/page/setup.ts: fixed clock, language, storage loss, no WebGL) and the page
// bundle (window.__ci) into every HTML document before the app's own scripts.

/** How the network behaves for the browser, switched by scenarios. */
export type Network = 'ok' | 'slow' | 'flaky' | 'offline';

export interface SiteOptions {
	/** Fixes the page's clock at this time (ms since the epoch); false keeps the real one. */
	now?: number | false;
	/** The language the browser asks for. */
	language?: string;
	/** Whether pages must load the in-page probe: for devices with no WebDriver page access (iOS). */
	probe?: boolean;
	/** Draw no WebGL: the map shows its fallback (the iPad Pro simulator). */
	noWebGL?: boolean;
}

export interface Site {
	/** The production build's port. */
	readonly prod: number;
	/** The demo build's port. */
	readonly demo: number;
	/** `http://127.0.0.1:<port>/<route>`. */
	url(build: 'prod' | 'demo', route: string): string;

	network: Network;
	/** The language the next documents are served for. */
	language: string;
	/** Loses the page's storage this many milliseconds into the next load. */
	loseStorage?: number;
	noWebGL?: boolean;

	/** Same-origin requests that failed (4xx/5xx, aborted) and console errors the pages sent. */
	readonly errors: string[];
	/** Every request served, in order. */
	readonly requests: string[];
	/** How many university API answers were served. */
	readonly answers: number;
	/** What the service worker said it did. */
	readonly worker: string[];

	/** The in-page probe, when `probe` was asked for: calls `window.__ci` over a WebSocket. */
	readonly probe?: Probe;

	close(): Promise<void>;
}

/** Calls into the page over the probe's WebSocket (birpc), for devices with no WebDriver page access. */
export interface Probe {
	/** Calls a function of `window.__ci` in the current top document. */
	call(name: string, args: unknown[], timeout?: number): Promise<unknown>;
	/** Resolves once a document connected after `since` (ms since the epoch). */
	connected(since: number, timeout?: number): Promise<void>;
}

/** Tuesday, 27 October 2026 at 10:15 in Rome, as in the app's own screenshots. */
export const NOW = Date.parse('2026-10-27T10:15:00+01:00');
