// Android 13 and later show what was copied in a small window of the system's at the screen's lower left, for about
// 6 s. The suite copies what it writes into Firefox (input/typing.ts `paste`), and where the keyboard is up the window
// lies over the page above it. It takes a finger in more than it draws, 12 dp round it and its close button: taps
// on CoffeecApp's password at 275,1130 of a closed foldable met it, the button drawn from y 1173 on, and the page
// had nothing of them; at 275,1102 they arrived (Android 15, CI run 52878852159, 13 scenarios).

/** The first Android that shows it. */
export const PREVIEW_FROM = 33;

/** How long it stays by itself, with room for a slow machine. */
export const PREVIEW_STAYS = 10_000;

/** Its window in `dumpsys window windows`. */
export const previewShown = (windows: string): boolean => /Window\{[^}]*\bClipboardOverlay\}/.test(windows);

/**
 * Has the preview put away, as a person does before tapping what lies under it: the system closes its own windows
 * when told so. How long it took, in ms; undefined where none was shown. One that will not go is said by throwing.
 */
export async function putPreviewAway(
	sh: (args: string[]) => Promise<string>,
	sleep: (ms: number) => Promise<unknown>,
	now: () => number = Date.now
): Promise<number | undefined> {
	const shown = async () => previewShown(await sh(['dumpsys', 'window', 'windows']));
	if (!(await shown())) return undefined;
	const start = now();
	await sh(['am', 'broadcast', '-a', 'android.intent.action.CLOSE_SYSTEM_DIALOGS']);
	while (await shown()) {
		if (now() - start > PREVIEW_STAYS) throw Error(`Android's preview of what was copied stayed over the page for ${PREVIEW_STAYS / 1000} s`);
		await sleep(100);
	}
	return now() - start;
}
