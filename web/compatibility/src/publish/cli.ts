// Publishes a workflow run's compatibility results.
//
//   node src/publish/cli.ts <reports-folder> [--reference] [--jobs <file>] [--post]
//
// <reports-folder> holds the downloaded `report-*` artifacts. `--jobs` is the run's jobs as GitHub's
// API lists them (default `<reports-folder>/jobs.json`; with `id`, `started_at` and `completed_at`),
// for jobs that left no report and for durations. The targets come from src/config/matrix.ts.
//
// Writes into the reports folder:
//   index.html      the full report (src/publish/html.ts), after the uploads, linking what is there
//   comment.md      the PR comment (src/publish/comment.ts), only when it may be posted: a pull
//                   request from this repository whose run was not cancelled and whose commit is
//                   still the PR's head (asked of GitHub's API; not posted when it cannot be asked)
//   visual.json     what the comparison with main found, for the gate (src/publish/visual.ts): the
//                   changed pages, an error (the gate fails), or why there was nothing to compare
//   durations.json  each target's measured minutes, the new content of src/config/durations.json
//                   (`Durations` in config/schema.ts)
//   visual/         the diffs of pictures that changed
// and the comment's text to the job summary (for fork PRs, that is all they get). With `--post` it
// also posts the comment itself, updating only the bot's own comment (src/publish/post.ts), right
// after its last look at the ticks.
//
// With R2 configured (src/publish/store.ts) and not on a fork PR, it uploads the files the reports
// refer to (films of at most 1,000 bytes are empty and left out), then index.html, under the run's
// immutable keys (visual.json too, for the runs that check this one's ticks); compares pictures with
// main's baselines; and reads the per-check history. Just before writing the comment it reads the
// bot's comment again and carries the approvals over (src/publish/visual.ts). `--reference` (main)
// also records the run in the history and, when the run finished (no target missing or cancelled),
// stores the pictures of its passing jobs as baselines.
//
// Environment: the R2 variables, GITHUB_* (run id and attempt, repository, event, step summary), and
// GH_TOKEN for the API: `pull-requests: read` and `actions: read`, and on main `contents: read` (the
// commits' order for latest.json; without it the baselines are stored and latest.json stays).
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import * as core from '@actions/core';
import { z } from 'zod';
import { Durations, type Target } from '../config/schema.ts';
import { posix } from '../report/names.ts';
import { type Links, renderComment } from './comment.ts';
import { day } from './gate.ts';
import { MARKER, PullRequestEvent, after, cancelled, forPullRequest, gitHub, headOf, prNumber, resolvePullRequest, stickyComment } from './github.ts';
import { postComment } from './post.ts';
import { type History, durations, readHistory, record, updateHistory } from './history.ts';
import { renderHtml } from './html.ts';
import { JOB_PREFIX, type Job, type JobResult, Jobs, collect, readJson } from './load.ts';
import { R2Store, keys, r2Env, uploadAll } from './store.ts';
import { type Appearance, appearance, carryApprovals, pictures, readApprovals, storeBaselines } from './visual.ts';

const Env = z.object({
	GITHUB_RUN_ID: z.string().optional(),
	GITHUB_RUN_ATTEMPT: z.string().default('1'),
	GITHUB_SERVER_URL: z.string().default('https://github.com'),
	GITHUB_REPOSITORY: z.string().optional(),
	GITHUB_EVENT_PATH: z.string().optional(),
	GITHUB_SHA: z.string().optional(),
	GITHUB_STEP_SUMMARY: z.string().optional(),
	GITHUB_EVENT_NAME: z.string().optional()
});

/**
 * Who the run is for, from GitHub's environment and event. A run that is not a `pull_request` run is
 * a pull request's run all the same when it names one (`inputs.pr` of a dispatched run) or when its
 * commit is the head of an open pull request; `withPullRequest` asks GitHub.
 */
