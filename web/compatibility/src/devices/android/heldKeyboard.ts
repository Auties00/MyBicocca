// An Android WebView keeps the keyboard back at the first tap in a sign-in form, on Android 14 and later: it waits
// for the system's sheet of saved passwords, and asks for no keyboard once none comes, not even with autofill off.
// The next tap brings it (WebView 158 on Android 17: 17 of 20 first taps brought no keys, all 12 second ones did; none
// was held back on 12L; runs 53008626591 and 53015408308; Chromium's android_autofill_provider.cc,
// `IntendsToShowBottomSheet`). A newer Chromium does so on Android 14 and 15 alone. It is the WebView's own fault,
// on every site: a person taps again, and so does the suite, once and said in the report.
//
// Firefox on some Androids now and then loses the keyboard as a finger goes from one field of a sign-in form to the
// other: it takes it down for the field left and brings none for the new one, which has the focus and the caret. It is
// Firefox's own, on a plain page of two fields without the app; a second tap brought it every time, within about a second.
//
//   Android  Firefox  taps  lost   CI run
//   9        162       912     0   53189823886
//   10       162      1827    13   53103114479
//   11       162      1395     0   53189823886
//   12       115       699     3   53198714180
//   12L      122      1346     8   53189823886
//   13       128      2537    70   53180002061
//   14       136      1382     0   53189823886
//   15       144      3024     0   53180002061
//
// Android 16 and 17 are not counted. A level stands for the Firefox it was counted with: with another one it is counted
// again. Not explained: in the app's sign-in on Android 13 one phone lost 11 of 530 and another none of 314 (53161030073).

/** From this API on the WebView asks for a sheet of saved passwords ahead. */
const SHEET_FROM = 34;
/** How long the first tap has for its keyboard before the field is tapped again; the WebView holds it back 1 s. */
export const HELD_MS = 5_000;

/** The Androids (API levels) on which Firefox was seen to lose it between two fields: 10 and 12 to 13. */
const LOST_ON: readonly number[] = [29, 31, 32, 33];

/** Whether this browser holds the keyboard back at a sign-in form's first tap. */
export const holdsKeyboard = (browser: string, api: number) => browser === 'webview' && api >= SHEET_FROM;

/** Whether this browser now and then loses it at a tap from one field of a sign-in form to the other. */
export const losesKeyboard = (browser: string, api: number) => browser === 'firefox' && LOST_ON.includes(api);
/**
 * How often it may in one configuration of a job; more is something else, and fails. A whole part on a phone of Android 13
 * goes from field to field some 50 times at most, which at its 3 in 100 is one or two.
 */
export const MOST_LOST = 5;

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
