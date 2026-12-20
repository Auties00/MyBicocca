// Which older desktop releases the matrix tests, picked by rule rather than by hand, from the browser
// support the web app declares (web/web-app/browser-support.json, which Vite's build.target reads) and a
// checked-in StatCounter snapshot of Italian desktop traffic (statcounter.json):
//   lowest   the oldest release the app supports, or the oldest a driver still exists for;
//   frozen   every last release a system was left on (Windows 7 and 8.1, old macOS, Firefox ESR);
//   traffic  the fewest further releases that, with the current stable and the two rules above, cover
//            95% of the browser's supported Italian traffic.
// The current stable and Beta are desktop targets of their own (matrix.ts). Desktop Safari's age
// follows the system, and old macOS has no hosted runner: it has no old releases here.
import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { appPath } from './app.ts';
import type { OldReason } from './schema.ts';

const read = (file: string): unknown =>
	JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));
const readPath = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

/** The browsers with older releases in the matrix, by their WebDriver names. */
export type OldBrowser = 'chrome' | 'firefox' | 'msedge';
export const OLD_BROWSERS: readonly OldBrowser[] = ['chrome', 'firefox', 'msedge'];

const Support = z.object({
	$comment: z.string().optional(),
	/** esbuild targets, exactly as Vite's `build.target` takes them. */
	targets: z.array(z.string().regex(/^(chrome|edge|firefox|safari)\d+(\.\d+)?$/)).min(1)
});

/** The esbuild targets the app is built for: Vite's `build.target`, and the page bundles'. */
export const buildTargets: readonly string[] = Support.parse(
	readPath(appPath('browser-support.json'))
).targets;

function declared(engine: string): string {
	const found = buildTargets.find((t) => t.replace(/[\d.]+$/, '') === engine);
	if (!found) throw Error(`browser-support.json names no ${engine} target`);
	return found.slice(engine.length);
}

/** The oldest release the app supports, per browser: majors, and Safari's (and iOS's) version. */
export const lowest = {
	chrome: parseInt(declared('chrome')),
	msedge: parseInt(declared('edge')),
	firefox: parseInt(declared('firefox')),
	safari: declared('safari')
} as const;

/**
 * The oldest release each browser can still be driven at. Edge before 104 has no driver left (its
 * Selenium images start there), so Edge's lowest tested release is 104 although the app goes further
 * back: what Edge 91 to 103 run is Chrome's engine of the same version, tested above.
 */
export const DRIVEN_FROM: Readonly<Record<OldBrowser, number>> = {
	chrome: 91,
	firefox: 115,
	msedge: 104
};

/**
 * The last release each system was left on, which its users keep for years.
 * - Chrome 109: Windows 7, 8 and 8.1; 116: macOS 10.13 and 10.14; 128: macOS 10.15; 138: macOS 11.
 * - Firefox's extended releases (ESR), which Windows 7 to 8.1 and old macOS stay on.
 * - Edge 109: Windows 7, 8.1 and Server 2012, as Chrome.
 */
export const FROZEN: Readonly<Record<OldBrowser, readonly number[]>> = {
	chrome: [109, 116, 128, 138],
	firefox: [115, 128, 140, 153],
	msedge: [109]
};

/** The share of a browser's supported Italian traffic the picked releases must reach. */
export const COVERAGE = 0.95;

export const Snapshot = z.object({
	$comment: z.string().optional(),
	source: z.url(),
	region: z.literal('IT'),
	platform: z.literal('desktop'),
	/** The month the shares are of. */
	month: z.string().regex(/^\d{4}-\d{2}$/),
	/** When it was downloaded. */
	fetched: z.iso.date(),
	/** Each browser's stable major at the end of the month; versions above it are pre-releases. */
	stable: z.object({
		chrome: z.number().int(),
		firefox: z.number().int(),
		msedge: z.number().int()
	}),
	/** StatCounter's own labels (`Chrome 157.0`, `Edge 157`, `Firefox 160.0`) to percentages. */
	share: z.record(z.string(), z.number().nonnegative())
});
export type Snapshot = z.infer<typeof Snapshot>;

