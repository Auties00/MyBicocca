/**
 * Keeps the top bar on the screen behind an open sheet, in Safari. With the page scrolled down and the
 * keyboard gone from the sheet's field, Safari 26.5 no longer draws the bar, though the page has it in its
 * place: it stayed away until the sheet closed (9 of 10 times on an iPhone simulator, 26 Dec 2026). A new
 * frame or a repaint did not bring it back, laying it out anew did each time; so that is done as soon as
 * the visible part of the page grows again. No other browser needs it.
 */
export function drawnBar(bar: HTMLElement): (() => void) | undefined {
	const view = window.visualViewport;
	if (!view || !navigator.vendor.startsWith('Apple')) return;
	let height = view.height;
	let frame: number | undefined;
	const layOut = () => {
		frame = undefined;
		if (!document.documentElement.hasAttribute('data-modal-open')) return;
		// Each reading makes Safari lay the page out: without the first there would be no change at all.
		bar.style.position = 'relative';
		void bar.offsetWidth;
		bar.style.position = '';
		void bar.offsetWidth;
	};
	const resized = () => {
		const grew = view.height > height + 1;
		height = view.height;
		if (grew) frame ??= requestAnimationFrame(layOut);
	};
	view.addEventListener('resize', resized);
	return () => {
		view.removeEventListener('resize', resized);
		if (frame !== undefined) cancelAnimationFrame(frame);
	};
}