export function runContext(env: NodeJS.ProcessEnv) {
	const e = Env.parse(env);
	let event: PullRequestEvent = {};
	if (e.GITHUB_EVENT_PATH && existsSync(e.GITHUB_EVENT_PATH)) event = PullRequestEvent.safeParse(JSON.parse(readFileSync(e.GITHUB_EVENT_PATH, 'utf8'))).data ?? {};
	const pr = event.pull_request;
	const repository = e.GITHUB_REPOSITORY ?? event.repository?.full_name;
	return {
		/** A local run gets an id of its own: its files never land in another run's folder. */
		runId: e.GITHUB_RUN_ID ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		local: !e.GITHUB_RUN_ID,
		attempt: e.GITHUB_RUN_ATTEMPT,
		/** The commit tested: the PR's head, not the merge commit GitHub checks out. */
		sha: pr?.head.sha ?? e.GITHUB_SHA ?? '',
		baseSha: pr?.base.sha,
		pr: event.pull_request ? prNumber(event) : undefined,
		/** Whether the run is for a pull request, even one whose event cannot be read. */
		pullRequest: forPullRequest(event, e.GITHUB_EVENT_NAME),
		event,
		eventName: e.GITHUB_EVENT_NAME,
		/** Why a dispatched run's pull request cannot be used. */
		prError: undefined as string | undefined,
		repository,
		/** When main's commit was made (push events), for ordering baselines without the API. */
		committed: event.head_commit?.timestamp ? Date.parse(event.head_commit.timestamp) : undefined,
		/** A fork's pull request: its run has no secrets, and gets a summary only. */
		fork: !!pr && pr.head.repo?.full_name !== repository,
		runUrl: repository && e.GITHUB_RUN_ID ? `${e.GITHUB_SERVER_URL}/${repository}/actions/runs/${e.GITHUB_RUN_ID}` : undefined,
		summary: e.GITHUB_STEP_SUMMARY
	};
}

export type RunContext = ReturnType<typeof runContext>;

/**
 * The pull request of a run that is not a `pull_request` run: the one a dispatched run names (checked
 * to be at the run's commit), or the open pull request whose head is the run's commit. Found, the run
 * is that pull request's in every way (comment, visual check, fork rules); when GitHub cannot tell,
 * the run counts as a pull request's whose visual check fails. A local run is never one.
 */
export async function withPullRequest(run: RunContext, gh: ReturnType<typeof gitHub>): Promise<RunContext> {
	if (run.pr !== undefined || run.local) return run;
	const found = await resolvePullRequest(gh, run.event, run.eventName, run.sha || undefined);
	if (found.pr) return { ...run, pr: found.pr.number, sha: found.pr.head.sha, baseSha: found.pr.base.sha, fork: found.pr.head.repo?.full_name !== run.repository, pullRequest: true };
	if (found.error) return { ...run, pr: found.named, pullRequest: true, prError: found.error };
	return run;
}

const FILM = /\.(mp4|webm|mov)$/i;

/** The reports folder's files the report and the comment may link: inside it, there, not empty films. */
export function referenced(root: string, jobs: JobResult[], seen?: Appearance) {
	const paths = new Set<string>();
	const add = (path: string | undefined) => {
		if (!path) return;
		const full = resolve(root, path);
		const inside = relative(resolve(root), full);
		if (!inside || inside.startsWith('..') || isAbsolute(inside) || !existsSync(full)) return;
		if (FILM.test(full) && statSync(full).size <= 1000) return;
		paths.add(posix(inside));
	};
	for (const job of jobs)
		for (const c of job.configurations) {
			add(`${c.dir}/ctrf.json`);
			if (c.device?.film) add(`${c.dir}/${c.device.film}`);
			for (const s of c.scenarios) {
				add(s.extra.film && `${c.dir}/${s.extra.film}`);
				add(s.extra.screenshot && `${c.dir}/${s.extra.screenshot}`);
				for (const a of s.test.attachments ?? []) add(`${c.dir}/${a.path}`);
			}
			for (const film of [...paths].filter((p) => p.startsWith(`${c.dir}/`) && FILM.test(p))) add(film.replace(FILM, '.vtt'));
		}
	for (const change of seen?.pages.flatMap((p) => p.pictures) ?? []) {
		add(change.path);
		add(change.diff);
	}
	if (seen) add('visual.json');
	return [...paths].sort();
}

