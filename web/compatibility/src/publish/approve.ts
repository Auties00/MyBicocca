// Re-runs the compatibility gate when someone with write access ticks (or unticks) a page in the
// bot's comment, so the required check follows the approvals without a manual re-run.
//
//   node src/publish/approve.ts
//
// For a workflow on `issue_comment: [edited]`. GitHub runs such workflows only from the default
// branch, so this takes effect once that workflow is on main; until then, approving is ticking and
// re-running the gate job by hand.
//
// It acts only when all of these hold, and otherwise says why and does nothing:
// - the comment is on a pull request, is the bot's own (`github-actions[bot]`, a Bot) and has the
//   marker;
// - the person who edited it has write access (admin, maintain or write);
// - the pull request's latest run of the web app workflow for its head commit (a `pull_request` run,
//   or a `workflow_dispatch` run started for it, as for the screenshot bot's commits) has a gate job
//   that has finished (one still running reads the ticks when it gets there).
// Then it re-runs that job (`POST /actions/jobs/{id}/rerun`). A run still in progress, which GitHub
// refuses to re-run a job of, is tolerated: the log says so, and a hidden note in the bot's comment
// records that the ticks changed while the run was going; its gate job reads them when it runs
// (it reads the comment each time anyway).
//
// GitHub re-runs a job together with the jobs that depend on it. The workflow should therefore keep
// the gate job with no dependents (nothing `needs` it), so approving re-runs nothing but the gate.
//
// Environment: GITHUB_EVENT_PATH, GITHUB_REPOSITORY, GH_TOKEN; WORKFLOW_FILE (default
// `web-app.yml`) and GATE_JOB (default `Web compatibility gate`).
// Permissions of the workflow's token: `actions: write` (list runs and jobs, re-run a job),
// `pull-requests: write` (the pull request's head, and the hidden note in the bot's comment),
// `contents: read` (the collaborator's permission; `metadata: read` is implied).
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import * as core from '@actions/core';
import { z } from 'zod';
import { type GitHub, MARKER, PullRequestEvent, gitHub, headOf, isBot } from './github.ts';

export const WRITE = ['admin', 'maintain', 'write'];

const Runs = z.object({ workflow_runs: z.array(z.object({ id: z.number(), created_at: z.string(), head_sha: z.string(), event: z.string() })) });
/** The runs that judge a pull request: its own, and those dispatched for it (the screenshot bot's commits). */
const EVENTS = ['pull_request', 'workflow_dispatch'];
const Jobs = z.object({ jobs: z.array(z.object({ id: z.number(), name: z.string(), status: z.string(), conclusion: z.string().nullable().optional() })) });

export interface ApproveOptions {
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
}

/** What it did, in a sentence. */
export async function approve(options: ApproveOptions = {}): Promise<{ rerun: boolean; why: string; pending?: number }> {
	const env = options.env ?? process.env;
	const skip = (why: string) => ({ rerun: false, why });
	if (!env.GITHUB_EVENT_PATH || !existsSync(env.GITHUB_EVENT_PATH)) return skip('no event');
	const event = PullRequestEvent.parse(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')));
	if (event.action !== 'edited') return skip(`the comment was ${event.action ?? 'not edited'}`);
	if (!event.issue?.pull_request) return skip('the comment is not on a pull request');
	if (!isBot(event.comment?.user) || !event.comment?.body?.includes(MARKER)) return skip('the comment is not the bot’s compatibility comment');
	const sender = event.sender?.login;
	if (!sender) return skip('no one edited it');
	const gh = gitHub(env, options.fetcher);
	if (!gh) return skip('no GitHub token');
	const permission = await gh.get(`/repos/${gh.repository}/collaborators/${encodeURIComponent(sender)}/permission`, z.object({ permission: z.string(), role_name: z.string().optional() }));
	if (!WRITE.includes(permission.role_name ?? permission.permission) && !WRITE.includes(permission.permission))
		return skip(`${sender} has no write access (${permission.role_name ?? permission.permission})`);
	const result = await rerunGate(gh, event.issue.number, env.WORKFLOW_FILE || 'web-app.yml', env.GATE_JOB || 'Web compatibility gate');
	if (result.pending !== undefined && event.comment?.id !== undefined && event.comment.body)
		await noteRecheck(gh, event.comment.id, event.comment.body, result.pending).catch((error: unknown) => {
			result.why += ` (the note in the comment was not written: ${(error as Error).message})`;
		});
	return result;
}

const RECHECK = /\n?<!-- visual-recheck [^>]* -->/g;

/** A hidden note in the bot's comment: the ticks changed while run `run` was still going. */
export async function noteRecheck(gh: GitHub, comment: number, body: string, run: number) {
	const next = `${body.replace(RECHECK, '')}\n<!-- visual-recheck run ${run} at ${new Date().toISOString()} -->`;
	const answer = await gh.post(`/repos/${gh.repository}/issues/comments/${comment}`, { body: next }, 'PATCH');
	if (answer.status !== 200) throw Error(`GitHub answered ${answer.status}`);
}

/** Re-runs the gate job of the pull request's latest run for its head commit. */
export async function rerunGate(gh: GitHub, pr: number, workflow: string, gate: string): Promise<{ rerun: boolean; why: string; pending?: number }> {
	const head = await headOf(gh, pr);
	const runs = await gh.get(`/repos/${gh.repository}/actions/workflows/${encodeURIComponent(workflow)}/runs?head_sha=${head}&per_page=50`, Runs);
	const latest = runs.workflow_runs
		.filter((r) => r.head_sha === head && EVENTS.includes(r.event))
		.sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
	if (!latest) return { rerun: false, why: `no ${workflow} run for ${head.slice(0, 7)} yet` };
	let job: z.infer<typeof Jobs>['jobs'][number] | undefined;
	for (let page = 1; page < 50 && !job; page++) {
		const answer = await gh.get(`/repos/${gh.repository}/actions/runs/${latest.id}/jobs?filter=latest&per_page=100&page=${page}`, Jobs);
		job = answer.jobs.find((j) => j.name === gate);
		if (answer.jobs.length < 100) break;
	}
	if (!job) return { rerun: false, why: `run ${latest.id} has no job named “${gate}” yet` };
	if (job.status !== 'completed')
		return { rerun: false, pending: latest.id, why: `the gate of run ${latest.id} is still ${job.status.replace('_', ' ')}: it reads the ticks when it runs` };
	const answer = await gh.post(`/repos/${gh.repository}/actions/jobs/${job.id}/rerun`);
	if (answer.status === 201 || answer.status === 204) return { rerun: true, why: `re-ran the gate of run ${latest.id}` };
	if (answer.status === 403 && /in progress|running|not completed/i.test(answer.text))
		return { rerun: false, pending: latest.id, why: `run ${latest.id} is still in progress: its gate reads the ticks when it runs` };
	throw Error(`GitHub refused to re-run the gate (${answer.status}): ${answer.text.slice(0, 300)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	approve().then(
		({ why }) => core.info(why),
		(error: unknown) => core.setFailed((error as Error).message)
	);
}
