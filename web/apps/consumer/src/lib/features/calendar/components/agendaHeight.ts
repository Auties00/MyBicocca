/** The share of the window the month's agenda takes when open, as on Android. */
const SHARE = 0.79;

/**
 * The open agenda's height, in px: its share of the window, and never up under the top bar, which
 * would cover its handle where the window is low or the bar has a safe area above it.
 */
export function openHeight(window: number, above: number, under: number): number {
	return Math.max(0, Math.min(Math.round(window * SHARE), Math.floor(window - above - under)));
}
