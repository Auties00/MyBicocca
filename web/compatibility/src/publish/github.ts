// The little of GitHub's REST API that publish, report-start and the gate need, with the workflow's
// token (GH_TOKEN or GITHUB_TOKEN):
// - the pull request's current head, so an older run never moves its page (`pull-requests: read`);
// - the run's state, so a cancelled run moves nothing (`actions: read`);
// - the run's jobs, for jobs that left no report, durations and the gate (`actions: read`);
// - for the bot's one comment, a link to the pull request's page: creating or updating it, and
//   deleting the bot's comments it replaces (`pull-requests: write`).
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { z } from 'zod';
import { ownName } from '../config/groups.ts';
import { messageOf } from '../errors.ts';

/** In the body of the PR comment publish writes, and how the gate finds it. */
export const MARKER = '<!-- mybicocca-web-compatibility -->';
/** GitHub's limit on a comment, in characters. */
export const GITHUB_LIMIT = 65_536;

const User = z.object({ login: z.string(), type: z.string() });

/** Who writes the sticky comment: the workflow's own token. */
export const BOT = 'github-actions[bot]';

export interface GitHub {
	repository: string;
	get<T>(path: string, schema: z.ZodType<T>): Promise<T>;
	/** Reads a file (an artifact's archive) into a file on disk, tried again like `get`. */
	save(path: string, file: string): Promise<void>;
	/** Sends a POST (or PATCH); returns the status and the answer's text. */
	post(path: string, body?: unknown, method?: 'POST' | 'PATCH' | 'DELETE'): Promise<{ status: number; text: string }>;
}

/** Waits between tries of a read GitHub answered with 5xx or 429. */
export const BACKOFF = [500, 1500, 4000, 15_000];

/**
 * The API client, or undefined without a token and a repository. A read answered with 5xx or 429 is
 * tried again after each of `backoff`'s delays (and Retry-After, when given) before it fails.
 */
