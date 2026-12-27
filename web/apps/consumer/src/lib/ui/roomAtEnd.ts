import type { Attachment } from 'svelte/attachments';
import { onBarsUnpinned } from './shellBars.ts';

/**
 * A bar pinned over the page's end keeps its height free in the page's scroll padding: what the
 * keyboard's focus or the line being written brings into view stops above the bar instead of under it.
 * `more`: what else is to stay in sight, as the browser scrolls a row's checkbox and not the row.
 * Unpinned (`pinIfRoom`) or not drawn, the bar covers nothing.
 */
export function roomAtEnd(more = 8): Attachment<HTMLElement> {
	return (bar) => {
		const root = document.documentElement;
		const before = root.style.scrollPaddingBlockEnd;
		const update = () => {
			if (bar.hasAttribute('data-unpinned') || !bar.offsetHeight) {
				root.style.scrollPaddingBlockEnd = before;
				return;
			}
			const covered = parseFloat(getComputedStyle(bar).bottom) + bar.offsetHeight;
			root.style.scrollPaddingBlockEnd = `${Math.ceil(covered) + more}px`;
		};
		const size = new ResizeObserver(update);
		size.observe(bar);
		const pinned = new MutationObserver(update);
		pinned.observe(bar, { attributeFilter: ['data-unpinned'] });
		const stopBars = onBarsUnpinned(update);
		window.addEventListener('resize', update);
		return () => {
			size.disconnect();
			pinned.disconnect();
			stopBars();
			window.removeEventListener('resize', update);
			root.style.scrollPaddingBlockEnd = before;
		};
	};
}
