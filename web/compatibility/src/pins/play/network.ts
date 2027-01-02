// From Cobalt's tools/lib/src/bundles (network.ts), MIT, © Alessandro Autiero.
//
// Where the Google Play client sends its requests, and how long it waits. Every Play function takes
// a `PlayNetwork`, so the tests point it at a local HTTP server.

/** The base URLs of the Google Play sources. Tests replace them with a local server; nothing else should. */
export interface PlayEndpoints {
	/** The Aurora OSS token dispenser, which hands out anonymous Google Play accounts. */
	readonly dispenser: string;
	/** Google Play's FDFE API root (`/details`, `/purchase` and `/delivery` are appended). */
	readonly fdfe: string;
}

export const DEFAULT_PLAY_ENDPOINTS: PlayEndpoints = {
	dispenser: 'https://auroraoss.com/api/auth',
	fdfe: 'https://android.clients.google.com/fdfe'
};

/** The Google Play sources and the waits of one run. */
export interface PlayNetwork {
	readonly endpoints: PlayEndpoints;
	/** The deadline of a request up to its response headers (and of a small body), and of each pause in a download. */
	readonly timeoutMs: number;
	/** The waits before each retry of a dispenser request answered 429 or 5xx (it rate-limits bursts of requests). */
	readonly dispenserRetryDelaysMs: readonly number[];
	/**
	 * How many dispenser accounts the stable-track rule asks before it gives up: an account enrolled
	 * in an app's beta sees the beta build, so its answer is set aside and another account is asked.
	 */
	readonly stableAccountAttempts: number;
}

/** The deadline of a request up to its response headers, and of each wait for the next chunk of a download. */
export const REQUEST_TIMEOUT_MS = 120_000;

export const DEFAULT_PLAY_NETWORK: PlayNetwork = {
	endpoints: DEFAULT_PLAY_ENDPOINTS,
	timeoutMs: REQUEST_TIMEOUT_MS,
	dispenserRetryDelaysMs: [10_000, 30_000, 60_000],
	stableAccountAttempts: 4
};
