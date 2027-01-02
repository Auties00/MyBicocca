// The checks of what a page shows: the layout audit with its patience, one control, and axe.
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';
import type { PageApi } from '../page/index.ts';
import { type AuditFinding, isNote, sentence } from '../page/findings.ts';
import type { SafariShift } from './safariShift.ts';
import type { Notes } from './define.ts';
import { noteInReport } from './context.ts';

/** How long a layout may take to settle after a change: an emulator drawing in software takes long. */
function patience(d: Device) {
	return d.info.platform === 'desktop' ? 4000 : 12_000;
}

/** The handle of a sheet that a finger on it would raise: the map's (`data-grip`), and the month's where it is one. */
const LOWERED_SHEET = '[data-grip] .handle[aria-expanded="false"], html:not([data-bars-unpinned]) [data-sheet-header] .handle[aria-expanded="false"]';

/**
 * Fails with every problem the layout audit finds in the page, the top layer or `scope`, once the
 * browser's folding bars are folded. A layout answers a change over several frames: only what is still
 * wrong after a while is wrong. `shift` keeps what may be Safari's own fault apart (suite/safariShift.ts).
 * The failure ends with what the screen showed of the page then, the visible part of the window: Safari can
 * leave it at the keyboard's height on later pages (402x216 of 402x651 on the iPhone of iOS 27.2).
 */
export async function audit(d: Device, where: string, scope?: string, shift?: Pick<SafariShift, 'keep'>) {
	// Folded before every audit, whether they did is not read here: not measured (on iOS two readings of
	// the whole screen, 2 s each on 15.5 and 7.9 s on 17.5, CI run 51320866412). Not under an open menu:
	// the swipe scrolls the list the menu was opened from, and the menu leaves the window with its button
	// (iPad 26.5, a calendar's menu, 26 Dec 2026). Nor over the map's or the month's lowered sheet: the finger
	// landed on it and raised it, as a student's does, and the looks at it opened were left out or came too late
	// (Firefox on Android 11 to 15, CI run 53105291489). What a finger moves there is the sheet, no page: no bar
	// folded by it. But in a window too low for the app's bars the month's stands in the page, which the finger scrolls.
	if (d.bars) {
		const over = await d.call('layer', [], { again: true });
		const onSheet = over === null && (await d.call('exists', [LOWERED_SHEET], { again: true }));
		if (over !== 'popover' && !onSheet) await d.bars.fold(false);
	}
	let found: AuditFinding[] = [];
	let problems: AuditFinding[] = [];
	const end = Date.now() + patience(d);
	for (;;) {
		// Its own reading of every control: 21 s on an iPhone and 63 s on an iPad for the deadlines of the huge
		// account, and 200 s on one with iPadOS 27.2, on Macs that took 15 to 60 s for a flick (CI run 53017330283).
		// Elsewhere a page that takes a minute stands still.
		found = await d.call('audit', shift ? [scope ?? null, true] : scope === undefined ? [] : [scope], { timeout: d.info.platform === 'ios' ? 240_000 : 60_000 });
		problems = found.filter((finding) => !isNote(finding));
		if (!problems.length || Date.now() > end) break;
		await delay(400);
	}
	for (const note of found.filter(isNote)) noteInReport(`${where}: ${sentence(note)}`);
	if (shift) problems = await shift.keep(where, problems);
	if (problems.length) throw Error(`${where}: ${problems.map(sentence).join(' | ')}${await visiblePart(d)}`);
}

/**
 * " [the visible part 402x216 of the window 402x651]": what the screen showed of the page, and ", the keyboard up"
 * where the device says a keyboard really is up (a field left in use, not Safari's fault); nothing where the page
 * does not say.
 */
async function visiblePart(d: Device) {
	const v = await d.call('viewport', [], { again: true }).catch(() => null);
	if (!v?.visual) return '';
	const r = Math.round;
	const up = (await d.keyboard?.shown().catch(() => false)) ? ', the keyboard up' : '';
	return ` [the visible part ${r(v.visual.width)}x${r(v.visual.height)} of the window ${r(v.innerWidth)}x${r(v.innerHeight)}${up}]`;
}

/** The control's state, once it stays right: what is still wrong after a while is wrong. */
type Inspected = ReturnType<PageApi['inspect']>;

export async function inspect(d: Device, selector?: string): Promise<Inspected> {
	let state: Inspected | undefined;
	let first: Inspected | undefined;
	const end = Date.now() + patience(d);
	for (;;) {
		state = await d.call('inspect', selector === undefined ? [] : [selector], { again: true });
		if (!state.violation) return state;
		first ??= state;
		if (Date.now() > end) break;
		await delay(120);
	}
	// The first wrong look too, where it differs from the last: what was moving and what stayed.
	const last = JSON.stringify(state);
	const before = JSON.stringify(first);
	throw Error(`${selector ?? 'the page'}: ${state.violation} (${last})${before !== last ? ` (at the first look: ${before})` : ''}`);
}

/**
 * Runs axe on the page (src/page/axe.ts: WCAG 2.0 to 2.2 at A and AA, target size). Returns the findings that fail: critical and
 * serious ones, except `aria-hidden-focus` where the browser has no `inert` (what it hides stays in the
 * keyboard's way: known, and minor). The others become the scenario's notes, as
 * does what was still moving when axe ran.
 */
export async function axeFailures(d: Device, t: Notes, where: string): Promise<string[]> {
	const found = await d.call('axe', [], { timeout: 120_000 });
	const fails: string[] = [];
	// Measured mid-way: a colour may be one the page does not rest at.
	if (found.unsettled) t.diagnostic(`${where}: axe ran with the page ${found.unsettled}`);
	for (const issue of found.violations) {
		const line = `${where}: ${issue.rule} (${issue.impact ?? 'no impact'}) ${issue.nodes.map((n) => `${n.target} [${n.why}]`).join(', ')}`;
		const serious = issue.impact === 'critical' || issue.impact === 'serious';
		if (serious && !(issue.rule === 'aria-hidden-focus' && !found.inert)) fails.push(line);
		else t.diagnostic(line);
	}
	return fails;
}
