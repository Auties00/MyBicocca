import { openNewTab } from '#lib/newTab.ts';

/**
 * Card registration, the bank's 3-D Secure check and external checkouts happen on the provider's
 * own pages, in a tab of their own, as Android opens them in a Custom Tab.
 */

/**
 * A tab opened during the click, before its address is known: browsers (Safari above all) block
 * `window.open` once the click's activation has passed, as it has after a request. Call it
 * synchronously in the handler, then `go` to the address, or `close` it if there is none. `go` says
 * whether there was a tab to go there: none opened, or the student closed it, a link is needed instead.
 */
export interface PendingTab {
	go(url: string): boolean;
	close(): void;
}

export function openPendingTab(): PendingTab {
	const tab = openNewTab();
	if (tab) tab.opener = null;
	return {
		go(url) {
			if (!tab || tab.closed) return false;
			tab.location.href = url;
			return true;
		},
		close() {
			tab?.close();
		}
	};
}

/**
 * Runs `fn` once, when the student comes back to this page from the provider's tab (it becomes
 * visible or regains focus). Returns a function that cancels it.
 */
export function onReturn(fn: () => void): () => void {
	let armed = false;
	// The tab just opened takes focus a moment later; arming at once would fire on the way out.
	const timer = setTimeout(() => (armed = true), 500);
	const fire = () => {
		if (!armed || document.visibilityState !== 'visible') return;
		cancel();
		fn();
	};
	const cancel = () => {
		clearTimeout(timer);
		document.removeEventListener('visibilitychange', fire);
		window.removeEventListener('focus', fire);
	};
	document.addEventListener('visibilitychange', fire);
	window.addEventListener('focus', fire);
	return cancel;
}
