// The next wave of the macOS groups: the targets of `groups-macos` (matrix.ts) that no runner took in
// any wave before, or whose runner GitHub lost, with their groups' slots, written to $GITHUB_OUTPUT as
// `groups-macos` (empty when every target ran). GitHub cancels a hosted job that no Mac takes for about
// an hour ("The job was not acquired by Runner of type hosted even after multiple attempts": 26 of 44
// macOS jobs of CI run 51154186076, after 24 minutes to 9 hours in the queue); nothing of such a target
// ran, so a later wave runs it, and a target that no wave ran is reported as not run (load.ts, gate.ts).
// A job whose runner GitHub lost (config/githubRunners.ts) left no log and no result: no verdict on the
// app either, so it runs again too. A job that ran and failed never does.
//
// Environment: GITHUB_OUTPUT; MACOS_GROUPS, the first wave's `groups-macos`; GH_TOKEN, GITHUB_REPOSITORY
// and GITHUB_RUN_ID to list the run's jobs.
import { appendFileSync } from 'node:fs';
import { z } from 'zod';
import { jobsByTarget, targetOfJob } from '../config/groups.ts';
import { provider } from '../config/runners.ts';
import { gitHub, runJobs, type GitHub, type Job } from '../publish/github.ts';

const Groups = z.object({
	include: z.array(z.object({ group: z.string(), 'max-parallel': z.number(), targets: z.string() }))
});
const Targets = z.object({ include: z.array(z.object({ id: z.string() }).passthrough()) });

/** The groups' matrix with only the targets that no job of the run has run yet; '' when none is left. */
export function nextWave(groups: string, jobs: readonly (Job & { lost?: boolean })[]): string {
	if (!groups.trim()) return '';
	const byTarget = jobsByTarget(jobs);
	const include = Groups.parse(JSON.parse(groups)).include.flatMap((g) => {
		const left = Targets.parse(JSON.parse(g.targets)).include.filter((t) => {
			const job = byTarget.get(t.id);
			return !job || provider.neverRan(job) || job.lost === true;
		});
		if (!left.length) return [];
		return [{ group: g.group, 'max-parallel': Math.min(g['max-parallel'], left.length), targets: JSON.stringify({ include: left }) }];
	});
	return include.length ? JSON.stringify({ include }) : '';
}

const Annotations = z.array(z.object({ message: z.string().nullable().optional() }));

/**
 * The jobs, each failed target's job with a runner marked `lost` where GitHub's annotations on it say
 * the runner was lost. Only those are asked about: one question each.
 */
export async function withLost(gh: Pick<GitHub, 'get' | 'repository'>, jobs: readonly Job[]): Promise<(Job & { lost?: boolean })[]> {
	return Promise.all(
		jobs.map(async (job) => {
			// Its suite ended before the runner was lost: that verdict stands. The other kind of target's step is
			// "skipped" in every job, which is no verdict.
			if (job.steps?.some((s) => s.name.startsWith('Run the target') && (s.conclusion === 'success' || s.conclusion === 'failure'))) return job;
			if (job.conclusion !== 'failure' || !job.runner_name || job.id === undefined || !targetOfJob(job.name)) return job;
			const notes = await gh.get(`/repos/${gh.repository}/check-runs/${job.id}/annotations`, Annotations);
			return { ...job, lost: notes.some((n) => provider.lostMachine(n.message ?? '')) };
		})
	);
}

if (import.meta.main) {
	const output = process.env.GITHUB_OUTPUT;
	const gh = gitHub(process.env);
	const run = process.env.GITHUB_RUN_ID;
	if (!output || !gh || !run) {
		console.error('Needs GITHUB_OUTPUT, GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID');
		process.exit(1);
	}
	const jobs = await withLost(gh, await runJobs(gh, run));
	for (const job of jobs) if (job.lost) console.log(`${job.name}: GitHub lost its runner, so it runs again`);
	const next = nextWave(process.env.MACOS_GROUPS ?? '', jobs);
	const count = next ? Groups.parse(JSON.parse(next)).include.reduce((n, g) => n + Targets.parse(JSON.parse(g.targets)).include.length, 0) : 0;
	console.log(count ? `${count} macOS targets got no runner yet, or lost it: they run in the next wave` : 'Every macOS target has run');
	appendFileSync(output, `groups-macos=${next}\n`);
}
