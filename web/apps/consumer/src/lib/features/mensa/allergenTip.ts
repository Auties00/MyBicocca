import type { Attachment } from 'svelte/attachments';
import { tooltipState } from '#lib/ui/tooltip.svelte.ts';

/**
 * A dish's row shows its allergens as pictures. On the keyboard's focus they stand in words beside it;
 * a screen reader has them in the row's name, a mouse on each picture, a finger in the dish's window.
 */
export const allergenTip =
	(words: string): Attachment<HTMLElement> =>
	(row) => {
		if (!words) return;
		const show = () => {
			if (row.matches(':focus-visible'))
				tooltipState.request({ text: words, placement: 'bottom', anchor: row }, true);
		};
		/*
		 * The page may move to bring the row into sight, and a page that moves closes the tooltip: its
		 * scroll event comes with the next frame, so the words are asked for once more after it.
		 */
		const focus = () => {
			show();
			requestAnimationFrame(() => requestAnimationFrame(show));
		};
		/* A row taken off the page blurs inside the update that takes it: write after it. */
		const leave = () => queueMicrotask(() => tooltipState.release(row));
		const key = (event: KeyboardEvent) => {
			if (event.key === 'Escape') leave();
		};
		row.addEventListener('focus', focus);
		row.addEventListener('blur', leave);
		row.addEventListener('pointerdown', leave);
		row.addEventListener('keydown', key);
		return () => {
			leave();
			row.removeEventListener('focus', focus);
			row.removeEventListener('blur', leave);
			row.removeEventListener('pointerdown', leave);
			row.removeEventListener('keydown', key);
		};
	};
