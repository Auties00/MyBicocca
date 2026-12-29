const tops = new Map<HTMLElement, number>();

/** Says to the page's messages (ToastHost), as `--fab-top`, how far up its floating buttons reach. */
function tell() {
	const { style } = document.documentElement;
	const top = Math.max(0, ...tops.values());
	if (!top) return style.removeProperty('--fab-top');
	const value = `calc(${top}px + var(--chrome-bottom))`;
	if (style.getPropertyValue('--fab-top') !== value) style.setProperty('--fab-top', value);
}

/**
 * How far `button` reaches above the window's lower edge, in px, whatever scale it is drawn at: less
 * what the browser's own bar adds (`--chrome-bottom`), which comes and goes. None where it stands in the
 * page, which scrolls away with it, or is not drawn.
 */
export function setFabTop(button: HTMLElement, gone = false): void {
	const style = getComputedStyle(button);
	if (!gone && style.position === 'fixed' && button.offsetHeight > 0) {
		const chrome = parseFloat(style.getPropertyValue('--chrome-bottom')) || 0;
		tops.set(button, parseFloat(style.bottom) + button.offsetHeight - chrome);
	} else tops.delete(button);
	tell();
}
