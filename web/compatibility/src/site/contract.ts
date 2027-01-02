// The test site, on hono (@hono/node-server): both builds of the app (production and demo) on
// loopback ports, a stand-in for the university's API, a recorded video stream, and what a scenario
// changes in them. Into every HTML document, before the app's own scripts, the server injects
// `window.__ciSetup` (the options below), the setup bundle and the page bundle (`window.__ci`); the
// suite's own pages (`/__ci/blank`, `/__ci/plain`, `/__ci/reset`, `/__ci/wide`) carry them too. axe-core is served
// at `/__ci/axe.js` and loaded by the page's audit only when asked for.
import type { PageApi } from '../page/index.ts';
import type { Fixture } from '../page/options.ts';

/** How the network behaves for the browser, switched per scenario. */
export type Network = 'ok' | 'slow' | 'flaky' | 'offline';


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
	/** Draws no WebGL: the map shows its fallback (every iOS simulator, config/ios.ts IOS_DRAWS_MAP). */
	noWebGL?: boolean;
}

export interface Site {
	/** The production build's port. */
	readonly prod: number;
	/** The demo build's port. */
	readonly demo: number;
	/** The id each build was made with (`_app/version.json`), which tells one build from another; undefined without one. */
	readonly versions: { readonly prod?: string; readonly demo?: string };
	/** `http://127.0.0.1:<port>/<route>`. */
	url(build: 'prod' | 'demo', route: string): string;

	/** Scenario settings, read by the next documents served; `reset` restores the options given. */
	network: Network;
	fixture: Fixture;
	/** The demo build's fixed clock (midnight and DST scenarios set their own), or false. */
	now: number | false;
	/**
	 * The language the page sees (`navigator.language(s)`), `it` unless the options say otherwise; empty
	 * leaves the browser's own. Only the navigator changes: the app follows it as it follows the system,
	 * and its Settings show "System".
	 */
	language: string;
	/**
	 * Also stores `language` as the app's own choice (`mybicocca:language`, `PARAGLIDE_LOCALE`) where
	 * none is stored yet, for a scenario that needs a chosen language rather than the system's. False
	 * unless a scenario sets it; `reset` puts it back.
	 */
	seedLanguage: boolean;
	/**
	 * Loses the page's storage just before its Nth IndexedDB transaction (the scenarios use 1, 2, 3,
	 * 5, 8), so the loss lands exactly between two reads, on every device alike.
	 */
	loseStorage?: number;
	/** IndexedDB opens and then answers nothing (options.ts). Off unless a scenario sets it. */
	silentStorage?: boolean;
	/** The app's next pages leave by themselves, or by a press (options.ts), until it is unset; `reset` unsets it. */
	leave?: { after?: number; to: string };
	/** Makes storage throw, as a browser that blocks it does. */
	blockStorage: boolean;
	noWebGL: boolean;
	/**
	 * `window.open` gives nothing in the page, as in an in-app browser that opens no second window:
	 * the app's sign-in then takes its same-tab path. False unless a scenario sets it; `reset` puts it
	 * back.
	 */
	noWindows: boolean;
	/**
	 * The relay's remote browser for Moodle's sign-in cannot start: its socket says so, as the relay does
	 * (`browser_unavailable`), and the sign-in fails. False unless a scenario sets it; `reset` puts it
	 * back.
	 */
	remoteBrowserDown: boolean;
	/**
	 * How the demo answers the requests these match (`Flow.faults`), in every document from now on. None
	 * unless a scenario sets it; `reset` puts it back.
	 */
	faults?: Readonly<Record<string, string>>;
	/**
	 * Requests whose path matches are left without an answer, as on a network that stalls, until it is
	 * undefined again (`reset` does so) or the browser gives up on them. `holding` says how many wait.
	 */
	hold?: RegExp;
	/** How many requests are being held now. */
	readonly holding: number;

	/**
	 * Same-origin requests that failed (4xx/5xx, aborted), uncaught exceptions and console.error the
	 * pages sent, since the last `reset`.
	 */
	readonly errors: string[];
	/**
	 * Those of `errors` a page heard of as "Script error." and no source: the browser keeps to itself
	 * whose script threw. Each with when it was thrown, by the real clock (`Device.ownErrors`).
	 */
	readonly sourceless: readonly SourcelessError[];
	/** Every request served, in order. */
	readonly requests: string[];
	/** How many university API answers were served. */
	readonly answers: number;
	/** What the service worker said it did: the newest notes, for a report. */
	readonly worker: string[];
	/**
	 * Listens to the service worker from now on: the function returned gives what it has said since, in
	 * this scenario only. For anything that waits for a note, since `worker` drops its oldest entries.
	 */
	listenToWorker(): () => string[];
	/**
	 * Before each scenario: network ok, normal fixture, clock, language and WebGL as the options gave
	 * them, no storage loss or blocking, windows opening, nothing held, errors cleared.
	 */
	reset(): void;
	/** Serves a newer build of the demo, for the service worker's update across a deploy. */
	redeploy(): Promise<void>;
	/** Serves a build on another free port as well, its addresses there from now on: for a device that has the first one in use. */
	move(build: 'prod' | 'demo'): Promise<void>;

	/** The in-page probe, when `probe` was asked for. */
	readonly probe?: Probe;

	close(): Promise<void>;
}

/**
 * An error with neither words nor a source: its entry in `errors`, and when it was thrown, by the real clock
 * (when it arrived, where the page cannot say).
 */
export interface SourcelessError {
	entry: string;
	at: number;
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
 * Calls into pages over the probe's WebSocket (birpc), for browsers without WebDriver page access:
 * Firefox on Android, until geckodriver is proven there; then it goes. Only top documents connect,
 * each under an id of its own (the same across its reconnects), and every live one can be called: a
 * tab a sign-in opens and the opener that waits for it are both drivable. A document is live from its first connection until it leaves (its page closes the socket
 * as it goes, or a dropped socket does not come back within a few seconds).
 */
export interface Probe {
	/**
	 * Calls a function of `window.__ci` in document `doc` (an id from `documents()`), or without it in
	 * the newest live document. A call to a document that has left fails as `unloaded`.
	 */
	call<K extends keyof PageApi>(
		name: K,
		args: Parameters<PageApi[K]>,
		timeout?: number,
		doc?: string
	): Promise<Awaited<ReturnType<PageApi[K]>>>;
	/**
	 * The live documents, oldest first: the id, the address it had when it connected (its current one is
	 * `call('url', [], timeout, id)`), and when it connected (ms since the epoch).
	 */
	documents(): { id: string; url: string; connectedAt: number }[];
	/** The id of the newest live document, if any. */
	readonly newest: string | undefined;
	/** A number that changes each time a new document connects (anywhere; not on a reconnect). */
	readonly generation: number;
	/** Resolves once the newest live document is one other than generation `after`. */
	next(after: number, timeout?: number): Promise<void>;
}

/** Tuesday, 27 October 2026 at 10:15 in Rome, as in the app's own screenshots. */
export const NOW = Date.parse('2026-10-27T10:15:00+01:00');
