// What the server and the page's two bundles agree on besides `api`: the options the setup bundle
// reads, the addresses it reports to, and the globals the setup leaves for the page bundle. Types and
// constants only, so Node code (the site) can import them too.


/** What the university stand-in answers with: the demo's data, or the edge cases of real accounts. */
export type Fixture = 'normal' | 'empty' | 'huge' | 'long-names';

/** What a page asks its service worker, whose version the site then answers with (site/builds.ts). */
export const WORKER_VERSION = 'ci-worker-version';

/** Where the app stores the student's theme; the suite keeps it across a forget, and sets it. */
export const THEME_KEY = 'mybicocca:theme';

/**
 * `window.__ciSetup`, set by the server in every HTML document just before the setup bundle, exactly
 * as the site sends it. The bundles also run without it (a document the server did not serve):
 * nothing is then changed and no probe connects.
 */
export interface SetupOptions {
	/** Which build served the document. */
	build: 'prod' | 'demo';
	/** Fixes the clock at this time (ms since the epoch) as the document starts; it runs on from there. */
	now: number | false;
	/** The language `navigator.language` and `navigator.languages` give (`en`, `it`, `en-GB`). */
	language: string;
	/**
	 * The page's storage is lost just before its Nth IndexedDB transaction in the document (from 1): the
	 * connection is closed, as when another tab or the browser takes it away between two reads, so that
	 * transaction throws and the app must open it again. The scenarios use 1, 2, 3, 5 and 8.
	 */
	loseStorage?: number;
	/**
	 * IndexedDB opens, and then answers nothing: no transaction of the page hears how it ended, as where
	 * a page the browser keeps holds the database (older Safari).
	 */
	silentStorage?: boolean;
	/**
	 * The page is left at once for `to`: it follows a link there by itself this many ms after its start,
	 * or, without `after`, lays that link over itself (`a[data-ci-leave]`) for a real press.
	 */
	leave?: { after?: number; to: string };
	/** Storage throws as in a browser that blocks it (localStorage, sessionStorage, IndexedDB, caches). */
	blockStorage: boolean;
	/**
	 * `window.open` returns null, as in an in-app browser that opens no second window (the app's
	 * sign-in then goes to its address in the same tab).
	 */
	noWindows?: boolean;
	/** Canvases give no WebGL context: the map shows its fallback. */
	noWebGL: boolean;
	/**
	 * The top document connects to PROBE_PATH and serves `api` over birpc (probe.ts), for browsers
	 * without WebDriver page access.
	 */
	probe: boolean;
	/** The university's data the demo build answers with (src/site's `Site.fixture`). */
	fixture?: Fixture;
	/** How it answers some requests instead (src/site's `Site.faults`). */
	faults?: Readonly<Record<string, string>>;
	/**
	 * The site's scenario counter, raised at each scenario reset; echoed in every ErrorReport so the site
	 * can drop late reports from a previous scenario's page.
	 */
	generation?: number;
	/** Also stores `language` as the app's own preference (`mybicocca:language`, `PARAGLIDE_LOCALE`) where none is stored yet. */
	seedLanguage?: boolean;
}

/** The probe's WebSocket, on the document's own host: `ws://<location.host>/__ci/probe`. */
export const PROBE_PATH = '/__ci/probe';

/**
 * The query parameter carrying the document's probe id (`ws://<host>/__ci/probe?doc=<id>`): one random
 * id per document, the same on every reconnect, so the site counts a reconnect as the same document.
 */
export const PROBE_DOC_PARAM = 'doc';

/**
 * Where the page reports what went wrong: `POST`, the body one JSON `ErrorReport` sent with
 * `navigator.sendBeacon` (so `Content-Type: text/plain;charset=UTF-8`), or `fetch` with keepalive where
 * a beacon is refused. The server answers 204.
 */
export const ERROR_PATH = '/__ci/error';

/** Where a browser says what the site's policy stopped (site/outside.ts): `POST`, one JSON report. */
export const POLICY_PATH = '/__ci/policy';

