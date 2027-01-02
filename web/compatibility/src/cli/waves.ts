// The next wave of the matrix, of its targets on Macs or of the others:
//
//   node src/cli/waves.ts macos|others
//
// the run's targets (matrix.ts) that no machine took in any wave before, or whose machine GitHub lost, written to
// $GITHUB_OUTPUT as `groups` (empty when every target ran). GitHub cancels a job on a Mac that it has none for ("The job was not acquired by Runner of type
// hosted even after multiple attempts": 26 of 44 macOS jobs of CI run 51154186076, one every 15 minutes while others
// waited), and any job after 24 hours in its queue; nothing of such a target
// ran, so a later wave runs it, and a target that no wave ran is reported as not run (load.ts, gate.ts).
// A job whose runner GitHub lost (config/githubRunners.ts) left no log and no result: no verdict on the
// app either, so it runs again too; as does one whose machine did not get ready (src/setup/steadily.ts). A job that
// ran and failed never does.
//
// The first wave asks for the run's share of machines (config/plan.ts). Where GitHub had none for some of its jobs, the
// next asks for no more than it did give at once: those wait for their turn in the matrix, not in GitHub's
// queue, where they would end the same way.
//
// Environment: GITHUB_OUTPUT; GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID to list the run's jobs; MYBICOCCA_EARLIER,
// the targets the run has no jobs for (publish/earlier.ts).
import { appendFileSync } from 'node:fs';
import { z } from 'zod';
import { type Group, MAC_GROUPS, SUITE_STEP, jobName, jobsByTarget, leftChecks, neverReady, targetOfJob } from '../config/groups.ts';
import { targets } from '../config/matrix.ts';
import { type Plan, matrixOf, plan } from '../config/plan.ts';
import { provider } from '../config/runners.ts';
import { earlierOf, untested } from '../publish/earlier.ts';
import { gitHub, runJobs, type GitHub, type Job } from '../publish/github.ts';

/** The least a wave asks for at once, however few machines the one before got. */
export const LEAST = 5;

/** How many of a group's jobs ran at the same time, at most. */
export function atOnce(group: Group, jobs: readonly Job[]): number {
	const changes = jobs
		.filter((job) => job.name.startsWith(jobName(group, '')) && job.runner_name && job.started_at && job.completed_at)
		.flatMap((job) => [
			{ at: Date.parse(job.started_at!), by: 1 },
			{ at: Date.parse(job.completed_at!), by: -1 }
		])
		.sort((x, y) => x.at - y.at || x.by - y.by);
	let now = 0;
	return changes.reduce((most, change) => Math.max(most, (now += change.by)), 0);
}

/** The groups with only the targets that no job of the run has run yet, or not to the end; none when all have. */
export function nextWave(plans: readonly Plan[], jobs: readonly (Job & { lost?: boolean })[]): Plan[] {
	const byTarget = jobsByTarget(jobs);
	/** Those an earlier wave's job told something of: the next is given its results. */
	const told = new Set(jobs.filter(leftChecks).map((job) => targetOfJob(job.name)));
	return plans.flatMap(({ group, targets: own, maxParallel }) => {
		const left = own.filter((t) => {
			const job = byTarget.get(t.id);
			return !job || provider.neverRan(job) || job.lost === true;
		});
		if (!left.length) return [];
		const refused = left.some((t) => byTarget.has(t.id) && provider.neverRan(byTarget.get(t.id)!));
		return [{ group, targets: left.map((t) => (told.has(t.id) ? { ...t, told: true } : t)), maxParallel: Math.min(refused ? Math.max(LEAST, atOnce(group, jobs)) : maxParallel, left.length) }];
	});
}

const Annotations = z.array(z.object({ message: z.string().nullable().optional() }));

/**
 * The jobs, each failed target's job with a runner marked `lost` where GitHub's annotations on it say
 * the runner was lost. Only those are asked about: one question each. One cancelled on its runner
 * before the suite had ended told nothing either, and is `lost` too.
 */
export async function withLost(gh: Pick<GitHub, 'get' | 'repository'>, jobs: readonly Job[]): Promise<(Job & { lost?: boolean })[]> {
	return Promise.all(
		jobs.map(async (job) => {
			if (neverReady(job) || leftChecks(job)) return { ...job, lost: true };
			// Its suite ended before the runner was lost: that verdict stands. The other kind of target's step is
			// "skipped" in every job, which is no verdict.
			if (job.steps?.some((s) => s.name.startsWith(SUITE_STEP) && (s.conclusion === 'success' || s.conclusion === 'failure'))) return job;
			// GitHub ends a job by itself where its machine stands still. A run someone cancels plans no next wave.
			if (job.conclusion === 'cancelled' && job.runner_name && targetOfJob(job.name)) return { ...job, lost: true };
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
	const which = process.argv[2];
	if (!output || !gh || !run || (which !== 'macos' && which !== 'others')) {
		console.error('Usage: node src/cli/waves.ts macos|others, with GITHUB_OUTPUT, GH_TOKEN, GITHUB_REPOSITORY and GITHUB_RUN_ID');
		process.exit(1);
	}
	const plans = plan(untested(targets, earlierOf(process.env))).filter((p) => MAC_GROUPS.includes(p.group) === (which === 'macos'));
	const jobs = await withLost(gh, await runJobs(gh, run));
	for (const job of jobs) if (job.lost) console.log(`${job.name}: its machine was lost or did not get ready, so it runs again`);
	const next = nextWave(plans, jobs);
	for (const p of next) console.log(`${p.group}: ${p.targets.length} jobs got no machine yet, or lost it: they run in the next wave, ${p.maxParallel} at once`);
	if (!next.length) console.log('Every target has run');
	appendFileSync(output, `groups=${matrixOf(next)}\n`);
}
