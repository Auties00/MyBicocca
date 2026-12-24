// The keyboard walk around an open modal dialog, as the "focus in" scenarios take it (areas/keyboard.ts) and
// the page's browser tests prove it (page/page.browser.test.ts). The rule, the same on every browser, is the
// ARIA dialog pattern's: Tab goes from stop to stop of the dialog, in the order the page counts its stops
// (focusState), and from the last round to the first; Shift+Tab goes back the same way, and from the first
// round to the last. Every stop has the focus on the way round each way, with its ring showing. The focus
// never leaves the dialog: not for the page behind it, nor for the browser's own interface, where Chrome on
// Android keeps it (Tab enters the address bar, and Shift+Tab never brings it back: CI run 51154186076).
import type { PageApi } from '../page/index.ts';

export type Focus = Awaited<ReturnType<PageApi['focusState']>>;

export interface Walker {
	/** Presses one key: `Tab` or `Shift+Tab`. */
	key(key: 'Tab' | 'Shift+Tab'): Promise<void>;
	/** The focus once it has stopped moving. */
	focus(): Promise<Focus>;
}

const nameOf = (focus: Focus, at: number | null) => (at === null ? 'nothing' : (focus.names[at] ?? `stop ${at + 1}`));
/** Where the focus is: a stop by its name, or what else in the dialog holds it (the dialog, a scroller). */
const whereOf = (start: Focus, focus: Focus) => (focus.stop !== null ? nameOf(start, focus.stop) : (focus.active ?? 'nothing'));

/**
 * Walks the open dialog from `start` (its focus as it opened) and says what breaks the rule above, in
 * words for the scenario's failure: nothing when the walk held. Round once with Tab, from the focus it
 * opened with back to it, every stop reached on the way, then round once with Shift+Tab the same way.
 * `inside` says whether the walk ended in the dialog, for Escape to close it: never pressed into the
 * browser's interface.
 */
export async function walkDialog(walker: Walker, start: Focus): Promise<{ problems: string[]; inside: boolean }> {
	const problems: string[] = [];
	const count = start.names.length;
	const last = count - 1;
	const ringless = new Set<number>();
	const reached = async (focus: Focus, visited: Set<number>, within: boolean) => {
		if (focus.stop === null) return;
		visited.add(focus.stop);
		// A press that moves within a stop (a date field's parts, Chromium's calendar button among them, where
		// :focus-visible leaves the field) is the browser's own widget: the ring is judged as Tab arrives.
		if (within) return;
		// A ring is judged only while the page has the focus: :focus-visible matches nothing in a window that
		// has lost it. One missing is looked for once more: the app's ring snaps in from 2 px out, and Edge's
		// date field showed its ring in a picture the walk had read as none (coffeecapp-profile).
		if (!focus.pageFocused || focus.ring.visible || ringless.has(focus.stop)) return;
		const again = await walker.focus();
		if (again.stop === focus.stop && !again.ring.visible) ringless.add(focus.stop);
	};
	// Out of order: a press that went on to another stop than the next one (round at the ends). Named once
	// for each key, and only if that next stop was reached after all: one Tab never reaches is named so.
	const misorder: { message: string; expected: number; visited: Set<number> }[] = [];
	const finish = (inside: boolean) => {
		for (const one of misorder) if (one.visited.has(one.expected)) problems.push(one.message);
		if (ringless.size) problems.push(`No focus ring on: ${[...ringless].map((at) => nameOf(start, at)).join(', ')}`);
		return { problems, inside };
	};
	if (count === 0) {
		problems.push('The dialog has no stop for Tab');
		return { problems, inside: start.inside };
	}
	if (!start.inside) {
		problems.push(`The dialog opened with the focus outside it, on ${start.active ?? 'nothing'}`);
		return finish(false);
	}

	// A scroll area takes the focus in Firefox (a keyboard-focusable scroller), and a date field's parts each
	// take a press: neither is a stop of the page's, and the walk goes by them without counting them.
	const presses = 5 * count + 2;
	let now = start;
	for (const key of ['Tab', 'Shift+Tab'] as const) {
		const forward = key === 'Tab';
		// Where the dialog turns round: from the last stop to the first, or back from the first to the last.
		const [from, to] = forward ? [last, 0] : [0, last];
		// The focus it starts from counts as reached; its ring is not asked for (a script may have put it there).
		const visited = new Set<number>(now.stop === null ? [] : [now.stop]);
		let lastStop = now.stop;
		let round = false;
		// Where it goes round to: the stop it starts from, or (from the dialog itself) the first it reaches.
		// Every step of the way round is taken, the one back home included.
		let home = now.stop;
		for (let press = 1; !(round && visited.size === count && now.stop === home); press++) {
			if (press > presses) {
				const never = start.names.filter((_, at) => !visited.has(at));
				problems.push(
					round
						? `${key} went round the dialog without reaching: ${never.join(', ')}`
						: `${key} did not go round the dialog in ${presses} presses, from ${whereOf(start, now)}${never.length ? `; never reached: ${never.join(', ')}` : ''}`
				);
				return finish(true);
			}
			await walker.key(key);
			const next = await walker.focus();
			if (!next.inside) {
				const out =
					next.active !== null && next.pageFocused
						? `${next.active}, in the page behind it`
						: "the browser's interface";
				problems.push(`${key} left the dialog for ${out}, from ${whereOf(start, now)}, where it should go round inside`);
				return finish(false);
			}
			if (next.resting) {
				problems.push(`${key} left the focus on ${next.active ?? 'nothing'}, no stop of the dialog, from ${whereOf(start, now)}`);
				return finish(true);
			}
			await reached(next, visited, next.stop !== null && next.stop === now.stop);
			if (next.stop !== null && next.stop !== lastStop) {
				const expected = lastStop === null ? (forward ? 0 : last) : forward ? (lastStop + 1) % count : (lastStop + count - 1) % count;
				if (next.stop !== expected && !misorder.some((one) => one.message.startsWith(key + ' ')))
					misorder.push({
						message: `${key} went from ${lastStop === null ? whereOf(start, now) : nameOf(start, lastStop)} to ${nameOf(start, next.stop)}, not to ${nameOf(start, expected)}`,
						expected,
						visited
					});
			}
			if (next.stop !== null) {
				home ??= next.stop;
				if (next.stop === to && lastStop === from) round = true;
				lastStop = next.stop;
			}
			now = next;
		}
	}
	return finish(true);
}
