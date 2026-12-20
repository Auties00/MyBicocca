// The width sweep's plan: every page from 320 to 3840 pixels wide, a pixel at a time, in a frame the
// page's bundle resizes (src/page/sweep.ts). The layout answers to the frame's size as it does to a
// window's, in any browser, Safari included, and thousands of widths take seconds. The pages are
// shared among a sweep target's shards; tests/share.test.ts checks every page is swept exactly once
// per browser.
import { pages } from '../config/pages.ts';
import type { Bad, Press } from '../page/sweep.ts';

export const FROM = 320;
export const TO = 3840;

/** The PIN dialog: its buttons must stay inside the frame at every width. */
export const PIN_DIALOG: Press = {
	open: '[name="app-lock"]:not(:checked) + .art',
	layer: 'dialog[open] input[data-autofocus]',
	controls: ['dialog[open] footer button:first-child', 'dialog[open] footer button:last-child']
};

export interface Job {
	route: string;
	press?: Press;
}

/** Every job of a browser's sweep: each page, and the security page again with its dialog open. */
export const jobs = (): Job[] => [{ route: 'settings/security', press: PIN_DIALOG }, ...pages.map((route) => ({ route }))];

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
