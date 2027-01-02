// The keyboard walk around an open modal dialog, as the "focus in" scenarios take it (areas/keyboard.ts) and
// the page's browser tests prove it (page/focus.browser.test.ts). The rule, the same on every browser, is the
// ARIA dialog pattern's: Tab goes from stop to stop of the dialog, in the order the page counts its stops
// (focusState), and from the last round to the first; Shift+Tab goes back the same way, and from the first
// round to the last. Every stop has the focus on the way round each way, with its ring showing. The focus
// never leaves the dialog: not for the page behind it, nor for the browser's own interface, where Chrome on
// Android keeps it (Tab enters the address bar, and Shift+Tab never brings it back: CI run 51154186076).
//
// One browser makes fewer stops by its own default: Vivaldi's Tab passes over links, until its student turns
// on "Focus All Controls and Links" (Settings > Webpages; `vivaldi.webpages.tab_focuses_links`, false, handed
// to the page as `tabs_to_links`: vivaldi_content_browser_client_parts.cc, and https://vivaldi.com/blog/tips/desktop-tips/tip-473/).
// There the walk holds for every other stop, and says which links it could not ask for; one link reached, and
// it asks for all of them.
import { setTimeout as delay } from 'node:timers/promises';
import type { PageApi } from '../page/index.ts';
import { Timeout } from '../time.ts';

export type Focus = Awaited<ReturnType<PageApi['focusState']>>;

export interface Walker {
	/** Presses one key: `Tab` or `Shift+Tab`. */
	key(key: 'Tab' | 'Shift+Tab'): Promise<void>;
	/** The focus once it has stopped moving. */
	focus(): Promise<Focus>;
}

/**
 * The focus after a layer has closed, read once the page has drawn since: the app gives the focus back in its next
 * frame, and Chrome 91 on a busy machine drew none for a quarter of a second, long enough for two readings to
 * agree on nothing (CI run 52752408751; the film shows the closed dialog still standing). A page that
 * draws and gives nothing back is read as it is; one that draws nothing at all is said.
 */
export async function focusBack(drawn: () => Promise<boolean>, settled: () => Promise<Focus>, note: (text: string) => void): Promise<Focus> {
	if (!(await drawn())) note('The page drew no frame after the layer closed');
	return settled();
}

/** How long a page may take to have a key, busy as a keyboard comes and goes. */
const KEY_WAIT = 5000;

/**
 * Presses a key and waits until the page has had it (`seen`, its count of keys). A page laying itself out for a
 * keyboard had a Tab 0.4 s after it was pressed: the focus asked for before stood where it was, and the next Tab
 * was taken for one that passed over a button (Firefox on Android 12, CI run 52878852159; the page's own record has
 * every stop in order). Whether the page had it: a key the browser keeps for itself never comes, and the walk goes
 * on by where the focus is.
 */
export async function heard(press: () => Promise<unknown>, seen: () => Promise<number>, { wait = KEY_WAIT, poll = 50 } = {}): Promise<boolean> {
	const before = await seen();
	await press();
	for (const end = Date.now() + wait; ; await delay(poll)) {
		if ((await seen()) !== before) return true;
		if (Date.now() > end) return false;
	}
}

/**
 * Reads until two readings in a row are alike, by `key`, and returns the last: for `wait` ms, and never fewer than
 * `looks` readings. A busy phone took seconds over each one, and the 5 s were over after the first, which has none
 * before it to be like (Android 12L's WebView, two scenarios of CI run 52878852159).
 */
export async function alike<T>(
	read: () => Promise<T>,
	key: (value: T) => string,
	what: string,
	{ wait = 5000, poll = 200, looks = 4 } = {},
	now: () => number = Date.now
): Promise<T> {
	const start = now();
	let last: string | undefined;
	for (let look = 1; ; look++) {
		const value = await read();
		const seen = key(value);
		if (seen === last) return value;
		if (look >= looks && now() - start > wait) throw new Timeout(`Timed out after ${Math.round((now() - start) / 1000)} s waiting for ${what}: ${look} looks, no two in a row alike (last ${seen})`);
		last = seen;
		await delay(poll);
	}
}

