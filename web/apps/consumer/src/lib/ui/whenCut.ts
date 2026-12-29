import type { Attachment } from 'svelte/attachments';

/**
 * Tells `tell` whether a text is cut (an ellipsis, or lines past a clamp), at once and whenever its room,
 * its words or its font change: whoever cuts a title says it in full elsewhere, and only then.
 */
export function whenCut(tell: (cut: boolean) => void): Attachment<HTMLElement> {
	return (text) => {
		let known: boolean | undefined;
		const look = () => {
			const cut =
				text.scrollHeight > text.clientHeight + 1 || text.scrollWidth > text.clientWidth + 1;
			if (cut !== known) tell((known = cut));
		};
		const room = new ResizeObserver(look);
		const words = new MutationObserver(look);
		room.observe(text);
		words.observe(text, { characterData: true, childList: true, subtree: true });
		// A font that comes late can take another line in a box that stays as high.
		document.fonts.addEventListener('loadingdone', look);
		look();
		return () => {
			document.fonts.removeEventListener('loadingdone', look);
			room.disconnect();
			words.disconnect();
		};
	};
}
