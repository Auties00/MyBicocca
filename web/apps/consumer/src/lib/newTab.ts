/**
 * Opens a new tab, at `url` or empty. Null where the browser blocked it: call it inside the click.
 * Undefined where there is no tab to open.
 *
 * An app that shows the web inside itself (an Android WebView) may have no second tab: `window.open`
 * then loads the address over this page and gives back this page's own window. That load is stopped, for
 * the caller to still have a page to go on with, and it is told that no tab opened. An empty address is
 * no exception: Chromium loads a blank page for it.
 */
export function openNewTab(url = ''): Window | null | undefined {
	const tab = window.open(url, '_blank');
	if (tab !== window) return tab;
	window.stop();
	/* It made this page its own opener too, which a page loaded here later would take for another. */
	window.opener = null;
	return undefined;
}
