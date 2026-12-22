// The order jobs start in and the slots each system's matrix takes, from the durations the publish step
// last measured (durations.json), and the lines the workflow reads them from.
import { existsSync, readFileSync } from 'node:fs';
import { DURATIONS_FILE } from './files.ts';
import { targets } from './matrix.ts';
import { GROUPS, type Group, RUNNERS, SLOTS } from './runners.ts';
import { Durations, type Target } from './schema.ts';

/** Every this many jobs of a group, the shortest left goes next. */
export const INTERLEAVE = 4;

export const groupOf = (target: Pick<Target, 'runner'>): Group => RUNNERS[target.runner];

/** Minutes a job is expected to take before it has been measured. */
export function estimate(target: Target): number {
	switch (target.kind) {
		case 'ios':
			return 150;
		case 'android':
			// One configuration took 102 to 162 minutes on API 29 to 31, 270 on API 28 (CI run 50965071702).
			return 150 * target.screens.length;
		case 'desktop':
			return 75;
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
 * The order jobs start in: longest first, so the long ones end early, except that every
 * `INTERLEAVE`th is the shortest left, so quick jobs (desktop, sweeps) give results early instead of
 * all waiting behind the simulators. Equal ones keep the written order.
 */
export function ordered(list: readonly Target[], durations?: Durations): Target[] {
	const sorted = list
		.map((t, i) => ({ t, i, m: minutesOf(t, durations) }))
		.sort((a, b) => b.m - a.m || a.i - b.i)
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
 * One matrix per system, each with its slots: macOS has its own 5; Linux and Windows share the rest
 * of the matrix's 19, split so that the later of the two is expected to finish as early as possible.
 */
export function plan(list: readonly Target[] = targets, durations = readDurations()): Plan[] {
	const by = (group: Group) =>
		ordered(
			list.filter((t) => groupOf(t) === group),
			durations
		);
	const [linux, windows, macos] = GROUPS.map(by);
	const total = (jobs: Target[]) => jobs.reduce((sum, t) => sum + minutesOf(t, durations), 0);
	const longest = (jobs: Target[]) => Math.max(0, ...jobs.map((t) => minutesOf(t, durations)));
	const span = (jobs: Target[], slots: number) =>
		slots ? Math.max(total(jobs) / slots, longest(jobs)) : jobs.length ? Infinity : 0;
	const macSlots = Math.min(SLOTS.macos, macos.length);
	const shared = SLOTS.total - SLOTS.reserved - macSlots;
	let best = { linux: Math.min(shared, linux.length), windows: 0, span: Infinity };
	const most = Math.min(windows.length, shared - (linux.length ? 1 : 0));
	for (let w = windows.length ? 1 : 0; w <= most; w++) {
		const l = Math.min(shared - w, linux.length);
		const longer = Math.max(span(linux, l), span(windows, w));
		if (longer < best.span) best = { linux: l, windows: w, span: longer };
	}
	return [
		{ group: 'linux', targets: linux, maxParallel: best.linux },
		{ group: 'windows', targets: windows, maxParallel: best.windows },
		{ group: 'macos', targets: macos, maxParallel: macSlots }
	];
}

/** The lines for $GITHUB_OUTPUT. */
export function outputs(plans: readonly Plan[]): string {
	return plans
		.map(
			(p) =>
				`matrix-${p.group}=${JSON.stringify({ include: p.targets })}\n` +
				`max-parallel-${p.group}=${p.maxParallel}\n`
		)
		.join('');
}
