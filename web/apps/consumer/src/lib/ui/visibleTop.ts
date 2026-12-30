/**
 * Where the visible part of the page starts, in the coordinates of `getBoundingClientRect`: what a
 * rect is compared with. By the standard that is `visualViewport.offsetTop`; but Safari, as it moves
 * the page for the keyboard, gives rects (and `scrollY`) that already count from the top of the
 * visible part, and `offsetTop` as well (iOS 15.5 and 26.0: a `position: fixed; top: 0` box 135 px
 * above). Never outside those two, whatever a bounce past the page's edge does to `scrollY`. CSS
 * insets still need `offsetTop` (`--vv-top`).
 */
export function visibleTop(
	viewport: Pick<VisualViewport, 'pageTop' | 'offsetTop'>,
	scrollY: number
): number {
	return Math.min(Math.max(0, viewport.pageTop - scrollY), Math.max(0, viewport.offsetTop));
}
