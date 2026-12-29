/**
 * Whether this browser fills the screen for a page that asks. One inside another app (a link opened in a
 * chat) says no where the app never provided for it: a press on the button would do nothing. An iPhone
 * before it had the call says nothing, and enlarges the video itself (`webkitEnterFullscreen`).
 */
export function offersFullscreen(page: Document): boolean {
	return page.fullscreenEnabled !== false || !('requestFullscreen' in page.documentElement);
}
