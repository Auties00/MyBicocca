// The order jobs start in, from the durations the publish step last measured (durations.json), how many of a group
// may run at once, and the lines the workflow reads them from.
import { existsSync, readFileSync } from 'node:fs';
import { firefox12Tablet, imageChromeBelow } from './android.ts';
import { DURATIONS_FILE } from './files.ts';
import { FIRST_SHARE, isFirst } from './first.ts';
import { GROUPS, type Group, groupOf, MAC_GROUPS } from './groups.ts';
import { IOS_UNSUPPORTED } from './ios.ts';
import { targets } from './matrix.ts';
import { type Machines, provider } from './runners.ts';
import { Durations, type Target } from './schema.ts';

/**
 * Minutes of a whole iOS target by its release's major, from CI run 51320866412: its passing scenarios
 * took twice as long on 17.5 as on 15.5, 1.3 to 1.8 times on 18.6 and 26, and 3.5 times on 27.
 */
const IOS_MINUTES: Readonly<Record<string, number>> = { '15': 210, '17': 300, '18': 310, '26': 300, '27': 530 };

/** The in-app views run fewer scenarios than Safari: their share of its minutes. */
const IN_APP: Readonly<Record<string, number>> = { sfsafariviewcontroller: 0.55, wkwebview: 0.75 };

/** Minutes a job is expected to take before it has been measured. */
export function estimate(target: Target): number {
	switch (target.kind) {
		case 'ios':
			// Below app.html's gate only the notice is checked.
			if (target.version === IOS_UNSUPPORTED) return 10;
			return ((IOS_MINUTES[target.version.split('.')[0]] ?? 300) * (IN_APP[target.browser] ?? 1)) / (target.part?.of ?? 1) + (target.part ? 15 : 0);
		case 'android':
			// The image's own Chrome, older than the app's oldest, gets only its notice checked. The others
			// took 160 to 310 minutes (CI runs 51320866412 and 51918258875), about 5 of them to start; Firefox
			// on the tablets of Android 12 and 12L takes up to 1.8 times as long as it did (`firefox12Tablet`).
			return (imageChromeBelow(target) ? 10 : target.api === '28' ? 270 : firefox12Tablet(target) ? 480 : 220) * target.screens.length / (target.part?.of ?? 1) + (target.part ? 5 : 0);
		case 'desktop':
			// In parts: Firefox on Windows for ARM (matrix.ts).
			return target.part ? 240 / target.part.of + 5 : 75;
		case 'sweep':
			return 60;
		case 'old':
		case 'other':
			return 45;
	}
}

