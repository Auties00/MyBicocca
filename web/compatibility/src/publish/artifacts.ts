// The run's `report-*` artifacts, a few at a time: together they are larger than a hosted
// runner's disk. Each is downloaded and unpacked, handed over (publish uploads its films and
// evidence), and cut down to what publish still reads: the CTRF reports.
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { firstLine } from '../errors.ts';
import { REPORT_FILE } from '../report/names.ts';
import { targetOfJob } from '../config/groups.ts';
import type { GitHub, Job } from './github.ts';

const Artifacts = z.object({
	artifacts: z.array(z.object({ id: z.number(), name: z.string(), size_in_bytes: z.number().default(0), expired: z.boolean().optional(), created_at: z.string().nullable().optional() }))
});

export interface ReportArtifact {
	id: number;
	name: string;
	size: number;
	/** When it was made; '' when GitHub does not say. */
	at: string;
}

/** The run's artifacts with a target's results, by name: of several of one name (a job run again) the newest. */
export async function reportArtifacts(gh: GitHub, runId: string) {
	const newest = new Map<string, ReportArtifact>();
	for (let page = 1; page < 100; page++) {
		const { artifacts } = await gh.get(`/repos/${gh.repository}/actions/runs/${runId}/artifacts?per_page=50&page=${page}`, Artifacts);
		for (const a of artifacts) {
			const at = a.created_at ?? '';
			if (a.name.startsWith('report-') && !a.expired && at >= (newest.get(a.name)?.at ?? '')) newest.set(a.name, { id: a.id, name: a.name, size: a.size_in_bytes, at });
		}
		if (artifacts.length < 50) break;
	}
	return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * When a job started, as its artifact's age is judged: null for one that never got a machine, which made none
 * (GitHub gives it an empty runner_name and its creation as its start, run 52553481303, or no start). A field
 * left out, as in a list written by hand, says nothing. A job that a second attempt did not run again keeps its first start.
 */
export const startOf = (job: Job) => (job.runner_name === '' || job.runner_name === null || job.started_at === null ? null : job.started_at);

/** Whether an artifact is an earlier attempt's: made before its job started, or of a job that made none. */
const outdated = (artifact: Pick<ReportArtifact, 'at'>, started: string | null | undefined) => started === null || (!!started && !!artifact.at && Date.parse(artifact.at) < Date.parse(started));

/** How a target's job counts that ended as passed and left no results: nothing says what it ran. */
export const NO_REPORT = 'success, but left no report';

/** The jobs, a target's that passed without leaving its results marked so: that is no pass. */
export function reported(jobs: readonly Job[], artifacts: readonly ReportArtifact[]): Job[] {
	const byName = new Map(artifacts.map((a) => [a.name, a]));
	return jobs.map((job) => {
		const id = targetOfJob(job.name);
		if (!id || job.conclusion !== 'success') return job;
		const artifact = byName.get(`report-${id}`);
		return artifact && !outdated(artifact, startOf(job)) ? job : { ...job, conclusion: NO_REPORT };
	});
}

/** Deletes everything in an unpacked artifact but its reports. */
function slim(folder: string) {
	for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
		const path = join(entry.parentPath, entry.name);
		if (entry.isFile() && entry.name !== REPORT_FILE) rmSync(path, { force: true });
	}
}

const unzip = async (archive: string, into: string): Promise<void> => {
	await promisify(execFile)('unzip', ['-q', '-o', archive, '-d', into], { timeout: 600_000 });
};

/**
 * Downloads every report into `<root>/<name>/`, a few at a time, and calls `take` with each before
 * it is cut down. Returns those that could not be read (`failed` with why, `unread` by name), and those left
 * out as older than their job.
 *
 * `only` says which artifacts are wanted, by name; the others are not looked at. `startedAt` gives when the run's newest job for an artifact (`report-<target>`) started: an artifact
 * made before it is an earlier attempt's, left by a job that ran again and made none of its own (it
 * failed or was stopped first). It is left out, so that the job is judged by what it did this time:
 * no results, never a pass (`startOf`).
 *
 * The largest go first: two of 600 MB, among 171 of 24 MB (run 52150353281), left for last would run alone.
 * Eight at once read those 171 in 24 s where three took 42; sixteen were no faster.
 */
export async function downloadReports(
	gh: GitHub,
	runId: string,
	root: string,
	take: (name: string) => Promise<void>,
	{ concurrency = 8, pauses = [2000, 10_000], unpack = unzip, only = (_name: string): boolean => true, startedAt = (_name: string): string | null | undefined => undefined } = {}
) {
	const found = (await reportArtifacts(gh, runId)).filter((a) => only(a.name));
	const older = found.filter((a) => outdated(a, startedAt(a.name)));
	const todo = found.filter((a) => !older.includes(a)).sort((a, b) => b.size - a.size);
	const total = todo.length;
	const failed: string[] = [];
	const unread: string[] = [];
	await Promise.all(
		Array.from({ length: concurrency }, async () => {
			for (let one = todo.shift(); one; one = todo.shift()) {
				const folder = join(root, one.name);
				const archive = `${folder}.zip`;
				try {
					mkdirSync(folder, { recursive: true });
					for (let attempt = 0; ; attempt++)
						try {
							await gh.save(`/repos/${gh.repository}/actions/artifacts/${one.id}/zip`, archive);
							await unpack(archive, folder);
							break;
						} catch (error) {
							// A download that broke off, or an archive cut short by one.
							if (attempt >= pauses.length) {
								// Half of a device's results would pass for all it left.
								rmSync(folder, { recursive: true, force: true });
								throw error;
							}
							await delay(pauses[attempt]);
						}
					rmSync(archive, { force: true });
					await take(one.name);
					slim(folder);
				} catch (error) {
					failed.push(`${one.name} (${firstLine(error)})`);
					unread.push(one.name);
					rmSync(archive, { force: true });
				}
			}
		})
	);
	return { total, failed, unread, older: older.map((a) => a.name) };
}
