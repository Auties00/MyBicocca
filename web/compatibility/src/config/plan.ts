// The order jobs start in, from the durations the publish step last measured (durations.json), how many of a group
// may run at once, and the lines the workflow reads them from.
import { existsSync, readFileSync } from 'node:fs';
import { imageChromeBelow } from './android.ts';
import { DURATIONS_FILE } from './files.ts';
import { isFirst } from './first.ts';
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

/** Minutes a job is expected to take before it has been measured. */
export function estimate(target: Target): number {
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
 * One matrix per group with targets in the list (GitHub refuses an empty one). No limit of the suite's own holds a
 * group back: as many jobs at once as the provider's plan runs (provider.slots, runners.ts), those on Macs
 * apart. What GitHub has no machine for waits in its queue.
 */
export function plan(list: readonly Target[] = targets, durations = readDurations(), slots = provider.slots): Plan[] {
	return GROUPS.flatMap((group) => {
		const own = ordered(
			list.filter((t) => groupOf(t) === group),
			durations
		);
		return own.length ? [{ group, targets: own, maxParallel: Math.min(own.length, MAC_GROUPS.includes(group) ? slots.macos : slots.total) }] : [];
	});
}

/** Groups as the matrix of the workflow's calls, each with its own of targets, as text; '' for none, which GitHub refuses. */
export const matrixOf = (plans: readonly Plan[]) =>
	plans.length ? JSON.stringify({ include: plans.map((p) => ({ group: p.group, 'max-parallel': p.maxParallel, targets: JSON.stringify({ include: p.targets }) })) }) : '';

/**
 * The lines for $GITHUB_OUTPUT: the matrices of the groups the workflow calls, of the devices that start first
 * (first.ts) and of the others, those on macOS apart (they have waves of their own). A line is empty where nothing is left to run.
 */
export function outputs(list: readonly Target[], durations = readDurations(), slots = provider.slots): string {
	const lines = (name: string, own: readonly Target[]) => {
		const plans = plan(own, durations, slots);
		const matrix = (mac: boolean) => matrixOf(plans.filter((p) => MAC_GROUPS.includes(p.group) === mac));
		return `${name}=${matrix(false)}\n${name}-macos=${matrix(true)}\n`;
	};
	return (
		lines(
			'first',
			list.filter((t) => isFirst(t))
		) +
		lines(
			'groups',
			list.filter((t) => !isFirst(t))
		)
	);
}
