// What earlier runs of web-app.yml passed with the very same files (config/webFiles.ts), so that no run
// tests them again for nothing: a tested pull request merged, one opened again, a push that changed only
// the Android app.
//
// - `earlierRuns` looks for them, once in a run, as the matrix is written (cli/matrix.ts). The commit a run tested
//   is GitHub's own word (`referenced_workflows`: for a pull request the merge GitHub made, not its head), and
//   so are its jobs: nothing a run says of itself counts, but which merge it tested, where GitHub names the branch's
//   commit alone (`testedBy`).
// - A target counts as tested when its job passed and left its results, or ended as one the gate asks nothing of (report only,
//   quarantined). One with a known red (config/known.ts) counts for pull requests alone, and
//   while the red's end date holds: a pull request's run passes in spite of it, and main then tests the target itself.
// - What was found travels to the start of the report, the report and the gate as MYBICOCCA_EARLIER (the check job's output `earlier`),
//   so that all of them judge by the same: `withEarlier` puts those jobs beside the run's own.
//
// Runs of the last EARLIER_DAYS count: their results are still there for the page (web-compatibility-group.yml
// keeps them 14 days). A target whose browser the files do not fix (`fetched`) counts for a day only: a newer release
// may be out since.
import { z } from 'zod';
import { groupOf, jobName, jobsByTarget } from '../config/groups.ts';
import { hasKnown, knownHolds } from '../config/known.ts';
import { provider } from '../config/runners.ts';
import type { Target } from '../config/schema.ts';
import { PICTURES, SAME_FILES } from '../config/webFiles.ts';
import { NO_REPORT, reported, reportArtifacts } from './artifacts.ts';
import { type GitHub, type Job, runJobs } from './github.ts';
import type { DeviceRow, Report } from './page/model.ts';
import { day, verdict } from './verdict.ts';

/** The workflow whose runs count, and the one it calls for its targets, by which GitHub says what a run tested. */
export const WORKFLOW = 'web-app.yml';
const CALLED = '/.github/workflows/web-compatibility-group.yml@';

/** How old a run may be, and how many are looked at, newest first. */
export const EARLIER_DAYS = 12;
const PAGES = 4;
const PER_PAGE = 50;
/** Commits asked of GitHub in one question: each is as many objects as SAME_FILES has. */
const COMMITS = 10;

export const Earlier = z.object({
	run: z.string(),
	attempt: z.string(),
	/** The commit it ran for: a pull request's head. */
	sha: z.string(),
	/** The targets' jobs that count, by id, and how each ended. */
	targets: z.record(z.string(), z.string())
});
export type Earlier = z.infer<typeof Earlier>;

export const Run = z.object({
	id: z.number(),
	run_attempt: z.number().default(1),
	head_sha: z.string(),
	event: z.string().optional(),
	created_at: z.string(),
	status: z.string().nullable().optional(),
	path: z.string().optional(),
	referenced_workflows: z.array(z.object({ path: z.string(), sha: z.string() })).nullable().optional()
});
export type Run = z.infer<typeof Run>;

/** The commit a run is for, as GitHub says; undefined for a run that calls no targets. */
const testedCommit = (run: Pick<Run, 'referenced_workflows'>) => run.referenced_workflows?.find((w) => w.path.includes(CALLED))?.sha;

/** The job of a run started on a pull request's branch that tested the branch merged with its base; the merge's name follows (web-app.yml). */
export const MERGED_JOB = 'Tested merged with its base: ';

/**
 * The commit whose files a run tested. For a run started on a pull request's branch (screenshots.yml) that is the merge
 * it names, when GitHub still has it as the merge of the run's own commit; undefined when nothing tells.
 */
export async function testedBy(gh: GitHub, run: Run): Promise<string | undefined> {
	const commit = testedCommit(run);
	if (!commit || run.event !== 'workflow_dispatch') return commit;
	const merged = (await runJobs(gh, String(run.id))).find((j) => j.name.startsWith(MERGED_JOB) && j.conclusion !== 'skipped');
	if (!merged) return commit;
	const merge = merged.name.slice(MERGED_JOB.length);
	if (!/^[0-9a-f]{40}$/.test(merge)) return undefined;
	try {
		const { parents } = await gh.get(`/repos/${gh.repository}/git/commits/${merge}`, z.object({ parents: z.array(z.object({ sha: z.string() })) }));
		return parents.length === 2 && parents[1]!.sha === commit ? merge : undefined;
	} catch {
		// GitHub no longer has the merge, or does not answer: the targets are tested again.
		return undefined;
	}
}