export const snapshot: Snapshot = Snapshot.parse(read('./statcounter.json'));

const LABEL: Record<OldBrowser, string> = { chrome: 'Chrome', firefox: 'Firefox', msedge: 'Edge' };

/** A browser's share per major release, from a snapshot. */
export function shares(browser: OldBrowser, from: Snapshot = snapshot): Map<number, number> {
	const out = new Map<number, number>();
	const pattern = new RegExp(`^${LABEL[browser]} (\\d+)(\\.\\d+)?$`);
	for (const [label, share] of Object.entries(from.share)) {
		const major = pattern.exec(label)?.[1];
		if (major) out.set(+major, (out.get(+major) ?? 0) + share);
	}
	return out;
}

export interface OldRelease {
	browser: OldBrowser;
	version: number;
	why: z.infer<typeof OldReason>;
}

/** The share of the browser's supported traffic that the current stable and `versions` cover. */
export function coverage(
	browser: OldBrowser,
	versions: Iterable<number>,
	from: Snapshot = snapshot
) {
	const stable = from.stable[browser];
	const supported = [...shares(browser, from)].filter(([v]) => v >= lowest[browser] && v <= stable);
	const total = supported.reduce((sum, [, share]) => sum + share, 0);
	const picked = new Set([stable, ...versions]);
	const covered = supported.reduce((sum, [v, share]) => sum + (picked.has(v) ? share : 0), 0);
	return total ? covered / total : 1;
}

/**
 * The older releases of one browser, by the rules above. Each release appears once, with the first
 * rule that picked it. Fewest releases for the traffic rule: after the fixed picks, the remaining
 * releases are added largest share first (ties: the older first), which no smaller set can beat.
 * Releases that cannot be driven are never picked; should they hold more than 5% of the traffic, the
 * coverage stays short of the goal and support.test.ts says so.
 */
export function oldReleases(browser: OldBrowser, from: Snapshot = snapshot): OldRelease[] {
	const stable = from.stable[browser];
	const floor = Math.max(lowest[browser], DRIVEN_FROM[browser]);
	const picked = new Map<number, OldRelease['why']>();
	picked.set(floor, 'lowest');
	for (const version of FROZEN[browser])
		if (version >= floor && version < stable && !picked.has(version)) picked.set(version, 'frozen');
	const candidates = [...shares(browser, from)]
		.filter(([v]) => v >= floor && v < stable && !picked.has(v))
		.sort(([va, a], [vb, b]) => b - a || va - vb);
	for (const [version] of candidates) {
		if (coverage(browser, picked.keys(), from) >= COVERAGE) break;
		picked.set(version, 'traffic');
	}
	return [...picked]
		.map(([version, why]) => ({ browser, version, why }))
		.sort((a, b) => a.version - b.version);
}

/** Every older desktop release the matrix runs. */
export const old: readonly OldRelease[] = OLD_BROWSERS.flatMap((b) => oldReleases(b));

/** Days between the snapshot's download and `now`: matrix.ts warns once it is stale. */
export function snapshotAge(now = Date.now(), from: Snapshot = snapshot): number {
	return Math.floor((now - Date.parse(from.fetched)) / 86_400_000);
}

/**
 * The Chromium each Samsung Internet major is built on, around the app's lowest Chrome. The oldest
 * Samsung Internet in the matrix is the first one on a Chromium the app supports.
 */
export const SAMSUNG_CHROMIUM: Readonly<Record<number, number>> = {
	14: 87,
	15: 90,
	16: 92,
	17: 96
};

export function oldestSamsung(): number {
	const found = Object.entries(SAMSUNG_CHROMIUM)
		.map(([samsung, chromium]) => [+samsung, chromium] as const)
		.sort(([a], [b]) => a - b)
		.find(([, chromium]) => chromium >= lowest.chrome);
	if (!found)
		throw Error(`No Samsung Internet in SAMSUNG_CHROMIUM is on Chromium ${lowest.chrome}+`);
	return found[0];
}
