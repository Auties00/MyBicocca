// Firefox for Android up to 132, its address bar at the top, Android's animations off: a page loaded while the
// address bar was folded away keeps its place when the bar comes back. The bar then lies over the page's top (its
// top bar: Back, search, account), and a tap's click on what stands fixed lands a bar's height away from the
// finger: above it on a toast's Ignora and the sheet's Apri corso (device run 52489492203, Firefox 122 on
// Android 12L), below it in a sheet at the screen's foot, the sign-in window's email field giving its click to
// the Password row under it (device run 52738710207). The page's own content takes the tap where the finger is.
// The cause, read from Firefox's and Android's sources and not proven by a run: with animations off Android's layout drops the one message that the bar moved;
// from Firefox 133 the page is moved by a second way. The page cannot tell, and cannot move Firefox's bar.
// A student ends it with a scroll that moves the bar; so does the suite, before a press (device.ts), and says so.

/**
 * What a press's failure says where the bar lay over the page as it was made, a layer open (no scroll ends it
 * there): known reds go by it (config/known.ts), so that a miss without the bar is not taken for this one.
 */
export const barOverLayer = (over: number, layer: string) => `Firefox's address bar lay ${over} px over the page, a ${layer} being open`;

/** The same without a layer, where a scroll did not end it: the page has too little to scroll for the bar to move. */
export const barOverStill = (over: number) => `Firefox's address bar lay ${over} px over the page, and a finger's scroll left it so`;

/**
 * Ends it between two scenarios, on the suite's blank page and before the address the next one opens. The suite
 * made it itself: it leaves the bar folded away and goes to another address, where a student has the bar in sight
 * to type one. From there on it stayed from page to page, for as long as none had enough to scroll (CI run
 * 52878852159: Firefox 128 on Android 13, every click in the sign-in window a bar's height low, 8 flows and 6
 * layers; Firefox 115 on Android 12, the menu of the calendar under the one pressed). A page tall enough is opened,
 * the bar folded and brought back by a finger there, and the blank page opened again. What the report says;
 * undefined where the bar lies right. A page the app itself opens under a folded bar is still met as a student
 * meets it.
 */
export async function barBetweenPages(does: { over: () => Promise<number | undefined>; tall: () => Promise<void>; scroll: () => Promise<void>; blank: () => Promise<void> }): Promise<string | undefined> {
	const over = await does.over();
	if (over === undefined) return undefined;
	await does.tall();
	await does.scroll();
	await does.blank();
	const still = await does.over();
	return `Setup: Firefox's address bar lay ${over} px over the page between two scenarios (Firefox up to ${LAST_FIREFOX}, bar on top, animations off); a finger's scroll on a tall page ${still === undefined ? 'ended it' : `left it so (${still} px)`}`;
}

/** The failure of a press with `sign` added (barOverLayer), once; anything not an Error as it was. */
export function withBarOver(error: unknown, sign: string | undefined): unknown {
	if (sign && error instanceof Error && !error.message.endsWith(sign)) error.message += `; ${sign}`;
	return error;
}

/** The last Firefox that keeps the page in its place under the bar, by its source. */
export const LAST_FIREFOX = 132;

/** More than this (screen px) of the page view beyond what the page says it has is the bar lying over it. */
const OVER = 48;

/**
 * How far (screen px) the page view on the screen reaches beyond the page's own height, where the sign is there:
 * Firefox up to LAST_FIREFOX, its bar at the top, and the view a bar's height taller than the page says (the view's
 * pixels per CSS pixel from its width). Undefined where it is not. With the bar at the bottom the same difference
 * is the normal one while the bar is folded away, and is no sign.
 */
export function barOverPage(at: {
	engine?: string;
	version: string;
	placed?: string;
	view: { left: number; top: number; right: number; bottom: number };
	visual: { width: number; height: number };
}): number | undefined {
	if (at.engine !== 'gecko' || at.placed !== 'top') return undefined;
	const major = Number.parseInt(at.version, 10);
	if (!Number.isFinite(major) || major > LAST_FIREFOX) return undefined;
	const width = at.view.right - at.view.left;
	if (width <= 0 || at.visual.width <= 0) return undefined;
	const perCss = width / at.visual.width;
	const over = at.view.bottom - at.view.top - at.visual.height * perCss;
	return over > OVER ? Math.round(over) : undefined;
}
