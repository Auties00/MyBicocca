// A fault of Safari's own on iOS, measured on another Mac (29 Dec 2026): after a page is left with its keyboard
// up and the phone turned, as "Back while turned" does, the visible part of the window stays at the keyboard's
// height on the pages after it, on a plain page of the suite's too (iOS 15.5 always, 27.2 when the field is hidden
// in the turn); it lasts until Safari ends. Where that scenario leaves it so, Safari is started afresh at its end,
// so that the scenarios after it test the app again. The scenario's own verdict stays as it was, the start is
// said in the report each time, and it is not one of the job's restarts after a crash.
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
	/** Whether a keyboard is up, as the device says; undefined where it cannot say. */
	keyboard: boolean | undefined;
}

/** Whether the visible part is short by a keyboard's height while no keyboard is up, as the device says. */
export const stuck = (look: Shown) => look.keyboard === false && look.inner - look.shown >= KEYBOARD;

const said = (look: Shown) => `${Math.round(look.shown)} of ${Math.round(look.inner)} px shown`;

async function look(device: Device): Promise<Shown> {
	await settled(device);
	const { inner, shown } = await device.call('windowShown', [], { again: true });
	return { inner, shown, keyboard: await device.keyboard?.shown().catch(() => undefined) };
}

/**
 * Once the scenario that turned the phone with a keyboard up is over (its verdict given, and its picture and what it
 * left over the page taken from Safari as it left it): in Safari on iOS, where the visible part stayed
 * short by a keyboard with none up, the browser ends and starts again on the suite's blank page, and the report
 * says so, with what showed before and after. Nothing it meets fails the scenario: it is said instead. The line
 * the report got, if any.
 */
export async function afreshIfStuck(target: Target, device: Device, site: Pick<Site, 'url'>, say: (line: string) => void): Promise<string | undefined> {
	if (target.kind !== 'ios' || target.browser !== 'safari') return undefined;
	let line: string | undefined;
	try {
		const before = await look(device);
		if (!stuck(before)) return undefined;
		await device.reopen(site.url('demo', '__ci/blank'));
		const after = await look(device);
		line =
			`Safari was started afresh after "Back while turned": the visible part stayed at the keyboard's height with no keyboard up ` +
				`(${said(before)}), Safari's own fault after a page left with its keyboard up and the phone turned; on its blank page then ` +
				`${said(after)}${stuck(after) ? ', still short' : ''}`;
	} catch (error) {
		line = `After "Back while turned" the visible part could not be looked at, or Safari not started afresh: ${messageOf(error)}`;
	}
	say(line);
	return line;
}
