// The order jobs start in and the slots each group's matrix takes, from the durations the publish step
// last measured (durations.json), and the lines the workflow reads them from.
import { existsSync, readFileSync } from 'node:fs';
import { imageChromeBelow } from './android.ts';
import { DURATIONS_FILE } from './files.ts';
import { GROUPS, type Group, groupOf, MAC_GROUPS } from './groups.ts';
import { IOS_UNSUPPORTED } from './ios.ts';
import { targets } from './matrix.ts';
import { provider } from './runners.ts';
import { Durations, type Target } from './schema.ts';

/** Every this many jobs of a group, the shortest left goes next. */
export const INTERLEAVE = 4;

/**
 * Minutes of a whole iOS target by its release's major, from CI run 51320866412: its passing scenarios
 * took twice as long on 17.5 as on 15.5, 1.3 to 1.8 times on 18.6 and 26, and 3.5 times on 27.
 */
const IOS_MINUTES: Readonly<Record<string, number>> = { '15': 210, '17': 300, '18': 310, '26': 300, '27': 530 };

/** The in-app views run fewer scenarios than Safari: their share of its minutes. */
const IN_APP: Readonly<Record<string, number>> = { sfsafariviewcontroller: 0.55, wkwebview: 0.75 };

/**
 * The share of its minutes a target takes with only its chosen scenarios (`only`, the small set's phones and
 * tablets): 26 to 47 % on the targets of wave 52150353281.
 */
export const CHOSEN_SHARE = 0.35;

/** Minutes a job is expected to take before it has been measured. */
export function estimate(target: Target): number {
	return target.only ? all(target) * CHOSEN_SHARE : all(target);
}

/** Minutes of a job with all its scenarios. */
function all(target: Target): number {
	switch (target.kind) {
		case 'ios':
			// Below app.html's gate only the notice is checked.
			if (target.version === IOS_UNSUPPORTED) return 10;
			return ((IOS_MINUTES[target.version.split('.')[0]] ?? 300) * (IN_APP[target.browser] ?? 1)) / (target.part?.of ?? 1) + (target.part ? 15 : 0);
		case 'android':
			// The image's own Chrome, older than the app's oldest, gets only its notice checked. The others
			// took 160 to 310 minutes (CI runs 51320866412 and 51918258875), about 5 of them to start.
			return (imageChromeBelow(target) ? 10 : target.api === '28' ? 270 : 220) * target.screens.length / (target.part?.of ?? 1) + (target.part ? 5 : 0);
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
 * The order jobs start in: the RISKY ones, then longest first, so the long ones end early, except that every
 * `INTERLEAVE`th is the shortest left, so quick jobs (desktop, sweeps) give results early instead of
 * all waiting behind the simulators. Equal ones keep the written order.
 */
export function ordered(list: readonly Target[], durations?: Durations): Target[] {
	const sorted = list
		.map((t, i) => ({ t, i, m: minutesOf(t, durations), risky: Number(RISKY.test(t.id)) }))
		.sort((a, b) => b.risky - a.risky || b.m - a.m || a.i - b.i)
		.map(({ t }) => t);
	const out: Target[] = [];
	let lo = 0;
	let hi = sorted.length - 1;
	while (lo <= hi) out.push((out.length + 1) % INTERLEAVE === 0 ? sorted[hi--] : sorted[lo++]);
	return out;
}

export interface Plan {
	group: Group;
	targets: Target[];
	maxParallel: number;
}

/**
 * Splits slots between groups so that the last to finish ends as early as possible: one each, then
 * each slot left to the group with the most time per slot. A group never gets more than its jobs.
 */
export function share(groups: readonly { minutes: number; jobs: number }[], slots: number): number[] {
	if (slots < groups.length) throw Error(`${slots} slots cannot serve ${groups.length} groups`);
	const given = groups.map(() => 1);
	for (let left = slots - groups.length; left > 0; left--) {
		let next = -1;
		for (const [i, g] of groups.entries())
			if (given[i] < g.jobs && (next < 0 || g.minutes / given[i] > groups[next].minutes / given[next]))
				next = i;
		if (next < 0) break;
		given[next]++;
	}
	return given;
}

/**
 * One matrix per group with targets in the list, each with its slots: the macOS groups share the Macs, the
 * others the rest (provider.slots, runners.ts). A group the list has nothing of (the small set's) gets none: GitHub refuses an empty matrix.
 */
export function plan(list: readonly Target[] = targets, durations = readDurations(), slots = provider.slots): Plan[] {
	const plans = GROUPS.map((group) => ({
		group,
		targets: ordered(
			list.filter((t) => groupOf(t) === group),
			durations
		),
		maxParallel: 0
	})).filter((p) => p.targets.length > 0);
	const mac = plans.filter((p) => MAC_GROUPS.includes(p.group));
	const rest = plans.filter((p) => !MAC_GROUPS.includes(p.group));
	for (const [own, free] of [
		[mac, slots.macos],
		[rest, slots.total - slots.reserved - slots.macos]
	] as const) {
		const given = share(
			own.map((p) => ({
				minutes: p.targets.reduce((sum, t) => sum + minutesOf(t, durations), 0),
				jobs: p.targets.length
			})),
			free
		);
		for (const [i, p] of own.entries()) p.maxParallel = given[i];
	}
	return plans;
}

/**
 * The lines for $GITHUB_OUTPUT: the matrix of the groups the workflow calls, those on macOS apart
 * (they wait for Firefox for iOS). Each group carries its own matrix of targets, as text.
 */
export function outputs(plans: readonly Plan[]): string {
	const matrix = (own: readonly Plan[]) =>
		JSON.stringify({
			include: own.map((p) => ({
				group: p.group,
				'max-parallel': p.maxParallel,
				targets: JSON.stringify({ include: p.targets })
			}))
		});
	return (
		`groups=${matrix(plans.filter((p) => !MAC_GROUPS.includes(p.group)))}\n` +
		`groups-macos=${matrix(plans.filter((p) => MAC_GROUPS.includes(p.group)))}\n`
	);
}