/** The last measured durations (the `Durations` format of schema.ts), or none before the first. */
export function readDurations(file = DURATIONS_FILE): Durations | undefined {
	if (!existsSync(file)) return undefined;
	return Durations.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export const minutesOf = (target: Target, durations?: Durations) =>
	durations?.minutes[target.id] ?? estimate(target);

/**
 * Targets where a fault is thought most likely after December 2026's runs and changes: they start first,
 * so that it shows within hours, not at the end of the run. By the plan's minutes the run ends no later.
 */
export const RISKY =
	/^android-.*(-phone-firefox|-foldable|-opera)|^ios-26\.5-|^(opera|vivaldi|chrome-141|windows-2025-firefox-125)$/;

/**
 * The order jobs start in: of the first devices the quickest first, for a first answer of each kind of browser; of the
 * others the RISKY ones and then the longest, with which the whole ends soonest. Equal ones keep the written order.
 */
export function ordered(list: readonly Target[], durations?: Durations): Target[] {
	const minutes = (t: Target) => minutesOf(t, durations);
	const first = list.filter((t) => isFirst(t)).sort((a, b) => minutes(a) - minutes(b));
	const others = list.filter((t) => !isFirst(t)).sort((a, b) => Number(RISKY.test(b.id)) - Number(RISKY.test(a.id)) || minutes(b) - minutes(a));
	return [...first, ...others];
}

/** When the last of the jobs ends, in minutes, each in turn on the machine free first. */
export function lasts(jobs: readonly Target[], machines: number, durations?: Durations): number {
	const free = Array<number>(machines).fill(0);
	for (const job of jobs) free[free.indexOf(Math.min(...free))] += minutesOf(job, durations);
	return Math.max(...free);
}

/**
 * The machines of each group, together no more than given: one each, and every further one for the group that would
 * end last. So none waits for another, and all end at about the same time.
 */
export function shares(list: readonly Target[], machines: Machines, durations?: Durations): Map<Group, number> {
	const given = new Map<Group, number>();
	for (const mac of [true, false]) {
		const groups = GROUPS.filter((g) => MAC_GROUPS.includes(g) === mac)
			.map((group) => ({ group, jobs: ordered(list.filter((t) => groupOf(t) === group), durations), machines: 1, ends: 0 }))
			.filter((g) => g.jobs.length);
		for (const g of groups) g.ends = lasts(g.jobs, 1, durations);
		for (let left = (mac ? machines.macos : machines.others) - groups.length; left > 0; left--) {
			const open = groups.filter((g) => g.machines < g.jobs.length);
			if (!open.length) break;
			const last = open.reduce((a, b) => (b.ends > a.ends ? b : a));
			last.ends = lasts(last.jobs, ++last.machines, durations);
		}
		for (const g of groups) given.set(g.group, g.machines);
	}
	return given;
}

export interface Plan {
	group: Group;
	targets: Target[];
	maxParallel: number;
}

/**
 * One matrix per group with targets in the list (GitHub refuses an empty one), with how many of its jobs may run at
 * once: of a run's share (provider.share), what FIRST_SHARE keeps for the first devices, or the rest. A group's
 * machines are those it gets with the whole matrix, however few of its targets are left: the same in every run, so
 * that the next run takes over a group's machines as they are (web-app.yml).
 */
export function plan(list: readonly Target[] = targets, durations = readDurations(), { first = false } = {}): Plan[] {
	const { share } = provider;
	const machines = first ? FIRST_SHARE : { macos: share.macos - FIRST_SHARE.macos, others: share.others - FIRST_SHARE.others };
	const given = shares(targets.filter((t) => isFirst(t) === first), machines, durations);
	return GROUPS.flatMap((group) => {
		const own = ordered(
			list.filter((t) => groupOf(t) === group),
			durations
		);
		return own.length ? [{ group, targets: own, maxParallel: Math.min(own.length, given.get(group) ?? 1) }] : [];
	});
}

/** Groups as the matrix of the workflow's calls, each with its own of targets, as text; '' for none, which GitHub refuses. */
export const matrixOf = (plans: readonly Plan[]) =>
	plans.length ? JSON.stringify({ include: plans.map((p) => ({ group: p.group, 'max-parallel': p.maxParallel, targets: JSON.stringify({ include: p.targets }) })) }) : '';

/** A run's calls: the devices that start first (first.ts), and all the others behind them. */
export const calls = (list: readonly Target[], durations = readDurations()) => ({
	first: plan(list.filter((t) => isFirst(t)), durations, { first: true }),
	groups: plan(list.filter((t) => !isFirst(t)), durations)
});

/**
 * The lines for $GITHUB_OUTPUT: the matrices of the groups the workflow calls, those on macOS apart (they have waves
 * of their own). A line is empty where nothing is left to run.
 */
export function outputs(list: readonly Target[], durations = readDurations()): string {
	return Object.entries(calls(list, durations))
		.map(([name, plans]) => {
			const matrix = (mac: boolean) => matrixOf(plans.filter((p) => MAC_GROUPS.includes(p.group) === mac));
			return `${name}=${matrix(false)}\n${name}-macos=${matrix(true)}\n`;
		})
		.join('');
}
