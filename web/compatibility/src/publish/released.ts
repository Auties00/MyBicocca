// Whether main may be released, two ways.
//
// - `released`: on a push to main, whether a run of the full set started for a release (FULL_RELEASE_RUN,
//   config/selection.ts, "release" ticked) passed its gate (FULL_GATE) for this very commit, or for one with the same tree (a pull request's
//   head squashed or merged onto main unchanged). A pull request's run is only the small set, and so is a
//   push's own: neither stands for the full one. None found is no failure: nothing is released, and the run
//   says so. Run by src/cli/released.ts in web-app.yml's `full-set` job; the release job needs it.
// - `acceptance`: a release of a full set whose gate failed, started by hand on main (RELEASE_RUN, web-app.yml's
//   `release` and `accepted`). The run it names must be a finished full set, "release" ticked or not (an administrator
//   decides here), for this commit or its tree, its
//   build, report and gate must have run, the gate's only problem must be its failing targets (its verdict,
//   src/publish/gate.ts, from the run's `gate` artifact), and every one of them must be named.
//
// A run of the full set started on main for a release releases by itself after its own gate, and needs neither.
// The same commit or tree is also the same workflows: no branch's changed copy of them stands for main's.
//
// Environment: GITHUB_SHA, GITHUB_REPOSITORY, GH_TOKEN (`actions: read`, `contents: read`). The newest RUNS_LOOKED_AT finished runs started by hand are looked at.
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { FULL_GATE, FULL_RELEASE_RUN, FULL_RUN, FULL_WORKFLOW } from '../config/selection.ts';
import { messageOf } from '../errors.ts';
import { type GitHub, gitHub, runJobs } from './github.ts';

/** How many finished runs started by hand are looked at, newest first. */
export const RUNS_LOOKED_AT = 50;

/** What web-app.yml names the jobs a full set needs besides its targets' and its gate. */
export const BUILD_JOB = 'Check, test & build';
export const REPORT_JOB = 'Publish the compatibility report';

/** The gate's verdict as src/publish/gate.ts writes it: `failing`, only when they are all that is wrong. */
export const Verdict = z.object({ ok: z.boolean(), selection: z.string(), failing: z.array(z.string()), problems: z.array(z.string()) });

const Commit = z.object({ commit: z.object({ tree: z.object({ sha: z.string() }) }) });
const Run = z.object({ id: z.number(), head_sha: z.string(), created_at: z.string(), display_title: z.string().optional(), status: z.string().optional(), path: z.string().optional() });
const Runs = z.object({ workflow_runs: z.array(Run) });

export interface ReleasedOptions {
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
}

/** The trees of commits, each asked once. */
function trees(gh: GitHub) {
	const known = new Map<string, string>();
	return async (commit: string) => {
		let tree = known.get(commit);
		if (!tree) known.set(commit, (tree = (await gh.get(`/repos/${gh.repository}/commits/${commit}`, Commit)).commit.tree.sha));
		return tree;
	};
}

function context(options: ReleasedOptions) {
	const env = options.env ?? process.env;
	const sha = env.GITHUB_SHA;
	const gh = gitHub(env, options.fetcher);
	if (!sha || !gh) throw Error('GITHUB_SHA, GITHUB_REPOSITORY and GH_TOKEN are needed to look for the full set’s run');
	return { sha, gh, treeOf: trees(gh) };
}

/** Whether a full set passed for the commit or its tree, and the sentence that says which run, or why not. */
export async function released(options: ReleasedOptions = {}): Promise<{ ok: boolean; why: string }> {
	const { sha, gh, treeOf } = context(options);
	const tree = await treeOf(sha);
	const runs = await gh.get(
		`/repos/${gh.repository}/actions/workflows/${FULL_WORKFLOW}/runs?event=workflow_dispatch&status=completed&per_page=${RUNS_LOOKED_AT}`,
		Runs
	);
	const full = runs.workflow_runs.filter((r) => r.display_title === FULL_RELEASE_RUN).sort((a, b) => b.created_at.localeCompare(a.created_at));
	const seen: string[] = [];
	for (const run of full) {
		if (run.head_sha !== sha) {
			// A commit GitHub no longer has (a branch's, force-pushed away) is no match, and the rest are still looked at.
			const other = await treeOf(run.head_sha).catch((error: unknown) => {
				seen.push(`run ${run.id}: its commit ${run.head_sha.slice(0, 7)} could not be read (${messageOf(error)})`);
				return undefined;
			});
			if (other !== tree) continue;
		}
		const gate = (await runJobs(gh, String(run.id))).find((j) => j.name === FULL_GATE);
		const same = run.head_sha === sha ? 'this commit' : `${run.head_sha.slice(0, 7)}, the same tree`;
		if (gate?.conclusion === 'success') return { ok: true, why: `The full set passed in run ${run.id}, for ${same}` };
		seen.push(`run ${run.id} (${same}): its gate ${gate ? (gate.conclusion ?? gate.status) : 'is missing'}`);
	}
	return {
		ok: false,
		why:
			`No run of the full set for a release passed its gate for ${sha.slice(0, 7)} or its tree ${tree.slice(0, 7)}` +
			(seen.length ? ` (${seen.join('; ')})` : '') +
			': start “Full compatibility test” by hand on this commit with “release” ticked, which releases once its gate passes; or, its gate failed for known faults only, release it with them named (release, accepted)'
	};
}

