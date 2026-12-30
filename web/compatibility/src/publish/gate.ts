// Whether the compatibility run passes.
// - Every target of the matrix (all of them, from src/config/matrix.ts) must have a job that
//   succeeded, except report-only targets (Beta channels) and targets whose quarantine still holds by
//   config's own rule (`expired`: it holds through its expiry day, UTC). An expired quarantine fails
//   here, where the matrix only warns. A target with no job in the run fails, and a whole
//   group (config/groups.ts) with no job is named: the gate never passes on what it did not see. A
//   target run in parts (config/parts.ts) needs a job of each that succeeded, and is counted once.
// - A run of the small set (MYBICOCCA_SELECTION, config/selection.ts) is judged by its own
//   targets, and the summary names every target it did not run. The small set is the one of the matrix's
//   day (MYBICOCCA_SMALL_DAY), not the gate's: a device whose two weeks end meanwhile is still judged.
// - The verdict, for a release of a full set with its failures named (src/publish/released.ts), goes to
//   the file `verdict` names: the failing targets only when they are the gate's only problem.
// - A target's own result is its job's. The report job (src/publish/run.ts) judges nothing: when it
//   fails, the pull request's page is not brought up to date, but the gate stands on the targets' jobs.
//
// Run by src/cli/gate.ts. Environment: GITHUB_REPOSITORY, GITHUB_RUN_ID and GH_TOKEN (the run's
// jobs, `actions: read`, unless a jobs file is given), MYBICOCCA_SELECTION and MYBICOCCA_SMALL_DAY.
import { writeFileSync } from 'node:fs';
import * as core from '@actions/core';
import { GROUPS, groupOf, jobsByTarget } from '../config/groups.ts';
import { provider } from '../config/runners.ts';
import { targets as matrixTargets } from '../config/matrix.ts';
import { wholes } from '../config/parts.ts';
import { expired } from '../config/quarantine.ts';
import type { Target } from '../config/schema.ts';
import { dayOf, leftOut, select, selectionOf } from '../config/selection.ts';
import { type Job, gitHub, runJobs } from './github.ts';
import { Jobs, readJson } from './load.ts';

export type Outcome = 'passed' | 'failed' | 'quarantined' | 'report-only' | 'expired';

export interface Verdict {
	id: string;
	/** The job's conclusion, or `missing` when the run has no job for the target. */
	conclusion: string;
	outcome: Outcome;
	message: string;
}

/** `YYYY-MM-DD` in UTC. */
export const day = (date: Date) => date.toISOString().slice(0, 10);

/** Whether a target's quarantine holds on a day, by config's rule. */
export const holds = (target: Pick<Target, 'quarantine'>, today: string) => !!target.quarantine && !expired(target.quarantine, today);

/** How the gate counts a target whose job ended so. */
export function verdict(target: Target, conclusion: string, today: string): Verdict {
	const { id, quarantine } = target;
	if (conclusion === 'success') return { id, conclusion, outcome: 'passed', message: `${id} passed` };
	if (target.reportOnly) return { id, conclusion, outcome: 'report-only', message: `${id} ${conclusion}: report only, never fails the gate` };
	if (quarantine && holds(target, today))
		return { id, conclusion, outcome: 'quarantined', message: `${id} ${conclusion}: quarantined until ${quarantine.expires}: ${quarantine.reason} (${quarantine.issue})` };
	if (quarantine) return { id, conclusion, outcome: 'expired', message: `${id} ${conclusion}: its quarantine expired on ${quarantine.expires} (${quarantine.issue})` };
	return { id, conclusion, outcome: 'failed', message: `${id} ${conclusion}` };
}

export function judge(targets: readonly Target[], jobs: Job[], today = day(new Date())) {
	const byId = jobsByTarget(jobs);
	const verdicts = targets.map((t) => {
		const job = byId.get(t.id);
		// Not run in any wave: no result, and so no pass.
		if (job && provider.neverRan(job)) return verdict(t, 'not run (no runner took it)', today);
		return verdict(t, job ? (job.conclusion ?? job.status ?? 'unfinished') : 'missing', today);
	});
	// A group that never ran at all (the job calling it failed, or was not in the workflow).
	const missingGroups = GROUPS.filter((g) => {
		const own = targets.filter((t) => groupOf(t) === g);
		return own.length > 0 && own.every((t) => !byId.has(t.id));
	});
	const failing = verdicts.filter((v) => v.outcome === 'failed' || v.outcome === 'expired');
	return { passed: failing.length === 0 && targets.length > 0, verdicts, failing, missingGroups };
}

