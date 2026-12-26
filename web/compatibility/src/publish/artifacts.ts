// The run's `report-*` artifacts, three at a time: together they are larger than a hosted
// runner's disk. Each is downloaded and unpacked, handed over (publish uploads its films and
// evidence), and cut down to what publish still reads: the CTRF reports and the pictures it compares.
import { execFile } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { z } from 'zod';
import { firstLine } from '../errors.ts';
import { REPORT_FILE, posix } from '../report/names.ts';
import type { GitHub } from './github.ts';

const Artifacts = z.object({
	artifacts: z.array(z.object({ id: z.number(), name: z.string(), expired: z.boolean().optional(), created_at: z.string().nullable().optional() }))
});

/** The run's artifacts with a target's results: of several of one name (a job run again) the newest. */
export async function reportArtifacts(gh: GitHub, runId: string) {
	const newest = new Map<string, { id: number; name: string; at: string }>();
	for (let page = 1; page < 100; page++) {
		const { artifacts } = await gh.get(`/repos/${gh.repository}/actions/runs/${runId}/artifacts?per_page=50&page=${page}`, Artifacts);
		for (const a of artifacts) {
			const at = a.created_at ?? '';
			if (a.name.startsWith('report-') && !a.expired && at >= (newest.get(a.name)?.at ?? '')) newest.set(a.name, { id: a.id, name: a.name, at });
		}
		if (artifacts.length < 50) break;
	}
	return [...newest.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Deletes everything in an unpacked artifact but its reports and the pictures compared with main's. */
function slim(folder: string) {
	for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
		const path = join(entry.parentPath, entry.name);
		if (entry.isFile() && entry.name !== REPORT_FILE && !`/${posix(relative(folder, path))}`.includes('/pictures/')) rmSync(path, { force: true });
	}
}

const unzip = async (archive: string, into: string): Promise<void> => {
	await promisify(execFile)('unzip', ['-q', '-o', archive, '-d', into], { timeout: 600_000 });
};

/**
 * Downloads every report into `<root>/<name>/`, a few at a time, and calls `take` with each before
 * it is cut down. Returns those that could not be read.
 */
export async function downloadReports(gh: GitHub, runId: string, root: string, take: (name: string) => Promise<void>, { concurrency = 3, pauses = [2000, 10_000], unpack = unzip } = {}) {
	const todo = await reportArtifacts(gh, runId);
	const total = todo.length;
	const failed: string[] = [];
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
							if (attempt >= pauses.length) throw error;
							await delay(pauses[attempt]);
						}
					rmSync(archive, { force: true });
					await take(one.name);
					slim(folder);
				} catch (error) {
					failed.push(`${one.name} (${firstLine(error)})`);
					rmSync(archive, { force: true });
				}
			}
		})
	);
	return { total, failed };
}
