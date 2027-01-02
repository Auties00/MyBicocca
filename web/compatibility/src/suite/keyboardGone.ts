import { setTimeout as delay } from 'node:timers/promises';
import type { Device } from '../devices/device.ts';

/** How long a keyboard may take to go by itself. */
export const GOES_WITHIN_MS = 5000;

/**
 * Puts the keyboard away once its field has lost the focus. It goes by itself then, a moment later: hidden
 * by hand while it was still going, Android's Back came after it had gone and closed the dialog (Firefox
 * 152 on an Android 16 tablet, CI run 51780356296; Firefox on two Android 17 phones, "Scartare la bozza?",
 * CI run 53017330283). Only one that stays is put away. Whether it went by itself.
 */
export async function keyboardGone(
	keyboard: Pick<NonNullable<Device['keyboard']>, 'shown' | 'hide'>,
	pause: (ms: number) => Promise<unknown> = delay,
	now: () => number = Date.now
): Promise<'went' | 'put away'> {
	if (!(await keyboard.shown())) return 'went';
	for (const end = now() + GOES_WITHIN_MS; await keyboard.shown(); await pause(250))
		if (now() > end) {
			await keyboard.hide();
			return 'put away';
		}
	// Android gives the page its height back: as after one put away by hand.
	await pause(400);
	return 'went';
}
