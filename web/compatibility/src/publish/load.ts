// Reads what a workflow run left: every configuration's CTRF report (anywhere under the folder the
// `report-*` artifacts were downloaded to), the run's jobs as GitHub's API lists them, and the matrix
// the check job wrote. A job with no report (cancelled, lost, broken in provisioning) still gets a
// result from its job, so nothing silently drops out of the tables.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { type CTRFReport, type Test, parse } from 'ctrf';
import { z } from 'zod';
import { Target } from '../config/schema.ts';
import { DeviceExtra, ScenarioExtra } from '../report/contract.ts';
import { REPORT_FILE, clock, posix } from '../report/names.ts';

export { REPORT_FILE, posix };
/** Each target's job is named `Web / <id>`. */
export const JOB_PREFIX = 'Web / ';

/** A job of the run, as `gh api .../actions/runs/<id>/jobs` lists it (only the fields used). */
export const Job = z.object({
	id: z.number().optional(),
	name: z.string(),
	status: z.string().optional(),
	conclusion: z.string().nullable().optional(),
	html_url: z.string().optional(),
	started_at: z.string().nullable().optional(),
	completed_at: z.string().nullable().optional()
});
export type Job = z.infer<typeof Job>;
/** A list of jobs, or one page of the API's answer. */
export const Jobs = z.union([z.array(Job), z.object({ jobs: z.array(Job) }).transform((o) => o.jobs)]);
/** The matrix as the check job writes it to GITHUB_OUTPUT (`{ include: [...] }`), or its list. */
export const Matrix = z.union([
	z.array(Target),
	z.object({ include: z.array(Target) }).transform((o) => o.include)
]);

export interface Scenario {
	test: Test;
	extra: ScenarioExtra;
}

/** One screen configuration: one CTRF report. */
export interface Configuration {
	/** Its folder, relative to the reports folder, with `/`. */
	dir: string;
	/** The top folder it came in (the job's artifact). */
	artifact: string;
	report?: CTRFReport;
	device?: DeviceExtra;
	scenarios: Scenario[];
	/** Why the report could not be read. */
	problem?: string;
}

export type Status = 'passed' | 'failed' | 'broken' | 'cancelled' | 'not run';

export interface JobResult {
	id: string;
	target?: Target;
	job?: Job;
	configurations: Configuration[];
	status: Status;
	/** Why a job that has no failed scenario still did not pass. */
	why?: string;
}

/** Every CTRF report under the folder. */
export function findReports(root: string): string[] {
	const found: string[] = [];
	const walk = (dir: string) => {
		for (const entry of readdirSync(dir, { withFileTypes: true })) {
			if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
			const path = join(dir, entry.name);
			if (entry.isDirectory()) walk(path);
			else if (entry.name === REPORT_FILE) found.push(path);
		}
	};
	if (existsSync(root)) walk(root);
	return found.sort();
}

export function readConfiguration(root: string, file: string): Configuration {
	const dir = posix(relative(root, join(file, '..'))) || '.';
	const artifact = dir.split('/')[0];
	try {
		// Not validated against the schema: a report with one odd field still says what ran. The
		// extras are what the comment relies on, and those are checked with zod.
		const report = parse(readFileSync(file, 'utf8'));
		if (!Array.isArray(report.results?.tests)) throw Error('it has no tests');
		const device = DeviceExtra.safeParse(report.results.environment?.extra);
		const scenarios = report.results.tests.map((test) => ({
			test,
			extra: ScenarioExtra.safeParse(test.extra ?? {}).data ?? { notes: [] }
		}));
		return {
			dir,
			artifact,
			report,
			scenarios,
			...(device.success
				? { device: device.data }
				: { problem: `The device's details do not follow the contract: ${device.error.issues[0]?.message}` })
		};
	} catch (error) {
		return { dir, artifact, scenarios: [], problem: `The report cannot be read: ${(error as Error).message.split('\n')[0]}` };
	}
}

/** A target's id from the folder its artifact came in: `report-<id>`. */
const fromArtifact = (artifact: string) => artifact.replace(/^report-/, '');