const Objects = z.object({
	data: z.object({ repository: z.record(z.string(), z.object({ oid: z.string(), entries: z.array(z.object({ name: z.string(), oid: z.string() })).optional() }).nullable()) })
});

/** The folders on the way down to the pictures, which are compared entry by entry; every other of SAME_FILES as a whole. */
const OPENED = [...new Set(PICTURES.flatMap((p) => p.split('/').map((_, i, all) => all.slice(0, i).join('/'))))].filter((folder) => SAME_FILES.some((file) => `${folder}/`.startsWith(`${file}/`)));
const COMPARED = [...SAME_FILES.filter((file) => !OPENED.includes(file)), ...OPENED];

/**
 * The files of commits (SAME_FILES), as one text each that two commits share exactly when every file and folder
 * is the same in both, the pictures of the app's screens aside (PICTURES). A commit GitHub no longer has is left out.
 */
export async function filesOf(gh: Pick<GitHub, 'post' | 'repository'>, commits: readonly string[]): Promise<Map<string, string>> {
	const [owner, name] = gh.repository.split('/');
	const found = new Map<string, string>();
	const todo = [...new Set(commits)].filter((sha) => /^[0-9a-f]{40}$/.test(sha));
	for (let at = 0; at < todo.length; at += COMMITS) {
		const some = todo.slice(at, at + COMMITS);
		const asked = some.flatMap((sha, c) => [`c${c}: object(expression: "${sha}") { oid }`, ...COMPARED.map((file, f) => `c${c}f${f}: object(expression: "${sha}:${file}") { oid ${OPENED.includes(file) ? '... on Tree { entries { name oid } } ' : ''}}`)]);
		const query = `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${asked.join(' ')} } }`;
		const answer = await gh.post('/graphql', { query, variables: { owner, name } });
		if (answer.status !== 200) throw Error(`GitHub answered ${answer.status} to which files the commits have`);
		const { repository } = Objects.parse(JSON.parse(answer.text)).data;
		for (const [c, sha] of some.entries()) {
			if (!repository[`c${c}`]) continue;
			const lines = COMPARED.flatMap((file, f) => {
				const object = repository[`c${c}f${f}`];
				if (!object || !OPENED.includes(file)) return [`${file} ${object?.oid ?? 'none'}`];
				if (!object.entries) throw Error(`GitHub did not say what ${file} holds`);
				return object.entries.map((e) => ({ path: `${file}/${e.name}`, oid: e.oid })).filter((e) => !OPENED.includes(e.path) && !PICTURES.includes(e.path)).map((e) => `${e.path} ${e.oid}`);
			});
			found.set(sha, lines.join('\n'));
		}
	}
	return found;
}

/** How long a pass counts for a browser that was fetched: as old as the first results of one long run may be at its end. */
const FETCHED_HOURS = 24;

/**
 * Whether a target runs whatever release its browser is at: the current and Beta desktop ones come from their makers or with
 * the runner's image. The older releases and Android's are pinned, and iOS's come with the version the target names.
 */
export const fetched = (target: Pick<Target, 'kind'>) => target.kind === 'desktop' || target.kind === 'sweep' || target.kind === 'other';

/** Whether a target's job of an earlier run stands for it: it passed, or the gate asks nothing of how it ended. */
function counts(target: Target, job: Job, now: Date): boolean {
	if (!job.conclusion || job.conclusion === 'cancelled' || job.conclusion === 'skipped' || job.conclusion === NO_REPORT || provider.neverRan(job)) return false;
	if (fetched(target) && !(job.completed_at && now.getTime() - Date.parse(job.completed_at) <= FETCHED_HOURS * 3_600_000)) return false;
	const { outcome } = verdict(target, job.conclusion, day(now));
	return outcome !== 'failed' && outcome !== 'expired';
}

