// Known reds of pull requests: a scenario on a target that fails for a reason that is
// known and not the app's, while its cure is written. Never a whole target: each entry names the target and
// the scenario, and what the failure says (`says`); "reduced motion: flows" (each of its parts) also by its flows (`flows`), so
// that another flow failing in the same scenario still counts. An entry holds until its `until`, at most two
// weeks after it was `added` (YYYY-MM-DD, UTC); past it the red counts again.
//
// A failure an entry covers is reported as known (a todo of node:test, with its error kept), and does not
// fail the job; any other failure of the same scenario does. A known red that passes is said in the log and
// the report ("Known red passed"), so that its entry is removed.
//
// They count on pull requests only (MYBICOCCA_KNOWN, which web-app.yml sets there), never for a release: main tests
// a target named here itself, though a pull request's run passed it with the same files (publish/earlier.ts), and
// its failure must be named by an administrator (publish/released.ts).
import { messageOf } from '../errors.ts';
import { whole } from './parts.ts';

export interface Known {
	/** The target (`android-32-phone-firefox-1`; no part). */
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
	'Firefox 122 on the Android 12L phone keeps an old picture on the screen: without the marks while they are up, or with ' +
	'them after they were erased, though the page is right and the suite waits for the screen. The cause is open.';
const SAME_PICTURE =
	'no marker on the 720×1280 screen: something hides the control .*the screen showed the same picture for \\d+ s while the marks were up';
/** Firefox's bar over the page (devices/android/barOverPage.ts), where no scroll brings what it covers out. */
const BAR_OVER_TOP =
	'Firefox up to 132 with its address bar on top and Android\u2019s animations off leaves the page under the bar when the bar comes back. What the app has in its top row is then covered, for a student as for the suite, and with a sheet open or on the university\u2019s sign-in page, which has nothing to scroll, no swipe ends it: Android\u2019s Back still leaves both. The page can neither see nor move the bar.';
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
	// The suite now waits up to 20 s for the marks: they come, and then the screen keeps them (device run 52942218264).
	{
		target: 'android-32-phone-firefox-1',
		scenario: 'layer onboarding-coffeecapp',
		says: `^\\[data-ci-lowest\\]: (?:${SAME_PICTURE}|the markers stayed on screen after they were erased, 20 s$)`,
		reason: NOT_REDRAWN,
		run: '52942218264',
		added: ADDED,
		until: UNTIL
	},
	// The app's way back above the university's sign-in page, and a sheet's own button to close it, under Firefox's
	// bar. Only with that sign, and only these at the page's top (less than 100 px down)
	// with no keyboard up: any other control, or one of them without the bar over the page, counts.
	...['android-32-phone-firefox-1', 'android-33-phone-firefox-1'].flatMap((target) =>
		(
			[
				['reduced motion: flows 1 of 2', ['sign-in-given-up']],
				['reduced motion: flows 2 of 2', ['sign-in-same-tab-abandoned']]
			] as const
		).map(([scenario, flows]) => ({
			target,
			scenario,
			flows: [...flows],
			says:
				'^Step "press main\\.remote-tab button "Torna all\u2019app"": main\\.remote-tab button "Torna all\u2019app": no marker on the 720×1280 screen: [^|]*\\(\\d+,\\d{1,2} in a page [^|]*\\[keyboard down;[^|]*; ' +
				"Firefox's address bar lay \\d+ px over the page, and a finger's scroll left it so$",
			reason: BAR_OVER_TOP,
			run: '52925582587',
			added: '2026-12-31',
			until: UNTIL
		}))
	),
	...[
		['android-32-phone-firefox-1', '1 of 2', 'event'],
		['android-32-phone-firefox-1', '2 of 2', 'onboarding-coffeecapp'],
		['android-33-phone-firefox-1', '2 of 2', 'onboarding-coffeecapp']
	].map(([target, part, layer]) => ({
		target: target!,
		scenario: `reduced motion: layers ${part}`,
		says:
			`^${layer}: \\[data-ci-closer\\]: partly covered: [^|]*\\(\\d+,\\d{1,2} in a page [^|]*\\[keyboard down;[^|]*; ` +
			"Firefox's address bar lay \\d+ px over the page, a dialog being open$",
		reason: BAR_OVER_TOP,
		run: '52925582587',
		added: '2026-12-31',
		until: UNTIL
	}))
];

/** How the report, the log and the comment name a known red. */
export const KNOWN_RED = 'Known red';

/** Whether a run is one the known reds count in: a pull request's. Nowhere else, a run on a laptop included. */
export const countsKnown = (env: NodeJS.ProcessEnv) => env.MYBICOCCA_KNOWN === '1';

/** The entries for a target's scenario that hold on a day (YYYY-MM-DD, UTC). */
export const knownFor = (target: { id: string }, scenario: string, list: readonly Known[] = KNOWN, day = new Date().toISOString().slice(0, 10)): Known[] =>
	list.filter((k) => k.target === whole(target) && k.scenario === scenario && day <= k.until);

/** Whether a target has a known red, past its date or not: its pass on a pull request then says less than a release asks. */
export const hasKnown = (target: { id: string }, list: readonly Known[] = KNOWN) => list.some((k) => k.target === whole(target));

/** Whether all of them still hold on a day: past the end date of one, a pass in spite of it says nothing any more. */
export const knownHolds = (target: { id: string }, day: string, list: readonly Known[] = KNOWN) => list.every((k) => k.target !== whole(target) || day <= k.until);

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
