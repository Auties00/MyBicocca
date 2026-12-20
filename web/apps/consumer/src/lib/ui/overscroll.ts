/* Counted: pull areas nest (a thread in its forum) and a dialog may open over one; only the last one
   out lets go. */
let containing = 0;

/**
 * Keeps a swipe that reaches the end of the page from the browser's own pull-to-reload, which would
 * reload the whole app. Returns what lets go again.
 */
export function containOverscroll(): () => void {
	if (containing++ === 0) document.documentElement.style.overscrollBehaviorY = 'contain';
	return () => {
		if (--containing === 0) document.documentElement.style.overscrollBehaviorY = '';
	};
}
