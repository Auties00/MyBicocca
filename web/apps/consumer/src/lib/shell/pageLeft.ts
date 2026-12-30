import { tick } from 'svelte';
import { onNavigate } from '$app/navigation';

/**
 * Runs `close` as another page is about to show, for a layer of the shell (a menu, a sheet), which
 * unlike a page's own would stay open over it: after Back, say. Closed by then, it leaves the focus to
 * the page (see setupPageTransitions). Not when only the query changes: the calendar steps back over
 * an event's details as the press that opens a menu closes them. Nor for a link: those in a layer close
 * it themselves, and one of the page was pressed before the layer opened, on a slow network. Call
 * during component init.
 */
export function onPageLeft(close: () => void): void {
	onNavigate(({ from, to, type }) => {
		if (type === 'link' || from?.url.pathname === to?.url.pathname) return;
		close();
		return tick();
	});
}
