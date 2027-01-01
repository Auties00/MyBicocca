// A native press ends when its click has reached the page, not when the finger is up: until then
// nothing may scroll, or the click goes to whatever came under the finger (page/press.ts). Every
// device's `press` arms the page's count before its tap and waits here after it.
import { setTimeout as delay } from 'node:timers/promises';
import { Abandoned, DeviceDied, describeControl, type Device } from './device.ts';
import type { PressSeen } from '../page/press.ts';

/** How long the click may take once the finger is up on an idle page: Firefox's came 4 to 16 ms after it. */
export const CLICK_WAIT = 5000;
/** How long the finger may take to reach the page at all, and the click a page that stays busy. */
export const BUSY_WAIT = 20_000;
/** The page's main thread held longer than this since the last ask: busy, its click may still be queued. */
export const BUSY_HELD = 200;
const POLL = 50;
/** How long one question may wait for its answer; past it the page is taken as busy, not as gone. */
const ASK = 2000;

/** What a page that went, or a document without the suite's bundle, answers a call with. */
const LEFT = /unload|navigat|no such window|window (already )?closed|target window|__ci|not ready|no longer|detached|discarded/i;

type Calls = Pick<Device, 'call'>;

/** A press whose click never came while the page was idle, the finger down and up where they say. */
export interface NoClick {
	kind: 'noClick';
	why: string;
	down: string | null;
	up: string | null;
	/** Whether the finger came down on the control itself (the page's `reached`), not on something over it. */
	onControl: boolean | null;
	/** A mouseup reached the page before the finger's lift (page/press.ts mouseBeforeUp). */
	mouseBeforeUp: boolean;
}

/** How a press without its click ended; `why` in words, for the failure. */
export type PressMissed =
	/** The one ending a device may answer for itself (Safari 26 drops the first tap after its bar first moved). */
	| NoClick
	/**
	 * Its click reached something other than its control while the page was still moving when the press
	 * was ordered: the suite pressed too soon. Not a press made: the device presses once more when the page holds
	 * still, and says so. Where the page had stood still for longer and moved only as the finger came down, a
	 * student's first tap misses too: that is `failed`, with those words (Firefox 122 stood still for 1.6 s, scrolled
	 * back to its top 6 ms before the touch, and the click went to a paragraph; the step was taken as done and the
	 * scenario failed two steps on, android-32-phone-firefox-1 in CI run 51915312630).
	 */
	| { kind: 'elsewhere'; why: string }
	/**
	 * No finger of it reached the page, while the browser did something of its own with the tap
	 * (`away` in `pressEnded`): Safari on an iPhone takes a tap near the bottom edge, its bars folded, to bring
	 * them back, and gives the page nothing (ios-17.5-phone-3, CI run 51976516744: the tab bar under the
	 * folded bars, then above Safari's toolbar). A person taps once more where the control now stands.
	 */
	| { kind: 'taken'; why: string }
	/** The browser cancelled it: the finger's down reached the page, no lift and no click. A device may know why (devices/ios/lostFinger.ts). */
	| { kind: 'cancelled'; why: string }
	| { kind: 'failed'; why: string };

/** How a press ended. `note`: what ended the wait otherwise than by a click, to be said. */
export type PressOutcome = { kind: 'pressed'; note?: string } | PressMissed;

/** A press that is pressed once more where its page had moved: see `elsewhere` above. */
export class ClickedElsewhere extends Error {}

/** The failure a press without its click is, where nothing explains it. */
export function pressError(missed: PressMissed): Error {
	if (missed.kind === 'elsewhere') return new ClickedElsewhere(missed.why);
	return Object.assign(Error(missed.why), missed.kind === 'noClick' && { name: 'NoClick' });
}