export function gitHub(env: NodeJS.ProcessEnv, fetcher: typeof fetch = fetch, backoff: readonly number[] = BACKOFF): GitHub | undefined {
	const token = env.GH_TOKEN || env.GITHUB_TOKEN;
	const repository = env.GITHUB_REPOSITORY;
	if (!token || !repository) return undefined;
	const api = (env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
	const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
	/** A read's answer, given to `use`; tried again while GitHub's side fails. */
	const read = async <T>(path: string, use: (answer: Response) => Promise<T>): Promise<T> => {
		for (let attempt = 0; ; attempt++) {
			const answer = await fetcher(`${api}${path}`, { headers });
			if (answer.ok) return use(answer);
			const passing = answer.status === 429 || answer.status >= 500;
			if (!passing || attempt >= backoff.length) throw Error(`GitHub answered ${answer.status} to ${path}`);
			const after = Number(answer.headers.get('retry-after'));
			await new Promise((r) => setTimeout(r, Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 30_000) : backoff[attempt]));
		}
	};
	return {
		repository,
		get: (path, schema) => read(path, async (answer) => schema.parse(await answer.json())),
		save: (path, file) => read(path, (answer) => pipeline(Readable.fromWeb(answer.body as ReadableStream), createWriteStream(file))),
		async post(path, body, method = 'POST') {
			const answer = await fetcher(`${api}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
			return { status: answer.status, text: await answer.text() };
		}
	};
}

const PullRequest = z.object({
	number: z.number(),
	head: z.object({ sha: z.string(), repo: z.object({ full_name: z.string() }).nullable().optional() }),
	base: z.object({ sha: z.string() })
});
export type PullRequest = z.infer<typeof PullRequest>;

/** The pull request a run is for: from a `pull_request` event, or an `issue_comment` on one. */
export const PullRequestEvent = z.object({
	repository: z.object({ full_name: z.string(), default_branch: z.string().optional() }).optional(),
	ref: z.string().optional(),
	pull_request: PullRequest.optional(),
	issue: z.object({ number: z.number(), pull_request: z.unknown().optional() }).optional(),
	action: z.string().optional(),
	comment: z.object({ id: z.number().optional(), body: z.string().nullable().optional(), user: User.nullable().optional() }).optional(),
	sender: z.object({ login: z.string() }).optional(),
	head_commit: z.object({ timestamp: z.string() }).nullable().optional(),
	/** A `workflow_dispatch` run for a pull request (the screenshot bot's commits) names it in `pr`. */
	inputs: z.object({ pr: z.union([z.string(), z.number()]).nullable().optional() }).loose().nullable().optional()
});
export type PullRequestEvent = z.infer<typeof PullRequestEvent>;

/**
 * The run's event (GITHUB_EVENT_PATH), or undefined when there is none. One that cannot be read
 * throws; with `lenient` it reads as none.
 */
export function readEvent(path: string | undefined, options: { lenient?: boolean } = {}): PullRequestEvent | undefined {
	if (!path || !existsSync(path)) return undefined;
	try {
		return PullRequestEvent.parse(JSON.parse(readFileSync(path, 'utf8')));
	} catch (error) {
		if (options.lenient) return undefined;
		throw error;
	}
}

/** The pull request an event is about: its own, or a dispatched run's `pr` input. */
export function prNumber(event: PullRequestEvent, eventName?: string) {
	const own = event.pull_request?.number ?? (event.issue?.pull_request ? event.issue.number : undefined);
	if (own !== undefined || eventName !== 'workflow_dispatch') return own;
	const input = Number(event.inputs?.pr);
	return Number.isInteger(input) && input > 0 ? input : undefined;
}

/** Whether a run is for a pull request: its own event, or a dispatched run naming one. */
export const forPullRequest = (event: PullRequestEvent | undefined, eventName?: string) =>
	/^pull_request/.test(eventName ?? '') || (eventName === 'workflow_dispatch' && !!event?.inputs?.pr);

/**
 * The pull request of a dispatched run, read from the API, checked to be at the commit the run
 * tested; it then counts as that pull request's run. Throws when it cannot be read or has moved on.
 */
export async function dispatchedPullRequest(gh: GitHub | undefined, pr: number, runSha: string | undefined): Promise<PullRequest> {
	if (!gh) throw Error(`no GitHub token to read pull request #${pr}`);
	const found = await gh.get(`/repos/${gh.repository}/pulls/${pr}`, PullRequest);
	if (!runSha || found.head.sha !== runSha) throw Error(`the run tested ${runSha?.slice(0, 7) ?? 'no commit'}, not the head of #${pr} (${found.head.sha.slice(0, 7)})`);
	return found;
}

export async function headOf(gh: GitHub, pr: number) {
	const answer = await gh.get(`/repos/${gh.repository}/pulls/${pr}`, z.object({ head: z.object({ sha: z.string() }) }));
	return answer.head.sha;
}

/** A job of the run, as `/actions/runs/<id>/jobs` lists it (only the fields used). */
export const Job = z.object({
	id: z.number().optional(),
	name: z.string(),
	status: z.string().optional(),
	conclusion: z.string().nullable().optional(),
	html_url: z.string().optional(),
	started_at: z.string().nullable().optional(),
	completed_at: z.string().nullable().optional(),
	/** Empty for a job no runner ever took. */
	runner_name: z.string().nullable().optional(),
	steps: z.array(z.object({ name: z.string(), conclusion: z.string().nullable().optional() })).optional()
});
export type Job = z.infer<typeof Job>;

/** A page of the run's jobs: with 100 of them GitHub answered 502 for a run of 300 jobs, again and again. */
const JOBS_PAGE = 30;

/** The run's jobs (its latest attempt's), each by its name in web-app.yml (`ownName`). */
export async function runJobs(gh: GitHub, runId: string) {
	const Page = z.object({ jobs: z.array(Job) });
	const jobs: Job[] = [];
	for (let page = 1; page < 100; page++) {
		const answer = await gh.get(`/repos/${gh.repository}/actions/runs/${runId}/jobs?per_page=${JOBS_PAGE}&page=${page}`, Page);
		jobs.push(...answer.jobs.map((job) => ({ ...job, name: ownName(job.name) })));
		if (answer.jobs.length < JOBS_PAGE) break;
	}
	return jobs;
}

/** Whether the run was cancelled (or is being cancelled). */
export async function cancelled(gh: GitHub, runId: string) {
	const run = await gh.get(`/repos/${gh.repository}/actions/runs/${runId}`, z.object({ status: z.string(), conclusion: z.string().nullable() }));
	return run.status === 'cancelled' || run.conclusion === 'cancelled';
}

export const isBot = (user: z.infer<typeof User> | null | undefined) => user?.login === BOT && user.type === 'Bot';

/**
 * The bot's comments this one replaces: the compatibility report's, the previews' (web, Android,
 * landing page), and the reminders of missing screenshots, which are notices on the page now.
 */
export const REPLACED = [
	MARKER,
	'<!-- mybicocca-web-preview -->',
	'<!-- mybicocca-android-preview -->',
	'<!-- mybicocca-landing-preview -->',
	'<!-- missing-screenshots-reminder -->',
	'<!-- missing-web-screenshots-reminder -->'
];

/** The words of the link; .github/actions/pr-page/comment.sh writes the same. */
export const LINK_TEXT = 'Checks, previews and APKs';

/** The bot's one comment: the marker, then one line with one link to the pull request's page. */
export function linkComment(url: string) {
	if (!/^https:\/\/[^\s()<>]+$/.test(url)) throw Error(`Not an address for the comment: ${url}`);
	return `${MARKER}\n[${LINK_TEXT}](${url})`;
}

/**
 * Keeps the bot's one comment on the pull request, a link to its page: the newest of the bot's
 * comments with the marker is updated (when its words differ), or one is written; then the bot's
 * other comments it replaces (REPLACED) are deleted. Only `github-actions[bot]`'s own comments are
 * touched.
 */
export async function keepComment(gh: GitHub, pr: number, url: string) {
	const body = linkComment(url);
	const Page = z.array(z.object({ id: z.number(), body: z.string().nullable().optional(), user: User.nullable().optional() }));
	const found: { id: number; body: string }[] = [];
	for (let page = 1; page < 100; page++) {
		const comments = await gh.get(`/repos/${gh.repository}/issues/${pr}/comments?per_page=100&page=${page}`, Page);
		for (const c of comments) if (isBot(c.user) && REPLACED.some((m) => c.body?.includes(m))) found.push({ id: c.id, body: c.body ?? '' });
		if (comments.length < 100) break;
	}
	const kept = found.filter((c) => c.body.includes(MARKER)).at(-1);
	let id = kept?.id;
	if (!kept) {
		const answer = await gh.post(`/repos/${gh.repository}/issues/${pr}/comments`, { body });
		if (answer.status !== 201) throw Error(`GitHub refused the comment (${answer.status}): ${answer.text.slice(0, 300)}`);
		id = z.object({ id: z.number() }).parse(JSON.parse(answer.text)).id;
	} else if (kept.body !== body) {
		const answer = await gh.post(`/repos/${gh.repository}/issues/comments/${kept.id}`, { body }, 'PATCH');
		if (answer.status !== 200) throw Error(`GitHub refused the comment (${answer.status}): ${answer.text.slice(0, 300)}`);
	}
	const deleted: number[] = [];
	for (const c of found) {
		if (c.id === id) continue;
		const answer = await gh.post(`/repos/${gh.repository}/issues/comments/${c.id}`, undefined, 'DELETE');
		if (answer.status !== 204 && answer.status !== 404) throw Error(`GitHub did not delete the comment ${c.id} (${answer.status})`);
		deleted.push(c.id);
	}
	return { id: id!, written: !kept || kept.body !== body, deleted };
}

/**
 * The open pull request whose head is this commit (the newest, when several are), or undefined when
 * the commit heads none: then, and only then, a run at it is not a pull request's run.
 */
export async function pullRequestAt(gh: GitHub, sha: string): Promise<PullRequest | undefined> {
	const list = await gh.get(`/repos/${gh.repository}/commits/${sha}/pulls?per_page=100`, z.array(PullRequest.extend({ state: z.string() })));
	return list.filter((p) => p.state === 'open' && p.head.sha === sha).sort((a, b) => b.number - a.number)[0];
}

/**
 * The pull request a run is for: its own event's; a dispatched run's `pr` input, checked to be at the
 * run's commit; or else the open pull request whose head is the run's commit. `error` when that
 * cannot be told (no token, the API failing, a named pull request that moved on): fail closed.
 */
export async function resolvePullRequest(
	gh: GitHub | undefined,
	event: PullRequestEvent,
	eventName: string | undefined,
	sha: string | undefined
): Promise<{ pr?: PullRequest; named?: number; error?: string }> {
	if (event.pull_request) return { pr: event.pull_request };
	const named = prNumber(event, eventName);
	try {
		if (named !== undefined) return { pr: await dispatchedPullRequest(gh, named, sha), named };
		if (!sha || event.issue) return {};
		if (!gh) return { error: 'no GitHub token to tell whether the commit heads a pull request' };
		const found = await pullRequestAt(gh, sha);
		return found ? { pr: found } : {};
	} catch (error) {
		return { named, error: messageOf(error) };
	}
}