export interface GateOptions {
	/** The run's jobs as GitHub's API lists them; without it, they are asked of GitHub. */
	jobs?: string;
	targets?: readonly Target[];
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
	today?: string;
	/** Where the verdict is written (`Verdict` of src/publish/released.ts), for a release with failures named. */
	verdict?: string;
}

/** The pull request on GitHub (PULL_REQUEST_URL), whose bot comment links its checks page; or none. */
const pullRequest = (env: NodeJS.ProcessEnv) => {
	const url = env.PULL_REQUEST_URL ?? '';
	return /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url) ? url : undefined;
};

export async function gate(options: GateOptions = {}) {
	const env = options.env ?? process.env;
	const gh = gitHub(env, options.fetcher);
	let jobs: Job[];
	if (options.jobs) jobs = readJson(options.jobs, Jobs, 'The run’s jobs');
	else if (gh && env.GITHUB_RUN_ID) jobs = await runJobs(gh, env.GITHUB_RUN_ID);
	else throw Error('The run’s jobs were not given, and cannot be asked of GitHub without GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID');
	const selection = selectionOf(env);
	const { targets, left, total } = select(options.targets ?? matrixTargets, selection, dayOf(env));
	const { passed, verdicts, failing, missingGroups } = judge(targets, jobs, options.today);
	const problems: string[] = [];
	for (const v of verdicts) {
		if (v.outcome === 'quarantined') core.warning(v.message, { title: 'Quarantined' });
		else if (v.outcome === 'report-only') core.notice(v.message, { title: 'Report only' });
		else if (v.outcome === 'expired') core.error(v.message, { title: 'Quarantine expired' });
	}
	for (const g of missingGroups) problems.push(`The group ${g} has no job in this run`);
	if (!targets.length) problems.push('The matrix has no targets: nothing to judge');
	const targetsFailed = !passed && failing.length ? `${wholes(failing).length} targets did not pass: ${failing.map((v) => `${v.id} (${v.conclusion})`).join(', ')}` : undefined;
	if (targetsFailed) problems.push(targetsFailed);

	const ok = problems.length === 0;
	// The failing targets, only when they are all that is wrong: a release may name them, never anything else.
	const others = problems.filter((p) => p !== targetsFailed);
	const named = targetsFailed && !others.length ? wholes(failing) : [];
	if (options.verdict) writeFileSync(options.verdict, JSON.stringify({ ok, selection, failing: named, problems }, null, '\t') + '\n');
	/** The targets of which a job ended so. */
	const some = (...outcomes: Outcome[]) => wholes(verdicts.filter((v) => outcomes.includes(v.outcome))).length;
	const all = wholes(verdicts).length;
	const lines = [
		`### Compatibility gate: ${ok ? 'passed' : 'failed'}`,
		'',
		`${all - some('failed', 'quarantined', 'report-only', 'expired')} of ${all} targets passed` +
			` · ${some('quarantined')} quarantined` +
			` · ${some('report-only')} report only`,
		'',
		// What the small set left out is the checks page's to list (its table); here one sentence, and the link.
		...(left.length ? [`${leftOut(left, total)}${pullRequest(env) ? `: the checks page lists them, linked from [the pull request](${pullRequest(env)})` : ''}.`, ''] : []),
		...problems.map((p) => `- **${p.replace(/[<>]/g, '')}**`),
		...verdicts.filter((v) => v.outcome !== 'passed').map((v) => `- ${v.outcome}: ${v.message.replace(/[<>]/g, '')}`)
	];
	if (env.GITHUB_STEP_SUMMARY) await core.summary.addRaw(lines.join('\n'), true).write();
	if (!ok) core.setFailed(problems.join('\n'));
	else core.info(`${left.length ? `${leftOut(left, total)}. ` : ''}Every target passed (or is quarantined or report only).`);
	return { ok, problems, failing: named };
}
