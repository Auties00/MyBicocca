import type { CfDurableObjectNamespace } from './browser/cfTypes.ts';

/**
 * The part of a Workers Analytics Engine dataset binding the relay uses. Declared here rather than
 * taken from `@cloudflare/workers-types`, whose globals clash with the DOM and Node typings the
 * relay is also checked against.
 */
export interface AnalyticsEngineDataset {
	/** Queues one data point; it returns at once and never throws for a well-formed point. */
	writeDataPoint(point?: {
		indexes?: string[];
		blobs?: (string | null)[];
		doubles?: number[];
	}): void;
}

/**
 * The bindings `wrangler.jsonc` gives the Worker. Every one is optional: the Vite dev and preview
 * servers run the same handler with none, and the relay still answers there.
 */
export interface Env {
	/** Where `POST /relay/x/telemetry` writes, the `mybicocca_telemetry` dataset. */
	TELEMETRY?: AnalyticsEngineDataset;
	/** One object per request that must not be sent on twice (`sentOnce.ts`). */
	SENT_ONCE?: CfDurableObjectNamespace;
}