/** How long the finger was down and what the mouse's events did: 3 ms and none of them, once, on an iPad with iOS 18.6 (CI run 52878852159). */
const heldWords = (seen: Pick<PressSeen, 'heldFor' | 'mouse' | 'mouseBeforeUp' | 'changedSinceMouseUp' | 'change'>) =>
	seen.heldFor == null
		? ''
		: `, down for ${seen.heldFor} ms, ${!seen.mouse ? "none of the mouse's events" : seen.mouseBeforeUp ? `the mouse's events before the lift, the page ${seen.changedSinceMouseUp ? 'changed' : 'the same'} since${seen.change ? ` (${seen.change})` : ''}` : "the mouse's events after the lift"}`;

/** How long a page must have stood still before a press for a jump at the touch to be the page's, not the suite's. */
export const STILL_BEFORE = 500;

/** Failures of a second press, a finger having been down before (`pressedAgain`). */
const FINGER_DOWN = new WeakSet<Error>();

/**
 * A second press, made after `first`: whatever fails in it says so, and that the first one had been made. A
 * control gone by then may be gone through that first tap, so its step waits for it no more (`fingerWasDown`).
 */
export async function pressedAgain<T>(first: string, press: () => Promise<T>): Promise<T> {
	try {
		return await press();
	} catch (error) {
		if (error instanceof Error && !FINGER_DOWN.has(error)) {
			error.message = `${first}; pressed once more: ${error.message}`;
			FINGER_DOWN.add(error);
		}
		throw error;
	}
}

/** Whether a press failed that way: no wait for the control and no further press may follow. */
export const fingerWasDown = (error: unknown) => error instanceof Error && FINGER_DOWN.has(error);

const deviceGone = (error: unknown) => error instanceof DeviceDied || error instanceof Abandoned;

/** Arms the page's count; the document's id, or null where the page cannot be asked (said by the wait). */
export async function armClick(d: Calls): Promise<string | null> {
	try {
		return await d.call('pressArm', [], { timeout: 5000 });
	} catch (error) {
		if (deviceGone(error)) throw error;
		return null;
	}
}

/** `pressEnded` for a device with no explanations of its own: the note, or the failure thrown. */
export async function clicked(...args: Parameters<typeof pressEnded>): Promise<string | undefined> {
	const ended = await pressEnded(...args);
	if (ended.kind !== 'pressed') throw pressError(ended);
	return ended.note;
}

/**
 * Waits until the press's click has reached the page, or the press ended without one for a reason
 * the page gives: its document went (a link, a form, a tab that closed itself: asked without `again`,
 * a document that goes, or one without the suite's bundle, ends the wait at once), or the page
 * prevented the touch's default itself. A press the browser cancelled is `missed`. So is one whose
 * click did not come within `wait` of the finger's up while the page was idle (its main thread held
 * no longer than `BUSY_HELD` at a time, page `pressSeen`). A page whose thread is held, or that does
 * not answer, is busy and is waited for up to `busyWait` from the press; that is said where it was
 * waited for past `wait`. What else ended the wait otherwise than by a click is given back, to be said.
 */
