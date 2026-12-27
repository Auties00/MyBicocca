// Every job of the compatibility run: systems, browsers and devices, each parsed with zod when this
// module loads, so a malformed target fails here rather than on a runner.
//
// The desktop targets are written here; iOS and Android in ios.ts and android.ts. src/cli/matrix.ts
// writes the matrix for the workflow (plan.ts orders it).
import { z } from 'zod';
import { androidTargets } from './android.ts';
import { groupOf } from './groups.ts';
import { IOS_ALLOWED, IOS_GATE, IOS_UNSUPPORTED, below, iosTargets } from './ios.ts';
import { quarantine, quarantined } from './quarantine.ts';
import { inParts } from './parts.ts';
import { MAX_JOBS, type Runner } from './runners.ts';
import { CheckedTarget, type Target } from './schema.ts';
import { lowest, old } from './support.ts';

type Input = z.input<typeof Target>;
const raw: Input[] = [];

// Windows 11 is the consumer system; the other two are the servers built from Windows 10 and 11.
const DESKTOP: readonly Runner[] = [
	'windows-2022',
	'windows-2025',
	'windows-11-arm',
	'ubuntu-22.04',
	'ubuntu-24.04',
	'ubuntu-26.04',
	'macos-15',
	'macos-26'
];
/** What the report says of Safari on the newer macOS, which no target here can stand for (below). */
export const SAFARI_ELSEWHERE =
	"Safari on macOS 26 is not in this run: on GitHub's macOS 26 it draws no text. It was checked there once, on another Mac, on 27 December 2026 (Safari 27.3.1, macOS 26.7.5), without the width sweep: no fault of the app was found.";
// One of each engine also pictures every page, to show a person what a change looks like.
const PICTURES = ['ubuntu-24.04-chrome', 'ubuntu-24.04-firefox', 'macos-15-safari'];
/** Firefox on Windows for ARM takes four times as long as on the other Windows: 241 minutes (CI run 51320866412). */
const desktopParts = (runner: Runner, browser: string) => (runner === 'windows-11-arm' && browser === 'firefox' ? 2 : 1);
for (const runner of DESKTOP) {
	const browsers = ['chrome', 'firefox', 'msedge'] as const;
	// Both macOS images ship the same Safari: it runs once, on the older system. On the newer one Safari 27.2
	// draws no text, not even a plain page's (CI run 52087947606); on this one it draws all (52091212054).
	for (const browser of runner === 'macos-15' ? [...browsers, 'safari' as const] : browsers) {
		const id = `${runner}-${browser}`;
		raw.push(...inParts({ kind: 'desktop' as const, runner, browser, id, pictures: PICTURES.includes(id) }, desktopParts(runner, browser)));
	}
}
// The system's display scaling, as laptops ship it: 125% on the server, 150% on the consumer system.
for (const [scale, runner] of [
	[1.25, 'windows-2025'],
	[1.5, 'windows-11-arm']
] as const)
	for (const browser of ['chrome', 'msedge', 'firefox'] as const)
		raw.push(
			...inParts(
				{ kind: 'desktop' as const, runner, browser, scale, id: `${runner}-${browser}-${Math.round(scale * 100)}`, pictures: false },
				desktopParts(runner, browser)
			)
		);
// What comes next: run in full and reported, never failing the gate.
for (const browser of ['chrome', 'firefox', 'msedge'] as const)
	raw.push({
		kind: 'desktop',
		runner: 'ubuntu-24.04',
		browser,
		channel: 'beta',
		reportOnly: true,
		id: `ubuntu-24.04-${browser}-beta`,
		pictures: false
	});
// Older releases, picked by rule (support.ts): the major is the target. Firefox before 120 plays no
// video with the FFmpeg of Ubuntu 24.04 (6.1): it runs on the system of its own years.
for (const { browser, version, why } of old)
	raw.push({
		kind: 'old',
		runner: browser === 'firefox' && version < 120 ? 'ubuntu-22.04' : 'ubuntu-24.04',
		browser,
		old: version,
		why,
		id: `${browser}-${version}`
	});
// Browsers built on Chromium that people choose instead of Chrome and Edge, as their makers ship them.
for (const browser of ['brave', 'vivaldi', 'opera'] as const)
	raw.push({ kind: 'other', runner: 'ubuntu-24.04', browser, id: browser });
// Every page at each width from 320 to 3840 pixels, in four parts per engine.
export const SWEEP_SHARDS = 4;
for (const [browser, runner] of [
	['chrome', 'ubuntu-24.04'],
	['firefox', 'ubuntu-24.04'],
	['safari', 'macos-15']
] as const)
	for (let shard = 0; shard < SWEEP_SHARDS; shard++)
		raw.push({
			kind: 'sweep',
			runner,
			browser,
			shard,
			count: SWEEP_SHARDS,
			id: `widths-${browser}-${shard}`
		});

function build(): Target[] {
	const out = [...raw, ...iosTargets, ...androidTargets].map((t) => {
		const parsed = CheckedTarget.safeParse(t);
		if (!parsed.success) throw Error(`Target ${t.id}: ${z.prettifyError(parsed.error)}`);
		return parsed.data;
	});
	if (!below(IOS_UNSUPPORTED, IOS_GATE))
		throw Error(`iOS ${IOS_UNSUPPORTED} is not below app.html's gate, iOS ${IOS_GATE}`);
	if (below(IOS_ALLOWED, IOS_GATE) || !below(IOS_ALLOWED, lowest.safari))
		throw Error(
			`iOS ${IOS_ALLOWED} is not between app.html's gate (iOS ${IOS_GATE}) and the oldest supported Safari, ${lowest.safari}`
		);
	const ids = new Set<string>();
	for (const t of out) {
		if (ids.has(t.id)) throw Error(`Two targets are named ${t.id}`);
		ids.add(t.id);
	}
	// One matrix per group (groups.ts): GitHub's limit is each matrix's.
	const perGroup = new Map<string, number>();
	for (const t of out) perGroup.set(groupOf(t), (perGroup.get(groupOf(t)) ?? 0) + 1);
	for (const [group, count] of perGroup)
		if (count >= MAX_JOBS)
			throw Error(`${count} ${group} jobs: GitHub allows fewer than ${MAX_JOBS} in one matrix`);
	return quarantined(out, quarantine);
}

/** Every target, in the order written, with its quarantine entry. */
export const targets: readonly Target[] = build();

