// Publishes a workflow run's compatibility results; src/cli/publish.ts runs it.
//
// The reports folder holds the downloaded `report-*` artifacts; with `download`, publish reads them
// itself, a few at a time (src/publish/artifacts.ts). The run's jobs (with `id`,
// `started_at` and `completed_at`), for jobs that left no report and for durations, come from a jobs
// file when one is given or the reports folder has `jobs.json`, and else from GitHub's API. The
// targets come from src/config/matrix.ts.
//
// Writes into the reports folder:
//   index.html, page.css, page.js, report.json, devices/
//                   the report page (src/publish/page), linking what is there
//   durations.json  each target's measured minutes, the new content of src/config/durations.json
//                   (`Durations` in config/schema.ts)
// and a few lines with the link to the job summary (src/publish/comment.ts; for fork PRs, that is all
// they get).
//
// With R2 configured (src/publish/store.ts) and not on a fork PR, it uploads the files the reports
// refer to (films of at most 1,000 bytes are empty and left out), then the report page, under the
// run's keys, and reads the per-check history. When the run's commit is still the pull request's head and the run
// was not cancelled, the pull request's page (`pr/<n>/`, src/publish/page/upload.ts) moves to this
// run, and with `post` the bot's one comment, the link to that page, is kept (src/publish/github.ts).
// `reference` (main) also records the run in the history.
//
// Environment: the R2 variables, GITHUB_* (run id and attempt, repository, event, step summary), and
// GH_TOKEN for the API: `pull-requests: write` (the comment) and `actions: read`.
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import * as core from '@actions/core';
import { z } from 'zod';
import { DURATIONS_FILE } from '../config/files.ts';
import { jobsByTarget } from '../config/groups.ts';
import { Durations, type Target } from '../config/schema.ts';
import { firstLine, messageOf } from '../errors.ts';

