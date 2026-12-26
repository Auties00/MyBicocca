// The width sweep's plan: every page from 320 to 3840 pixels wide, a pixel at a time, in a frame the
// page's bundle resizes (src/page/sweep.ts). The layout answers to the frame's size as it does to a
// window's, in any browser, Safari included, and thousands of widths take seconds. The pages are
// shared among a sweep target's shards; share.test.ts checks every page is swept exactly once
// per browser.
import { pages } from '../config/pages.ts';
import { coffeecApp } from '../config/scenarios.ts';
import type { Step } from '../config/schema.ts';
import type { Bad, Least, Press } from '../page/sweep.ts';
import { PIN } from './layers.ts';

export const FROM = 320;
export const TO = 3840;

/** The PIN dialog: its buttons must stay inside the frame at every width. */
export const PIN_DIALOG: Press = {
	open: '[name="app-lock"]:not(:checked) + .art',
	layer: PIN.field,
	controls: [PIN.cancel, PIN.confirm]
};

export interface Job {
	route: string;
	/** What a student does on the page first, in a window of its own; the browser remembers it. */
	first?: readonly Step[];
	press?: Press;
	least?: Least;
}

/**
 * What a course's tabs and CoffeecApp are opened for keeps a least width from 1024 px, whatever stands
 * beside it (the app's sidebar, the list of courses or services, the course's own tabs, an index). Each
 * is a little under the least the layout gives it: 588 px for a list, 460 for the announcements beside
 * the other forums, 404 for the balance beside the account.
 */
const least = (css: string, width: number): Least => ({ css, from: 1024, width });
const LEAST: Readonly<Record<string, Least>> = {
	'elearning/5101/content': least('.panel ol.sections', 560),
	'elearning/5101/quizzes': least('.panel .layout > .list', 560),
	'elearning/5101/forums': least('.panel .layout > :first-child', 440)
};

/**
 * Swept besides every page: the security page with its dialog open, a course that has assignments, one
 * whose quizzes are all in one section and so have no index beside them, CoffeecApp signed in to.
 */
export const BESIDES: readonly Job[] = [
	{ route: 'settings/security', press: PIN_DIALOG },
	{ route: 'elearning/5103/assignments', least: least('.panel .assignments', 560) },
	{ route: 'elearning/5103/quizzes', least: least('.panel .layout > .list', 560) },
	{ route: 'services/coffeecapp', first: coffeecApp, least: least('main .layout > .column', 390) }
];

/** Every job of a browser's sweep. */
const jobs = (): Job[] => [...BESIDES, ...pages.map((route) => ({ route, ...(LEAST[route] && { least: LEAST[route] }) }))];

/** What one of `count` shards sweeps. */
export const share = (shard: number, count: number): Job[] => jobs().filter((_, i) => i % count === shard);

/** "320-359: overflows by 39px" rather than forty lines. Some checks look at every fourth width. */
export function ranges(bad: Bad[]) {
	const out: { from: number; to: number; what: string }[] = [];
	for (const [width, what] of bad) {
		const last = out.at(-1);
		if (last && width - last.to <= 4) last.to = width;
		else out.push({ from: width, to: width, what });
	}
	return out.map((r) => (r.from === r.to ? r.from : r.from + '-' + r.to) + ': ' + r.what);
}
