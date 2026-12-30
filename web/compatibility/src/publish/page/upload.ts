// The report page on R2.
//
// A run's page is in the run's folder (`runs/<id>/<attempt>/`, next to the files it links): the page's
// own files (index.html, page.css, page.js), report.json, and devices/<id>.json for each device, read
// only when opened. A pull request's page is at `pr/<n>/`, the same address for every run, the one the
// bot's comment links: the page's files again, `latest.json` naming the newest run's folder, `runs.json`
// listing its runs (the page offers the older ones), and `links/<name>.json`, written by the preview
// jobs (.github/actions/pr-page). The run that comes last by its id and attempt is the newest: an older
// run that ends later never takes the page back.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type R2Store, UNCACHED, keys, parseJson, update } from '../store.ts';
import type { DeviceDetail, Report } from './model.ts';
import { PAGE_FILES } from './write.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Runs listed on the pull request's page, the newest first. */
const MAX_RUNS = 30;

export const RunEntry = z.object({
	run: z.string(),
	attempt: z.string(),
	sha: z.string(),
	/** The run's folder, from the pull request's page. */
	folder: z.string(),
	state: z.enum(['running', 'done', 'cancelled']),
	started: z.number().optional(),
	/** Devices that failed. */
	failed: z.number().optional()
});
export type RunEntry = z.infer<typeof RunEntry>;
export const Latest = RunEntry.extend({ version: z.literal(1) });
export const Runs = z.object({ version: z.literal(1), runs: z.array(RunEntry) });

/** The run's folder seen from the pull request's page. */
export const folderOf = (run: string, attempt: string) => `../../runs/${run}/${attempt}/`;

/** Whether run a comes after run b: a higher id, or the same with a higher attempt. */
export const newer = (a: Pick<RunEntry, 'run' | 'attempt'>, b: Pick<RunEntry, 'run' | 'attempt'>) =>
	Number(a.run) > Number(b.run) || (a.run === b.run && Number(a.attempt) > Number(b.attempt));

async function putFiles(store: Pick<R2Store, 'put'>, prefix: string) {
	for (const file of PAGE_FILES) await store.put(`${prefix}/${file}`, readFileSync(join(HERE, file)), { cacheControl: UNCACHED });
}

/** Writes a run's page into its folder: the page's files, each device's checks, then report.json. */
export async function putRunPage(store: Pick<R2Store, 'put'>, prefix: string, report: Report, details: Map<string, DeviceDetail>, concurrency = 8) {
	await putFiles(store, prefix);
	const todo = report.devices.filter((d) => details.has(d.id));
	await Promise.all(
		Array.from({ length: Math.min(concurrency, todo.length) }, async () => {
			for (let d = todo.shift(); d; d = todo.shift()) await store.put(`${prefix}/${d.file}`, JSON.stringify(details.get(d.id)), { cacheControl: UNCACHED });
		})
	);
	await store.put(`${prefix}/report.json`, JSON.stringify(report), { cacheControl: UNCACHED });
}

/**
 * Points the pull request's page at a run: its entry in runs.json, and latest.json unless a newer run
 * holds it. Returns whether the page now shows this run.
 */
export async function pointPullRequest(store: Pick<R2Store, 'get' | 'put'>, pr: number, entry: RunEntry) {
	const prefix = keys.pr(pr);
	await putFiles(store, prefix);
	await update(
		store,
		`${prefix}/runs.json`,
		async (stored) => {
			const runs = stored ? parseJson(Runs, stored.body).runs : [];
			const next = [entry, ...runs.filter((r) => !(r.run === entry.run && r.attempt === entry.attempt))].sort((a, b) => (newer(a, b) ? -1 : newer(b, a) ? 1 : 0)).slice(0, MAX_RUNS);
			return { value: undefined, body: JSON.stringify({ version: 1, runs: next }) };
		},
		{ cacheControl: UNCACHED }
	);
	return update(
		store,
		`${prefix}/latest.json`,
		async (stored) => {
			const current = stored ? parseJson(Latest, stored.body) : undefined;
			if (current && newer(current, entry)) return { value: false };
			return { value: true, body: JSON.stringify({ version: 1, ...entry }) };
		},
		{ cacheControl: UNCACHED }
	);
}

/** The newest run the pull request's page showed before this one, and its problems: what "new" is measured by. */
export async function previousRun(store: Pick<R2Store, 'get'>, pr: number, run: Pick<RunEntry, 'run' | 'attempt'>) {
	const stored = await store.get(`${keys.pr(pr)}/runs.json`);
	if (!stored) return undefined;
	const before = parseJson(Runs, stored.body).runs.find((r) => r.state === 'done' && newer(run, r));
	if (!before) return undefined;
	const report = await store.get(`${keys.run(before.run, before.attempt)}/report.json`);
	if (!report) return undefined;
	const problems = z.object({ problems: z.array(z.object({ id: z.string() })) }).parse(JSON.parse(report.body.toString('utf8'))).problems.map((p) => p.id);
	return { run: `${before.run}/${before.attempt}`, sha: before.sha, problems };
}
