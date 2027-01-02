/**
 * To show a row of the lowered sheet that lies under the window's foot, the browser scrolls the box round the
 * sheet by itself: for a screen reader, a search in the page, a link to a text. The sheet is raised for it, as
 * for the keyboard, and the box goes back to its place. The browser has scrolled the list as well, so the row is
 * in sight once the sheet is up. Where the head then scrolls with the list, the level takes the list's scroll.
 */
export async function takeScroll(
	box: HTMLElement,
	lowered: boolean,
	raise: () => Promise<void>
): Promise<void> {
	if (box.scrollTop === 0) return;
	box.scrollTop = 0;
	if (!lowered) return;
	const body = box.querySelector<HTMLElement>('[data-level-body]');
	const top = body?.scrollTop ?? 0;
	await raise();
	const level = body?.closest<HTMLElement>('[data-level]');
	if (level && top > 0 && body?.scrollTop === 0) level.scrollTop = top;
}
