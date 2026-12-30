/** Scrolls a list's own pane, not the page, so that the row of a link stands in its middle. */
export function centreRow(pane: HTMLElement, href: string) {
	const row = pane.querySelector<HTMLElement>(`a[href="${CSS.escape(href)}"]`);
	if (!row) return;
	const offset = row.getBoundingClientRect().top - pane.getBoundingClientRect().top;
	pane.scrollTop += offset - (pane.clientHeight - row.offsetHeight) / 2;
}
