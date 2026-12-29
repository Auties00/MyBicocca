/** Whether the browser knows CSS anchor positioning. Chrome 125 to 128 anchor but call the placement inset-area. */
const known = () =>
	typeof CSS !== 'undefined' &&
	CSS.supports('anchor-name', '--a') &&
	CSS.supports('position-area', 'block-end');

/** Safari's engine, on iPhone and iPad in every browser. */
const webkit = () => /^Apple/.test(navigator.vendor);

/**
 * Whether the browser places what opens beside its control (Popover, EventPopover).
 *
 * Never Safari's engine, which anchors from version 26 on: a box that is anchored in it can stop the
 * whole page for good. Its styles are resolved again until every anchored box has its place, and one
 * that stands in a part of the page hidden meanwhile never gets it. A closed menu is enough: the
 * calendar's side column, with a menu in each row, comes and goes at a width of 1100 px, and an iPad
 * with iPadOS 26.0 stopped there as the window grew. So does a menu that fades away with
 * `position-try-fallbacks` as the next page's styles arrive. There the app places them itself, as in
 * the versions before, and nothing carries an anchor, open or closed.
 */
export const anchors = (): boolean => known() && !webkit();

/** Whether the browser would anchor, and the app places by hand all the same. */
export const anchorsBadly = (): boolean => known() && webkit();
