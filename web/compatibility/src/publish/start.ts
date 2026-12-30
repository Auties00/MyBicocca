// The report page from a run's start: the `report-start` job of web-app.yml runs it (src/cli/report-start.ts)
// right after the matrix is chosen, so that the pull request's page shows the new run at once,
// every device still running, and the bot's one comment links it. The report job's publish replaces
// the run's report.json at the end (src/publish/run.ts).
//
// It writes nothing for a run that is not a pull request's (the full set, its waves, main), for a
// fork's (no secrets: its run passes without publishing), or without R2.
//
// Environment: as publish (src/publish/run.ts): the R2 variables, GITHUB_*, GH_TOKEN with
// `pull-requests: write` (the comment) and MYBICOCCA_SELECTION / MYBICOCCA_SMALL_DAY (the targets).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { wholes } from '../config/parts.ts';
import type { Target } from '../config/schema.ts';
import { dayOf, pullRequestsOwn, select, selectionOf } from '../config/selection.ts';
import { day } from './gate.ts';
import { gitHub, keepComment } from './github.ts';
import { collect } from './load.ts';
import { buildModel } from './page/model.ts';
import { putQrCodes } from './page/qr.ts';
import { folderOf, pointPullRequest, putRunPage } from './page/upload.ts';
import { runContext, withPullRequest } from './run.ts';
import { R2Store, keys, r2Env } from './store.ts';

export interface StartOptions {
	env?: NodeJS.ProcessEnv;
	fetcher?: typeof fetch;
	store?: Pick<R2Store, 'get' | 'put' | 'url'>;
	targets?: readonly Target[];
	now?: number;
}

/** What it did, in a sentence. */
export async function startReport(options: StartOptions = {}): Promise<{ written: boolean; why: string; page?: string }> {
	const env = options.env ?? process.env;
	const skip = (why: string) => ({ written: false, why });
	if (!pullRequestsOwn(env)) return skip('a run started by hand by name is no pull request’s');
	const gh = gitHub(env, options.fetcher);
	const run = await withPullRequest(runContext(env), gh);
	if (run.pr === undefined) return skip(run.prError ? `the pull request could not be told (${run.prError})` : 'not a pull request’s run');
	if (run.fork) return skip('a fork’s run has no access to R2: its page is not written');
	let store = options.store;
	if (!store) {
		const r2 = r2Env(env);
		if (!r2.ok) return skip(`R2 is not configured (${r2.missing.join(', ')})`);
		store = R2Store.fromEnv(r2.env);
	}
	const all = options.targets ?? (await import('../config/matrix.ts')).targets;
	const selection = selectionOf(env);
	const { targets, left } = select(all, selection, dayOf(env));
	// Every target without results yet: collect over an empty folder.
	const empty = mkdtempSync(join(tmpdir(), 'report-start-'));
	try {
		const jobs = collect(empty, { matrix: [...targets] });
		const started = options.now ?? Date.now();
		const { report, details } = buildModel({
			jobs,
			sha: run.sha,
			run: { id: run.runId, attempt: run.attempt, ...(run.runUrl ? { url: run.runUrl } : {}) },
			...(run.repository ? { repository: run.repository } : {}),
			pr: run.pr,
			state: 'running',
			started,
			selection,
			has: () => false,
			notes: left.length ? [`Not in this run: ${wholes(left).join(', ')}.`] : [],
			today: day(new Date(started))
		});
		await putRunPage(store, keys.run(run.runId, run.attempt), report, details);
		const shown = await pointPullRequest(store, run.pr, { run: run.runId, attempt: run.attempt, sha: run.sha, folder: folderOf(run.runId, run.attempt), state: 'running', started });
		const page = store.url(`${keys.pr(run.pr)}/index.html`);
		// Codes of the previews there are already: a push's previews come from its earlier commit.
		await putQrCodes(store, run.pr).catch(() => undefined);
		if (!shown) return { written: true, why: 'a newer run holds the pull request’s page: this run is in its list', page };
		if (gh) await keepComment(gh, run.pr, page);
		return { written: true, why: `the page of pull request #${run.pr} shows run ${run.runId}/${run.attempt}, ${report.devices.length} devices running`, page };
	} finally {
		rmSync(empty, { recursive: true, force: true });
	}
}
