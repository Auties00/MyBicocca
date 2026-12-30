// Known reds of the small set (config/selection.ts): a scenario on a target that fails for a reason that is
// known and not the app's, while its cure is written. Never a whole target: each entry names the target and
// the scenario, and what the failure says (`says`); "reduced motion: flows" (each of its parts) also by its flows (`flows`), so
// that another flow failing in the same scenario still counts. An entry holds until its `until`, at most two
// weeks after it was `added` (YYYY-MM-DD, UTC); past it the red counts again.
//
// A failure an entry covers is reported as known (a todo of node:test, with its error kept), and does not
// fail the job; any other failure of the same scenario does. A known red that passes is said in the log and
// the report ("Known red passed"), so that its entry is removed.
import { messageOf } from '../errors.ts';
import { whole } from './parts.ts';

export interface Known {
	/** The target, as the small set names it (`android-32-phone-firefox-1`; no part). */
	target: string;
	/** The scenario's name, whole. */
	scenario: string;
	/**
	 * What every failure covered says, a regular expression over the scenario's error (each flow's, with `flows`);
	 * a failure saying anything else counts.
	 */
	says: string;
	/** "reduced motion: flows" (each of its parts) only: the flows whose failure is known. A failure of any other flow counts. */
	flows?: string[];
	/** Why it fails, and where its cure stands. */
	reason: string;
	/** The run that showed it. */
	run: string;
	added: string;
	until: string;
}

/** Firefox 122 on the Android 12L phone (720x1280, text at 130 %): what the screen shows of the suite's marks. */
const FIREFOX_12L_MARKS =
	'Firefox 122 on the Android 12L phone draws only the lowest of the three marks on the sign-in\u2019s username field, though ' +
	'the field is whole and nothing lies over it in the pictures and films; drawn again in a layer of their own and painted ' +
	'over it shows the same. A student sees the field. The cause is open.';
const NOT_REDRAWN =
	'Firefox 122 on the Android 12L phone leaves the screen as it was while the marks are up (the same picture for 10 s), ' +
	'though the page holds them; the erase\u2019s cure, marks-repainted-3, is not in yet (not shown on a device).';
/**
 * Safari on the iPhone of iOS 27.2 left at the keyboard's height after "Back while turned": what the audit finds
 * then, every part of it saying that the visible part stayed so (402x216 of 402x651; at zoom 200% 201x108 of
 * 201x326). The same failure with the visible part at the window's height is not this, and counts.
 */
const KEYBOARD_HEIGHT =
	'Safari\u2019s own fault (measured on 29 December): after a page is left with its keyboard up and the phone turned ' +
	'("Back while turned"), the visible part stays at the keyboard\u2019s height (216 of 651) on the pages after it, on a ' +
	'plain page of the suite\u2019s too (iOS 15.5 always, 27.2 when the field is hidden in the turn). The way round comes ' +
	'with the second round of fixes.';
const AUDIT_KINDS = '(?:Covered|Cannot be scrolled into view|The end of the page stays under the tab bar|Fixed to the page, not to the window): [^|]*';
const stuckAudit = (at: string, visible: string, window: string) =>
	`[^|:]+ ${at}: ${AUDIT_KINDS}(?: \\| ${AUDIT_KINDS})* \\[the visible part ${visible} of the window ${window}\\]`;
const everyPart = (part: string) => `^(?:${part})(?: \\|\\| (?:${part}))*$`;
const RUN = '52456123524';
const ADDED = '2026-12-29';
const UNTIL = '2027-01-12';

