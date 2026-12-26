import { untrack } from 'svelte';
import { session } from '#lib/data/session.svelte.ts';
import { m } from '#lib/paraglide/messages.js';
import { curtain } from '#lib/ui/curtain.svelte.ts';
import { toast } from '#lib/ui/toast.svelte.ts';
import { appLock } from './appLock.svelte.ts';

/**
 * The page's title names what it shows, in the browser's tabs and the phone's list of apps: the app's
 * name stands there instead, also where a page still loading sets its own. Returns what ends that and,
 * asked to, puts the page's title back.
 */
function coverTitle(): (back: boolean) => void {
	const cover = m.app_name();
	let title = document.title;
	document.title = cover;
	const watch = new MutationObserver(() => {
		if (document.title === cover) return;
		title = document.title;
		document.title = cover;
	});
	watch.observe(document.head, { childList: true, subtree: true, characterData: true });
	return (back) => {
		watch.disconnect();
		if (back && document.title === cover) document.title = title;
	};
}

/**
 * Keeps the app's messages and dialogs from coming over the lock screen, where anyone could read them.
 * Called by the component that shows it; when that goes, the account has signed out.
 */
export function keepBehindLock(): void {
	let locked = false;
	let account: string | null = null;
	let same = true;
	let uncoverTitle: ((back: boolean) => void) | undefined;

	function lift(sameAccount: boolean) {
		locked = false;
		curtain.down = false;
		toast.reveal(sameAccount);
	}

	$effect(() => {
		const [lock, active] = [appLock.locked, session.activeId];
		untrack(() => {
			if (lock && !locked) {
				[locked, account, same] = [true, active, true];
				curtain.down = true;
				toast.conceal();
				uncoverTitle = coverTitle();
			} else if (locked) {
				same &&= active === account;
				if (lock) return;
				lift(same);
				uncoverTitle?.(true);
			}
		});
	});

	$effect(() => () => {
		if (!locked) return;
		lift(false);
		uncoverTitle?.(false);
	});
}
