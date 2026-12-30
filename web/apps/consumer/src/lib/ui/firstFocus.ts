/**
 * What takes the focus as `dialog` opens: its control marked for it, else the dialog itself. Not one
 * marked in a window of its own inside it, still closed: focusing that takes the focus from the dialog
 * in Safari, and leaves it on nothing.
 */
export function firstFocus(dialog: HTMLElement): HTMLElement {
	const marked = dialog.querySelectorAll<HTMLElement>('[autofocus], [data-autofocus]');
	return [...marked].find((control) => control.closest('dialog') === dialog) ?? dialog;
}