/** Under it the site draws the pictures the pages would ask other hosts for: `/__ci/outside/<host><path>`. */
export const OUTSIDE_PATH = '/__ci/outside/';

/**
 * The pictures of other hosts that the demo's data and the app name: libraries and their places, dishes,
 * who made the app, recordings. Anything else outside is stopped, and fails the scenario.
 */
export const OUTSIDE_PICTURES = [
	/^https:\/\/static\.affluences\.media\//,
	/^https:\/\/unibicocca\.compasscloud\.it\/(images|public\/storage\/images)\//,
	/^https:\/\/github\.com\/[^/?]+\.png(\?|$)/,
	/^https:\/\/cdnapisec\.kaltura\.com\/p\/\d+\/thumbnail\//
];

/** The `stack` of an exception whose script the browser does not name ("Script error."). */
export const NO_SOURCE = 'no source given: a script of another origin, or one the web inspector ran';

export interface ErrorReport {
	/**
	 * exception: uncaught (window `error`); rejection: a promise rejected that no handler took;
	 * console: `console.error`; setup: a part of the setup itself failed; outside: something was asked of
	 * another host, and stopped (`message` is its address).
	 */
	kind: 'exception' | 'rejection' | 'console' | 'setup' | 'outside';
	/** `location.pathname + location.search` of the document that reported it. */
	page: string;
	/** At most 2000 characters. */
	message: string;
	/** At most 4000 characters, where there is one. */
	stack?: string;
	/** Milliseconds since the document started (`performance.now()`), rounded. */
	at: number;
	/** The same moment by the real clock (ms since 1970), where the browser says when the document started. */
	thrown?: number;
	/** `window.__ciSetup.generation` of the document that reported it, where the site sent one. */
	generation?: number;
}

/**
 * Where the site serves the app's Italian interface strings for `englishUi`, fetched only when it is
 * called: JSON, `uiStrings()` of src/site/strings.ts (`{ exact: string[], parts: string[] }`).
 */
export const UI_STRINGS_PATH = '/__ci/ui-strings.json';

/**
 * How a line of the layout audit starts that is no problem: a control narrower than a finger's part was
 * partly covered and is reached by its free strip. The report names each, so that the rule cannot spread unseen.
 */
export const NARROW_STRIP = 'Narrow, reached by its free strip: ';

/**
 * How a line of the layout audit starts that is no problem either: the desktop site Firefox for Android
 * asks for on its own (a tablet, an unfolded foldable), zoomed by Firefox to a field, so that part of the
 * page is a pan away. The report names each time, so that it can be counted (`widerThanShown`).
 */
export const DESKTOP_SITE_ZOOMED = 'The desktop site, zoomed by the browser: ';

/** How the audit's line about a part that is `position: fixed` and does not stay in the window starts (suite/safariShift.ts). */
export const ADRIFT = 'Fixed to the page, not to the window: ';
/** How that line ends where a bare box beside the body moved along too: then the browser held nothing in the window. */
export const BARE_TOO = ' (a bare box beside the body moved along too)';

/** Where axe-core is served from, loaded only when `api.axe` is called. */
export const AXE_PATH = '/__ci/axe.js';

declare global {
	interface Window {
		__ciSetup?: Partial<SetupOptions>;
		/** What a page load depended on and what of it went wrong, newest last (setup.ts). */
		__ciTrace?: string[];
		/** The last presses, focus changes, scrolls and resizes, newest last (setup.ts). */
		__ciInputs?: string[];
		/** Each time this document was shown or left (setup.ts `comings`). */
		__ciShown?: string[];
		/** The last finger gestures as the page saw them (setup.ts `gestures`). */
		__ciGestures?: { down: number; moves: number; cancel?: number; up?: number; scrolled: boolean }[];
		/** WebGL draw calls so far (setup.ts). */
		__ciDraws?: number;
		/** This document's id (state.ts: documentId; the desktop's scripts.ts: ORIGIN). */
		__ciDoc?: string;
	}
}