/**
 * Presses Escape where a phone's keyboard may stand between it and the page: one still coming up or going takes the
 * key to put itself away, and the page never has it (Firefox on Android 15, the search's keyboard back for half a
 * second, CI run 52878852159). A person presses again, and so does this, once, saying so: only where the page had no
 * key and the layer is still open. Without such a keyboard every Escape counts.
 *
 * Returns whether the browser took it for its own Back: the page had no key, and the layer is closed all the same.
 * Chrome 159 does so in Custom Tabs: the search closed at the first Escape with its text in it, and the second,
 * the search gone, closed the tab (Android 10, CI run 52878852159; measured in run 53008626591).
 */
export async function escapeReaches(
	keyboard: boolean,
	does: { press: () => Promise<unknown>; seen: () => Promise<number>; open: () => Promise<boolean>; note: (text: string) => void },
	times: { wait?: number; poll?: number } = {}
): Promise<boolean> {
	if (!keyboard) {
		await does.press();
		return false;
	}
	if (await heard(does.press, does.seen, times)) return false;
	if (!(await does.open())) return true;
	does.note('The on-screen keyboard took the Escape, and the page had none: pressed again');
	await does.press();
	return false;
}

/** Whether a browser's Tab passes over links by its own default. */
export const passesLinks = (browser: string) => browser === 'vivaldi';

/** What a report says of the links Tab passed over; null for none. */
export const passedOver = (names: string[]) =>
	names.length
		? `Not reached with Tab, as Vivaldi passes over links by its own default (Settings > Webpages > "Focus All Controls and Links" is off): ${[...new Set(names)].join(', ')}`
		: null;

const nameOf = (focus: Focus, at: number | null) => (at === null ? 'nothing' : (focus.names[at] ?? `stop ${at + 1}`));
/** Where the focus is: a stop by its name, or what else in the dialog holds it (the dialog, a scroller). */
const whereOf = (start: Focus, focus: Focus) => (focus.stop !== null ? nameOf(start, focus.stop) : (focus.active ?? 'nothing'));

/**
 * Walks the open dialog from `start` (its focus as it opened) and says what breaks the rule above, in
 * words for the scenario's failure: nothing when the walk held. Round once with Tab, from the focus it
 * opened with back to it, every stop reached on the way, then round once with Shift+Tab the same way.
 * `inside` says whether the walk ended in the dialog, for Escape to close it: never pressed into the
 * browser's interface. `linksPassed`: Tab passes over links here (`passesLinks`); `passed` names those.
 */
