// How large the three marks are drawn (marks.ts `paint`), in CSS px: big enough on the screen at any zoom, and
// inside the control. The marks must be found on a screenshot, a whole set in one column of about the same
// size (devices/native.ts `judge`); drawn 10 by at most 6 CSS px on a page shown at 0.63 screen px for one (a
// phone showing the desktop site, Firefox on Android 9, first wave), they were some 6 by 4 screen px, broken
// up by smoothing, and the control was taken for partly covered with nothing over it.

/** The least a mark is wide and high on the screen, in the screen's own pixels, where the control has room. */
export const LEAST_WIDE = 16;
export const LEAST_HIGH = 10;

/**
 * What one CSS px of the page measures on the screen: the device pixels per CSS px times the zoom, or the
 * screen's width over the part of the page that shows, whichever is less. Browsers do not agree on the zoom's
 * reference (Firefox for Android gives 0.45 for a page it shows at its natural size), and the screen's width is
 * the whole screen where a desktop's window is narrower: the lesser of the two never makes a mark smaller.
 */
export function screenPerCss(dpr: number, scale: number | undefined, screenWidth: number, shownWidth: number | undefined): number {
	const zoomed = dpr * (scale && scale > 0 ? scale : 1);
	const across = shownWidth && shownWidth > 0 && screenWidth > 0 ? (screenWidth * dpr) / shownWidth : Infinity;
	return Math.min(zoomed, across);
}

/**
 * A mark's width and height, in CSS px, for a control `box` big, and how far from its top and foot the outer
 * two stand where the control is small (their middles: a mark there stays inside it). `spread`: the space
 * between two marks' middles where they stand in a stretch of the control (tall, or partly shown). `holder`:
 * the height of the box the marks are drawn in, a field's parent, of which the usual height is a share.
 * `column`: where across the control the marks stand (0.5 the middle), which they stay inside. Where one CSS px
 * is a screen px or more, the marks are the usual ones, as they have always been (desktops, phones, tablets):
 * `usual` then says to draw them with the same CSS as before.
 */
export function markSize(
	box: { width: number; height: number },
	perCss: number,
	how: { tall: boolean; spread?: number; holder?: number; column?: number }
): { width: number; height: number; inset: number; usual: boolean } {
	const k = perCss > 0 ? perCss : 1;
	const usual = how.tall ? 12 : Math.min(6, (how.holder ?? box.height) * 0.18);
	if (k >= 1) return { width: 10, height: usual, inset: 4, usual: true };
	// Never narrower than the usual 10 CSS px; wider only as far as the control is on either side of the column.
	const column = how.column ?? 0.5;
	const across = 2 * Math.min(column, 1 - column) * box.width;
	const width = Math.max(10, Math.min(LEAST_WIDE / k, across));
	// The room: a fifth of a small control, so that the three stay apart; most of the space between two in a stretch.
	const room = how.spread !== undefined ? how.spread * 0.8 : box.height * 0.2;
	const height = Math.max(1, Math.min(Math.max(usual, LEAST_HIGH / k), Math.max(usual, room)));
	return { width, height, inset: Math.max(4, height / 2), usual: false };
}
