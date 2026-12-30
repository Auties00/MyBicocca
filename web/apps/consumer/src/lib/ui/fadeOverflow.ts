import type { Attachment } from 'svelte/attachments';
import { on } from 'svelte/events';

/** How far a line `scrolled` px along `max` can still go to its start and to its end. */
export function roomAlong(scrolled: number, max: number): { start: boolean; end: boolean } {
	return { start: max > 2 && scrolled > 2, end: max > 2 && scrolled < max - 2 };
}

/**
 * A line of chips that scrolls sideways: `--fade-start` and `--fade-end` are set on it where more
 * stands beyond its edge, for its style to fade that edge, and a mouse's wheel moves along it. At its
 * end the wheel moves the page again.
 */
export const fadeOverflow: Attachment<HTMLElement> = (line) => {
	const room = () => roomAlong(line.scrollLeft, line.scrollWidth - line.clientWidth);
	const update = () => {
		const { start, end } = room();
		line.style.setProperty('--fade-start', start ? '28px' : '0px');
		line.style.setProperty('--fade-end', end ? '28px' : '0px');
	};
	const resized = new ResizeObserver(update);
	resized.observe(line);
	/* Chips that come, go or change their words leave the line's own size as it was. */
	const changed = new MutationObserver(update);
	changed.observe(line, { childList: true, subtree: true, characterData: true });
	const offScroll = on(line, 'scroll', update, { passive: true });
	const offWheel = on(
		line,
		'wheel',
		(event) => {
			if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
			const { start, end } = room();
			if (event.deltaY > 0 ? !end : !start) return;
			event.preventDefault();
			line.scrollLeft += event.deltaY;
		},
		{ passive: false }
	);
	update();
	return () => {
		resized.disconnect();
		changed.disconnect();
		offScroll();
		offWheel();
	};
};