function status(target: Target | undefined, job: Job | undefined, configurations: Configuration[]): { status: Status; why?: string } {
	const conclusion = job?.conclusion ?? undefined;
	if (!configurations.length) {
		if (conclusion === 'cancelled') return { status: 'cancelled', why: 'cancelled before any check' };
		if (!job || !conclusion || conclusion === 'skipped')
			return { status: 'not run', why: job?.status && job.status !== 'completed' ? job.status.replace('_', ' ') : 'did not run' };
		return { status: 'broken', why: conclusion === 'success' ? 'left no report' : `stopped before any check (${conclusion})` };
	}
	if (configurations.some((c) => failedScenarios(c).length)) return { status: 'failed' };
	const unreadable = configurations.find((c) => c.problem);
	if (unreadable) return { status: 'broken', why: unreadable.problem };
	const expected = target?.kind === 'android' ? target.screens.length : 1;
	const unfinished = configurations.some((c) => c.device?.ended === undefined) || configurations.length < expected;
	if (unfinished) return conclusion === 'cancelled' ? { status: 'cancelled', why: 'cancelled' } : { status: 'broken', why: 'stopped early' };
	if (conclusion && conclusion !== 'success')
		return conclusion === 'cancelled' ? { status: 'cancelled', why: 'cancelled' } : { status: 'broken', why: `the job ended in ${conclusion}` };
	return { status: 'passed' };
}

/** Every job of the run: the matrix's order first, then any other job or report found. */
export function collect(root: string, input: { jobs?: Job[]; matrix?: Target[] } = {}): JobResult[] {
	const configurations = findReports(root).map((file) => readConfiguration(root, file));
	const byTarget = new Map<string, Configuration[]>();
	for (const c of configurations) {
		const id = c.device?.target ?? fromArtifact(c.artifact);
		byTarget.set(id, [...(byTarget.get(id) ?? []), c]);
	}
	const jobs = new Map<string, Job>();
	for (const job of input.jobs ?? [])
		if (job.name.startsWith(JOB_PREFIX)) jobs.set(job.name.slice(JOB_PREFIX.length), job);
	const targets = new Map((input.matrix ?? []).map((t) => [t.id, t]));
	const ids = [...targets.keys()];
	for (const id of [...jobs.keys(), ...byTarget.keys()].sort()) if (!ids.includes(id)) ids.push(id);
	return ids.map((id) => {
		const target = targets.get(id);
		const job = jobs.get(id);
		const own = (byTarget.get(id) ?? []).sort((a, b) => (a.device?.started ?? 0) - (b.device?.started ?? 0));
		return { id, target, job, configurations: own, ...status(target, job, own) };
	});
}

export function readJson<T>(file: string, schema: z.ZodType<T>, what: string): T {
	try {
		return schema.parse(JSON.parse(readFileSync(file, 'utf8')));
	} catch (error) {
		throw Error(`${what} (${file}) cannot be read: ${(error as Error).message.slice(0, 500)}`);
	}
}

/** Whether a scenario failed: `other` is how older reports kept a test cancelled with its parent. */
export const isFailure = (s: Scenario) => s.test.status === 'failed' || s.test.status === 'other';
export const failedScenarios = (c: Configuration) => c.scenarios.filter(isFailure);

/**
 * Where to watch a scenario: its own film or film part, or the configuration's film, opened two
 * seconds before it started. `path` is relative to the reports folder.
 */
export function filmOf(c: Configuration, s?: Scenario) {
	const file = s?.extra.film ?? c.device?.film;
	if (!file) return undefined;
	const at = s?.extra.filmAt;
	return {
		path: `${c.dir}/${file}`,
		seconds: at === undefined ? 0 : Math.max(0, Math.floor(at / 1000) - 2),
		label: at !== undefined && at >= 1000 ? `film at ${clock(at)}` : 'film'
	};
}

/** How many checks ran (passed or failed) across the run. */
export const checks = (jobs: JobResult[]) =>
	jobs.reduce(
		(n, j) => n + j.configurations.reduce((m, c) => m + c.scenarios.filter((s) => s.test.status === 'passed' || isFailure(s)).length, 0),
		0
	);
