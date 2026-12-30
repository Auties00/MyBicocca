// The matrix in sets. All of it, the full set, takes two to three days on GitHub's free plan, too long to
// wait for with a change: pull requests and pushes to main run the small set, about two hours, and the
// full set runs before a release, started by hand on the commit to release (web-app.yml's `selection`,
// `all`); a push to main releases only what a full set passed for (src/publish/released.ts). The two
// waves of the full set can still be started by hand one at a time. (Not the macOS waves of
// cli/waves.ts, which run again what no Mac took.)
//
// The small set is chosen by what finds the app's faults, not by what is most used: a base (the current
// Chrome, Firefox and Safari, the oldest Chrome and Firefox supported, every width, the current Android
// phone and iPhone), and the devices an app fault showed on in a full set, for two weeks each (`JOINED`).
// Phones and tablets run the scenarios that found those faults (`FAULT_SCENARIOS`); the report names the
// others as not chosen. At most 18 jobs at once, the 5 Macs among them, about two hours.
//
// The first wave has every browser, every system and every kind of device at least once: of each
// Android emulator one of its configurations, chosen so that together they keep every value of every
// setting; of each iOS an iPhone or an iPad; of the desktops each browser's oldest, one between and
// the current one. selection.test.ts holds it to that, and both waves together to the whole matrix.
import { inParts, whole, wholes } from './parts.ts';
import type { Target } from './schema.ts';

export const SELECTIONS = ['small', 'first', 'second', 'all'] as const;
export type Selection = (typeof SELECTIONS)[number];

const words = (text: string) => text.trim().split(/\s+/);

