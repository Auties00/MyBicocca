// A control found, held still and pressed as a person does, on a Device: a step's press, and what a scenario asks of the
// device itself. The app's messages over a control and the on-screen keyboard too.
import { setTimeout as delay } from 'node:timers/promises';
import { describeControl, type Device, NotPressable } from '../devices/device.ts';
import { TimedOut } from '../core/errors.ts';
import { firstLine, messageOf } from '../errors.ts';
import { fingerWasDown } from '../devices/clicked.ts';
import { noteInReport } from './context.ts';
import { fatal, pageState, path, until, untilSaying } from './wait.ts';

/** Said in the job's log as it happens, and in the scenario's report. */
function noted(line: string) {
	console.log(line);
	noteInReport(line);
}

/**
 * The on-screen keyboard up for a field: pressed, if no keys show yet. An iPad may show it minimized to its
 * shortcut bar for every field until a person brings the keys back (iPadOS 18.6, 27 Dec 2026: the first field
 * of a session): so does this, as `fill` does, and says so. The time counts from the last press. No keys fail it.
 */
export async function keyboardUp(d: Device, field: string, timeout = 20_000) {
	const keyboard = d.keyboard!;
	if (await keyboard.shown()) return;
	await onceFree(() => d.press({ css: field }));
	const pressed = Date.now();
	let raised: string | undefined;
	const up = async () => {
		if (await keyboard.shown()) return true;
		if (Date.now() - pressed > 3000) raised = await keyboard.raise?.();
		return !!raised;
	};
	await untilSaying(d, up, (done) => done, 'the on-screen keyboard', timeout);
	if (raised) await untilSaying(d, () => keyboard.shown(), (shown) => shown, `the on-screen keyboard after ${raised}`, timeout);
	if (raised) console.log(`${d.info.device} showed its keyboard minimized to the shortcut bar: ${raised} brought the keys up`);
}

/** Puts the on-screen keyboard away where one is up; whether one was. */
export async function keyboardHidden(d: Device): Promise<boolean> {
	if (!d.keyboard || !(await d.keyboard.shown())) return false;
	await d.keyboard.hide();
	return true;
}

/** Waits until `seek` finds the control as a person would (visible, enabled, in reach). */
export async function sought(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	await until(
		() => d.call('seek', [what]),
		(state) => state === 'found',
		describeControl(what),
		timeout
	).catch(async (error: unknown) => {
		// Missing where the selector matches: what keeps each match from being found (its box, hidden…).
		if (!(error instanceof TimedOut) || error.last !== 'missing') throw error;
		const why = await d.call('unseen', [what], { again: true }).catch(() => '');
		throw why ? Error(`${error.message}: ${why}`, { cause: error }) : error;
	});
}

/**
 * Waits until `seek` finds the control and it has stopped moving (a page sliding in, a menu growing):
 * a person presses what holds still. Two readings of its box 150 ms apart must agree.
 */
export async function steady(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	let last = '';
	// The readings before the last, each once in a row, for the error of one that never held still.
	const seen: string[] = [];
	const note = (state: string) => {
		if (seen.at(-1) !== state) seen.push(state);
		if (seen.length > 6) seen.shift();
		return state;
	};
	const read = async () => {
		const state = await d.call('seek', [what]);
		if (state === 'missing') {
			const why = await d.call('unseen', [what]);
			return note(why ? `not pressable: ${why}` : 'not found');
		}
		if (state !== 'found') return note(state);
		const target = await d.call('target', []);
		const box = target ? [target.rect.x, target.rect.y, target.rect.width, target.rect.height].map(Math.round).join() : '';
		const still = box !== '' && box === last;
		const was = last;
		last = box;
		if (still) return 'still';
		return note(was ? `moving (${was} to ${box})` : `first reading (${box})`);
	};
	let readings = 0;
	let slowest = 0;
	await until(
		async () => {
			readings++;
			const started = Date.now();
			try {
				return await read();
			} catch (error) {
				if (!fatal(error)) note(`error: ${firstLine(error)}`);
				throw error;
			} finally {
				slowest = Math.max(slowest, Date.now() - started);
			}
		},
		(state) => state === 'still',
		`${describeControl(what)} to hold still`,
		timeout
	).catch(async (error: unknown) => {
		if (!(error instanceof TimedOut)) throw error;
		// One reading cannot tell a control that moves from one that stands still: what was slow is said.
		if (readings < 2)
			throw Error(
				`Timed out after ${Math.round(timeout / 1000)} s waiting for ${describeControl(what)} to hold still: ` +
					`the page took ${Math.round(slowest / 1000)} s to answer, too slow for a second reading (${seen.join(' | ') || 'no answer'})`
			);
		const before = seen.slice(0, -1);
		const took = `${readings} readings, the slowest in ${slowest} ms`;
		throw Error(`${error.message}; ${took}${before.length ? `, before the last: ${before.join(' | ')}` : ''}${await pageState(d)}`);
	});
}

/**
 * How long a toast of the app's over a control is waited for: the longest the app shows one by itself
 * (ToastHost: 5 s, 8 s with an Undo button) and 2 s more.
 */
export const TOAST_WAIT = 10_000;

/**
 * A toast of the app's that keeps a finger from the control `steady` just marked (page/seek's
 * `toastOver`: not one over a corner, never the toast's own buttons): a person waits for it to go, as
 * it does by itself, and then presses. A person cannot press the control meanwhile either, so the wait
 * is no finding's end: the report's notes name the control, the toast and the page, each time. One
 * still over it after TOAST_WAIT stays (the app keeps some until they are closed: the re-sign-in
 * warning, a check-in's outcomes): the step fails on it, naming it.
 */
