// The test site, on hono (@hono/node-server): both builds of the app (production and demo) on
// loopback ports, a stand-in for the university's API, a recorded video stream, and what a scenario
// changes in them. Into every HTML document, before the app's own scripts, the server injects
// `window.__ciSetup` (the options below), the setup bundle and the page bundle (`window.__ci`); the
// suite's own pages (`/__ci/blank`, `/__ci/reset`, `/__ci/wide`) carry them too. axe-core is served
// at `/__ci/axe.js` and loaded by the page's audit only when asked for.

/** How the network behaves for the browser, switched per scenario. */
export type Network = 'ok' | 'slow' | 'flaky' | 'offline';

/** What the university stand-in answers with: the demo's data, or the edge cases of real accounts. */
export type Fixture = 'normal' | 'empty' | 'huge' | 'long-names';

export interface SiteOptions {
	/** Fixes the demo build's clock at this time (ms since the epoch); production keeps the real one. */
	now?: number | false;
	/**
	 * The language the setup makes the page see (`navigator.language(s)`), over the one the browser
	 * was launched with (which the device sets: `--lang`, `intl.accept_languages`, the simulator).
	 */
	language?: string;
	/** Serves the in-page probe: for browsers without WebDriver page access. */
	probe?: boolean;
	/** Draws no WebGL: the map shows its fallback (the iPad Pro simulator). */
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
	fixture: Fixture;
	language: string;
	/** Loses the page's storage this many milliseconds into the next load. */
	loseStorage?: number;
	noWebGL?: boolean;

	/**
	 * Same-origin requests that failed (4xx/5xx, aborted), uncaught exceptions and console.error the
	 * pages sent, since the last `reset`.
	 */
	readonly errors: string[];
	/** Every request served, in order. */
	readonly requests: string[];
	/** How many university API answers were served. */
	readonly answers: number;
	/** What the service worker said it did. */
	readonly worker: string[];
	/** Before each scenario: network ok, normal fixture, errors cleared. */
	reset(): void;
	/** Serves a newer build of the demo, for the service worker's update across a deploy. */
	redeploy(): Promise<void>;

	/** The in-page probe, when `probe` was asked for. */
	readonly probe?: Probe;

	close(): Promise<void>;
}

/** Why a probe call did not answer. Retry loops across navigations depend on telling them apart. */
export class ProbeError extends Error {
	override name = 'ProbeError';
	/** `unloaded`: the document went away mid-call (ask the next one). `silent`: no document
	 * connected. `timeout`: connected, but no answer in time. */
	readonly kind: 'unloaded' | 'silent' | 'timeout';
	constructor(message: string, kind: ProbeError['kind']) {
		super(message);
		this.kind = kind;
	}
}

/**
 * Calls into the page over the probe's WebSocket (birpc), for browsers without WebDriver page
 * access: Samsung Internet and Firefox on Android until chromedriver and geckodriver are proven
 * there, and iOS if Appium's web context is not. Only the top document connects.
 */
export interface Probe {
	/** Calls a function of `window.__ci` in the current top document. */
	call(name: string, args: unknown[], timeout?: number): Promise<unknown>;
	/** A number that changes each time a new document connects. */
	readonly generation: number;
	/** Resolves once a document other than generation `after` is connected. */
	next(after: number, timeout?: number): Promise<void>;
}

/** Tuesday, 27 October 2026 at 10:15 in Rome, as in the app's own screenshots. */
export const NOW = Date.parse('2026-10-27T10:15:00+01:00');
