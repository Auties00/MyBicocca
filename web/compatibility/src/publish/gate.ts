// Whether the compatibility run passes.
// - Every target of the matrix (all of them, from src/config/matrix.ts) must have a job that
//   succeeded, except report-only targets (Beta channels) and targets whose quarantine still holds by
//   config's own rule (`expired`: it holds through its expiry day, UTC). An expired quarantine fails
//   here, where the matrix only warns. A target with no job fails, and a whole
//   group (config/groups.ts) with no job is named, and a job that passed without leaving its results
//   (`reported`, artifacts.ts) does not count: the gate never passes on what it did not see. A
//   target run in parts (config/parts.ts) needs a job of each that succeeded, and is counted once.
// - A target an earlier run passed with the very same files has its job there (MYBICOCCA_EARLIER,
//   src/publish/earlier.ts); the summary says how many, and in which runs.
// - The verdict, for a release with failures accepted (src/publish/released.ts), goes to
//   the file `verdict` names: the failing targets, only when they are the gate's only problem, and in a pull request's run
//   (MYBICOCCA_KNOWN) the targets with a known red (config/known.ts), which such a run passes in spite of it.
// - A target's own result is its job's. The report job (src/publish/run.ts) judges nothing: when it
//   fails, the pull request's page is not brought up to date, but the gate stands on the targets' jobs.
//
// Run by src/cli/gate.ts. Environment: GITHUB_REPOSITORY, GITHUB_RUN_ID and GH_TOKEN (the run's
// jobs and artifacts, `actions: read`, unless a jobs file is given), MYBICOCCA_EARLIER and MYBICOCCA_KNOWN.
import { writeFileSync } from 'node:fs';
import * as core from '@actions/core';
import { GROUPS, groupOf, jobsByTarget } from '../config/groups.ts';
import { provider } from '../config/runners.ts';
import { countsKnown, hasKnown } from '../config/known.ts';
import { targets as matrixTargets } from '../config/matrix.ts';
import { wholes } from '../config/parts.ts';
import type { Target } from '../config/schema.ts';
import type { GateVerdict } from '../contracts/gate.ts';
import { reported, reportArtifacts } from './artifacts.ts';
import { earlierOf, untested, withEarlier } from './earlier.ts';
import { type Job, gitHub, runJobs } from './github.ts';
import { Jobs, readJson } from './load.ts';
import { type Outcome, day, holds, verdict } from './verdict.ts';

export { day, holds, verdict };

export function judge(targets: readonly Target[], jobs: Job[], today = day(new Date())) {
	const byId = jobsByTarget(jobs);
	const verdicts = targets.map((t) => {
		const job = byId.get(t.id);
		// Not run in any wave: no result, and so no pass.
		if (job && provider.neverRan(job)) return verdict(t, 'not run (no machine took it)', today);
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
	/** The run's jobs as GitHub's API lists them, taken at their word; without it, they and their artifacts are asked of GitHub. */
	jobs?: string;
	targets?: readonly Target[];
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
	today?: string;
	/** Where the verdict is written (`GateVerdict`, src/contracts/gate.ts), for a release with failures named. */
	verdict?: string;
}

export async function gate(options: GateOptions = {}) {
	const env = options.env ?? process.env;
	const gh = gitHub(env, options.fetcher);
	let jobs: Job[];
	if (options.jobs) jobs = readJson(options.jobs, Jobs, 'The run’s jobs');
	else if (gh && env.GITHUB_RUN_ID) jobs = reported(await runJobs(gh, env.GITHUB_RUN_ID), await reportArtifacts(gh, env.GITHUB_RUN_ID));
	else throw Error('The run’s jobs were not given, and cannot be asked of GitHub without GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID');
	const targets = options.targets ?? matrixTargets;
	const earlier = earlierOf(env);
	const { passed, verdicts, failing, missingGroups } = judge(targets, withEarlier(jobs, earlier, targets), options.today);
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
	const known = countsKnown(env) ? wholes(targets.filter((t) => hasKnown(t))) : [];
	const judged: GateVerdict = { ok, failing: named, known, problems };
	if (options.verdict) writeFileSync(options.verdict, JSON.stringify(judged, null, '\t') + '\n');
	/** The targets of which a job ended so. */
	const some = (...outcomes: Outcome[]) => wholes(verdicts.filter((v) => outcomes.includes(v.outcome))).length;
	const all = wholes(verdicts).length;
	const before = all - wholes(untested(targets, earlier)).length;
	const lines = [
		`### Compatibility gate: ${ok ? 'passed' : 'failed'}`,
		'',
		`${all - some('failed', 'quarantined', 'report-only', 'expired')} of ${all} targets passed` +
			` · ${some('quarantined')} quarantined` +
			` · ${some('report-only')} report only`,
		'',
		...(before ? [`${before} of them passed before, with the same files of the web app, and did not run again (${earlier.map((e) => `run ${e.run}`).join(', ')}).`, ''] : []),
		...problems.map((p) => `- **${p.replace(/[<>]/g, '')}**`),
		...verdicts.filter((v) => v.outcome !== 'passed').map((v) => `- ${v.outcome}: ${v.message.replace(/[<>]/g, '')}`)
	];
	if (env.GITHUB_STEP_SUMMARY) await core.summary.addRaw(lines.join('\n'), true).write();
	if (!ok) core.setFailed(problems.join('\n'));
	else core.info('Every target passed (or is quarantined or report only).');
	return judged;
}
