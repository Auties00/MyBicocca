import type { Attachment } from 'svelte/attachments';

/**
 * Marks a bar that sticks to the window's foot `data-at-end` while all of the page fits the window: its
 * style lets it stand at the page's end then, which is the same place. Firefox (115 does, 144 does not)
 * draws a sticky bar lower once its own bar has folded away from such a page, but goes on taking taps for
 * it where it stood: one on the foot of the row above pressed "Continua" (Android 12, run 52917302983).
 */
export const restAtEnd: Attachment<HTMLElement> = (bar) => {
	const follow = () =>
		// A pixel for a window that ends between two.
		bar.toggleAttribute(
			'data-at-end',
			document.documentElement.scrollHeight <= window.innerHeight + 1
		);
	follow();
	const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
	resize?.observe(document.body);
	window.addEventListener('resize', follow);
	return () => {
		resize?.disconnect();
		window.removeEventListener('resize', follow);
	};
};
