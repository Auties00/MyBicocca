/**
 * Leads to the warning in `box` that keeps an action from being taken, wherever on the page it stands: into
 * view, with the focus on the button that closes it.
 */
export function showWarning(box: HTMLElement | undefined): void {
	box?.scrollIntoView({ block: 'center' });
	box?.querySelector('button')?.focus({ preventScroll: true });
}
