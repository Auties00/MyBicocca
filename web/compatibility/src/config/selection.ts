// The matrix in two waves. All of it takes two to three days on GitHub's free plan, too long to wait
// for with a change: pull requests and pushes to main run the first wave, and the second, every other
// target, or all of them run when started by hand (web-app.yml's `selection`). (Not the macOS waves of cli/waves.ts, which run again what no Mac took.)
//
// The first wave has every browser, every system and every kind of device at least once: of each
// Android emulator one of its configurations, chosen so that together they keep every value of every
// setting; of each iOS an iPhone or an iPad; of the desktops each browser's oldest, one between and
// the current one. selection.test.ts holds it to that, and both waves together to the whole matrix.
import type { Target } from './schema.ts';

export const SELECTIONS = ['first', 'second', 'all'] as const;
export type Selection = (typeof SELECTIONS)[number];

const words = (text: string) => text.trim().split(/\s+/);

/** Per emulator, its configuration in the first wave (`android-<level>-<device>-<browser>-<n>`). */
const ANDROID = words(`
	28-phone-chrome-3 28-phone-firefox-1 28-tablet-chrome-1 28-tablet-firefox-2
	28-phone-chrome-image-2 28-tablet-chrome-image-2
	29-phone-chrome-2 29-phone-firefox-3 29-tablet-chrome-2 29-tablet-firefox-2
	30-phone-chrome-3 30-phone-firefox-1 30-tablet-chrome-1 30-tablet-firefox-2
	31-phone-chrome-1 31-phone-firefox-3 31-tablet-chrome-1 31-tablet-firefox-2
	32-phone-chrome-1 32-phone-firefox-1 32-tablet-chrome-1 32-tablet-firefox-2
	33-phone-chrome-2 33-phone-firefox-3 33-tablet-chrome-1 33-tablet-firefox-2
	34-phone-chrome-1 34-phone-firefox-2 34-tablet-chrome-1 34-tablet-firefox-2
	34-foldable-chrome-3 34-foldable-firefox-2
	35-phone-chrome-2 35-phone-firefox-2 35-tablet-chrome-1 35-tablet-firefox-1
	35-foldable-chrome-1 35-foldable-firefox-3
	36-phone-chrome-2 36-phone-firefox-3 36-tablet-chrome-2 36-tablet-firefox-2
	36-foldable-chrome-2 36-foldable-firefox-1
	37.0-phone-chrome-1 37.0-phone-firefox-2 37.0-tablet-chrome-2 37.0-tablet-firefox-2
	37.0-foldable-chrome-1 37.0-foldable-firefox-1
	30-phone-opera-3 30-tablet-opera-1
	29-phone-customtabs-2 37.0-phone-customtabs-3
	32-phone-webview-1 37.0-phone-webview-3
`);

/**
 * iOS, without the number of a part: a target run in parts is in one wave with all of them. The
 * regular iPhone and iPad of 15.5, 17.5, 18.6 and 26.5 are left to the second wave (they are the ones to
 * run on a Mac by hand); here those versions run on one of their larger devices.
 */
const IOS = words(`
	15.2-phone-unsupported 15.4-phone-allowed
	15.5-tablet-2 17.5-phone-3 18.6-tablet-2 26.5-phone-3
	26.0-phone-1 26.0-tablet-1 27.0-phone-3 27.2-phone-2 27.2-tablet-1
	27.2-phone-firefox 27.2-phone-sfsafariviewcontroller 27.2-phone-wkwebview
`);

/** Computers: each system, each browser, both display scalings with both engines, and every width. */
const COMPUTERS = words(`
	windows-2022-firefox windows-2025-chrome windows-2025-chrome-125 windows-2025-firefox-125
	windows-11-arm-msedge windows-11-arm-chrome-150 windows-11-arm-firefox-150
	ubuntu-22.04-msedge ubuntu-24.04-chrome ubuntu-24.04-firefox ubuntu-26.04-chrome
	macos-15-chrome macos-15-msedge macos-26-firefox macos-26-safari
	chrome-91 chrome-141 firefox-115 firefox-140 msedge-104 msedge-119
	brave vivaldi opera
	widths-chrome-0 widths-chrome-1 widths-chrome-2 widths-chrome-3
	widths-firefox-0 widths-firefox-1 widths-firefox-2 widths-firefox-3
`);

export const FIRST: ReadonlySet<string> = new Set([
	...ANDROID.map((id) => `android-${id}`),
	...IOS.map((id) => `ios-${id}`),
	...COMPUTERS
]);

/** A target's name without the number of its part: an iOS target run in parts is one target, in several jobs. */
const whole = (target: Pick<Target, 'id'>) => target.id.replace(/-part\d+$/, '');
const count = (targets: readonly Target[]) => new Set(targets.map(whole)).size;

/** Whether a target runs in the first wave. */
export const inFirst = (target: Pick<Target, 'id'>) => FIRST.has(whole(target));

/** The targets a run has, and those it leaves to the other wave. */
export function select(targets: readonly Target[], selection: Selection): { targets: Target[]; left: Target[] } {
	if (selection === 'all') return { targets: [...targets], left: [] };
	const wanted = selection === 'first';
	return { targets: targets.filter((t) => inFirst(t) === wanted), left: targets.filter((t) => inFirst(t) !== wanted) };
}

/**
 * How web-app.yml names a run of the second wave. It is never a pull request's run: it takes no
 * pictures, and must not write over the first wave's comment, stand in for its gate or release.
 */
export const SECOND_RUN = 'Web App: second wave';

/** The run's selection (MYBICOCCA_SELECTION, which the workflow sets); everything when none is given. */
export function selectionOf(env: NodeJS.ProcessEnv): Selection {
	const given = env.MYBICOCCA_SELECTION || 'all';
	const found = SELECTIONS.find((s) => s === given);
	if (!found) throw Error(`MYBICOCCA_SELECTION is ${given}, not ${SELECTIONS.join(', ')}`);
	return found;
}

/** What a run of one wave says of the targets it leaves out. */
export const leftOut = (selection: Selection, ran: readonly Target[], left: readonly Target[]) =>
	`This run is the ${selection} of two waves: ${count(ran)} of ${count(ran) + count(left)} targets. The other ${count(left)} ${selection === 'first' ? 'run only in the second wave, started by hand' : 'belong to the first wave'}`;