export const KNOWN: readonly Known[] = [
	...[
		'flow sign-in',
		'flow sign-in-refused',
		'flow sign-in-given-up',
		'flow sign-in-same-tab',
		'flow sign-in-same-tab-abandoned',
		'flow sign-in-same-tab-failed',
		'flow sign-in-same-tab-pages',
		'flow sign-in-same-tab-forward'
	].map((scenario) => ({
		target: 'android-32-phone-firefox-1',
		scenario,
		says: '^Step "fill dialog\\[open\\] input\\[name=username\\] [^"]*": dialog\\[open\\] input\\[name=username\\]: partly covered: 1 of the 3 marker colours seen',
		reason: FIREFOX_12L_MARKS,
		run: RUN,
		added: ADDED,
		until: UNTIL
	})),
	...[
		['layer appointment-qr', 'data-ci-closer'],
		['layer onboarding-coffeecapp', 'data-ci-lowest']
	].map(([scenario, control]) => ({
		target: 'android-32-phone-firefox-1',
		scenario: scenario!,
		says: `^\\[${control}\\]: no marker on the 720×1280 screen: something hides the control .*the screen showed the same picture for \\d+ s while the marks were up`,
		reason: NOT_REDRAWN,
		run: RUN,
		added: ADDED,
		until: UNTIL
	})),
	// The same username field in the reduced-motion flows (device run 52476297066). Its other flows that failed there
	// are not known (`flows` leaves them out): the press on "Apri corso" (timetable, history) that reached the sheet's
	// body, the scanner's "Scrivi il codice" with 2 marks of 3, the top bar's controls (library-phone-list,
	// library-unlinked, search) and the toast's "Ignora" (calendar-link). Each keeps its part of the scenario red.
	...(
		[
			['reduced motion: flows 1 of 2', ['sign-in-refused', 'sign-in', 'sign-in-given-up']],
			['reduced motion: flows 2 of 2', ['sign-in-same-tab', 'sign-in-same-tab-abandoned', 'sign-in-same-tab-failed', 'sign-in-same-tab-pages', 'sign-in-same-tab-forward']]
		] as const
	).map(([scenario, flows]) => ({
		target: 'android-32-phone-firefox-1',
		scenario,
		flows: [...flows],
		says: '^Step "fill dialog\\[open\\] input\\[name=username\\] [^"]*": dialog\\[open\\] input\\[name=username\\]: partly covered: 1 of the 3 marker colours seen',
		reason: FIREFOX_12L_MARKS,
		run: '52476297066',
		added: ADDED,
		until: UNTIL
	})),
	{
		target: 'ios-27.2-phone-2',
		scenario: 'flow coffeecapp-password',
		says: '^Step "fill dialog\\[open\\] input\\[autocomplete=current-password\\] [^"]*": Timed out after 20 s waiting for the software keyboard',
		reason:
			'In the iOS 27.2 simulator the software keyboard does not come for the CoffeecApp password field (the suite\u2019s reading: ' +
			'the driver does not see it); its cure is being written.',
		run: RUN,
		added: ADDED,
		until: UNTIL
	},
	{
		target: 'ios-27.2-phone-2',
		scenario: 'reduced motion: flows 1 of 2',
		// Only that flow: another failing in the same part still counts.
		flows: ['coffeecapp-password'],
		says: '^Step "fill dialog\\[open\\] input\\[autocomplete=current-password\\] [^"]*": Timed out after 20 s waiting for the software keyboard',
		reason:
			'In the iOS 27.2 simulator the software keyboard does not come for the CoffeecApp password field (the suite\u2019s reading: ' +
			'the driver does not see it); its cure is being written.',
		run: '52476297066',
		added: ADDED,
		until: UNTIL
	},
	{
		target: 'ios-27.2-phone-2',
		scenario: 'page zoom 200%',
		says: everyPart(
			`${stuckAudit('at zoom 200%', '201x108', '201x326')}|Step "press [^|]*": the page says a press where it is marked meets nothing: ` +
				'the point is off the screen \\([^|]*; the window 201x326; the visible part 201x108 at [^|]*\\), not the control'
		),
		reason: KEYBOARD_HEIGHT,
		run: '52489105110',
		added: ADDED,
		until: UNTIL
	},
	{
		target: 'ios-27.2-phone-2',
		scenario: 'text spacing (WCAG 1.4.12)',
		says: everyPart(stuckAudit('with text spacing at its screen', '402x216', '402x651')),
		reason: KEYBOARD_HEIGHT,
		run: '52489105110',
		added: ADDED,
		until: UNTIL
	}
];

/** How the report, the log and the comment name a known red. */
export const KNOWN_RED = 'Known red';

/**
 * The entries for a target's scenario that hold on the day its small set was chosen on, though the job itself runs
 * past midnight. None in any other run: a full set releases by itself once its gate passes, and its failures
 * must be named by the owner (publish/released.ts), known or not.
 */
export const knownFor = (target: { id: string; small?: string }, scenario: string, list: readonly Known[] = KNOWN): Known[] =>
	list.filter((k) => target.small !== undefined && k.target === whole(target) && k.scenario === scenario && target.small <= k.until);

/**
 * Whether an entry covers a scenario's failure: everything it says matches `says`, and with `flows` every
 * flow that failed is one of them (the flows' failures are joined by " || ", each "<flow>: <what>").
 */
export function covers(entry: Known, error: unknown): boolean {
	const text = messageOf(error);
	const says = new RegExp(entry.says);
	if (!entry.flows) return says.test(text);
	const parts = text.split(' || ');
	return parts.every((part) => {
		const flow = entry.flows!.find((f) => part.startsWith(`${f}: `));
		return flow !== undefined && says.test(part.slice(flow.length + 2));
	});
}

/** The words a known red is reported with. */
export const knownLine = (entry: Known) => `${KNOWN_RED} until ${entry.until}: ${entry.reason} (run ${entry.run}; config/known.ts)`;
