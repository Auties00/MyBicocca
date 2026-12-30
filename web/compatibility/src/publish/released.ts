// Whether main may be released although a target failed.
//
// Main is released by itself once its push's run passed its gate (web-app.yml's `release`): every target passed for
// these very files, in that run or in an earlier one (src/publish/earlier.ts). `acceptance` is the other way: an
// administrator starts a short run by hand on main (web-app.yml's `release` and `accepted`) that names a finished run and
// the targets whose failure is accepted. That run must have tested the very files of this commit, its build,
// report and gate must have run, the gate's only problem must be its failing targets (its verdict,
// src/publish/gate.ts, from the run's `gate` artifact), and every one of them must be named; of a pull request's run
// also the targets with a known red (config/known.ts), which it passed in spite of it. Run by src/cli/released.ts.
//
// The same files are also the same workflows: no branch's changed copy of them stands for main's.
//
// Environment: GITHUB_SHA, GITHUB_REPOSITORY, GH_TOKEN (`actions: read`, `contents: read`).
import { existsSync, readFileSync } from 'node:fs';
import { z } from 'zod';
import { Run, WORKFLOW, filesOf, testedBy } from './earlier.ts';
import { gitHub, runJobs } from './github.ts';

/** What web-app.yml names the jobs a release asks for besides the targets'. */
export const BUILD_JOB = 'Check, test & build';
export const REPORT_JOB = 'Publish the compatibility report';
export const GATE_JOB = 'Web compatibility gate';

/** The gate's verdict as src/publish/gate.ts writes it: `failing`, only when they are all that is wrong. */
export const Verdict = z.object({ ok: z.boolean(), failing: z.array(z.string()), known: z.array(z.string()), problems: z.array(z.string()) });

export interface AcceptanceOptions {
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
	/** The id of the run to release (web-app.yml's `release`). */
	run: string;
	/** The targets whose failure is accepted, comma- or space-separated (web-app.yml's `accepted`). */
	named: string;
	/** That run's gate verdict, downloaded from it (`gate.json`). */
	verdict: string;
}

/** Whether a finished run may be released with the failures named, and the sentence that says why, or why not. */
export async function acceptance(options: AcceptanceOptions): Promise<{ ok: boolean; why: string }> {
	const env = options.env ?? process.env;
	const sha = env.GITHUB_SHA;
	const gh = gitHub(env, options.fetcher);
	if (!sha || !gh) throw Error('GITHUB_SHA, GITHUB_REPOSITORY and GH_TOKEN are needed to look at the run to release');
	const no = (why: string) => ({ ok: false, why });
	if (!/^\d+$/.test(options.run)) return no(`The run to release is “${options.run}”, not a run id`);
	const run = await gh.get(`/repos/${gh.repository}/actions/runs/${options.run}`, Run);
	const tested = await testedBy(gh, run);
	if (run.path?.split('@')[0] !== `.github/workflows/${WORKFLOW}` || !tested) return no(`Run ${run.id} is one of ${run.path ?? 'no workflow'}, not a run of the compatibility matrix`);
	if (run.status !== 'completed') return no(`Run ${run.id} is still ${run.status ?? 'running'}: release it once it has finished`);
	const files = await filesOf(gh, [sha, tested]);
	if (!files.has(sha) || files.get(sha) !== files.get(tested)) return no(`Run ${run.id} tested ${tested.slice(0, 7)}, whose files of the web app are not those of this commit (${sha.slice(0, 7)})`);
	const jobs = await runJobs(gh, String(run.id));
	const ended = (name: string) => {
		const job = jobs.find((j) => j.name === name);
		return job ? `ended ${job.conclusion ?? job.status}` : 'is missing';
	};
	for (const name of [BUILD_JOB, REPORT_JOB]) if (ended(name) !== 'ended success') return no(`Run ${run.id}’s “${name}” ${ended(name)}: more than its targets went wrong`);
	if (!['ended success', 'ended failure'].includes(ended(GATE_JOB))) return no(`Run ${run.id}’s gate ${ended(GATE_JOB)}: it judged no target`);
	if (!existsSync(options.verdict)) return no(`Run ${run.id}’s gate left no verdict: it failed before it judged its targets`);
	const verdict = Verdict.parse(JSON.parse(readFileSync(options.verdict, 'utf8')));
	if (verdict.ok !== (ended(GATE_JOB) === 'ended success')) return no(`Run ${run.id}’s gate ${ended(GATE_JOB)}, which its verdict does not say`);
	if (!verdict.ok && !verdict.failing.length) return no(`Run ${run.id}’s gate failed for more than its targets: ${verdict.problems.join('; ') || 'no problem was named'}`);
	const toName = [...new Set([...verdict.failing, ...verdict.known])];
	const given = new Set(options.named.split(/[\s,]+/).filter(Boolean));
	const left = toName.filter((id) => !given.has(id));
	if (left.length) return no(`Run ${run.id} failed, or passed only as known, for targets the release does not name: ${left.join(', ')}`);
	return { ok: true, why: toName.length ? `Released with these failures accepted: ${toName.join(', ')} (run ${run.id})` : `Every target passed in run ${run.id}: nothing to accept` };
}
