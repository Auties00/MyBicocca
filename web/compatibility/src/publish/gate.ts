// Whether the compatibility run passes.
// - Every target of the matrix (all of them, from src/config/matrix.ts) must have a job that
//   succeeded, except report-only targets (Beta channels) and targets whose quarantine still holds by
//   config's own rule (`expired`: it holds through its expiry day, UTC). An expired quarantine fails
//   here, where the matrix only warns. A target with no job in the run fails, and a whole system
//   group with no job is named: the gate never passes on what it did not see.
// - On a pull request, every page that looks different from main's must be approved: ticked in the
//   bot's sticky comment written by the same run (src/publish/visual.ts). The changed pages come from
//   `visual.json`, which the report job writes and the gate job downloads; without it, or when it
//   says the comparison failed, the gate fails.
//
// Approving a page is ticking its box in the bot's comment, then re-running this job: a re-run keeps
// the pull request's context, reads the ticks again and updates the required check. Once the
// `issue_comment: edited` workflow is on the default branch, src/publish/approve.ts re-runs it on
// each edit of the bot's comment by someone with write access.
//
// Usage: node src/publish/gate.ts <jobs.json> [--visual <visual.json>]
//   jobs.json  the run's jobs (`gh api --paginate .../jobs --jq '.jobs[]' | jq -s .`)
// The gate decides by itself whether the run is a pull request's: a `pull_request` event; a
// `workflow_dispatch` run naming one (`inputs.pr`, as for the screenshot bot's commits), checked to be
// at the run's commit (GITHUB_SHA); or any other run whose commit is the head of an open pull request
// (the newest, when several). Only then is visual.json required; for every other run it is ignored,
// there or not. A push to the default branch is never looked up. When GitHub cannot tell (after its
// reads are retried on 5xx and 429), the gate fails.
//
// Environment: GITHUB_EVENT_NAME and GITHUB_EVENT_PATH (the pull request; a pull_request run whose
// event cannot be read fails), GITHUB_SHA, GITHUB_REPOSITORY and GH_TOKEN (to read the bot's comment;
// `pull-requests: read`).
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as core from '@actions/core';
import { GROUPS, expired, groupOf, targets as matrixTargets } from '../config/matrix.ts';
import type { Target } from '../config/schema.ts';
import { MARKER, PullRequestEvent, forPullRequest, gitHub, resolvePullRequest, stickyComment } from './github.ts';
import { JOB_PREFIX, type Job, Jobs, readJson } from './load.ts';
import { Appearance, approval } from './visual.ts';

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
	const byId = new Map(jobs.filter((j) => j.name.startsWith(JOB_PREFIX)).map((j) => [j.name.slice(JOB_PREFIX.length), j]));
	const verdicts = targets.map((t) => {
		const job = byId.get(t.id);
		return verdict(t, job ? (job.conclusion ?? job.status ?? 'unfinished') : 'missing', today);
	});
	// A system's matrix that never ran at all (its matrix job failed, or was not in the workflow).
	const missingGroups = GROUPS.filter((g) => {
		const own = targets.filter((t) => groupOf(t) === g);
		return own.length > 0 && own.every((t) => !byId.has(t.id));
	});
	const failing = verdicts.filter((v) => v.outcome === 'failed' || v.outcome === 'expired');
	return { passed: failing.length === 0 && targets.length > 0, verdicts, failing, missingGroups };
}

export interface GateOptions {
	targets?: readonly Target[];
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
	today?: string;
}

