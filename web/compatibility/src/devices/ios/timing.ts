// Where an iOS device's time goes, by kind of work: screenshots of the simulator, the search for the
// markers in them, the films, and the suite's own fixed waits. Written to the results at every
// scenario's start (`timing.ndjson`), with the time of writing, so that each line belongs to the
// scenario that ended before it (the report's start and stop times). Appium's own requests are in
// appium.log with their times. `simctl` is the part of `screenshots` that is the simulator's own, its
// refusals and the pauses after them with it. `decode` is our reading of a picture, and our turning it upright, the
// first time it is looked at; until January 2027 reading was part of `markers`, and turning (`orient`) of `screenshots`.
import { appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export type Kind = 'screenshots' | 'simctl' | 'decode' | 'markers' | 'film' | 'waits';

const spent: Record<Kind, number> = { screenshots: 0, simctl: 0, decode: 0, markers: 0, film: 0, waits: 0 };
const counts: Record<Kind, number> = { screenshots: 0, simctl: 0, decode: 0, markers: 0, film: 0, waits: 0 };

/** Runs `work`, its time counted as `kind`. */
export async function timed<T>(kind: Kind, work: () => Promise<T> | T): Promise<T> {
	const start = performance.now();
	try {
		return await work();
	} finally {
		spent[kind] += performance.now() - start;
		counts[kind]++;
	}
}

/** A fixed wait, counted. */
export function wait(ms: number) {
	return timed('waits', () => sleep(ms));
}

/** What was counted since the last call, in whole milliseconds and calls; counting starts again. */
export function taken() {
	const out = Object.fromEntries((Object.keys(spent) as Kind[]).map((k) => [k, { ms: Math.round(spent[k]), calls: counts[k] }]));
	for (const k of Object.keys(spent) as Kind[]) spent[k] = counts[k] = 0;
	return out;
}

/** Appends what was counted since the last line to `<results>/timing.ndjson`. */
export async function writeTiming(results: string) {
	await appendFile(join(results, 'timing.ndjson'), JSON.stringify({ at: new Date().toISOString(), ...taken() }) + '\n').catch(() => {});
}