// None of the lists names a part: a target run in parts (parts.ts) is in one wave with all of them.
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
 * iOS. The regular iPhone and iPad of 15.5, 17.5, 18.6 and 26.5 are left to the second wave (they are the ones to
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
	macos-15-chrome macos-15-safari macos-26-firefox macos-26-msedge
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

/**
 * The scenarios of a phone or tablet in the small set: the kinds that found the app's faults of December
 * 2026 (dialogs and menus, flows, turning, Back while turned, text spacing, page zoom, the lesson, the
 * catalog and the exams), about a third of each target's minutes. Starting the browser always runs.
 */
export const FAULT_SCENARIOS =
	'^(layer |flow |reduced motion: flows( \\d+ of \\d+)?$|Back while turned$|turning|a turned |text spacing|page zoom|axe elearning/5101/video/|page elearning/5101/video/|page elearning/catalog$|paint services/exams$)';

/** What the report says of a scenario a target of the small set does not choose (a test's `todo`, suite/context.ts). */
export const NOT_CHOSEN = 'Not chosen: the small set runs this target with its chosen scenarios only (config/selection.ts)';

/** How a target runs in the small set: in how many parts, and only which scenarios (all where none is said). */
export interface Chosen {
	parts: number;
	only?: string;
}

/**
 * The small set's base, always in it. The desktops run everything: Chrome, Firefox and Safari take the pictures
 * of every page, and the oldest releases find what no other target can (syntax, missing features). Each width
 * sweep runs whole, as one job per browser (`widths-<browser>`). Edge runs on Windows, which many students use: its
 * fonts, scroll bars and scaling are seen with every change, not first in a full set. Between the base and the
 * devices: light and dark,
 * large text (the iPhone's second-largest size), and both languages (every target runs the English scenarios
 * beside its Italian ones).
 */
export const SMALL: Readonly<Record<string, Chosen>> = {
	'ubuntu-24.04-chrome': { parts: 1 },
	'ubuntu-24.04-firefox': { parts: 1 },
	'windows-2025-msedge': { parts: 1 },
	'macos-15-safari': { parts: 1 },
	'chrome-91': { parts: 1 },
	'firefox-115': { parts: 1 },
	'widths-chrome': { parts: 1 },
	'widths-firefox': { parts: 1 },
	'android-37.0-phone-chrome-1': { parts: 1, only: FAULT_SCENARIOS },
	'ios-27.2-phone-2': { parts: 2, only: FAULT_SCENARIOS }
};

/**
 * The devices an app fault showed on in a full set: each in the small set from `added` (the day of the run that
 * showed it) until `until`, at most two weeks later (YYYY-MM-DD, UTC), on the kinds of scenario its fault showed
 * in (an iPad on fewer: its Mac time is short). Past its date an entry leaves the set by itself (`smallSet`), and
 * the run's log names it (`outOfDate`, cli/matrix.ts): it goes from the list, or is renewed by a newer full set.
 */
export const JOINED: readonly ({ id: string; added: string; until: string; fault: string } & Chosen)[] = [
	{ id: 'ios-18.6-tablet-2', added: '2026-12-26', until: '2027-01-09', parts: 1, only: '^(flow |reduced motion: flows( \\d+ of \\d+)?$|layer |turning|a turned )', fault: 'a tooltip over its own button (run 51976516744)' },
	{ id: 'ios-26.0-tablet-1', added: '2026-12-27', until: '2027-01-10', parts: 1, only: '^(turning|a turned |layer )', fault: 'the calendar’s day view stops answering when the iPad is turned (another Mac, 27 Dec)' },
	{ id: 'android-35-tablet-firefox-1', added: '2026-12-28', until: '2027-01-11', parts: 1, only: FAULT_SCENARIOS, fault: 'dialogs off the screen on Firefox’s desktop site (run 52150353281)' },
	{ id: 'android-30-tablet-firefox-2', added: '2026-12-28', until: '2027-01-11', parts: 1, only: FAULT_SCENARIOS, fault: 'the lesson’s time bar under 24 px (run 52150353281)' },
	{ id: 'android-36-foldable-firefox-1', added: '2026-12-26', until: '2027-01-09', parts: 1, only: FAULT_SCENARIOS, fault: 'a word broken in a catalog tile, the PIN dialog invisible (runs 51976516744, 51918258875)' },
	{ id: 'android-32-phone-firefox-1', added: '2026-12-28', until: '2027-01-11', parts: 1, only: FAULT_SCENARIOS, fault: 'a tooltip over its own button (run 52150353281)' },
	{ id: 'android-29-phone-firefox-3', added: '2026-12-28', until: '2027-01-11', parts: 1, only: FAULT_SCENARIOS, fault: 'the lesson page ends before its content (run 52150353281)' }
];

/** The day as JOINED writes it, in UTC. */
const day = (date = new Date()) => date.toISOString().slice(0, 10);

/**
 * The day a run's small set is chosen on: the matrix's (MYBICOCCA_SMALL_DAY, the check job's `day`, which
 * web-app.yml hands to the report and the gate), so that a run that ends after a device's `until` is still
 * judged by the targets it ran; today without it.
 */
export function dayOf(env: NodeJS.ProcessEnv): string {
	const given = env.MYBICOCCA_SMALL_DAY;
	if (!given) return day();
	if (!/^\d{4}-\d{2}-\d{2}$/.test(given)) throw Error(`MYBICOCCA_SMALL_DAY is ${given}, not a day as YYYY-MM-DD`);
	return given;
}

/** The entries of JOINED whose time in the small set is over on a day, for the run's log to name. */
export const outOfDate = (today = day()) => JOINED.filter((j) => j.until < today);

/** The small set on a day: its base, and the devices whose two weeks have not passed. */
export const smallSet = (today = day()): Readonly<Record<string, Chosen>> => ({
	...SMALL,
	...Object.fromEntries(JOINED.filter((j) => j.until >= today).map(({ id, parts, only }) => [id, { parts, only }]))
});

/**
 * A small set's target: one whole of the matrix in the parts it is given, with only its chosen scenarios. A width
 * sweep by its browser alone (`widths-chrome`) is all of that browser's shards in one job.
 */
function inSmall(targets: readonly Target[], id: string, chosen: Chosen, today: string): Target[] {
	const sweep = /^widths-[a-z]+$/.test(id);
	const own = targets.find((t) => (sweep ? t.id === `${id}-0` : whole(t) === id));
	if (!own) throw Error(`The small set names ${id}, which is no target of the matrix`);
	const { part: _part, ...rest } = own as Target & { part?: unknown };
	const target = { ...rest, id, small: today, ...(sweep ? { shard: 0, count: 1 } : {}), ...(chosen.only ? { only: chosen.only } : {}) } as Target;
	return inParts(target, chosen.parts);
}

const count = (targets: readonly Target[]) => wholes(targets).length;

/** Whether a target runs in the first wave. */
export const inFirst = (target: Pick<Target, 'id'>) => FIRST.has(whole(target));

/** The targets a run has, those it leaves to the other wave or the full set, and how many the matrix has. */
export function select(targets: readonly Target[], selection: Selection, today?: string): { targets: Target[]; left: Target[]; total: number } {
	const total = count(targets);
	if (selection === 'all') return { targets: [...targets], left: [], total };
	if (selection === 'small') {
		const on = today ?? day();
		const set = smallSet(on);
		const own = Object.entries(set).flatMap(([id, chosen]) => inSmall(targets, id, chosen, on));
		const sweeps = new Set(Object.keys(set).filter((id) => /^widths-[a-z]+$/.test(id)));
		return { targets: own, left: targets.filter((t) => !(whole(t) in set) && !sweeps.has(whole(t).replace(/-\d+$/, ''))), total };
	}
	const wanted = selection === 'first';
	return { targets: targets.filter((t) => inFirst(t) === wanted), left: targets.filter((t) => inFirst(t) !== wanted), total };
}

/**
 * How web-app.yml names a run of the second wave. It is never a pull request's run: it takes no
 * pictures, and must not write over the small set's comment, stand in for its gate or release.
 */
export const SECOND_RUN = 'Web App: second wave';

/** How web-app.yml names a run of the full set, which a release looks for (src/publish/released.ts). */
export const FULL_RUN = 'Web App: full set';

/** How web-app.yml names a run of the first wave, started by hand. */
export const FIRST_RUN = 'Web App: first wave';

/** How web-app.yml names a run that releases a finished full set with its failures named (src/publish/released.ts). */
export const RELEASE_RUN = 'Web App: release of a full set';

/**
 * The runs started by hand by name. None is a pull request's: none writes its comment, takes its pictures or
 * stands in for its gate (publish/run.ts, publish/gate.ts, publish/approve.ts); the small set does all of that.
 */
export const BY_HAND: readonly string[] = [FIRST_RUN, SECOND_RUN, FULL_RUN, RELEASE_RUN];

/**
 * Whether a run is one a pull request has: the small set, or a run given no selection (by hand, off GitHub). A
 * run of the full set or of one of its waves is not, though it be dispatched for a pull request (`BY_HAND`).
 */
export const pullRequestsOwn = (env: NodeJS.ProcessEnv) => !env.MYBICOCCA_SELECTION || selectionOf(env) === 'small';

/** The full set's gate, by its job's name: the one a release needs passed for its commit. */
export const FULL_GATE = 'Web compatibility gate (full set)';

/** The run's selection (MYBICOCCA_SELECTION, which the workflow sets); everything when none is given. */
export function selectionOf(env: NodeJS.ProcessEnv): Selection {
	const given = env.MYBICOCCA_SELECTION || 'all';
	const found = SELECTIONS.find((s) => s === given);
	if (!found) throw Error(`MYBICOCCA_SELECTION is ${given}, not ${SELECTIONS.join(', ')}`);
	return found;
}

/** What a run of one wave says of the targets it leaves out; `total`, the matrix’s (a small set’s width sweep is one target of several). */
export const leftOut = (selection: Selection, ran: readonly Target[], left: readonly Target[], total = count(ran) + count(left)) =>
	selection === 'small'
		? `This run is the small set: ${total - count(left)} of ${total} targets (each browser’s width sweep in one job). The other ${count(left)} run in the full set, started by hand before a release`
		: `This run is the ${selection} of two waves: ${count(ran)} of ${count(ran) + count(left)} targets. The other ${count(left)} ${selection === 'first' ? 'run only in the second wave, started by hand' : 'belong to the first wave'}`;
