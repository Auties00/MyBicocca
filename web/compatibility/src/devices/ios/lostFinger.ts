import { xcrun } from './shell.ts';

/** What iOS's touch service (backboardd) logs of a finger's move or lift it can give to no touch it knows of. */
const UNKNOWN = "didn't see a previous touch down";
/** And of a touch it ends itself, because the touch screen it came from has gone. */
const ENDED = 'canceling paths';

/** How many presses of one job are made again (`fingerLost`): more is no longer now and then. */
export const MOST_LOST = 3;

/**
 * Whether the simulator lost the finger of a press between `from` and `to` (the clock in milliseconds), by
 * its touch service's log. XCTest plugs a touch screen of its own into the simulator for each press. Now and
 * then two threads of the service take it in at the same moment: one has the finger's down, the other gets
 * the lift, knows of no finger and drops it, and the touch is cancelled when that touch screen goes, about
 * 0.17 s later. Seen once in 44 presses right after Safari's start on an iPad with iOS 26.0, on a page with
 * nothing of the app, and once in a part of the suite on one with iOS 26.5 (29 Dec 2026). XCTest offers no
 * way to keep one touch screen, and a pause before the finger's down makes it two fingers. Both lines are
 * asked for, in this order: a press the browser cancelled for a reason of its own has neither.
 */
export function fingerLost(log: string, from: number, to: number): boolean {
	let unknown = false;
	for (const line of log.split('\n')) {
		if (!line.startsWith('{')) continue;
		let said: { timestamp?: string; eventMessage?: string };
		try {
			said = JSON.parse(line);
		} catch {
			continue;
		}
		// "2026-12-29 15:03:27.382488+0100"
		const at = Date.parse((said.timestamp ?? '').replace(' ', 'T').replace(/(\.\d{3})\d*/, '$1').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
		if (!(at >= from && at <= to)) continue;
		if (said.eventMessage?.startsWith(UNKNOWN)) unknown = true;
		else if (unknown && said.eventMessage?.startsWith(ENDED)) return true;
	}
	return false;
}

/** The touch service's lines `fingerLost` reads, since `from`; throws where the log cannot be read. */
export function touchLog(udid: string, from: number): Promise<string> {
	const predicate = `process == "backboardd" AND category == "TouchEvents" AND (eventMessage BEGINSWITH "${UNKNOWN}" OR eventMessage BEGINSWITH "${ENDED}")`;
	return xcrun(['simctl', 'spawn', udid, 'log', 'show', '--start', `@${Math.floor(from / 1000)}`, '--style', 'ndjson', '--predicate', predicate], { timeout: 60_000 });
}