export async function pressEnded(
	d: Calls,
	what: { css: string; text?: string },
	armed: string | null,
	{
		wait = CLICK_WAIT,
		busyWait = BUSY_WAIT,
		away
	}: {
		wait?: number;
		busyWait?: number;
		/** Asked once, where no finger reached the page in `wait`: what the browser did with the tap instead, if anything. */
		away?: () => Promise<string | undefined>;
	} = {}
): Promise<PressOutcome> {
	const pressed = (note?: string): PressOutcome => (note === undefined ? { kind: 'pressed' } : { kind: 'pressed', note });
	const failed = (why: string): PressOutcome => ({ kind: 'failed', why });
	if (armed === null) return pressed('the page could not be asked before the press: its click not waited for');
	const started = Date.now();
	const last = started + busyWait;
	let upAt: number | undefined;
	let idleSince: number | undefined;
	let busy = false;
	let askedAway = false;
	const after = () => `${((Date.now() - started) / 1000).toFixed(1)} s after the press`;
	// Said only where the busy page was waited for past the click's own time: a page busy for a
	// moment as its click came is every page.
	const waitedOn = () => busy && Date.now() - (upAt ?? started) > wait;
	for (;;) {
		const asked = Date.now();
		let seen;
		try {
			seen = await d.call('pressSeen', [], { timeout: ASK });
		} catch (error) {
			if (deviceGone(error)) throw error;
			// Thrown at once: the document went, or has no bundle; anything else is said, so that a channel
			// that fails does not quietly leave a press unwatched. Only after the question's whole time: busy.
			if (Date.now() - asked < ASK) {
				const first = String(error instanceof Error ? error.message : error).split('\n')[0];
				if (!LEFT.test(first)) return pressed(`the page could not be asked after the press (${first}): its click not waited for further`);
				return pressed(waitedOn() ? `the press left the page ${after()}, the page busy meanwhile` : undefined);
			}
			busy = true;
			if (Date.now() > last) return pressed(`the page gave no answer for ${busyWait / 1000} s after the press: its click not seen`);
			continue;
		}
		const idle = seen ? seen.held <= BUSY_HELD : true;
		if (!idle) busy = true;
		if (!seen || seen.doc !== armed) return pressed(waitedOn() ? `the press left the page ${after()}, the page busy meanwhile` : undefined);
		if (seen.click && seen.away) {
			const two = seen.twoPlaces ? `; the page stood at two places before the press: scrolled ${seen.twoPlaces.scrollY} px, its visible part at ${seen.twoPlaces.pageTop} px` : '';
			const words = `${describeControl(what)}: its click reached ${seen.away}, not the control (finger down on ${seen.down ?? 'nothing'}, up on ${seen.up ?? 'nothing'})${two}`;
			if (seen.stillFor < STILL_BEFORE) return { kind: 'elsewhere', why: `${words}; the page had moved ${seen.stillFor} ms before the press` };
			if (seen.movedAfter !== null)
				return failed(`${words}: the page had not scrolled for ${seen.stillFor} ms and scrolled at the touch, ${seen.movedAfter} ms after the press was ordered`);
			return failed(`${words}, the page not having scrolled for ${seen.stillFor} ms`);
		}
		if (seen.click) return pressed(waitedOn() ? `its click came ${after()}, the page busy meanwhile` : undefined);
		if (seen.prevented) return pressed(`the page kept the click from coming itself (finger up on ${seen.up ?? 'nothing'})`);
		const where = `finger down on ${seen.down ?? 'nothing'}, up on ${seen.up ?? 'nothing'}`;
		if (seen.cancelled) return { kind: 'cancelled', why: `${describeControl(what)}: the browser cancelled the press (${where}): no click` };
		// The click's time runs from the finger's up as it is first seen, and only while the page is idle:
		// a hold of its thread starts it again.
		if (seen.up) upAt ??= Date.now();
		idleSince = idle ? (idleSince ?? Date.now()) : undefined;
		if (upAt !== undefined && idleSince !== undefined && Date.now() - Math.max(upAt, idleSince) > wait)
			return {
				kind: 'noClick',
				why: `${describeControl(what)}: no click reached the page in ${wait / 1000} s after the finger was up, the page idle (${where}${heldWords(seen)})`,
				down: seen.down,
				up: seen.up,
				onControl: seen.downOnControl ?? null,
				mouseBeforeUp: seen.mouseBeforeUp === true
			};
		// No finger on the page at all past the click's own time, the page idle (a busy page may still have
		// the tap queued, and a second one would press twice): the browser may have taken the tap itself.
		if (away && !askedAway && !seen.down && !seen.up && idleSince !== undefined && Date.now() - Math.max(started, idleSince) > wait) {
			askedAway = true;
			const instead = await away();
			if (instead) return { kind: 'taken', why: `${describeControl(what)}: the finger never reached the page: ${instead}` };
		}
		if (Date.now() > last)
			return failed(
				upAt !== undefined
					? `${describeControl(what)}: no click reached the page in ${busyWait / 1000} s after the press, the page busy (${where})`
					: `${describeControl(what)}: the finger never reached the page in ${busyWait / 1000} s (${where})`
			);
		await delay(POLL);
	}
}
