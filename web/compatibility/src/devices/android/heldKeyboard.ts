// An Android WebView keeps the keyboard back at the first tap in a sign-in form, on Android 14 and later: it waits
// for the system's sheet of saved passwords, and asks for no keyboard once none comes, not even with autofill off.
// The next tap brings it (WebView 158 on Android 17: 17 of 20 first taps brought no keys, all 12 second ones did; none
// was held back on 12L; runs 53008626591 and 53015408308; Chromium's android_autofill_provider.cc,
// `IntendsToShowBottomSheet`). A newer Chromium does so on Android 14 and 15 alone. It is the WebView's own fault,
// on every site: a person taps again, and so does the suite, once and said in the report.
//
// Firefox on Android 10 now and then loses the keyboard as a finger goes from one field of a sign-in form to the other:
// it takes it down for the field left and brings none for the new one, which has the focus and the caret. 4 of 97 such
// taps, and a second tap brought it at once both times one was made; on Android 11 none of 99 (run 53098617204).

/** From this API on the WebView asks for a sheet of saved passwords ahead. */
const SHEET_FROM = 34;
/** How long the first tap has for its keyboard before the field is tapped again; the WebView holds it back 1 s. */
export const HELD_MS = 5_000;

/** The Android on which Firefox loses it between two fields. */
const LOST_ON = 29;

/** Whether this browser may bring no keyboard at a tap in a sign-in form; `up`, it was there before the tap. */
export const holdsKeyboard = (browser: string, api: number, up = false) =>
	(browser === 'webview' && api >= SHEET_FROM) || (browser === 'firefox' && api === LOST_ON && up);

/**
 * Waits up to `timeout` ms for the keyboard after a tap. Where the browser may have held it back (`held`, asked
 * once HELD_MS have passed), the field is tapped once more, with `timeout` ms anew; true then. No keyboard: `none`.
 */
export async function keyboardComes(
	does: { shown: () => Promise<boolean>; held: () => Promise<boolean>; tapAgain: () => Promise<unknown>; sleep: (ms: number) => Promise<unknown>; none: () => Error },
	timeout: number,
	now: () => number = Date.now
): Promise<boolean> {
	let start = now();
	let asked = false;
	let again = false;
	while (!(await does.shown())) {
		if (!asked && now() - start >= HELD_MS) {
			asked = true;
			if (await does.held()) {
				await does.tapAgain();
				again = true;
				start = now();
			}
		}
		if (now() - start > timeout) throw does.none();
		await does.sleep(250);
	}
	return again;
}