async function toastGone(d: Device, what: { css: string; text?: string }) {
	const over = await d.call('toastOver', [], { again: true });
	if (!over) return;
	const started = Date.now();
	await until(() => d.call('toastOver', [], { again: true }), (now) => !now, 'the toast to go', TOAST_WAIT).catch((error: unknown) => {
		if (fatal(error)) throw error;
		throw Error(`${describeControl(what)}: under a toast of the app's that stayed ${TOAST_WAIT / 1000} s: "${over}"`);
	});
	const note = `${describeControl(what)} was under a toast of the app's ("${over}") at ${await path(d)}: pressed once it had gone, ${Date.now() - started} ms later`;
	noted(note);
}

/**
 * Keeps one of the app's messages up until its own control is pressed: they go by themselves after 5 s,
 * and a slow machine takes longer to find the control and to press it. A step that presses in one checks
 * what the press does, not that time; the report's notes say each time that the message was held.
 */
async function toastHeld(d: Device, what: { css: string; text?: string }) {
	if (!what.css.includes('.toaster')) return;
	const held = await d.call('holdToast', [what.css], { again: true });
	if (held === null) return;
	const note = `The app's message "${held}" was held by the focus until ${describeControl(what)} was pressed: whether 5 s are enough to press it is not checked`;
	noted(note);
}

/**
 * Lets the message go that was kept up from before its press (page/seek's `keepToast`), and says so in the report.
 * A slow Mac took 6 s after the press for the screenshot that ends it, and the message had gone by itself after its
 * 5 s, in full view on the film (iPadOS 18.6, CI run 52752408751).
 */
export async function letGo(d: Device, stay: boolean) {
	const kept = await d.call('letToastGo', [stay], { again: true });
	if (!kept) return;
	const note = `The app's message "${kept.said}" was kept up by the focus from when it came until it was seen (${kept.ms} ms): whether 5 s are enough to read it is not checked`;
	noted(note);
}

/**
 * Does what needs a control in reach (a press, its place, a text for it) once the control is free: one the
 * page calls busy, a keyboard on its way out over it among them (page/seek.ts), is waited for as a person
 * waits, within the step's time. Whatever else is said of the control (disabled, missing, covered) fails at
 * once. For the texts of `runSteps` and for what a scenario asks of the device itself; a step's press has
 * its own wait (`pressSteadily`).
 */
export async function onceFree<T>(act: () => Promise<T>, timeout = 20_000): Promise<T> {
	const end = Date.now() + timeout;
	for (;;) {
		try {
			return await act();
		} catch (error) {
			if (fatal(error) || Date.now() > end || !(error instanceof NotPressable ? error.why === 'busy' : /: busy$/.test(messageOf(error)))) throw error;
		}
		await delay(150);
	}
}

/**
 * The control of a press with one to take `instead` (config/schema.ts): its own where a finger reaches it (enough of
 * it for a press, `inReach`), else the other, said in the report; where neither is in reach the step fails,
 * naming both. Its own waited for first, as every press waits for its control.
 */
export async function eitherInReach(
	d: Device,
	step: { css: string; text?: string; instead?: { css: string; text?: string }; timeout?: number }
): Promise<{ css: string; text?: string }> {
	const first = { css: step.css, text: step.text };
	if (!step.instead) return first;
	await steady(d, first, step.timeout);
	for (const what of [first, step.instead]) {
		if (!(await d.call('inReach', [what.css], { again: true }))) continue;
		const line = `Pressed ${describeControl(what)}${what === first ? '' : `, ${describeControl(first)} not being in reach`}`;
		noted(line);
		return what;
	}
	throw Error(`Neither ${describeControl(first)} nor ${describeControl(step.instead)} is in reach: something lies over each`);
}

/**
 * Why a press found no control to press that was there at the wait, no finger down yet: busy, disabled, missing, or
 * gone with its mark. The lesson's player takes its controls away while it starts a stream again that Firefox broke
 * off (Android 10, CI run 52878852159, "Nothing is marked"). Undefined where the press failed for anything else.
 */
function notNow(d: Device, error: unknown): NotPressable['why'] | undefined {
	if (error instanceof NotPressable) {
		// On phones a missing control fails at once where the page says what keeps it from a press, and on iOS always.
		const atOnce = d.info.platform === 'ios' || (d.info.platform === 'android' && error.unseen !== '');
		return error.why === 'missing' && atOnce ? undefined : error.why;
	}
	// By its words, until every device throws the class. The page's own sentence comes through a driver as text.
	const said = messageOf(error);
	if (/no longer marked|nothing is marked|before the press: it is gone/i.test(said)) return 'gone';
	return /: (busy|disabled|missing)$/.exec(said)?.[1] as NotPressable['why'] | undefined;
}

/**
 * Presses as a person does once the control holds still. A control that turns busy or disabled or goes, or a
 * view transition that starts, between the wait and the press is waited out again, within the step's
 * time; anything else the press throws fails the step, and so does whatever a second press of the device's own
 * throws: a finger was down before it. One that went is said in the report.
 */
export async function pressSteadily(d: Device, what: { css: string; text?: string }, timeout = 20_000) {
	const end = Date.now() + timeout;
	await toastHeld(d, what);
	for (;;) {
		await steady(d, what, Math.max(1000, end - Date.now()));
		await toastGone(d, what);
		try {
			await d.press(what);
			return;
		} catch (error) {
			const why = notNow(d, error);
			if (fatal(error) || fingerWasDown(error) || Date.now() > end || !why) throw error;
			if (why === 'gone') {
				const line = `${describeControl(what)} went before it could be pressed: waited for again`;
				noted(line);
			}
		}
	}
}