import { posix } from '../report/names.ts';
import { downloadReports, startOf } from './artifacts.ts';
import { summaryText } from './comment.ts';
import { type Earlier, earlierOf, reusedFrom, withEarlier } from './earlier.ts';
import { day } from './gate.ts';
import { type GitHub, type Job, cancelled, forPullRequest, gitHub, headOf, keepComment, prNumber, readEvent, resolvePullRequest, runJobs } from './github.ts';
import { type History, durations, readHistory, record, updateHistory } from './history.ts';
import { buildModel } from './page/model.ts';
import { folderOf, pointPullRequest, previousRun, putRunPage } from './page/upload.ts';
import { putQrCodes } from './page/qr.ts';
import { writePage } from './page/write.ts';
import { type JobResult, Jobs, collect, findReports, readConfiguration, readJson } from './load.ts';
import { R2Store, keys, r2Env, uploadAll } from './store.ts';

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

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
	// An event that cannot be read must not stop the publish: the run then counts as no pull request's.
	const event = readEvent(e.GITHUB_EVENT_PATH, { lenient: true }) ?? {};
	const pr = event.pull_request;
	const repository = e.GITHUB_REPOSITORY ?? event.repository?.full_name;
	return {
		/** A local run gets an id of its own: its files never land in another run's folder. */
		runId: e.GITHUB_RUN_ID ?? `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
		local: !e.GITHUB_RUN_ID,
		attempt: e.GITHUB_RUN_ATTEMPT,
		/** The commit tested: the PR's head, not the merge commit GitHub checks out. */
		sha: pr?.head.sha ?? e.GITHUB_SHA ?? '',
		pr: event.pull_request ? prNumber(event) : undefined,
		/** Whether the run is for a pull request, even one whose event cannot be read. */
		pullRequest: forPullRequest(event, e.GITHUB_EVENT_NAME),
		event,
		eventName: e.GITHUB_EVENT_NAME,
		/** Why a dispatched run's pull request cannot be used. */
		prError: undefined as string | undefined,
		repository,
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
 * is that pull request's in every way (comment, page, fork rules); when GitHub cannot tell, the run
 * moves no pull request's page. A local run is never one.
 */
export async function withPullRequest(run: RunContext, gh: GitHub | undefined): Promise<RunContext> {
	if (run.pr !== undefined || run.local) return run;
	const found = await resolvePullRequest(gh, run.event, run.eventName, run.sha || undefined);
	if (found.pr) return { ...run, pr: found.pr.number, sha: found.pr.head.sha, fork: found.pr.head.repo?.full_name !== run.repository, pullRequest: true };
	if (found.error) return { ...run, pr: found.named, pullRequest: true, prError: found.error };
	return run;
}

const FILM = /\.(mp4|webm|mov)$/i;

/** The reports folder's files the report and the comment may link: inside it, there, not empty films. */
export function referenced(root: string, jobs: Pick<JobResult, 'configurations'>[]) {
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
	return [...paths].sort();
}

export interface PublishOptions {
	root: string;
	reference?: boolean;
	/** Reads the run's artifacts itself, instead of finding them unpacked in `root`. */
	download?: boolean | Parameters<typeof downloadReports>[4];
	/** The run's jobs file; without it, `<root>/jobs.json` when there, else GitHub's API. */
	jobs?: string;
	/** The targets, when not config's (tests). */
	targets?: readonly Target[];
	env?: NodeJS.ProcessEnv;
	/** R2, when not from the environment (tests). */
	store?: R2Store;
	/** GitHub's API, when not the global fetch (tests). */
	fetcher?: typeof fetch;
	/** Keeps the bot's one comment, the link to the pull request's page. */
	post?: boolean;
	today?: string;
	/** The previous src/config/durations.json. */
	durationsFile?: string;
}

export async function publish(options: PublishOptions) {
	const root = options.root;
	const env = options.env ?? process.env;
	const gh = gitHub(env, options.fetcher);
	// On main (`reference`) the run is main's, whatever pull request its commit heads.
	const run = options.reference ? runContext(env) : await withPullRequest(runContext(env), gh);
	const today = options.today ?? day(new Date());
	const notes: string[] = [];
	/** What must fail the step once everything else is written. */
	const errors: string[] = [];
	const jobList = await readJobs(options.jobs, root, run, gh, notes);
	const matrix = await import('../config/matrix.ts');
	const targets = options.targets ?? matrix.targets;
	// What an earlier run passed with the same files did not run again: its results are read from there.
	const earlier = earlierOf(env);
	const everyJob = jobList && withEarlier(jobList, earlier, targets, env.GITHUB_SERVER_URL, run.repository);

	let store = options.store;
	if (!store && !run.fork) {
		const r2 = r2Env(env);
		if (r2.ok) store = R2Store.fromEnv(r2.env);
		else notes.push(`R2 is not configured (${r2.missing.join(', ')}): films and the report page were not uploaded.`);
	}

	const prefix = keys.run(run.runId, run.attempt);
	const early = options.download ? await downloaded({ root, store, prefix, run, gh, notes, how: options.download === true ? {} : options.download, jobs: jobList, earlier }) : { uploaded: new Set<string>(), unread: new Set<string>() };
	const jobs = collect(root, { jobs: everyJob, matrix: [...targets], reused: reusedFrom(earlier, jobList), unread: early.unread });

	let history: History | undefined;
	if (store)
		history = await readHistory(store).catch((error: unknown) => {
			const message = `The check history could not be read: ${firstLine(error)}`;
			if (options.reference) errors.push(message);
			else notes.push(message);
			return undefined;
		});

	const local = new Set(referenced(root, jobs));
	const uploaded = new Set(early.uploaded);
	if (store) for (const path of await upload(store, prefix, root, [...local].filter((p) => !uploaded.has(p)), notes)) uploaded.add(path);
	const available = (path: string) => (store ? uploaded.has(path) : local.has(path));

	const previous = store && run.pr !== undefined && !run.fork ? await previousRun(store, run.pr, { run: run.runId, attempt: run.attempt }).catch(() => undefined) : undefined;
	const { report, details } = buildModel({
		jobs,
		sha: run.sha,
		run: { id: run.runId, attempt: run.attempt, ...(run.runUrl ? { url: run.runUrl } : {}) },
		...(run.repository ? { repository: run.repository } : {}),
		...(run.pr !== undefined && !options.reference ? { pr: run.pr } : {}),
		state: 'done',
		started: firstStart(jobList),
		...(history ? { history } : {}),
		...(previous ? { previous } : {}),
		has: available,
		notes,
		byHand: [...matrix.BY_HAND],
		today
	});
	writePage(root, report, details);
	let page: string | undefined;
	if (store)
		try {
			await putRunPage(store, prefix, report, details);
			page = store.url(`${prefix}/index.html`);
		} catch (error) {
			errors.push(`The report page was not uploaded: ${firstLine(error)}`);
		}

	const posting = options.reference || run.fork || run.pr === undefined ? undefined : await mayPost(gh, run);
	if (posting === true && store && page) {
		try {
			const failed = report.totals.devices.failed + report.totals.devices.broken;
			const shown = await pointPullRequest(store, run.pr!, { run: run.runId, attempt: run.attempt, sha: run.sha, folder: folderOf(run.runId, run.attempt), state: 'done', ...(report.started ? { started: report.started } : {}), failed });
			page = store.url(`${keys.pr(run.pr!)}/index.html`);
			await putQrCodes(store, run.pr!).catch((error: unknown) => notes.push(`The previews' QR codes were not made: ${firstLine(error)}`));
			if (!shown) core.notice('A newer run holds the pull request’s page: this run is in its list of runs');
			if (options.post && gh) {
				const kept = await keepComment(gh, run.pr!, page);
				core.info(`${kept.written ? 'Wrote' : 'Kept'} the bot’s comment ${kept.id}${kept.deleted.length ? `; deleted ${kept.deleted.length} it replaces` : ''}`);
			}
		} catch (error) {
			errors.push(`The pull request’s page or comment was not updated: ${messageOf(error)}`);
		}
	} else if (typeof posting === 'string') core.notice(`The pull request’s page stays as it was: ${posting}`);
	const summary = summaryText(report, page);

	if (options.reference && store && run.sha) {
		const recorded = await recordReference({ store, run, jobs, history });
		history = recorded.history;
		errors.push(...recorded.errors);
	}

	writeDurations(root, jobs, { history, targets, run: run.runUrl, file: options.durationsFile ?? DURATIONS_FILE });

	if (run.summary) await core.summary.addRaw(summary, true).write();
	return { jobs, report, summary, page, uploaded, notes, errors, history, posted: posting === true };
}

