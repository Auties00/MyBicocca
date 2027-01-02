import { isPopoverOpen } from './popoverOpen.ts';

/*
 * A modal dialog opening hides every open auto popover first, as the browsers' own `showModal` does
 * where popovers are native (Chrome 114, Firefox 125, Safari 17 on). Where they are polyfilled (Safari
 * 15.5 to 16, Chrome 91 to 113, Firefox 115 to 124) nothing does: a menu whose item opened the dialog
 * stayed open under it, and the first tap in the dialog counted as a tap beside the menu (tapBeside.ts).
 * Not a manual popover (the messages, the tooltips), nor a menu inside the dialog itself, nor one the
 * dialog stands in.
 */

/**
 * Whether popovers are the browser's own: the polyfill gives the methods, not the selector. Chrome 112
 * and 113 know only `:open`: taken for polyfilled there, which only hides menus showModal hides anyway.
 */
export function popoversNative(): boolean {
	try {
		return CSS.supports('selector(:popover-open)');
	} catch {
		return false;
	}
}

/** Hides the open auto popovers a modal `dialog` opening covers, where the browser does not. */
export function hideMenusUnder(dialog: HTMLElement, native = popoversNative()): void {
	if (native) return;
	const doc = dialog.ownerDocument;
	for (const surface of doc.querySelectorAll<HTMLElement>('[popover]')) {
		const kind = surface.getAttribute('popover');
		if (kind !== '' && kind !== 'auto') continue;
		if (!isPopoverOpen(surface) || dialog.contains(surface) || surface.contains(dialog)) continue;
		surface.hidePopover();
	}
}