export interface AcceptanceOptions extends ReleasedOptions {
	/** The full set's run id (web-app.yml's `release`). */
	run: string;
	/** The targets whose failure is accepted, comma- or space-separated (web-app.yml's `accepted`). */
	named: string;
	/** The full set's gate verdict, downloaded from its run (`gate.json`). */
	verdict: string;
}

/**
 * Whether a finished full set may be released although its gate failed: it is a full set's run for this commit
 * or its tree, its build, report and gate ran to the end, the gate failed for its targets only, and every one
 * of them is named. A full set whose gate passed is released too, with nothing to accept.
 */
export async function acceptance(options: AcceptanceOptions): Promise<{ ok: boolean; why: string }> {
	const { sha, gh, treeOf } = context(options);
	const titles: readonly string[] = [FULL_RUN, FULL_RELEASE_RUN];
	if (!/^\d+$/.test(options.run)) return { ok: false, why: `The run to release is “${options.run}”, not a run id` };
	const run = await gh.get(`/repos/${gh.repository}/actions/runs/${options.run}`, Run);
	// A title can be given to any workflow's run; its file cannot.
	if (!titles.includes(run.display_title ?? '') || run.path?.split('@')[0] !== `.github/workflows/${FULL_WORKFLOW}`)
		return { ok: false, why: `Run ${run.id} is “${run.display_title ?? 'untitled'}” of ${run.path ?? 'no workflow'}, not a run of the full set (${FULL_RUN})` };
	if (run.status !== 'completed') return { ok: false, why: `Run ${run.id} is still ${run.status ?? 'running'}: release it once it has finished` };
	if (run.head_sha !== sha && (await treeOf(run.head_sha)) !== (await treeOf(sha)))
		return { ok: false, why: `Run ${run.id} tested ${run.head_sha.slice(0, 7)}, which is neither this commit (${sha.slice(0, 7)}) nor of its tree` };
	const jobs = await runJobs(gh, String(run.id));
	for (const name of [BUILD_JOB, REPORT_JOB]) {
		const job = jobs.find((j) => j.name === name);
		if (job?.conclusion !== 'success') return { ok: false, why: `Run ${run.id}’s “${name}” ${job ? `ended ${job.conclusion ?? job.status}` : 'is missing'}: more than its targets went wrong` };
	}
	const gate = jobs.find((j) => j.name === FULL_GATE);
	if (gate?.conclusion === 'success') return { ok: true, why: `The full set passed in run ${run.id}: nothing to accept` };
	if (gate?.conclusion !== 'failure') return { ok: false, why: `Run ${run.id}’s gate ${gate ? `ended ${gate.conclusion ?? gate.status}` : 'is missing'}: it judged no target` };
	if (!existsSync(options.verdict)) return { ok: false, why: `Run ${run.id}’s gate left no verdict: it failed before it judged its targets` };
	const verdict = Verdict.parse(JSON.parse(readFileSync(options.verdict, 'utf8')));
	if (verdict.selection !== 'all') return { ok: false, why: `Run ${run.id}’s gate judged the ${verdict.selection} set, not the full set` };
	if (!verdict.failing.length)
		return { ok: false, why: `Run ${run.id}’s gate failed for more than its targets: ${verdict.problems.join('; ') || 'no problem was named'}` };
	const { ok, why } = accepted(verdict.failing.join(','), options.named);
	return { ok, why: ok ? `${why} (run ${run.id})` : why };
}

/**
 * Whether a full set whose gate failed may be released with its failures named by an administrator (comma-separated
 * ids, `failing` as the gate gave them): every failing target must be named. A gate that failed for anything
 * but its targets names none, and so is never accepted.
 */
export function accepted(failing: string, named: string): { ok: boolean; why: string } {
	const ids = failing.split(',').map((id) => id.trim()).filter(Boolean);
	if (!ids.length) return { ok: false, why: 'The full set’s gate failed without naming a failing target: nothing can be accepted' };
	const given = new Set(named.split(/[\s,]+/).filter(Boolean));
	const left = ids.filter((id) => !given.has(id));
	if (left.length) return { ok: false, why: `The full set’s gate failed for targets the release does not name: ${left.join(', ')}` };
	return { ok: true, why: `Released with the full set’s failures named: ${ids.join(', ')}` };
}
