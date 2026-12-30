// The report page from a run's start: the `report-start` job of web-app.yml runs it (src/cli/report-start.ts)
// right after the matrix is chosen, so that the pull request's page shows the new run at once,
// every device still running, and the bot's one comment links it. The report job's publish replaces
// the run's report.json at the end (src/publish/run.ts).
//
// A device that an earlier run passed with the same files (src/publish/earlier.ts) does not run again: it is
// shown as it ended there, with that run's name.
//
// It writes nothing for a run that is not a pull request's, for a
// fork's (no secrets: its run passes without publishing), or without R2.
//
// Environment: as publish (src/publish/run.ts): the R2 variables, GITHUB_*, GH_TOKEN with
// `pull-requests: write` (the comment) and MYBICOCCA_EARLIER.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Target } from '../config/schema.ts';
import { type Earlier, type Reused, earlierOf, markReused } from './earlier.ts';
import { day } from './gate.ts';
import { gitHub, keepComment } from './github.ts';
import { collect } from './load.ts';
import { type DeviceRow, type Report, buildModel } from './page/model.ts';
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

/**
 * Gives the devices that do not run again the state they ended in, and what their checks came to where the page of
 * that run is there to say it.
 */
async function showReused(store: Pick<R2Store, 'get'>, report: Report, earlier: readonly Earlier[]) {
	for (const e of earlier) {
		const stored = await store.get(`${keys.run(e.run, e.attempt)}/report.json`).catch(() => undefined);
		const before = new Map((stored ? (JSON.parse(stored.body.toString('utf8')) as Report).devices : []).map((d) => [d.id, d]));
		for (const device of (report.devices as Reused[]).filter((d) => d.reused?.run === e.run)) {
			const was: Partial<DeviceRow> = before.get(device.id) ?? {};
			report.totals.devices[device.state]--;
			device.state = e.targets[device.id] === 'success' ? 'passed' : 'failed';
			report.totals.devices[device.state]++;
			delete device.why;
			if (was.state !== device.state || !was.counts) continue;
			for (const key of ['what', 'counts', 'areas', 'minutes'] as const) if (was[key] !== undefined) Object.assign(device, { [key]: was[key] });
			for (const key of Object.keys(was.counts) as (keyof DeviceRow['counts'])[]) report.totals.checks[key] += was.counts[key];
		}
	}
}

/** What it did, in a sentence. */
export async function startReport(options: StartOptions = {}): Promise<{ written: boolean; why: string; page?: string }> {
	const env = options.env ?? process.env;
	const skip = (why: string) => ({ written: false, why });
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
	const matrix = await import('../config/matrix.ts');
	const targets = options.targets ?? matrix.targets;
	const earlier = earlierOf(env);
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
			has: () => false,
			notes: [],
			byHand: [...matrix.BY_HAND],
			today: day(new Date(started))
		});
		markReused(report, earlier);
		await showReused(store, report, earlier);
		await putRunPage(store, keys.run(run.runId, run.attempt), report, details);
		const shown = await pointPullRequest(store, run.pr, { run: run.runId, attempt: run.attempt, sha: run.sha, folder: folderOf(run.runId, run.attempt), state: 'running', started });
		const page = store.url(`${keys.pr(run.pr)}/index.html`);
		// Codes of the previews there are already: a push's previews come from its earlier commit.
		await putQrCodes(store, run.pr).catch(() => undefined);
		if (!shown) return { written: true, why: 'a newer run holds the pull request’s page: this run is in its list', page };
		if (gh) await keepComment(gh, run.pr, page);
		return { written: true, why: `the page of pull request #${run.pr} shows run ${run.runId}/${run.attempt}, ${report.totals.devices.running} devices running`, page };
	} finally {
		rmSync(empty, { recursive: true, force: true });
	}
}
