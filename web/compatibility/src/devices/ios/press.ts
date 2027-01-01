// A press as a person makes it: where the marks show, its click waited for, and made once more where the browser or the
// simulator is known to lose one.
import { timed, wait as delay } from './timing.ts';
import type { ScenarioEvent } from '../../contracts/outcome.ts';
import { messageOf } from '../../errors.ts';
import { describeControl, type Point } from '../device.ts';
import { armClick, pressedAgain, pressEnded, pressError, type NoClick, type PressMissed } from '../clicked.ts';
import { explanations, type Explanation } from './pressAgain.ts';
import { lostClick, lostFirstTap } from './firstTap.ts';
import { marksStayed } from '../picture/markers.ts';
import type { View } from './view.ts';
import { fingerLost, MOST_LOST } from './lostFinger.ts';
import { toPoints } from './geometry.ts';
import { KEEP_OPENED, MARKED_FOCUSED, TYPING_ROOM, type TypingRoom } from './scripts.ts';

/** How long a tab the page opened is left alone after a press in it, which may close it (`press`). */
const TAB_CLOSES_MS = 1500;

export function press(d: View, what: { css: string; text?: string }) {
	return d.guard('press', async () => {
		// The first tap after the bar first went to compact (`armsFirstTap`): used up by this press, once it taps.
		let firstTap = false;
		// A press Safari gave no click after the mouse's events (`lostClick`), to be made once more.
		let lost: { missed: PressMissed; armed: string | null } | undefined;
		let near: { at: Point; radius: number };
		for (let attempt = 0; ; attempt++) {
			// A control gone by the second tap may be gone through the first: said so, and not waited for.
			const { at, scale, reach } = attempt ? await pressedAgain(`${describeControl(what)}: a first tap was made`, () => d.mark(what)) : await d.mark(what);
			near = { at, radius: reach };
			await d.snapshot();
			// Before the arm: nothing runs between the arm and the tap.
			if (d.losesTabs && !d.through) await d.script(KEEP_OPENED, true);
			const p = toPoints(at, scale);
			// Safari's bars as they stand before the tap: Safari may take the tap to bring them back (`taken`).
			const shown = (await d.viewport()).visual.height;
			d.core.sheetKeys?.beforeTap(await d.script<TypingRoom>(TYPING_ROOM, true));
			// Not known counts as had: the focus then proves nothing of this press (`focusedAllTheSame`).
			const had = await d.script<boolean>(MARKED_FOCUSED, true).catch(() => true);
			// Marking again takes seconds: the first press's click may have come meanwhile, and the arm would
			// forget it. Asked once more right before it; only then is the second press made, counted and said.
			if (lost) {
				// Unreadable: red. No record (null) is a new document, which only the first press's click can have opened.
				const late = await d.call('pressSeen', [], { timeout: 5000 }).catch(() => undefined);
				if (late === undefined || (late && (late.away || late.cancelled))) throw pressError(lost.missed);
				if (late === null || late.click || late.doc !== lost.armed) {
					const line = `${lost.missed.why}: its click came as the control was marked again: no second press made`;
					console.log(line);
					d.acted.push(line);
					break;
				}
				d.core.lostClicks++;
				const line = `${lost.missed.why}: Safari gave the mouse's events before the finger's lift, then no click, and nothing of the page changed since: pressed once more (${d.core.lostClicks} of at most ${MOST_LOST} in this job)`;
				console.log(line);
				d.acted.push(line);
				d.happened.push({ event: 'pressed-again', why: 'lost-click' });
				lost = undefined;
			}
			const armed = await armClick(d);
			const tapped = Date.now();
			firstTap ||= d.core.firstTap.take();
			await d.driver.execute('mobile: tap', { x: p.x, y: p.y });
			// A tab the page opened may close by the press (the university's sign-in window, done or given up). Asked in
			// that very moment, Appium waited for the closed page's answer for good, and every command after it too
			// (Firefox on iOS 26.5 and the in-app sheet on 15.5, CI run 53017330283): nothing at all is asked for a
			// while. One that closes later than that can still meet it.
			if (d.tab !== undefined) await delay(TAB_CLOSES_MS);
			// Ended by its click (devices/clicked.ts): nothing may scroll before it. A click that reached
			// something else is no press made: once more, marked anew, and said with the scenario.
			const ended = await pressEnded(d, what, armed, {
				away: async () => {
					// A question that fails says nothing moved: the press then ends as it would have.
					const now = await d.viewport().then(
						(v) => v.visual.height,
						() => shown
					);
					return Math.abs(now - shown) > 4
						? `the page's visible height changed (${Math.round(shown)} px, then ${Math.round(now)}): Safari's bars or the keyboard`
						: undefined;
				}
			});
			if (ended.kind === 'pressed') {
				if (ended.note) console.log(`${describeControl(what)}: ${ended.note}`);
				break;
			}
			const say = (line: string, again?: Extract<ScenarioEvent, { event: 'pressed-again' }>['why']) => {
				console.log(line);
				d.acted.push(line);
				if (again) d.happened.push({ event: 'pressed-again', why: again });
			};
			const why = await explained(d, ended, explanations(ended, { attempt, firstTap, armed, hadFocus: had }), armed, tapped);
			if (why === undefined) throw pressError(ended);
			if (why === 'moved') {
				say(`${ended.why}: pressed once more, marked anew`, 'moved');
				await delay(1000);
			} else if (why === 'taken') {
				say(`${ended.why}: pressed once more where the control now stands`, 'moved');
				await delay(500);
			} else if (why === 'firstTap')
				// Safari 26's own loss of the first tap after its bar first went to compact (`lostFirstTap`): once more.
				say(`${describeControl(what)}: Safari on ${d.info.system} gave no click to the first tap after its bar first went to compact in this simulator (finger down and up on ${ended.kind === 'noClick' ? ended.down : null}): tapped once more`, 'lost-click');
			else if (why === 'lostFinger')
				say(`${ended.why}: the simulator lost the finger's lift by its own log, pressed once more (${d.core.lostFingers} of at most ${MOST_LOST + d.core.afresh} in this job)`, 'lost-finger');
			else if (why === 'lostClick') lost = { missed: ended, armed };
			else {
				d.core.lostClicks++;
				say(`${ended.why}: Safari's engine gave the mouse's events before the finger's lift, then no click, but the field has the focus: pressed (${d.core.lostClicks} of at most ${MOST_LOST} in this job)`);
				break;
			}
		}
		await delay(300);
		// The markers were erased before the press: none may be left on the screen after it.
		const picture = await (await d.frame()).picture();
		if (await timed('markers', () => marksStayed(picture, near))) throw Error(`Marker pixels are still on the screen after pressing ${what.css}`);
	});
}

