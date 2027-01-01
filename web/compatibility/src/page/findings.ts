// What the layout audit (audit.ts) finds, as data, and the one sentence each finding is told in. The page gives the
// data and never these words: the suite goes by a finding's `rule`, and known reds by the sentence (config/known.ts).

/** Where something is, or what is seen of it, in whole CSS pixels of the window. */
export interface Edges {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

/** A place and a size, in whole CSS pixels. */
export interface Place {
	x: number;
	y: number;
	width: number;
	height: number;
}

interface LaidOut {
	/** How much of the page is a pan away. */
	away: number;
	laid: number;
	scale: number;
	shown: number;
	/** The scale the page asked for. */
	asked: number;
}

/** `at`, `by` and the like name an element as `describe` does (dom.ts). */
export type AuditFinding =
	/** Nothing matches the part the audit was asked for. */
	| { rule: 'missing'; scope: string }
	| { rule: 'overflow'; width: number; window: number; at?: string }
	| ({ rule: 'wider-than-shown' } & LaidOut)
	/**
	 * No problem: the desktop site Firefox for Android asks for on its own (a tablet, an unfolded foldable), zoomed by
	 * Firefox to a field, so that part of the page is a pan away. The report names each time, so that it can be counted
	 * (width.ts `widerThanShown`).
	 */
	| ({ rule: 'desktop-site-zoomed' } & LaidOut)
	| { rule: 'off-screen'; what: 'dialog' | 'popover' | 'button'; at: string; edges: Edges; seen: Edges }
	| { rule: 'sticks-to-still-box'; at: string }
	| { rule: 'menu-under'; at: string; by?: string }
	| { rule: 'out-of-reach'; at: string; place: Place; shown: Place; scrolled: number; undrawn?: true }
	/** `where`, of the first one covered: where it was and how far the page could go. */
	| { rule: 'covered'; at: string; by?: string; where?: { y: number; of: number; scrolled: number; furthest: number; top?: number }; undrawn?: true }
	/**
	 * No problem: a control narrower than a finger's part was partly covered and is reached by its free strip. The
	 * report names each, so that the rule cannot spread unseen.
	 */
	| { rule: 'narrow-strip'; at: string; width: number; undrawn?: true }
	| { rule: 'covered-again'; at: string }
	| { rule: 'split-word'; at: string }
	| { rule: 'cut-off'; at: string }
	/** A word a program wrote for a value it did not have; `of` is the attribute, `near` what stands round it where `at` does not say it. */
	| { rule: 'no-value'; word: string; at: string; of?: string; near?: string }
	| { rule: 'no-value-in-title'; word: string; title: string }
	| { rule: 'lost-colour'; property: string; used: string; at: string; pseudo?: string }
	| { rule: 'off-sheet'; at: string; left: number; right: number; of: number }
	| { rule: 'end-hidden'; at: string; how: 'under the tab bar' | 'cut off' }
	| { rule: 'end-under-bar'; at: string; by: string }
	| { rule: 'ends-early'; at: string; past: number }
	| { rule: 'tab-out'; at: string }
	| { rule: 'tab-unnamed'; at: string }
	| { rule: 'tab-cut'; at: string }
	| { rule: 'tabs-mixed'; unnamed: string[] }
	/** What is `position: fixed` and does not stay in the window. `bareToo`: a bare box beside the body moved along too: then the browser held nothing in the window (suite/safariShift.ts). */
	| { rule: 'adrift'; at: string; bareToo?: true }
	| { rule: 'heading-covered'; what: 'heading' | 'line'; at: string; by: string }
	| { rule: 'dead-square'; at: string; size: [number, number]; of: [number, number] }
	/** What threw while it was read, and how many more threw the same. */
	| { rule: 'unread'; at: string; more: number; why: string };

/** What the audit's report names and no scenario fails for. */
const NOTES = ['narrow-strip', 'desktop-site-zoomed'] as const satisfies readonly AuditFinding['rule'][];
export const isNote = (finding: AuditFinding) => (NOTES as readonly string[]).includes(finding.rule);

/** A button a person does not see is there: off the side of its sheet, or of what the screen shows. */
export const isButtonAside = (finding: AuditFinding) => finding.rule === 'off-sheet' || (finding.rule === 'off-screen' && finding.what === 'button');

/** What keeps an entry of an open menu from a finger that can scroll it. */
export const isMenuCut = (finding: AuditFinding) => finding.rule === 'out-of-reach' || finding.rule === 'menu-under';

const across = ({ left, right, top, bottom }: Edges) => `${left} to ${right} across, ${top} to ${bottom} down`;
const placed = ({ x, y, width, height }: Place) => `${x},${y} ${width}x${height}`;
const numbers = ({ laid, scale, shown, asked }: LaidOut) => `${laid} px at scale ${scale.toFixed(3)}, ${shown} shown at the scale asked (${asked})`;
const late = ({ undrawn }: { undrawn?: true }) => (undrawn ? ' (the page drew no frame meanwhile)' : '');

/** A finding as it is told to people. */
export function sentence(f: AuditFinding): string {
	switch (f.rule) {
		case 'missing':
			return `Missing ${f.scope}`;
		case 'overflow':
			return `Horizontal page overflow ${f.width} > ${f.window}${f.at === undefined ? '' : ` at ${f.at}`}`;
		case 'wider-than-shown':
			return `The page is laid out ${f.away} px wider than the screen shows: ${numbers(f)}`;
		case 'desktop-site-zoomed':
			return `The desktop site, zoomed by the browser: ${f.away} px a pan away, ${numbers(f)}`;
		case 'off-screen':
			return `A ${f.what} off what the screen shows: ${f.at} (${across(f.edges)} of ${across(f.seen)} shown)`;
		case 'sticks-to-still-box':
			return `Sticks to a box that does not scroll: ${f.at}`;
		case 'menu-under':
			return `An open menu under something else: ${f.at} under ${f.by ?? 'nothing in the window'}`;
		case 'out-of-reach':
			return `Cannot be scrolled into view: ${f.at} (at ${placed(f.place)}; shown ${placed(f.shown)}; scrolled to ${f.scrolled})${late(f)}`;
		case 'covered': {
			const { where } = f;
			const stood = where ? ` (at ${where.y} of ${where.of}, scrolled ${where.scrolled} of ${where.furthest}${where.top === undefined ? '' : `, its top at ${where.top}`})` : '';
			return `Covered: ${f.at} by ${f.by ?? 'nothing'}${stood}${late(f)}`;
		}
		case 'narrow-strip':
			return `Narrow, reached by its free strip: ${f.at}, ${f.width} px wide${late(f)}`;
		case 'covered-again':
			return `Covered again once the page has caught up: ${f.at}`;
		case 'split-word':
			return `A word split over lines: ${f.at}`;
		case 'cut-off':
			return `Cut off text: ${f.at}`;
		case 'no-value':
			return `A value the app did not have: "${f.word}" in ${f.of === undefined ? '' : `the ${f.of} of `}${f.at}${f.near === undefined ? '' : `: "${f.near}"`}`;
		case 'no-value-in-title':
			return `A value the app did not have: "${f.word}" in the title of the page: "${f.title}"`;
		case 'lost-colour':
			return `A colour the browser threw away: ${f.property}: ${f.used} on ${f.pseudo === undefined ? '' : `::${f.pseudo} of `}${f.at}`;
		case 'off-sheet':
			return `A button off the side of its sheet: ${f.at} (${f.left} to ${f.right} of ${f.of})`;
		case 'end-hidden':
			return `The end of the page ${f.how === 'cut off' ? 'is cut off by its box' : 'stays under the tab bar'}: ${f.at}`;
		case 'end-under-bar':
			return `The end of the page stays under a fixed bar: ${f.at} under ${f.by}`;
		case 'ends-early':
			return `The page ends ${f.past}px before its content: ${f.at}`;
		case 'tab-out':
			return `A tab out of its bar: ${f.at}`;
		case 'tab-unnamed':
			return `A tab without a name: ${f.at}`;
		case 'tab-cut':
			return `A tab\u2019s name cut short: ${f.at}`;
		case 'tabs-mixed':
			return `Tabs with a name beside tabs without: ${f.unnamed.join(', ')}`;
		case 'adrift':
			return `Fixed to the page, not to the window: ${f.at}${f.bareToo ? ' (a bare box beside the body moved along too)' : ''}`;
		case 'heading-covered':
			return `${f.what === 'heading' ? 'A heading' : 'Part of a line by a heading'} that cannot be scrolled clear: ${f.at} under ${f.by}`;
		case 'dead-square':
			return `A day answers in a part of its square only: ${f.at}, ${f.size.join('x')} of ${f.of.join('x')}`;
		case 'unread':
			return `The audit could not read ${f.at}${f.more ? ` and ${f.more} more` : ''}: ${f.why}`;
		default:
			return f satisfies never;
	}
}
