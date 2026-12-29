// The matrix in sets. All of it, the full set, takes two to three days with 20 jobs at once, too long to
// wait for with a change: pull requests and pushes to main run the small set, about two hours, and the
// full set runs before a release, started by hand on the commit to release (web-compatibility-full.yml,
// "Full compatibility test"); a push to main releases only what a full set passed for (src/publish/released.ts).
//
// The small set is chosen by what finds the app's faults, not by what is most used: a base (the current
// Chrome, Firefox and Safari, the oldest Chrome and Firefox supported, every width, the current Android
// phone and iPhone), and the devices an app fault showed on in a full set, for two weeks each (`JOINED`).
// Phones and tablets run the scenarios that found those faults (`FAULT_SCENARIOS`); the report names the
// others as not chosen. At most 18 jobs at once, the 5 Macs among them, about two hours.
import { inParts, whole, wholes } from './parts.ts';
import type { Target } from './schema.ts';

export const SELECTIONS = ['small', 'all'] as const;
export type Selection = (typeof SELECTIONS)[number];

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

/** The targets a run has, those it leaves to the full set, and how many the matrix has. */
export function select(targets: readonly Target[], selection: Selection, today?: string): { targets: Target[]; left: Target[]; total: number } {
	const total = count(targets);
	if (selection === 'all') return { targets: [...targets], left: [], total };
	const on = today ?? day();
	const set = smallSet(on);
	const own = Object.entries(set).flatMap(([id, chosen]) => inSmall(targets, id, chosen, on));
	const sweeps = new Set(Object.keys(set).filter((id) => /^widths-[a-z]+$/.test(id)));
	return { targets: own, left: targets.filter((t) => !(whole(t) in set) && !sweeps.has(whole(t).replace(/-\d+$/, ''))), total };
}

/** The full set's workflow, and how it names its runs: with "release" ticked, and without. */
export const FULL_WORKFLOW = 'web-compatibility-full.yml';
export const FULL_RUN = 'Full compatibility test';
export const FULL_RELEASE_RUN = 'Full compatibility test, for a release';

/** How web-app.yml names a run that releases a finished full set with its failures named (src/publish/released.ts). */
export const RELEASE_RUN = 'Web App: release of a full set';

/** web-app.yml's own runs that are no pull request's though started at its commit (publish/approve.ts). */
export const BY_HAND: readonly string[] = [RELEASE_RUN];

/**
 * Whether a run is one a pull request has: the small set, or a run given no selection (by hand, off GitHub).
 * The full set is not: it writes no comment, takes no pictures and stands in for no pull request's gate.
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

/** What a run of the small set says of the targets it leaves out; `total`, the matrix’s (its width sweep is one target of several). */
export const leftOut = (left: readonly Target[], total: number) =>
	`This run is the small set: ${total - count(left)} of ${total} targets (each browser’s width sweep in one job). The other ${count(left)} run in the full set, started by hand before a release`;