export interface EarlierOptions {
	targets: readonly Target[];
	/** The commit this run tests: for a pull request its merge with the base, not always GITHUB_SHA (cli/matrix.ts). */
	sha: string;
	/** This run's id: it is not its own earlier one. */
	run: string;
	/** Whether known reds count in this run (MYBICOCCA_KNOWN): a pull request's. */
	known: boolean;
	now?: Date;
}

/** The runs whose targets stand for this run's: each target in the newest that has it. */
export async function earlierRuns(gh: GitHub, { targets, sha, run: own, known, now = new Date() }: EarlierOptions): Promise<Earlier[]> {
	const since = new Date(now.getTime() - EARLIER_DAYS * 86_400_000).toISOString().slice(0, 10);
	const runs: Run[] = [];
	for (let page = 1; page <= PAGES; page++) {
		const { workflow_runs: some } = await gh.get(
			`/repos/${gh.repository}/actions/workflows/${WORKFLOW}/runs?created=%3E%3D${since}&per_page=${PER_PAGE}&page=${page}`,
			z.object({ workflow_runs: z.array(Run) })
		);
		runs.push(...some);
		if (some.length < PER_PAGE) break;
	}
	const others: { run: Run; tested: string }[] = [];
	for (const run of runs.filter((r) => String(r.id) !== own).sort((a, b) => b.id - a.id)) {
		const tested = await testedBy(gh, run);
		if (tested) others.push({ run, tested });
	}
	const files = await filesOf(gh, [sha, ...others.map((o) => o.tested)]);
	const mine = files.get(sha);
	if (!mine) return [];
	const left = new Map(targets.filter((t) => !hasKnown(t) || (known && knownHolds(t, day(now)))).map((t) => [t.id, t]));
	const found: Earlier[] = [];
	for (const { run, tested } of others) {
		if (!left.size) break;
		if (files.get(tested) !== mine) continue;
		const jobs = jobsByTarget(reported(await runJobs(gh, String(run.id)), await reportArtifacts(gh, String(run.id))));
		const standing = [...left.values()].flatMap((t) => {
			const job = jobs.get(t.id);
			return job && counts(t, job, now) ? [[t.id, job.conclusion!] as const] : [];
		});
		if (!standing.length) continue;
		for (const [id] of standing) left.delete(id);
		found.push({ run: String(run.id), attempt: String(run.run_attempt), sha: run.head_sha, targets: Object.fromEntries(standing) });
	}
	return found;
}

/** What the matrix found (MYBICOCCA_EARLIER); nothing when it is not set. */
export const earlierOf = (env: NodeJS.ProcessEnv): Earlier[] => (env.MYBICOCCA_EARLIER ? z.array(Earlier).parse(JSON.parse(env.MYBICOCCA_EARLIER)) : []);

/** The targets no earlier run stands for: those this run has jobs for. */
export function untested(targets: readonly Target[], earlier: readonly Earlier[]) {
	return targets.filter((t) => !earlier.some((e) => Object.hasOwn(e.targets, t.id)));
}

/** The run's jobs, and beside them those of earlier runs for the targets it has none of its own for. */
export function withEarlier(jobs: readonly Job[], earlier: readonly Earlier[], targets: readonly Target[], server = 'https://github.com', repository = ''): Job[] {
	const own = jobsByTarget(jobs);
	return [
		...jobs,
		...earlier.flatMap((e) =>
			targets
				.filter((t) => Object.hasOwn(e.targets, t.id) && !own.has(t.id))
				.map((t): Job => ({
					name: jobName(groupOf(t), t.id),
					status: 'completed',
					conclusion: e.targets[t.id],
					runner_name: `run ${e.run}`,
					html_url: `${server}/${repository}/actions/runs/${e.run}/attempts/${e.attempt}`
				}))
		)
	];
}

/** A device of the report that did not run again, and the run its results are from. */
export type Reused = DeviceRow & { reused?: Pick<Earlier, 'run' | 'attempt' | 'sha'> };

/** Marks the report's devices that this run has no job of its own for with the earlier run their results are from. */
export function markReused(report: Report, earlier: readonly Earlier[], jobs: readonly Job[] = []) {
	const own = jobsByTarget(jobs);
	for (const { run, attempt, sha, targets } of earlier)
		for (const device of report.devices as Reused[]) if (Object.hasOwn(targets, device.id) && !own.has(device.id)) device.reused = { run, attempt, sha };
}
