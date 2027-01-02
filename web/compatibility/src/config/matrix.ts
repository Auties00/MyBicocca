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
import { type Needs, provider } from './runners.ts';
import { CheckedTarget, type Listed, type Target } from './schema.ts';
import { lowest, old } from './support.ts';

const raw: Listed[] = [];

/** The desktops, by the name their targets begin with. */
// Windows 11 is the consumer system; the other two are the servers built from Windows 10 and 11.
const DESKTOP = {
	'windows-2022': { system: 'windows', version: '2022' },
	'windows-2025': { system: 'windows', version: '2025' },
	'windows-11-arm': { system: 'windows', version: '11', arch: 'arm64' },
	'ubuntu-22.04': { system: 'linux', version: '22.04' },
	'ubuntu-24.04': { system: 'linux', version: '24.04' },
	'ubuntu-26.04': { system: 'linux', version: '26.04' },
	'macos-15': { system: 'macos', version: '15' },
	'macos-26': { system: 'macos', version: '26' }
} as const satisfies Record<string, Needs>;
type Desktop = keyof typeof DESKTOP;
/**
 * What no target here can stand for, checked by hand elsewhere: Safari on the newer macOS (below), on
 * another Mac on 27 December 2026 (Safari 27.3.1, macOS 26.7.5). The report shows each as a row of
 * its platform, "Checked by hand", with why.
 */
export const BY_HAND: readonly { id: string; label: string; system: string; why: string }[] = [
	{
		id: 'macos-26-safari',
		label: 'Safari · macOS 26',
		system: 'macOS',
		why: "GitHub's macOS 26 draws no text in Safari. Checked on another Mac on 27 December 2026: no fault found. Not checked: the width sweep."
	}
];
/** The desktops, one of each engine, that also look whether each page is drawn at its narrowest size (suite/areas/pages.ts). */
export const DRAWN_NARROW: readonly string[] = ['ubuntu-24.04-chrome', 'ubuntu-24.04-firefox', 'macos-15-safari'];
/**
 * The targets that use the production build signed in too, past the onboarding: a desktop of each engine and one
 * phone (suite/signedIn.ts). It differs from the demo in how it asks the university, not in its pages, which every
 * target tests on the demo.
 */
export const SIGNED_IN: readonly string[] = ['ubuntu-24.04-chrome', 'ubuntu-24.04-firefox', 'macos-15-safari', 'android-37.0-phone-chrome-1'];
/** Firefox on Windows for ARM takes four times as long as on the other Windows: 241 minutes (CI run 51320866412). */
const desktopParts = (desktop: Desktop, browser: string) => (desktop === 'windows-11-arm' && browser === 'firefox' ? 2 : 1);
for (const desktop of Object.keys(DESKTOP) as Desktop[]) {
	const browsers = ['chrome', 'firefox', 'msedge'] as const;
	// Both macOS images ship the same Safari: it runs once, on the older system. On the newer one Safari 27.2
	// draws no text, not even a plain page's (CI run 52087947606); on this one it draws all (52091212054).
	for (const browser of desktop === 'macos-15' ? [...browsers, 'safari' as const] : browsers) {
		const id = `${desktop}-${browser}`;
		raw.push(...inParts({ kind: 'desktop' as const, needs: DESKTOP[desktop], browser, id }, desktopParts(desktop, browser)));
	}
}
// The system's display scaling, as laptops ship it: 125% on the server, 150% on the consumer system.
for (const [scale, desktop] of [
	[1.25, 'windows-2025'],
	[1.5, 'windows-11-arm']
] as const)
	for (const browser of ['chrome', 'msedge', 'firefox'] as const)
		raw.push(
			...inParts(
				{ kind: 'desktop' as const, needs: DESKTOP[desktop], browser, scale, id: `${desktop}-${browser}-${Math.round(scale * 100)}` },
				desktopParts(desktop, browser)
			)
		);
// What comes next: run in full and reported, never failing the gate.
for (const browser of ['chrome', 'firefox', 'msedge'] as const)
	raw.push({
		kind: 'desktop',
		needs: DESKTOP['ubuntu-24.04'],
		browser,
		channel: 'beta',
		reportOnly: true,
		id: `ubuntu-24.04-${browser}-beta`
	});
// Older releases, picked by rule (support.ts): the major is the target. Firefox before 120 plays no
// video with the FFmpeg of Ubuntu 24.04 (6.1): it runs on the system of its own years.
for (const { browser, version, why } of old)
	raw.push({
		kind: 'old',
		needs: DESKTOP[browser === 'firefox' && version < 120 ? 'ubuntu-22.04' : 'ubuntu-24.04'],
		browser,
		old: version,
		why,
		id: `${browser}-${version}`
	});
/**
 * The releases of Firefox here that play no lesson on their desktop, each on its system (`Ubuntu 24.04`, as the
 * report names it, its point release aside) and with why: none. One that is not named and cannot play them fails
 * (suite/visit.ts `firefoxPlays`).
 */
export const FIREFOX_WITHOUT_LESSONS: readonly { version: number; system: string; why: string }[] = [];
// Browsers built on Chromium that people choose instead of Chrome and Edge, as their makers ship them.
for (const browser of ['brave', 'vivaldi', 'opera'] as const)
	raw.push({ kind: 'other', needs: DESKTOP['ubuntu-24.04'], browser, id: browser });
// Every page at each width from 320 to 3840 pixels, in four parts per engine.
export const SWEEP_SHARDS = 4;
for (const [browser, desktop] of [
	['chrome', 'ubuntu-24.04'],
	['firefox', 'ubuntu-24.04'],
	['safari', 'macos-15']
] as const)
	for (let shard = 0; shard < SWEEP_SHARDS; shard++)
		raw.push({
			kind: 'sweep',
			needs: DESKTOP[desktop],
			browser,
			shard,
			count: SWEEP_SHARDS,
			id: `widths-${browser}-${shard}`
		});

function build(): Target[] {
	const out = [...raw, ...iosTargets, ...androidTargets].map(({ needs, ...t }) => {
		const parsed = CheckedTarget.safeParse({ ...t, runner: provider.runsOn(needs) });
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
	// One matrix per group (groups.ts): the limit is each matrix's.
	const perGroup = new Map<string, number>();
	for (const t of out) perGroup.set(groupOf(t), (perGroup.get(groupOf(t)) ?? 0) + 1);
	for (const [group, count] of perGroup)
		if (count >= provider.maxJobs)
			throw Error(`${count} ${group} jobs: a matrix must have fewer than ${provider.maxJobs}`);
	return quarantined(out, quarantine);
}

/** Every target, in the order written, with its quarantine entry. */
export const targets: readonly Target[] = build();