/**
 * The run's jobs: from the file given, or `<root>/jobs.json`, or else asked of GitHub. Without them
 * the jobs that left no report are missing, which a note says.
 */
async function readJobs(file: string | undefined, root: string, run: RunContext, gh: GitHub | undefined, notes: string[]): Promise<Job[] | undefined> {
	const jobsFile = file ?? join(root, 'jobs.json');
	if (file && !existsSync(jobsFile)) throw Error(`The run’s jobs (${jobsFile}) do not exist`);
	if (existsSync(jobsFile)) return readJson(jobsFile, Jobs, 'The run’s jobs');
	if (gh && !run.local) {
		try {
			return await runJobs(gh, run.runId);
		} catch (error) {
			notes.push(`The run’s jobs could not be read (${firstLine(error)}): jobs that left no report are missing.`);
			return undefined;
		}
	}
	notes.push('The run’s jobs were not given: jobs that left no report are missing.');
	return undefined;
}

/**
 * Reads the run's artifacts and uploads what each one's reports refer to at once: only the reports and
 * the pictures stay on disk. Returns the paths uploaded, and the targets whose results were there and could not be read.
 */
async function downloaded(input: { root: string; store: R2Store | undefined; prefix: string; run: RunContext; gh: GitHub | undefined; notes: string[]; how: Parameters<typeof downloadReports>[4]; jobs: Job[] | undefined; earlier: readonly Earlier[] }) {
	const { root, store, prefix, run, gh, notes, how, jobs, earlier } = input;
	const uploaded = new Set<string>();
	if (!gh || run.local) throw Error('Only a workflow run with a token can read its artifacts');
	const began = Date.now();
	const ran = jobsByTarget(jobs ?? []);
	const started = new Map([...ran].map(([id, job]) => [`report-${id}`, startOf(job)]));
	const take = async (name: string) => {
		if (!store) return;
		const configurations = findReports(join(root, name)).map((file) => readConfiguration(root, file));
		for (const path of await upload(store, prefix, root, referenced(root, [{ configurations }]), notes, name)) uploaded.add(path);
	};
	const { total, failed, unread, older } = await downloadReports(gh, run.runId, root, take, { ...how, startedAt: (name) => started.get(name) });
	for (const e of earlier) {
		const own = new Set(Object.keys(e.targets).filter((id) => !ran.has(id)).map((id) => `report-${id}`));
		// Without the earlier run's list of results its devices stay as they ended there; the report goes on.
		const before = await downloadReports(gh, e.run, root, take, { ...how, only: (name) => own.has(name) }).catch((error: unknown) => ({ total: 0, failed: [`run ${e.run} (${firstLine(error)})`] }));
		const read = [...own].filter((name) => findReports(join(root, name)).length).length;
		core.info(`Read the results of ${read} of ${own.size} targets run ${e.run} passed with the same files`);
		for (const f of before.failed) core.warning(`Not read: ${f}`);
		if (read < own.size) notes.push(`The results of ${plural(own.size - read, 'device')} of the earlier run ${e.run} could not be read: they show as they ended there.`);
	}
	core.info(`Read the results of ${total - failed.length} of ${total} targets, ${uploaded.size} files kept, in ${Math.round((Date.now() - began) / 1000)} s`);
	// One line each, no list of ids: the devices themselves show as not run in the table.
	for (const f of failed) core.warning(`Not read: ${f}`);
	for (const o of older) core.info(`Only an earlier attempt's results, left out: ${o}`);
	if (failed.length) notes.push(`The results of ${plural(failed.length, 'device')} could not be read: they show as their jobs ended.`);
	if (older.length) notes.push(`${plural(older.length, 'device')} left only an earlier attempt's results: they show as not run.`);
	return { uploaded, unread: new Set(unread.map((name) => name.slice('report-'.length))) };
}

