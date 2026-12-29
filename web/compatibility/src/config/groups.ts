// The groups the run's jobs are listed in: GitHub folds the jobs a called workflow runs under the
// name of the job calling it (web-compatibility-group.yml, called once per group). Each group is a
// matrix with slots of its own (plan.ts), and slots do not move between groups when one ends early:
// every group added lengthens the run (four Android groups instead of two: about 41 h, not 37).
import { RUNNERS } from './runners.ts';
import type { Target } from './schema.ts';

export const GROUPS = [
	'Android 9 to 13',
	'Android 14 to 17',
	'Linux',
	'Older browsers',
	'Windows',
	'iOS',
	'macOS'
] as const;
export type Group = (typeof GROUPS)[number];

/** The groups on macOS runners, which have a limit of their own; the others share the rest. */
export const MAC_GROUPS: readonly Group[] = ['iOS', 'macOS'];

/** The first Android API level of the second group (Android 14). */
const ANDROID_14 = 34;

export function groupOf(target: Target): Group {
	if (target.kind === 'android')
		return Number(target.api) < ANDROID_14 ? 'Android 9 to 13' : 'Android 14 to 17';
	if (target.kind === 'ios') return 'iOS';
	if (target.kind === 'old') return 'Older browsers';
	switch (RUNNERS[target.runner]) {
		case 'linux':
			return 'Linux';
		case 'windows':
			return 'Windows';
		case 'macos':
			return 'macOS';
	}
}

/** The job of web-compatibility-full.yml that calls web-app.yml: the full set's jobs are named after it too. */
export const CALLER = 'Full set';

/** A job's name in web-app.yml, whichever workflow called it: `Full set / iOS / ios-x` is `iOS / ios-x`. */
export const ownName = (name: string) => (name.startsWith(`${CALLER} / `) ? name.slice(CALLER.length + 3) : name);

/** A target's job as GitHub names it: the calling job's name, then the called one's. */
export const jobName = (group: Group, id: string) => `${group} / ${id}`;

/**
 * The target a job ran, by its name; undefined for the run's other jobs. Only the groups' own names
 * count: `Prototypes / opera` is not the target `opera`.
 */
export function targetOfJob(name: string): string | undefined {
	const group = GROUPS.find((g) => name.startsWith(jobName(g, '')));
	return group && name.slice(jobName(group, '').length);
}

/** What of a job these functions read: its name, how it ended, and the runner that took it. */
interface Attempt {
	/** GitHub's id: a later wave's job has a higher one. */
	id?: number;
	name: string;
	conclusion?: string | null;
	runner_name?: string | null;
	/** Whether GitHub lost the runner under it (`LOST_RUNNER`), where that was asked (waves.ts). */
	lost?: boolean;
}

/**
 * GitHub's words on a job whose hosted runner it lost: the job ends as failed, its log and its results
 * are gone (BlobNotFound), and nothing of the app was judged. 8 of the 13 jobs on the xcode-27 image in
 * CI runs 51320866412 and 51976516744 ended so, none of the 21 on macos-26 and macos-15.
 */
export const LOST_RUNNER = /hosted runner lost communication with the server/i;

/**
 * Whether GitHub cancelled the job before any runner took it ("The job was not acquired by Runner of
 * type hosted even after multiple attempts": macOS jobs left waiting for a Mac, CI run 51154186076).
 * Nothing of the target ran: it is not a result, and a later wave runs the target again.
 */
export const neverRan = (job: Attempt) =>
	// GitHub lists no runner (null or empty); a job given without the field says nothing of it.
	job.conclusion === 'cancelled' && job.runner_name !== undefined && !job.runner_name;

/**
 * Each target's job: a macOS target can have one per wave (web-app.yml), all named alike. The one a
 * runner took and kept stands for the target, then one whose runner was lost, then one no runner
 * took; among alike, the later wave's (the higher id), or the one listed last.
 */
export function jobsByTarget<J extends Attempt>(jobs: readonly J[]): Map<string, J> {
	const rank = (job: J) => (!job.runner_name ? 0 : job.lost ? 1 : 2);
	const chosen = new Map<string, J>();
	for (const job of jobs) {
		const id = targetOfJob(job.name);
		if (!id) continue;
		const before = chosen.get(id);
		const later = before?.id === undefined || job.id === undefined || job.id > before.id;
		if (!before || rank(job) > rank(before) || (rank(job) === rank(before) && later)) chosen.set(id, job);
	}
	return chosen;
}
