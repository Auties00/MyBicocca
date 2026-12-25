import type { Attachment } from 'svelte/attachments';

/**
 * What the bar gives up for its names to stand whole, one step after the other, in words TabBar's
 * styles know (`data-names`): nothing; its free room; tabs of one width; the letters' width, twice;
 * and last the names themselves, all four.
 */
export const STEPS = [
	'',
	'close',
	'close packed',
	'close packed narrow',
	'close packed narrowest',
	'close icons'
] as const;

/**
 * Whether a tab's name stands whole in its box, which ends in an ellipsis otherwise. In fractions of
 * a pixel: half a pixel too wide already costs a letter.
 */
function whole(name: HTMLElement): boolean {
	const words = document.createRange();
	words.selectNodeContents(name);
	return (
		words.getBoundingClientRect().width <= name.getBoundingClientRect().width + 0.05 &&
		name.scrollWidth <= name.clientWidth + 1
	);
}

/**
 * Takes the first step at which every name of the tab bar (`data-tab-name`) stands whole, or the last:
 * no name loses letters, and they stay for as long as they can be read. Looked at anew when the page's
 * width changes, the text size, the names (a translation), and when a font or a style sheet comes.
 */
export const fitNames: Attachment<HTMLElement> = (bar) => {
	const root = document.documentElement;
	const names = [...bar.querySelectorAll<HTMLElement>('[data-tab-name]')];
	let width = -1;
	const fit = () => {
		width = root.clientWidth;
		for (const step of STEPS) {
			if (step) bar.dataset.names = step;
			else delete bar.dataset.names;
			if (names.every(whole)) return;
		}
	};
	fit();
	const resized = new ResizeObserver(() => {
		if (root.clientWidth !== width) fit();
	});
	resized.observe(root);
	const written = new MutationObserver(fit);
	written.observe(bar, { childList: true, characterData: true, subtree: true });
	written.observe(document.head, { childList: true });
	addEventListener('mybicocca:textsize', fit);
	document.fonts.addEventListener('loadingdone', fit);
	return () => {
		resized.disconnect();
		written.disconnect();
		removeEventListener('mybicocca:textsize', fit);
		document.fonts.removeEventListener('loadingdone', fit);
	};
};