export interface PublishOptions {
	root: string;
	reference?: boolean;
	jobs?: string;
	/** The targets, when not config's (tests). */
	targets?: readonly Target[];
	env?: NodeJS.ProcessEnv;
	/** R2, when not from the environment (tests). */
	store?: R2Store;
	/** GitHub's API, when not the global fetch (tests). */
	fetcher?: typeof fetch;
	/** Posts (or updates) the bot's comment itself (src/publish/post.ts), right after the last tick check. */
	post?: boolean;
	today?: string;
	/** The previous src/config/durations.json. */
	durationsFile?: string;
}

export async function publish(options: PublishOptions) {
	const root = options.root;
	const env = options.env ?? process.env;
	const gh = gitHub(env, options.fetcher);
	// On main (`--reference`) the run is main's, whatever pull request its commit heads.
	const run = options.reference ? runContext(env) : await withPullRequest(runContext(env), gh);
	const today = options.today ?? day(new Date());
	const notes: string[] = [];
	/** What must fail the step once everything else is written. */
	const errors: string[] = [];
	const jobsFile = options.jobs ?? join(root, 'jobs.json');
	if (options.jobs && !existsSync(jobsFile)) throw Error(`The run’s jobs (${jobsFile}) do not exist`);
	const jobList: Job[] | undefined = existsSync(jobsFile) ? readJson(jobsFile, Jobs, 'The run’s jobs') : undefined;
	if (!jobList) notes.push('The run’s jobs were not given: jobs that left no report are missing.');
	const targets = options.targets ?? (await import('../config/matrix.ts')).targets;
	const jobs = collect(root, { jobs: jobList, matrix: [...targets] });

	let store = options.store;
	if (!store && !run.fork) {
		const r2 = r2Env(env);
		if (r2.ok) store = R2Store.fromEnv(r2.env);
		else notes.push(`R2 is not configured (${r2.missing.join(', ')}): films, the full report and pictures were not uploaded or compared.`);
	}

	let history: History | undefined;
	if (store)
		history = await readHistory(store).then(
			(h) => h.history,
			(error: unknown) => {
				const message = `The check history could not be read: ${(error as Error).message.split('\n')[0]}`;
				if (options.reference) errors.push(message);
				else notes.push(message);
				return undefined;
			}
		);

	let seen: Appearance | undefined;
	if (!options.reference) {
		seen = await compareRun(root, jobs, targets, store, run);
		writeFileSync(join(root, 'visual.json'), JSON.stringify(seen, null, '\t') + '\n');
	}

	const prefix = keys.run(run.runId, run.attempt);
	const local = new Set(referenced(root, jobs, seen));
	let uploaded = new Set<string>();
	if (store) {
		const files = [...local].map((path) => ({ key: `${prefix}/${path}`, file: join(root, path) }));
		const result = await uploadAll(store, files);
		uploaded = new Set([...result.done].map((key) => key.slice(prefix.length + 1)));
		for (const f of result.failed.slice(0, 10)) core.warning(`${f.key} was not uploaded: ${f.error}`, { title: 'R2 upload' });
		if (result.failed.length) notes.push(`${result.failed.length} of ${files.length} files could not be uploaded; their links are left out.`);
	}
	const available = (path: string) => (store ? uploaded.has(path) : local.has(path));
	const baselineUrl = (key: string) => (store && seen?.base ? store.url(`${keys.baselines(seen.base)}/${key}`) : undefined);
	writeFileSync(join(root, 'index.html'), renderHtml({ jobs, sha: run.sha, runUrl: run.runUrl, appearance: seen, baseline: baselineUrl, notes, today, has: available }));
	let report: string | undefined;
	if (store) {
		const index = await uploadAll(store, [{ key: `${prefix}/index.html`, file: join(root, 'index.html') }]);
		if (index.done.size) report = store.url(`${prefix}/index.html`);
	}
	const links: Links = {
		file: (path) => (store && uploaded.has(path) ? store.url(`${prefix}/${path}`) : undefined),
		summary: (job) => (job.job?.id && run.runUrl ? `${run.runUrl}#summary-${job.job.id}` : job.job?.html_url),
		baseline: baselineUrl,
		run: run.runUrl,
		report
	};

	// The ticks, read as late as possible, carried over to pages that still look as approved.
	const carry = async () => {
		if (!seen?.pages.length || !store || run.pr === undefined || run.fork) return { approved: new Set<string>(), ticks: '', notes: [] as string[] };
		try {
			const bot = gh ? await stickyComment(gh, run.pr, MARKER) : undefined;
			const carried = await carryApprovals({ root, store, pr: run.pr, seen, comment: bot });
			return { approved: carried.approved, ticks: JSON.stringify(readApprovals(bot)), notes: carried.notes };
		} catch (error) {
			return { approved: new Set<string>(), ticks: '', notes: [`The approvals could not be read, so every changed page is listed unticked: ${(error as Error).message.split('\n')[0]}`] };
		}
	};
	let state = await carry();
	const render = () => renderComment({ jobs, sha: run.sha, links, notes: [...notes, ...state.notes], appearance: seen, approved: state.approved, history, today });
	let comment = render();
	const posting = options.reference || run.fork || run.pr === undefined ? undefined : await mayPost(gh, run);
	if (posting === true) {
		// Just before writing: ticks made meanwhile are taken in, never lost.
		if (seen?.pages.length && gh && store) {
			const now = JSON.stringify(readApprovals(await stickyComment(gh, run.pr!, MARKER).catch(() => undefined)));
			if (now !== state.ticks) {
				state = await carry();
				comment = render();
			}
		}
		writeFileSync(join(root, 'comment.md'), comment);
		if (options.post && gh) {
			try {
				const posted = await postComment(gh, run.pr!, comment);
				core.info(posted.updated ? `Updated the bot's comment ${posted.id}` : 'Posted the comment');
			} catch (error) {
				errors.push(`The comment was not posted: ${(error as Error).message}`);
			}
		}
	} else if (typeof posting === 'string') core.notice(`The comment is not posted: ${posting}`);

	if (options.reference && store && run.sha) {
		history = await updateHistory(store, (h) => record(h, jobs, { run: run.runId, sha: run.sha, at: Date.now() })).catch((error: unknown) => {
			errors.push(`The check history was not updated: ${(error as Error).message.split('\n')[0]}`);
			return history;
		});
		// Baselines from a run that finished: every target has a job that ended, none cancelled. Each
		// picture comes from a job that passed, so other targets' failures do not hold them back.
		const ended = new Map((jobList ?? []).filter((j) => j.name.startsWith(JOB_PREFIX)).map((j) => [j.name.slice(JOB_PREFIX.length), j]));
		const unfinished = targets.filter((t) => {
			const job = ended.get(t.id);
			return !job || job.status !== 'completed' || !job.conclusion || job.conclusion === 'cancelled';
		});
		if (!jobList) notes.push('No baselines stored: the run’s jobs were not given.');
		else if (unfinished.length) notes.push(`No baselines stored: ${unfinished.length} targets did not finish (${unfinished.slice(0, 5).map((t) => t.id).join(', ')}).`);
		else {
			try {
				const isAfter = gh ? (earlier: string, later: string) => after(gh, earlier, later) : undefined;
				const baselines = await storeBaselines(root, jobs, store, { sha: run.sha, run: run.runId, at: run.committed ?? Date.now() }, isAfter);
				core.info(`Stored ${baselines.stored.length} of ${baselines.total} pictures as the baselines of ${run.sha.slice(0, 7)}`);
				if (!baselines.moved && baselines.stored.length) notes.push(`latest.json was not moved: ${baselines.why}.`);
				for (const f of baselines.failed.slice(0, 10)) core.warning(f, { title: 'Baseline not stored' });
			} catch (error) {
				errors.push(`The baselines were not stored: ${(error as Error).message.split('\n')[0]}`);
			}
		}
	}

	const file = options.durationsFile ?? fileURLToPath(new URL('../config/durations.json', import.meta.url));
	const previous = existsSync(file) ? Durations.safeParse(JSON.parse(readFileSync(file, 'utf8'))).data : undefined;
	const measured = durations(jobs, { history, previous, ids: targets.map((t) => t.id), run: run.runUrl });
	writeFileSync(join(root, 'durations.json'), JSON.stringify(measured, null, '\t') + '\n');

	if (run.summary) await core.summary.addRaw(comment, true).write();
	return { jobs, comment, uploaded, notes, errors, appearance: seen, history, posted: posting === true };
}

