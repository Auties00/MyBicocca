// Appium offers a page only while the browser's list of its tabs answers and names one. It asks for that list anew
// at every switch to the page, and leaves out a browser that is slow to answer, as if it had none: the WebView's page
// was "No such context found" right after one had been left with its storage half made (Android 12L, two devices), and
// after dark mode built its activity again (Android 12L and 17), the app running all along (CI run 52878852159).

/** How long a browser that runs may leave its list unanswered. */
export const CONTEXT_WAIT = 15_000;

/**
 * Switches to the page; where Appium lists it no more and the browser still runs, again until it does, up to
 * CONTEXT_WAIT ms. How long it was gone, in ms; undefined where it was there at once. The error stands where the
 * browser has stopped, or the page stays away.
 */
export async function contextBack(
	does: { change: () => Promise<unknown>; gone: (error: unknown) => boolean; running: () => Promise<boolean>; sleep: (ms: number) => Promise<unknown> },
	now: () => number = Date.now
): Promise<number | undefined> {
	const start = now();
	for (let first = true; ; first = false) {
		try {
			await does.change();
			return first ? undefined : now() - start;
		} catch (error) {
			if (!does.gone(error) || now() - start > CONTEXT_WAIT || !(await does.running())) throw error;
		}
		await does.sleep(500);
	}
}