/** Uploads files of the reports folder under the run's keys; returns those that are there now. */
async function upload(store: R2Store, prefix: string, root: string, paths: string[], notes: string[], of?: string) {
	const result = await uploadAll(store, paths.map((path) => ({ key: `${prefix}/${path}`, file: join(root, path) })));
	for (const f of result.failed.slice(0, 10)) core.warning(`${f.key} was not uploaded: ${f.error}`, { title: 'R2 upload' });
	if (result.failed.length) notes.push(`${result.failed.length} of ${paths.length} files${of ? ` of ${of}` : ''} could not be uploaded; their links are left out.`);
	return [...result.done].map((key) => key.slice(prefix.length + 1));
}

/** When the run's first job started. */
function firstStart(jobs: Job[] | undefined) {
	const times = (jobs ?? []).map((j) => (j.started_at ? Date.parse(j.started_at) : NaN)).filter(Number.isFinite);
	return times.length ? Math.min(...times) : undefined;
}

/** Main's run: records it in the history, which tells a flaky check on the pull requests' pages. */
async function recordReference(input: {
	store: R2Store;
	run: RunContext;
	jobs: JobResult[];
	history: History | undefined;
}) {
	const { store, run, jobs } = input;
	const errors: string[] = [];
	const history = await updateHistory(store, (h) => record(h, jobs, { run: run.runId, sha: run.sha, at: Date.now() })).catch((error: unknown) => {
		errors.push(`The check history was not updated: ${firstLine(error)}`);
		return input.history;
	});
	return { history, errors };
}

/** Writes `durations.json`: each target's measured minutes, over the previous file's. */
function writeDurations(root: string, jobs: JobResult[], options: { history?: History; targets: readonly Target[]; run?: string; file: string }) {
	const previous = existsSync(options.file) ? Durations.safeParse(JSON.parse(readFileSync(options.file, 'utf8'))).data : undefined;
	const measured = durations(jobs, { history: options.history, previous, ids: options.targets.map((t) => t.id), run: options.run });
	writeFileSync(join(root, 'durations.json'), JSON.stringify(measured, null, '\t') + '\n');
}

/** Whether the comment may be posted: true, or why not. */
async function mayPost(gh: GitHub | undefined, run: RunContext): Promise<true | string> {
	if (run.prError) return `the pull request could not be told (${run.prError})`;
	if (!gh) return 'no GitHub token to check the pull request’s head';
	try {
		if (!run.local && (await cancelled(gh, run.runId))) return 'the run was cancelled';
		const head = await headOf(gh, run.pr!);
		if (head !== run.sha) return `the pull request has moved on to ${head.slice(0, 7)}`;
		return true;
	} catch (error) {
		return `GitHub could not be asked (${messageOf(error)})`;
	}
}