/**
 * What visual.json says for this run. On a pull request it never passes for want of a comparison:
 * a fork's run, a run without R2, a target that takes pictures but left none, and a comparison that
 * failed are errors (the gate fails); pictures without a baseline are pages to approve. Only a run
 * that is not a pull request, or a matrix in which no target takes pictures, skips.
 */
export async function compareRun(
	root: string,
	jobs: JobResult[],
	targets: readonly Target[],
	store: R2Store | undefined,
	run: RunContext
): Promise<Appearance> {
	const found = pictures(root, jobs);
	const takers = targets.filter((t) => t.kind === 'desktop' && t.pictures);
	const stamp = (a: Appearance): Appearance => ({ ...a, head: run.sha, run: `${run.runId}/${run.attempt}` });
	const none = (reason: string) => stamp({ compared: 0, unmatched: 0, pages: [], skipped: reason });
	const notCompared = (reason: string) => stamp({ compared: 0, unmatched: 0, pages: [], error: `pictures were not compared: ${reason}; a maintainer must run the comparison` });
	if (!run.pullRequest && run.pr === undefined) return none('not a pull request');
	if (run.prError) return notCompared(run.pr === undefined ? `the pull request could not be told (${run.prError})` : `pull request #${run.pr} could not be used (${run.prError})`);
	if (run.pr === undefined) return notCompared('the pull request event could not be read');
	if (!takers.length && !found.length) return none('no target takes pictures');
	if (run.fork) return notCompared('a fork’s pull request has no access to R2');
	if (!store) return notCompared('R2 is not configured (R2_* variables missing, as for Dependabot without its secrets)');
	let seen: Appearance;
	try {
		seen = await appearance(root, jobs, store, run.baseSha);
	} catch (error) {
		return stamp({ compared: 0, unmatched: 0, pages: [], error: `the comparison failed: ${(error as Error).message.split('\n')[0]}` });
	}
	const silent = takers.filter((t) => !found.some((p) => p.target === t.id)).map((t) => t.id);
	if (silent.length) seen.error = `${silent.join(', ')} take${silent.length === 1 ? 's' : ''} pictures but left none`;
	return stamp(seen);
}

