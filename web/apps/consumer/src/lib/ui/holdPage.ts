/*
 * The page keeps its height while a form in it gives way to what it opened. Safari on iPadOS 26.0, its
 * keyboard just gone and the page still scrolled, lays the page out once in between, too short for where
 * it stands: the page's place fell from 42 to 0 while Safari went on drawing it at 42. A dialog opened then
 * did not close, its cross taking the finger and the title beside it the click; and nothing tells the page.
 */

/** Holds the page's height until what changes now has been laid out and drawn. */
export function holdPage(): void {
	const main = document.querySelector<HTMLElement>('main');
	if (!main) return;
	main.style.minBlockSize = `${main.offsetHeight}px`;
	requestAnimationFrame(() =>
		requestAnimationFrame(() => {
			main.style.minBlockSize = '';
		})
	);
}
