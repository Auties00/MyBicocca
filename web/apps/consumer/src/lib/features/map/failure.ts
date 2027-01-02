import { whenBack } from '#lib/data/network.svelte.ts';

/** Why no map shows: this device can't draw one, the app's own map files did not come, or no tile did. */
export type MapFailure = 'device' | 'start' | 'basemap';

/**
 * What stopped the map as it started. Only a browser without WebGL 2 (MapLibre's GPUInitializationError)
 * is the device's: told so, a student who was offline would not try again.
 */
export const startFailure = (error: unknown): MapFailure =>
	error instanceof Error && error.name === 'GPUInitializationError' ? 'device' : 'start';

/**
 * Starts the map, and starts it again whenever the network comes back while the app's own files have
 * kept it from starting (`start` gives back true then). Gives back what ends the waiting.
 */
export function startWithNetwork(
	start: () => Promise<boolean>,
	back: (run: () => void) => () => void = whenBack
) {
	let waiting = false;
	let cameBack = false;
	const run = async () => {
		waiting = false;
		cameBack = false;
		const stopped = await start();
		// The network can come back while a start is still failing without it.
		if (stopped && cameBack) await run();
		else waiting = stopped;
	};
	const online = () => {
		if (waiting) void run();
		else cameBack = true;
	};
	const stop = back(online);
	void run();
	return stop;
}
