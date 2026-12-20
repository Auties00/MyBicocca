// Each check's history on main, kept on R2 (`web-compatibility/history/checks.json`): its last results
// and durations, from which the comment shows how often a failing check also fails on main, and the
// matrix gets each target's measured duration (src/config/durations.json, written to the reports
// folder for a person to commit).
//
// - A check is one scenario of one target in one screen configuration.
// - Only main's runs are recorded (`--reference`): a pull request's failures may be its own.
// - The flake rate is how often a check's result flipped between consecutive runs on main, where no
//   check is ever run twice: a check that fails and passes on main without a change is flaky.
// - Writes are conditional on the object being unchanged since read; a lost race reads again. A
//   stored history that is not valid stops the update with an error rather than being replaced.
import { z } from 'zod';
import { Durations } from '../config/schema.ts';
import type { Configuration, Job, JobResult, Scenario } from './load.ts';
import { Conflict, type R2Store, UNCACHED, keys } from './store.ts';

/** How many runs of each check and target are kept. */
export const KEEP = 30;

const Result = z.enum(['passed', 'failed', 'skipped', 'other']);
export const History = z.object({
	version: z.literal(1),
	/** The runs recorded, oldest first. */
	runs: z.array(z.object({ run: z.string(), sha: z.string(), at: z.number() })).default([]),
	/** By check: [run, result, milliseconds], oldest first. */
	checks: z.record(z.string(), z.array(z.tuple([z.string(), Result, z.number()]))).default({}),
	/** By target: [run, milliseconds the job took], oldest first. */
	targets: z.record(z.string(), z.array(z.tuple([z.string(), z.number()]))).default({})
});
export type History = z.infer<typeof History>;

export const empty = (): History => ({ version: 1, runs: [], checks: {}, targets: {} });

/** A check's name across runs. */
export function checkKey(target: string, configuration: Configuration, scenario: Scenario) {
	const screen = configuration.device?.screen || '-';
	return [target, screen, ...(scenario.test.suite ?? []), scenario.test.name].join(' › ');
}

const result = (status: string): z.infer<typeof Result> =>
	status === 'passed' || status === 'failed' || status === 'skipped' ? status : 'other';

/** How long a job took: GitHub's own times, or else its configurations' reports added up. */
export function jobDuration(job: Job | undefined, configurations: Configuration[]) {
	const started = job?.started_at ? Date.parse(job.started_at) : NaN;
	const completed = job?.completed_at ? Date.parse(job.completed_at) : NaN;
	if (completed > started) return completed - started;
	const ms = configurations.reduce((n, c) => n + (c.device?.ended !== undefined ? c.device.ended - c.device.started : 0), 0);
	return ms > 0 ? ms : undefined;
}

/** The history with one more run in it. */
export function record(history: History, jobs: JobResult[], run: { run: string; sha: string; at: number }): History {
	const next: History = structuredClone(history);
	if (next.runs.some((r) => r.run === run.run)) return next;
	next.runs = [...next.runs, run].slice(-KEEP);
	for (const job of jobs) {
		// Only jobs that ran to the end: a cancelled or lost job says nothing of its checks' times.
		if (job.status !== 'passed' && job.status !== 'failed') continue;
		for (const configuration of job.configurations)
			for (const scenario of configuration.scenarios) {
				const key = checkKey(job.id, configuration, scenario);
				next.checks[key] = [...(next.checks[key] ?? []), [run.run, result(scenario.test.status), scenario.test.duration] as [string, z.infer<typeof Result>, number]].slice(-KEEP);
			}
		const ms = jobDuration(job.job, job.configurations);
		if (ms !== undefined) next.targets[job.id] = [...(next.targets[job.id] ?? []), [run.run, ms] as [string, number]].slice(-KEEP);
	}
	// Checks and targets that have not run in the runs kept are gone from the matrix.
	const kept = new Set(next.runs.map((r) => r.run));
	for (const [key, entries] of Object.entries(next.checks)) if (!entries.some(([r]) => kept.has(r))) delete next.checks[key];
	for (const [key, entries] of Object.entries(next.targets)) if (!entries.some(([r]) => kept.has(r))) delete next.targets[key];
	return next;
}

export const median = (values: number[]) => {
	if (!values.length) return 0;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export interface Stats {
	runs: number;
	failures: number;
	/** Flips between passed and failed over consecutive runs, as a share of the chances to flip. */
	flakeRate: number;
	medianMs: number;
}

export function stats(entries: History['checks'][string] | undefined): Stats | undefined {
	if (!entries?.length) return undefined;
	const decided = entries.filter(([, r]) => r === 'passed' || r === 'failed');
	let flips = 0;
	for (let i = 1; i < decided.length; i++) if (decided[i][1] !== decided[i - 1][1]) flips++;
	return {
		runs: decided.length,
		failures: decided.filter(([, r]) => r === 'failed').length,
		flakeRate: decided.length > 1 ? flips / (decided.length - 1) : 0,
		medianMs: median(decided.map(([, , ms]) => ms))
	};
}

/**
 * `config/durations.json` (its contract is `Durations` in config/schema.ts): how long each target's
 * job last took, in whole minutes. This run's measure where its job ran to the end; else the last one
 * the history has; else the previous file's. Targets the matrix no longer has are left out.
 */
export function durations(
	jobs: JobResult[],
	options: { history?: History; previous?: Durations; ids?: string[]; run?: string; now?: Date } = {}
): Durations {
	const measured = new Map<string, number>();
	for (const job of jobs) {
		if (job.status !== 'passed' && job.status !== 'failed') continue;
		const ms = jobDuration(job.job, job.configurations);
		if (ms !== undefined) measured.set(job.id, ms);
	}
	const previous = options.previous?.minutes ?? {};
	const ids = options.ids ?? [...new Set([...Object.keys(previous), ...Object.keys(options.history?.targets ?? {}), ...measured.keys()])];
	const minutes: Record<string, number> = {};
	for (const id of [...ids].sort()) {
		const ms = measured.get(id) ?? options.history?.targets[id]?.at(-1)?.[1];
		if (ms !== undefined) minutes[id] = Math.max(1, Math.round(ms / 60000));
		else if (previous[id] !== undefined) minutes[id] = previous[id];
	}
	return Durations.parse({
		measured: (options.now ?? new Date()).toISOString(),
		...(options.run ? { run: options.run } : {}),
		minutes
	});
}

export async function readHistory(store: Pick<R2Store, 'get'>) {
	const stored = await store.get(keys.history);
	if (!stored) return { history: empty(), etag: undefined };
	// A history that cannot be read is an error to look at, never something to write over.
	let parsed;
	try {
		parsed = History.safeParse(JSON.parse(stored.body.toString('utf8')));
	} catch (error) {
		throw Error(`${keys.history} is not JSON (${(error as Error).message}); it is left as it is`);
	}
	if (!parsed.success) throw Error(`${keys.history} does not follow its schema (${parsed.error.issues[0]?.message}); it is left as it is`);
	return { history: parsed.data, etag: stored.etag };
}

/** Records a run in the stored history, reading again when another run wrote meanwhile. */
export async function updateHistory(store: Pick<R2Store, 'get' | 'put'>, change: (h: History) => History, attempts = 4) {
	for (let attempt = 1; ; attempt++) {
		const { history, etag } = await readHistory(store);
		const next = change(history);
		try {
			await store.put(keys.history, JSON.stringify(next), { cacheControl: UNCACHED, ifMatch: etag ?? null });
			return next;
		} catch (error) {
			if (!(error instanceof Conflict) || attempt >= attempts) throw error;
		}
	}
}