export async function main(args: string[], options: GateOptions = {}) {
	const env = options.env ?? process.env;
	const { values, positionals } = parseArgs({ args, allowPositionals: true, options: { visual: { type: 'string' } } });
	const [jobsFile] = positionals;
	if (!jobsFile || positionals.length > 1) throw Error('Usage: node src/publish/gate.ts <jobs.json> [--visual <visual.json>]');
	const jobs = readJson(jobsFile, Jobs, 'The run’s jobs');
	const targets = options.targets ?? matrixTargets;
	const { passed, verdicts, failing, missingGroups } = judge(targets, jobs, options.today);
	const problems: string[] = [];
	for (const v of verdicts) {
		if (v.outcome === 'quarantined') core.warning(v.message, { title: 'Quarantined' });
		else if (v.outcome === 'report-only') core.notice(v.message, { title: 'Report only' });
		else if (v.outcome === 'expired') core.error(v.message, { title: 'Quarantine expired' });
	}
	for (const g of missingGroups) problems.push(`The ${g} matrix has no job in this run`);
	if (!targets.length) problems.push('The matrix has no targets: nothing to judge');
	if (!passed && failing.length) problems.push(`${failing.length} targets did not pass: ${failing.map((v) => `${v.id} (${v.conclusion})`).join(', ')}`);

	// Visual approval, on pull requests.
	let event: PullRequestEvent | undefined;
	try {
		if (env.GITHUB_EVENT_PATH && existsSync(env.GITHUB_EVENT_PATH)) event = PullRequestEvent.parse(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')));
	} catch {
		event = undefined;
	}
	// Whether this run is a pull request's: its event, a dispatched run's `pr` input (checked to be at
	// the run's commit), or an open pull request whose head is the run's commit. Only then is
	// visual.json required; for any other run it is ignored, there or not.
	const gh = gitHub(env, options.fetcher);
	const pullRequestRun = /^pull_request/.test(env.GITHUB_EVENT_NAME ?? '') || forPullRequest(event, env.GITHUB_EVENT_NAME);
	// A pull_request run whose event cannot be read fails below; any other run is looked up by its commit.
	// A push to the default branch is main's run: no lookup, so an API hiccup cannot turn main red.
	const toDefault = env.GITHUB_EVENT_NAME === 'push' && env.GITHUB_REF === `refs/heads/${event?.repository?.default_branch ?? 'main'}`;
	const resolved = toDefault ? {} : event || !pullRequestRun ? await resolvePullRequest(gh, event ?? {}, env.GITHUB_EVENT_NAME, env.GITHUB_SHA) : {};
	const pr = resolved.pr?.number;
	let visual = 'not a pull request';
	if (resolved.error) {
		visual = 'whether this is a pull request’s run could not be told';
		problems.push(`${resolved.named !== undefined ? `Pull request #${resolved.named} could not be used` : 'The pull request could not be told'}: ${resolved.error}`);
	} else if (pullRequestRun && pr === undefined) {
		visual = 'the pull request event could not be read';
		problems.push('The pull request event could not be read: the changed pages cannot be checked');
	} else if (pr !== undefined) {
		const seen = values.visual && existsSync(values.visual) ? readJson(values.visual, Appearance, 'visual.json') : undefined;
		const needsComment = !!seen && !seen.error && !seen.skipped && seen.pages.length > 0;
		if (needsComment && !gh) problems.push('No GitHub token: the approvals in the bot’s comment cannot be read');
		else {
			const comment = needsComment && gh ? await stickyComment(gh, pr, MARKER) : undefined;
			const result = approval(seen, comment);
			visual = result.message;
			if (!result.ok) problems.push(result.message);
		}
	}

	const ok = problems.length === 0;
	const lines = [
		`### Compatibility gate: ${ok ? 'passed' : 'failed'}`,
		'',
		`${verdicts.filter((v) => v.outcome === 'passed').length} of ${verdicts.length} targets passed` +
			` · ${verdicts.filter((v) => v.outcome === 'quarantined').length} quarantined` +
			` · ${verdicts.filter((v) => v.outcome === 'report-only').length} report only · appearance: ${visual}`,
		'',
		...problems.map((p) => `- **${p.replace(/[<>]/g, '')}**`),
		...verdicts.filter((v) => v.outcome !== 'passed').map((v) => `- ${v.outcome}: ${v.message.replace(/[<>]/g, '')}`)
	];
	if (env.GITHUB_STEP_SUMMARY) await core.summary.addRaw(lines.join('\n'), true).write();
	if (!ok) core.setFailed(problems.join('\n'));
	else core.info('Every target passed (or is quarantined or report only), and every changed page is approved.');
	return { ok, problems };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error: unknown) => core.setFailed((error as Error).message));
}