export async function walkDialog(walker: Walker, start: Focus, linksPassed = false): Promise<{ problems: string[]; inside: boolean; passed: string[] }> {
	const problems: string[] = [];
	const passing = new Set<number>(linksPassed ? start.links : []);
	// The stops asked for, in order: all of them, or all but the links while none was reached.
	let asked = start.names.map((_, at) => at).filter((at) => !passing.has(at));
	const passed = () => [...passing].map((at) => nameOf(start, at));
	/** The stop after `at` one way or the other, round at the ends. */
	const following = (at: number | null, forward: boolean) => {
		const way = forward ? asked : asked.toReversed();
		return (at === null ? undefined : way.find((one) => (forward ? one > at : one < at))) ?? way[0]!;
	};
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
	// A stop that came or went under way (a text that scrolls while a keyboard takes the room) moves the others'
	// numbers: said beside what fails, never a failure of its own.
	const changes = new Set<string>();
	const compare = (focus: Focus) => {
		for (const name of focus.names) if (!start.names.includes(name)) changes.add(`${name} came`);
		for (const name of start.names) if (!focus.names.includes(name)) changes.add(`${name} went`);
	};
	const finish = (inside: boolean) => {
		for (const one of misorder) if (one.visited.has(one.expected)) problems.push(one.message);
		if (problems.length && changes.size) problems.push(`The dialog's stops changed during the walk: ${[...changes].join(', ')}`);
		if (ringless.size) problems.push(`No focus ring on: ${[...ringless].map((at) => nameOf(start, at)).join(', ')}`);
		return { problems, inside, passed: passed() };
	};
	if (asked.length === 0) {
		problems.push(passing.size ? 'The dialog has no stop for Tab but links, which this browser passes over' : 'The dialog has no stop for Tab');
		return { problems, inside: start.inside, passed: passed() };
	}
	if (!start.inside) {
		problems.push(`The dialog opened with the focus outside it, on ${start.active ?? 'nothing'}`);
		return finish(false);
	}

	// A scroll area takes the focus in Firefox (a keyboard-focusable scroller), and a date field's parts each
	// take a press: neither is a stop of the page's, and the walk goes by them without counting them.
	const presses = 5 * start.names.length + 2;
	let now = start;
	for (const key of ['Tab', 'Shift+Tab'] as const) {
		const forward = key === 'Tab';
		// The focus it starts from counts as reached; its ring is not asked for (a script may have put it there).
		const visited = new Set<number>(now.stop === null ? [] : [now.stop]);
		let lastStop = now.stop;
		let round = false;
		// Where it goes round to: the stop it starts from, or (from the dialog itself) the first it reaches.
		// Every step of the way round is taken, the one back home included.
		let home = now.stop !== null && passing.has(now.stop) ? null : now.stop;
		for (let press = 1; !(round && asked.every((at) => visited.has(at)) && now.stop === home); press++) {
			if (press > presses) {
				const never = asked.filter((at) => !visited.has(at)).map((at) => nameOf(start, at));
				problems.push(
					round
						? `${key} went round the dialog without reaching: ${never.join(', ')}`
						: `${key} did not go round the dialog in ${presses} presses, from ${whereOf(start, now)}${never.length ? `; never reached: ${never.join(', ')}` : ''}`
				);
				return finish(true);
			}
			await walker.key(key);
			const next = await walker.focus();
			if (next.inside) compare(next);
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
			if (next.stop !== null && next.stop !== now.stop && passing.has(next.stop)) {
				passing.clear();
				asked = start.names.map((_, at) => at);
			}
			// Where the dialog turns round: from the last stop to the first, or back from the first to the last.
			const [from, to] = forward ? [asked.at(-1), asked[0]] : [asked[0], asked.at(-1)];
			if (next.stop !== null && next.stop !== lastStop) {
				const expected = following(lastStop, forward);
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

/**
 * Why a dialog may take a second Escape here, in words for the report; null where the first must close it.
 * In Safari on a Mac the first Escape in the field for the current password leaves the dialog open and the second
 * closes it; from a PIN's field, a password field too, the first closes it (Safari 27.3.1). Safari puts its key
 * for saved passwords into the former: most likely the first Escape goes to that offer.
 */
export const secondEscape = (safariOnMac: boolean, focus: Pick<Focus, 'layer' | 'inside' | 'password'>) =>
	safariOnMac && focus.layer === 'dialog' && focus.inside && focus.password ? 'the focus was in a field for a saved password, where Safari makes its offer' : null;

/**
 * How long such a dialog stays open before its first Escape, in ms. In a new Safari session it took
 * three Escapes when the first came within 0.4 s of the opening (6 sessions of 6), and two when it came after 1.2 s (2 of 2).
 */
export const OFFER_WAIT = 1500;

/**
 * Presses Escape and waits for the layer to close. Only where `why` gives the reason (`secondEscape`) does it
 * wait `OFFER_WAIT` before that, and press once more if the layer is still open. Returns what the report says of
 * the second press, null without one; throws if the layer stays open.
 */
export async function closedByEscape(
	{ press, closed, wait }: { press: () => Promise<unknown>; closed: (what: string, ms: number) => Promise<unknown>; wait: (ms: number) => Promise<unknown> },
	why: string | null
): Promise<string | null> {
	if (why !== null) await wait(OFFER_WAIT);
	await press();
	if (why === null) {
		await closed('Escape to close it', 8000);
		return null;
	}
	const first = await closed('Escape to close it', 3000).then(
		() => true,
		() => false
	);
	if (first) return null;
	await press();
	await closed('Escape, pressed twice, to close it', 8000);
	return `The first Escape did not close the dialog (${why}); the second did`;
}
