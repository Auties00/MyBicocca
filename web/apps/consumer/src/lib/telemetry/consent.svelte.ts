import { usageData } from './usageData.svelte.ts';

/**
 * Calls `run` whenever usage data is (or turns) off, for the app's lifetime: what telemetry was
 * keeping must go with the consent. Running it while already off is harmless, and simpler than
 * telling a change from the first read.
 */
export function whileUsageDataOff(run: () => void): () => void {
	return $effect.root(() => {
		$effect(() => {
			if (!usageData.enabled) run();
		});
	});
}
