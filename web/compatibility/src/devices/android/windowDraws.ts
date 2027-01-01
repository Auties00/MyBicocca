// Whether the browser's window still draws. Chrome's first turn after its start on Android 10
// (android-29-tablet-chrome-1, CI run 52878852159) left its window as it was drawn half turned, 1200 px of
// it on a screen of 1920, for 54 minutes: the page went on beneath, Android's clock beside it too, and
// 65 scenarios that press or look at the screen failed, each for itself. Nothing the page or the system
// says tells of it, only the screen does.
import { DeviceDied } from '../device.ts';

/** How long the screen may take to show the page's new colour (samePicture.ts: an emulator lags by seconds). */
export const DRAWS_WITHIN_MS = 10_000;

/** No page of the app's, no browser and no system bar is this green all over. */
export const FILL = '#00ff00';

/** Colours the whole page and looks for it on the screen until it shows, at most `DRAWS_WITHIN_MS`. */
export async function windowDraws(look: {
	fill: (colour: string | null) => Promise<void>;
	shot: () => Promise<Buffer>;
	filled: (png: Buffer) => Promise<boolean>;
	pause: () => Promise<void>;
	now: () => number;
}): Promise<boolean> {
	await look.fill(FILL);
	try {
		const end = look.now() + DRAWS_WITHIN_MS;
		for (;;) {
			if (await look.filled(await look.shot())) return true;
			if (look.now() > end) return false;
			await look.pause();
		}
	} finally {
		await look.fill(null);
	}
}

/**
 * A browser whose window stands still is started again, as a person would, and looked at once more: what was
 * done, for the log and the report, or nothing where the window draws. One that stands still after that too
 * is lost. Only between scenarios: the one it stood still in keeps its failure. `keep` keeps what the screen
 * showed each time and says where: a dialog of Android's over the browser hides the colour as well.
 */
export async function drawsOrStartsAgain(when: string, draws: () => Promise<boolean>, startAgain: () => Promise<void>, keep: () => Promise<string>): Promise<string | undefined> {
	if (await draws()) return undefined;
	const stood = `The browser's window stood still ${when}: ${DRAWS_WITHIN_MS / 1000} s without the page's new colour on the screen${await keep()}`;
	await startAgain();
	if (!(await draws())) throw new DeviceDied(`${stood}, and again after the browser was started anew${await keep()}`);
	return `${stood}; started anew, it draws`;
}
