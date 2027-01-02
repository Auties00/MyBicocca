// A fault of Safari's own on iOS, measured on another Mac (29 Dec 2026): after a page is left with its keyboard
// up and the phone turned, as "Back while turned" does, the visible part of the window stays at the keyboard's
// height on the pages after it, on a plain page of the suite's too. Seen in Safari on iOS 27.2 (216 of 651 px, when
// the field is hidden in the turn) and in Safari's in-app view, SFSafariViewController, on 15.5 (299 of 670); Safari
// itself on 15.5 did not show it in a round without the app's cure. It lasts until the browser ends, or a keyboard
// comes and goes. The app puts it right itself (the app's stuckHeight.ts), and "Back while turned" fails where it
// does not (`heightComesBack`). Where that scenario still leaves it so, the browser is started afresh at its end, so
// that the scenarios after it test the app again. The scenario's own verdict stays as it was, the start is said in
// the report each time, and it is not one of the job's restarts after a crash.
//
// The other way round, seen on iOS 27.2 with a PIN half typed and the phone turned and turned back (30 Dec 2026, 4
// rounds of 6, with and without the app's redesign): the keyboard comes back with the focus and Safari says the
// whole window shows (640 of 640 px, 386 where it tells), so that the dialog's buttons stay behind the keys. The app
// puts that right too (its unheardKeys.ts), and "a turned phone asks to be turned back" fails where it does not
// (`keysAreHeard`). Its press of a button alone did not notice: the press puts the keyboard away first.
//
// WKWebView is left out: it did not show it. Without the app's cure its page was whole on iOS 15.5 two scenarios
// later (844 px high; the in-app view showed 299 of 670 there), and none of the 291 scenarios after this one failed.
// Nor is anything hidden there: with no fresh start a height that stayed would fail the scenarios after it.
import { setTimeout as delay } from 'node:timers/promises';
import type { Target } from '../config/schema.ts';
import type { Device } from '../devices/device.ts';
import { messageOf } from '../errors.ts';
import type { Site } from '../site/contract.ts';
import { settled } from './steps.ts';

/** The least a phone's keyboard takes of the window, in CSS px: less missing is not a keyboard's height. */
export const KEYBOARD = 180;

export interface Shown {
	/** The window's height and what of it shows, in CSS px. */
	inner: number;
	shown: number;
	/** How far below the window's top that begins. */
	from?: number;
	/** Whether a keyboard is up, as the device says; undefined where it cannot say. */
	keyboard: boolean | undefined;
}

/** The browsers of iOS that kept the keyboard's height, by what the report calls them (this file's head). */
const KEEPS_IT: Partial<Record<string, string>> = { safari: 'Safari', sfsafariviewcontroller: 'Safari\u2019s in-app view' };
const keeper = (target: Target) => (target.kind === 'ios' ? KEEPS_IT[target.browser] : undefined);

/** Whether the visible part is short by a keyboard's height while no keyboard is up, as the device says. */
export const stuck = (look: Shown) => look.keyboard === false && look.inner - look.shown >= KEYBOARD;

/**
 * More than the browser's own bars take of the window, in CSS px (108 in Safari's in-app view), and less than any
 * keyboard. The digits' keyboard of iOS 15.5 takes 190 (350 of 540 shown): too near `KEYBOARD` to say by it that a
 * keyboard is missing.
 */
export const BARS = 120;

/**
 * Whether the page is told that all of its window shows while a keyboard is up, as the device says. By the lower end of
 * what shows where that is below the window's: on iPadOS 26.0 the window itself shrank with the page scrolled (456 of
 * 776 px, scrolled by 320), and 386 of 386 px would be all.
 */
export const unheard = (look: Shown) => look.keyboard === true && Math.max(look.inner, (look.from ?? 0) + look.shown) - look.shown <= BARS;

const said = (look: Shown) => `${Math.round(look.shown)} of ${Math.round(look.inner)} px shown`;

async function look(device: Device): Promise<Shown> {
	await settled(device);
	const { inner, shown, from } = await device.call('windowShown', [], { again: true });
	return { inner, shown, from, keyboard: await device.keyboard?.shown().catch(() => undefined) };
}

/** How long the app has to put the height right, and how long it must then stay so. Its own ways take 1.3 to 5.3 s, 11 at most. */
const COMES_BACK = 25_000;
const STAYS = 3000;

/**
 * The focus of the field nobody sees, with which the app raises a keyboard, in the page's own log (page/setup.ts):
 * an input without a name or words.
 */
