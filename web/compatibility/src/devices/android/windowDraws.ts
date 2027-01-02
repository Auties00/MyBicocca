// Whether the browser's window still draws. Chrome's first turn after its start on Android 10
// (android-29-tablet-chrome-1, CI run 52878852159) left its window as it was drawn half turned, 1200 px of
// it on a screen of 1920, for 54 minutes: the page went on beneath, Android's clock beside it too, and
// 65 scenarios that press or look at the screen failed, each for itself. Nothing the page or the system
// says tells of it, only the screen does. Nor does it take a turn: on an upright phone of Android 10 Chrome's
// window stayed white from its start, its own toolbar without the address, while the page loaded and answered
// (android-29-phone-chrome-1, the first scenario of runs 53069151992 and 53075682817).

/** How long the screen may take to show the page's new colour (samePicture.ts: an emulator lags by seconds). */
export const DRAWS_WITHIN_MS = 10_000;

/**
 * How much of the page's own view the colour has to fill: a toolbar of the browser's may lie over a low
 * window's quarter. Chrome 138 on an Android 9 tablet went on drawing its upright window, 1200 px of 1920,
 * on the turned screen, twice and with black beside it, for 40 minutes, and the page did change in what it
 * drew (52 scenarios of one job, CI run 52878852159): of the whole screen a third would have been filled.
 */
export const FILLS = 0.7;

/** No page of the app's, no browser and no system bar is this green all over. */
export const FILL = '#00ff00';

/**
 * Colours the whole page and looks for it on the screen until it shows, at most `DRAWS_WITHIN_MS`: only a picture taken
 * after that time ends it. A look can take longer than that by itself. Chrome in a free window showed the colour for 9 s,
 * and the one picture judged was from before it came: no other was taken (android-33-tablet-chrome-2, CI run 53129632384).
 */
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
			const taken = look.now();
			if (await look.filled(await look.shot())) return true;
			if (taken > end) return false;
			await look.pause();
		}
	} finally {
		await look.fill(null);
	}
}

/**
 * A browser whose window stands still is started again, as a person would, and looked at once more: what was
 * done, for the log and the report, or nothing where the window draws. Only between scenarios: the one it
 * stood still in keeps its failure. `keep` keeps what the screen showed each time and says where.
 *
 * A dialog of Android's over the browser hides the colour as well ("Pixel Launcher isn't responding" greyed
 * the page twice, android-35-foldable-firefox-2-part2, CI run 53017330283): `answer` puts such dialogs away
 * and names them, and the window is looked at again before anything is started.
 *
 * One that still shows no colour in the end is said (`draws` false) and the scenarios run: a picture that is
 * truly stuck fails those that need the screen, and this look, which finds nothing out about the app, costs
 * none of them.
 */
export async function drawsOrStartsAgain(
	when: string,
	window: { draws: () => Promise<boolean>; answer: () => Promise<string[]>; startAgain: () => Promise<void>; keep: () => Promise<string> }
): Promise<{ said: string; draws: boolean } | undefined> {
	const { draws, answer, startAgain, keep } = window;
	if (await draws()) return undefined;
	const stood = `The browser's window stood still ${when}: `;
	let said = `${DRAWS_WITHIN_MS / 1000} s without the page's new colour on the screen${await keep()}`;
	/** Whether a dialog lay over it, and it draws with that put away. */
	const uncovered = async () => {
		const answered = await answer();
		if (!answered.length) return false;
		said += `; answered ${answered.join(', ')}`;
		return draws();
	};
	// Nothing stood still: Opera's own sheet on its first start ("Hai guadagnato punti!", run 53096319378), or Android's.
	if (await uncovered()) return { said: `Something lay over the browser's page ${when}: ${said}: it draws`, draws: true };
	await startAgain();
	if (await draws()) return { said: `${stood}${said}; started anew, it draws`, draws: true };
	said += `, and again after the browser was started anew${await keep()}`;
	if (await uncovered()) return { said: `${stood}${said}: it draws`, draws: true };
	return { said: `${stood}${said}; the scenarios run all the same, and it is not looked at again until the screen shows a page's marks`, draws: false };
}

/**
 * Whether the browser is known to lose its page when it is moved, open, into a free window: Firefox 128, the one of
 * Android 13, on both tablets and 10 of 10 times (runs 53017330283, 53088447508 and 53090775788). The home screen
 * shows through the page's part of the window, and the page loads no other, the suite's blank one neither. Started
 * anew in a free window it draws (53093422761). To be looked at again with a newer Firefox there; any other browser
 * that draws nothing in a free window fails.
 */
export const losesFreeWindow = (target: { browser: string; api: string }): boolean => target.browser === 'firefox' && target.api === '33';
