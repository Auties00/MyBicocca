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
 * Scrolls until the bar no longer lies over the page, `most` times at most, and tells how far it still does. One
 * scroll is not enough: made half a second after the page showed, it moved the page and not the bar, and the bar
 * brought back by the scroll's second half can lie over the page anew (the films of device run 52911096763: 8 of 12
 * left so between two scenarios). Fewer before a press: its page may have nothing to scroll, and no scroll ends it.
 */
export async function scrolledOff(over: () => Promise<number | undefined>, scroll: () => Promise<void>, most = 4): Promise<{ still: number | undefined; scrolls: number }> {
	let still: number | undefined;
	let scrolls = 0;
	do {
		await scroll();
		scrolls++;
		still = await over();
	} while (still !== undefined && scrolls < most);
	return { still, scrolls };
}

/** Less than this (CSS px) from its top a page counts as at it: a finger drawn down there has Firefox load it again. */
const AT_TOP = 8;

/**
 * Brings a bar that was folded away back by a finger: up the page a little, and down again. Not down where the page
 * then still stands at its top, for it has nothing to scroll. Firefox would load it again for that. Whether it did.
 */
export async function backByFinger(does: { up: () => Promise<void>; scrolled: () => Promise<number>; down: () => Promise<void> }): Promise<boolean> {
	await does.up();
	if ((await does.scrolled()) < AT_TOP) return false;
	await does.down();
	return true;
}

/** What the report says of it. */
export const scrolledSaid = ({ still, scrolls }: { still: number | undefined; scrolls: number }) =>
	`${scrolls === 1 ? "a finger's scroll" : `${scrolls} scrolls of a finger`} ${still === undefined ? 'ended it' : `left it so (${still} px)`}`;

/**
 * Ends it between two scenarios, on the suite's blank page and before the address the next one opens. The suite
 * made it itself: it leaves the bar folded away and goes to another address, where a student has the bar in sight
 * to type one. From there on it stayed from page to page, for as long as none had enough to scroll (CI run
 * 52878852159: Firefox 128 on Android 13, every click in the sign-in window a bar's height low, 8 flows and 6
 * layers; Firefox 115 on Android 12, the menu of the calendar under the one pressed). A page tall enough is opened,
 * the bar folded and brought back by a finger there, and the blank page opened again. What the report says;
 * undefined where the bar lies right. A page the app itself opens under a folded bar is still met as a student
 * meets it.
 *
 * With the bar at the foot (`foot`) the page after it is drawn a bar's height low, and a click lands that much
 * below the finger: "Condividi" in the calendars' sheet ticked "Lezioni" under it, and "Continua" lay under the bar
 * (Firefox 115 on Android 12, CI runs 53017330283 and 53040989748). Neither view nor page shows it there, so it is
 * ended wherever the page before was left with the bar folded; `over` then says whether the bar still is.
 */
export async function barBetweenPages(does: { foot?: boolean; over: () => Promise<number | undefined>; tall: () => Promise<void>; scroll: () => Promise<void>; blank: () => Promise<void> }): Promise<string | undefined> {
	const over = await does.over();
	if (over === undefined) return undefined;
	await does.tall();
	const { still: onTall, scrolls } = await scrolledOff(does.over, does.scroll);
	await does.blank();
	const still = onTall ?? (await does.over());
	const lay = does.foot ? `was left folded (${over} px) at the foot` : `lay ${over} px over the page`;
	return `Setup: Firefox's address bar ${lay} between two scenarios (Firefox up to ${LAST_FIREFOX}, ${does.foot ? '' : 'bar on top, '}animations off); on a tall page ${scrolledSaid({ still, scrolls })}`;
}

/**
 * The failure of a press with `sign` added (barOverLayer), once; anything not an Error as it was. So is one that says
 * at its end what the control waits for: the steps read it there and wait on (suite/steps.ts `onceFree`, `pressSteadily`).
 */
export function withBarOver(error: unknown, sign: string | undefined): unknown {
	if (sign && error instanceof Error && !error.message.endsWith(sign) && !/: (busy|disabled|missing)$/.test(error.message)) error.message += `; ${sign}`;
	return error;
}

/** The last Firefox that keeps the page in its place under the bar, by its source. */
export const LAST_FIREFOX = 132;

/** More than this (screen px) of the page view beyond what the page says it has is the bar lying over it. */
const OVER = 48;

/**
 * How far (screen px) the bar lies over the page, where the sign is there: Firefox up to LAST_FIREFOX, its bar at
 * the top, and the page view on the screen a bar's height taller than the page says (the view's pixels per CSS
 * pixel from its width), or the bar in sight within that view. The second alone where the page, too, still holds
 * the bar for folded: the calendars' sheet half under the bar, view and page both 1112 px, after a scroll said to
 * have ended it (device run 52911096763). Undefined where it is not. With the bar at the bottom the same difference
 * is the normal one while the bar is folded away, and is no sign.
 */
export function barOverPage(at: {
	engine?: string;
	version: string;
	placed?: string;
	view: { left: number; top: number; right: number; bottom: number };
	bar?: { top: number; bottom: number };
	visual: { width: number; height: number };
}): number | undefined {
	if (at.engine !== 'gecko' || at.placed !== 'top') return undefined;
	const major = Number.parseInt(at.version, 10);
	if (!Number.isFinite(major) || major > LAST_FIREFOX) return undefined;
	const width = at.view.right - at.view.left;
	if (width <= 0 || at.visual.width <= 0) return undefined;
	const perCss = width / at.visual.width;
	const over = at.view.bottom - at.view.top - at.visual.height * perCss;
	if (over > OVER) return Math.round(over);
	const within = at.bar ? Math.min(at.bar.bottom, at.view.bottom) - Math.max(at.bar.top, at.view.top) : 0;
	return within > OVER ? Math.round(within) : undefined;
}