/** The first of these explanations that holds for a press without its click. */
async function explained(d: View, missed: PressMissed, ask: Explanation[], armed: string | null, tapped: number): Promise<Explanation | undefined> {
	const noClick = missed.kind === 'noClick' ? missed : undefined;
	const holds = (explanation: Explanation) => {
		switch (explanation) {
			case 'moved':
			case 'taken':
				return true;
			case 'lostFinger':
				return simulatorLostIt(d, armed, tapped);
			case 'firstTap':
				return !!noClick && firstTapLost(d, noClick);
			case 'lostClick':
				return !!noClick && clickLost(d, noClick, armed);
			case 'focused':
				return !!noClick && focusedAllTheSame(d, noClick);
		}
	};
	for (const explanation of ask) {
		if (await holds(explanation)) return explanation;
	}
	return undefined;
}

/**
 * Whether the simulator lost the finger of the press made at `tapped` (`fingerLost`), and it may be made
 * again: not past the job's count, not where its log cannot be read, and not where the page has had the
 * lift or a click after all, asked last.
 */
async function simulatorLostIt(d: View, armed: string | null, tapped: number): Promise<boolean> {
	if (d.core.lostFingers >= MOST_LOST + d.core.afresh) return false;
	const until = Date.now();
	const log = await d.core.touchLog(tapped).catch((error: unknown) => {
		console.log(`The simulator's touch log could not be read: ${messageOf(error)}`);
		return '';
	});
	if (!fingerLost(log, tapped, until)) return false;
	const seen = await d.call('pressSeen', [], { timeout: 5000 }).catch(() => null);
	if (!seen || seen.doc !== armed || !seen.cancelled || seen.up || seen.click) return false;
	d.core.lostFingers++;
	return true;
}

/**
 * Whether a press with no click is Safari's loss of it after the mouse's events (`lostClick`), and it may be made
 * again: not past the job's count, and only by the page's record read now; one that cannot be read gives none.
 * Counted only once the second press is made (`press`), after a last look for a late click.
 */
async function clickLost(d: View, missed: NoClick, armed: string | null): Promise<boolean> {
	if (!missed.mouseBeforeUp || d.core.lostClicks >= MOST_LOST) return false;
	const again = await d.call('pressSeen', [], { timeout: 5000 }).catch(() => null);
	return lostClick(missed, armed, again);
}

/**
 * Whether a press with the same sign (`clickLost`) did what a press on a field is for: the field has the
 * focus, which it had not before. The keyboard that came with it has changed the page since, so it is not made again (Firefox on
 * iOS 27.2, the password after the e-mail address, CI run 52878852159).
 */
async function focusedAllTheSame(d: View, missed: NoClick): Promise<boolean> {
	if (!missed.mouseBeforeUp || d.core.lostClicks >= MOST_LOST) return false;
	if (missed.onControl !== true || !missed.down || missed.down !== missed.up) return false;
	return d.script<boolean>(MARKED_FOCUSED, true).catch(() => false);
}

/** Whether an armed tap with no click is Safari 26's lost first tap (`lostFirstTap`), with the keyboard read now. */
async function firstTapLost(d: View, missed: NoClick): Promise<boolean> {
	const keyboardUp = await d.keyboardShown().catch(() => true);
	return lostFirstTap(missed, { system: d.info.system, keyboardUp });
}