/** Whether the comment may be posted: true, or why not. */
async function mayPost(gh: ReturnType<typeof gitHub>, run: RunContext): Promise<true | string> {
	if (run.prError) return `the pull request could not be told (${run.prError})`;
	if (!gh) return 'no GitHub token to check the pull request’s head';
	try {
		if (!run.local && (await cancelled(gh, run.runId))) return 'the run was cancelled';
		const head = await headOf(gh, run.pr!);
		if (head !== run.sha) return `the pull request has moved on to ${head.slice(0, 7)}`;
		return true;
	} catch (error) {
		return `GitHub could not be asked (${(error as Error).message})`;
	}
}

export async function main(argv: string[]) {
	const { values, positionals } = parseArgs({
		args: argv,
		allowPositionals: true,
		options: { reference: { type: 'boolean', default: false }, jobs: { type: 'string' }, post: { type: 'boolean', default: false } }
	});
	const [root] = positionals;
	if (!root || positionals.length > 1) throw Error('Usage: node src/publish/cli.ts <reports-folder> [--reference] [--jobs <file>] [--post]');
	if (!existsSync(root)) throw Error(`The reports folder ${root} does not exist`);
	const { jobs, notes, errors } = await publish({ root, reference: values.reference, jobs: values.jobs, post: values.post });
	for (const note of notes) core.notice(note);
	core.info(`Published ${jobs.length} jobs from ${root}`);
	if (errors.length) core.setFailed(errors.join('\n'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	main(process.argv.slice(2)).catch((error: unknown) => core.setFailed((error as Error).message));
}
