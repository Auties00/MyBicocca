// The groups the run's jobs are listed in: GitHub folds the jobs a called workflow runs under the
// name of the job calling it (web-compatibility-group.yml, called once per group). Each group is a
// matrix of its own, below the 256 jobs GitHub takes in one: a run may have more in all (322 in run 51320866412).
import { type Ended, provider } from './runners.ts';
import type { Target } from './schema.ts';

export const GROUPS = [
	'Android 9 to 13',
	'Android 14 to 17',
	'Linux',
	'Older browsers',
	'Windows',
	'iOS and macOS'
] as const;
export type Group = (typeof GROUPS)[number];

/** What runs on Macs, which have a limit of their own. One group, so that a Mac goes to whatever is left. */
export const MAC_GROUPS: readonly Group[] = ['iOS and macOS'];

/** The first Android API level of the second group (Android 14). */
const ANDROID_14 = 34;

export function groupOf(target: Target): Group {
	if (target.kind === 'android')
		return Number(target.api) < ANDROID_14 ? 'Android 9 to 13' : 'Android 14 to 17';
	if (target.kind === 'ios') return 'iOS and macOS';
	if (target.kind === 'old') return 'Older browsers';
	switch (provider.system(target.runner)) {
		case 'linux':
			return 'Linux';
		case 'windows':
			return 'Windows';
		case 'macos':
			return 'iOS and macOS';
	}
}

/** How the names of the steps that run the suite begin (web-compatibility-group.yml): once one ended, its verdict stands (cli/waves.ts). */
export const SUITE_STEP = 'Run the target';

/** The step that fails when the machine's setup stopped twice (setup/steadily.ts), before the suite or in its step. */
export const SETUP_STOPPED_STEP = "The machine's setup stopped";

/** The step that fails when the suite lost its device halfway or its time ran out: the checks left are the next wave's (report/told.ts). */
export const CHECKS_LEFT_STEP = 'Checks are left';

const failedAt = (step: string) => (job: { steps?: { name: string; conclusion?: string | null }[] }) => !!job.steps?.some((s) => s.name === step && s.conclusion === 'failure');
/** Whether the job's machine never got ready: nothing of the app was judged, whatever the suite's step then said. */
export const neverReady = failedAt(SETUP_STOPPED_STEP);
/** Whether the job came only so far: what it told stands, and the rest is still to run. */
export const leftChecks = failedAt(CHECKS_LEFT_STEP);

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

/** What of a job `jobsByTarget` reads. */
interface Attempt extends Ended {
	/** GitHub's id: a later wave's job has a higher one. */
	id?: number;
	name: string;
	/** Whether its machine was lost under it (`lostMachine`, runners.ts), where that was asked (waves.ts). */
	lost?: boolean;
}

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