export const RAISED = /^\d+ focusin INPUT +\(/;

/** Whether the app raised a keyboard in this page to put the height right, by the page's own log; undefined where that says nothing. */
async function raised(device: Device): Promise<boolean | undefined> {
	const { inputs } = await device.call('trace', [], { again: true }).catch(() => ({ inputs: [] as string[] }));
	return inputs.length ? inputs.some((line) => RAISED.test(line)) : undefined;
}

/**
 * Fails where Safari on iOS, or its in-app view, still shows the page at the keyboard's height, with no keyboard up,
 * once the app had its time to put that right. The height must be whole and stay so: Safari may shorten it only a
 * moment after the turn.
 * The report says whether the height was kept at all: a pass in which it never was proves nothing of the app's cure.
 * The cure may be through before the first look here (1.5 s after the turn on iOS 15.5): the page's log tells then. A
 * keyboard that is really up, or a device that cannot say, is said and fails nothing.
 */
export async function heightComesBack(target: Target, device: Device, say: (line: string) => void, { within = COMES_BACK, stays = STAYS, every = 250 } = {}): Promise<void> {
	const name = keeper(target);
	if (!name) return;
	const started = Date.now();
	let was: Shown | undefined;
	let whole: number | undefined;
	for (;;) {
		const now = await look(device);
		const after = Date.now() - started;
		if (now.inner - now.shown < KEYBOARD) {
			whole ??= after;
			if (after - whole >= stays) {
				if (was) say(`${name} kept the keyboard's height with no keyboard up (${said(was)}); ${(whole / 1000).toFixed(1)} s later the app had put it right (${said(now)})`);
				else {
					const cured = await raised(device);
					say(
						`The height was whole when first looked at (${said(now)})` +
							(cured === undefined
								? `; whether ${name} had kept the keyboard's height before that was not seen`
								: cured
									? `: ${name} had kept the keyboard's height, and the app had put it right by a keyboard of its own`
									: `, and the app had raised no keyboard: its cure was not needed`)
					);
				}
				return;
			}
		} else {
			whole = undefined;
			if (stuck(now)) was ??= now;
			if (after > within) {
				if (stuck(now)) throw Error(`The page stays at the keyboard's height with no keyboard up: ${said(now)}, over ${Math.floor(after / 1000)} s after the phone was turned back. A fault of ${name}, which the app is to put right (its stuckHeight.ts)`);
				say(`${said(now)} after ${Math.round(after / 1000)} s, ${now.keyboard ? 'a keyboard up' : 'the device not saying whether a keyboard is up'}: whether the app puts the height right was not seen`);
				return;
			}
		}
		await delay(every);
	}
}

/** How long the app has to have Safari tell of the keyboard (it looks for 6 s), and how long that must then stay so. */
const HEARD_WITHIN = 12_000;
const HEARD_FOR = 2000;

/**
 * Fails where Safari on iOS, or its in-app view, tells the page that all of its window shows while the keyboard of
 * the field in use is up, once the app had its time to put that right: what stands at the window's foot is behind
 * the keys then. One short height is not enough: for a second after the turn Safari may still tell the height the
 * turned phone's keyboard left (278 of 640 px), and only then the whole window. Nor is one look at which it is not
 * told of: the time counts from the first of an unbroken row of them, for a look can take seconds on a loaded Mac and
 * the keyboard can come late. A keyboard that is not up, or a device that cannot say, is said and fails nothing.
 */
export async function keysAreHeard(target: Target, device: Device, say: (line: string) => void, { within = HEARD_WITHIN, stays = HEARD_FOR, every = 250 } = {}): Promise<void> {
	const name = keeper(target);
	if (!name) return;
	const started = Date.now();
	let was: Shown | undefined;
	let told: number | undefined;
	let silent: number | undefined;
	for (;;) {
		const now = await look(device);
		const after = Date.now() - started;
		if (now.keyboard && !unheard(now)) {
			silent = undefined;
			told ??= after;
			if (after - told >= stays) {
				say(
					was
						? `${name} did not tell of its keyboard (${said(was)}); ${(told / 1000).toFixed(1)} s later the app had put it right (${said(now)})`
						: `${name} had told of its keyboard when first looked at (${said(now)}): whether the app had to put that right was not seen`
				);
				return;
			}
		} else {
			told = undefined;
			silent = unheard(now) ? (silent ?? after) : undefined;
			if (silent !== undefined) was ??= now;
			if (silent !== undefined ? after - silent >= within || after > 3 * within : after > within) {
				if (silent !== undefined) throw Error(`The page is not told of the keyboard over it: ${said(now)} with the keyboard up, over ${Math.floor(after / 1000)} s after the phone was turned back, so that what stands at the window's foot is behind the keys. A fault of ${name}, which the app is to put right (its unheardKeys.ts)`);
				say(`${said(now)} after ${Math.round(after / 1000)} s, ${now.keyboard === false ? 'no keyboard up' : 'the device not saying whether a keyboard is up'}: whether the page is told of the keyboard was not seen`);
				return;
			}
		}
		await delay(every);
	}
}

/**
 * Once the scenario that turned the phone with a keyboard up is over (its verdict given, and its picture and what it
 * left over the page taken from the browser as it left it): in Safari on iOS and its in-app view, where the visible part stayed
 * short by a keyboard with none up, the browser ends and starts again on the suite's blank page, and the report
 * says so, with what showed before and after. Nothing it meets fails the scenario: it is said instead. The line
 * the report got, if any.
 */
export async function afreshIfStuck(target: Target, device: Device, site: Pick<Site, 'url'>, say: (line: string) => void): Promise<string | undefined> {
	const name = keeper(target);
	if (!name) return undefined;
	let line: string | undefined;
	try {
		const before = await look(device);
		if (!stuck(before)) return undefined;
		await device.reopen(site.url('demo', '__ci/blank'));
		const after = await look(device);
		line =
			`${name} was started afresh after "Back while turned": the visible part stayed at the keyboard's height with no keyboard up ` +
				`(${said(before)}), a fault of its own after a page left with its keyboard up and the phone turned; on its blank page then ` +
				`${said(after)}${stuck(after) ? ', still short' : ''}`;
	} catch (error) {
		line = `After "Back while turned" the visible part could not be looked at, or ${name} not started afresh: ${messageOf(error)}`;
	}
	say(line);
	return line;
}
