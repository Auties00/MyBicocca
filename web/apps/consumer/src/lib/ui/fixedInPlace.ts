/** So much the page is longer for a moment, for it to scroll there and back. */
const STEP_PX = 2;

/**
 * On an opened foldable and a tablet Firefox lays a page out as for a computer and zooms it to a field typed
 * in. As the keyboard goes and the page fits its window again, Firefox takes the scrolled page back to its
 * start, and at times goes on drawing what is fixed in the window where it was: after CoffeecApp's sign-in
 * a dialog showed 40 px lower than it was, and its X and "Annulla" took no finger (Firefox 162 on Android
 * 16, 7 of 19 times). A scroll there and back puts it right, but only before a finger has dragged the page:
 * it is done at once.
 *
 * Where Firefox draws, the page cannot tell. It goes by what comes before it: the page shows a part of its
 * width alone, it had been scrolled, stands at its start and has nothing to scroll any more. In Firefox on
 * Android only: no other browser has shown the fault.
 */
export function keepFixedInPlace(): () => void {
	const root = document.documentElement;
	if (!root.hasAttribute('data-firefox-android')) return () => {};
	let before = window.scrollY;
	let frame = 0;
	const back = () => {
		window.scrollTo({ top: 0, behavior: 'instant' });
		// Drawn so first, then no longer than it is.
		frame = requestAnimationFrame(() => {
			frame = 0;
			root.style.minBlockSize = '';
			before = 0;
		});
	};
	const scrolled = () => {
		if (frame) return;
		const from = before;
		before = window.scrollY;
		const visible = window.visualViewport;
		if (from <= 0 || before > 0 || !visible || visible.width > root.clientWidth - 2) return;
		if (root.scrollHeight > window.innerHeight + 1) return;
		root.style.minBlockSize = `${window.innerHeight + STEP_PX}px`;
		window.scrollTo({ top: STEP_PX, behavior: 'instant' });
		frame = requestAnimationFrame(() => (frame = requestAnimationFrame(back)));
	};
	window.addEventListener('scroll', scrolled, { passive: true });
	return () => {
		window.removeEventListener('scroll', scrolled);
		cancelAnimationFrame(frame);
		root.style.minBlockSize = '';
	};
}
