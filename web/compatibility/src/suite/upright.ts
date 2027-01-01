// A phone stays upright (owner's decision, 25 Dec 2026): where the whole screen's short side is under 600 px,
// a closed foldable's too, the app does not turn; turned, it shows a message over the whole page asking to
// turn the phone back, the page kept as it is beneath (the app's phoneTurned.ts). Tablets, unfolded
// foldables and desktop windows turn as before, with no message. How the suite tells them apart, and what
// the message must be.
import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';
import type { PageApi } from '../page/index.ts';
import type { Screen, Target } from '../config/schema.ts';
import { mayTurn } from '../config/android.ts';
import { fatal, settled, until } from './steps.ts';
import { messageOf } from '../errors.ts';

/** Whether the app keeps this screen upright: an Android phone, a closed foldable or an iPhone. */
export function staysUpright(target: Target, screen?: Screen): boolean {
	if (target.kind === 'android') return !mayTurn(target.family, screen?.posture);
	if (target.kind === 'ios') return target.family === 'phone';
	return false;
}

/** The skip of a scenario that turned a phone, naming the one that now turns it. */
export const TURNED_BY = 'A phone stays upright: what turning it does is "a turned phone asks to be turned back"';

type Reading = ReturnType<PageApi['turnMessage']>;

/** What is wrong with the message as it stands, or nothing. */
function wrong(m: Reading): string | undefined {
	if (!m.marked) return 'the page does not say it is turned (html[data-phone-turned])';
	if (!m.message) return 'no message shows';
	if (m.role !== 'alertdialog') return `the message's role is ${m.role ?? 'none'}, not alertdialog`;
	if (!m.words) return 'the message says nothing';
	if (!m.fills) return `the message (${m.box?.join(', ') ?? 'no box'}) does not fill the window (${m.window.join('x')})`;
	if (m.through.length) return `the page shows through the message at: ${m.through.join(', ')}`;
	if (m.reachable.length) return `beneath the message these can still be reached: ${m.reachable.join(', ')}`;
	if (m.focusOutside) return `the focus stands beneath the message, on ${m.focusOutside}`;
	return undefined;
}

/** Turns the device and lets the page settle. */
export async function turn(d: Device, to: 'portrait' | 'landscape') {
	if (!d.orientation) throw Error(`${d.info.browser} on ${d.info.system} cannot be turned`);
	await d.orientation.set(to);
	await settled(d);
}

/** The message shows as it must, within 10 s of the turn. */
export async function messageShows(d: Device, what: string) {
	let last: Reading | undefined;
	await until(
		async () => (last = await d.call('turnMessage', [], { again: true })),
		(m) => !wrong(m),
		`the message to turn the phone back (${what})`,
		10_000
	).catch((error: unknown) => {
		// A browser that died is said as such, not as a page that could not be read.
		if (fatal(error)) throw error;
		throw Error(`${what}: ${last ? `${wrong(last) ?? 'the message did not hold'} (${last.screen})` : `the page could not be read (${messageOf(error)})`}`);
	});
	return last!;
}

/** Turns the phone with `what` on the screen: the message comes, and is gone once it is turned back. */
export async function turnedAndBack(d: Device, what: string) {
	await turn(d, 'landscape');
	await messageShows(d, 'turned with ' + what);
	await turn(d, 'portrait');
	await noMessage(d, 'turned back with ' + what);
}

/** No message shows, now and a second later (it comes a frame after the screen's change). */
export async function noMessage(d: Device, what: string) {
	await settled(d);
	for (const wait of [0, 1000]) {
		if (wait) await delay(wait);
		const m = await d.call('turnMessage', [], { again: true });
		if (m.marked || m.message) throw Error(`${what}: the message to turn the phone shows ("${m.words}"; ${m.screen})`);
	}
}
