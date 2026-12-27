import { tick, untrack } from 'svelte';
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
 * Runs `open`, which shows the lock screen, once what closes for it (the scanner) has given the focus
 * back: not to be taken from the lock then, and to be found again after the PIN. Whatever else of the
 * app fails at that moment, it runs. Nothing is drawn before it: `tick` waits for no frame as long as
 * Svelte's `experimental.async` is off.
 */
export function onceClosed(open: () => void): Promise<void> {
	return tick().finally(open);
}

/**
 * Marks `gate`, the lock screen, and all that holds it, so that a print leaves out the rest (AppLockGate's
 * styles): only covered, the page's text would stand in a saved PDF, to be read without the PIN. Returns
 * what takes the marks away.
 */
export function aloneOnPaper(gate: Element): () => void {
	const holders: Element[] = [];
	for (let at = gate.parentElement; at; at = at.parentElement) holders.push(at);
	gate.toggleAttribute('data-lock', true);
	for (const holder of holders) holder.toggleAttribute('data-holds-lock', true);
	return () => {
		gate.removeAttribute('data-lock');
		for (const holder of holders) holder.removeAttribute('data-holds-lock');
	};
}

/** Takes the whole page off the screen, dialogs too, or puts it back. */
export function hidePage(hidden: boolean): void {
	document.body.style.display = hidden ? 'none' : '';
}

/**
 * Looks at every locking, before the browser draws again, whether the lock screen is over the app. If
 * not, something failed: `open` tries once more, and if that fails too nothing of the app is shown.
 * Called by the component that shows it; returns what looks again.
 */
export function neverOpen(covered: () => boolean, open: () => void): () => void {
	let gone = false;
	const look = () => {
		requestAnimationFrame(() => {
			if (gone || !appLock.locked || covered()) return;
			try {
				open();
			} finally {
				if (!covered()) hidePage(true);
			}
		});
	};
	// Not in an effect: it is for when those do not run.
	appLock.onlock = look;
	if (appLock.locked) look();
	$effect(() => () => {
		gone = true;
		if (appLock.onlock === look) appLock.onlock = undefined;
		hidePage(false);
	});
	return look;
}

/* The pages listen on the window, for shortcuts that work wherever the focus is. */
const keepKey = (event: KeyboardEvent) => event.stopPropagation();

/**
 * Keeps the app's messages and dialogs from coming over the lock screen, where anyone could read them,
 * and the keys pressed there from the page behind it: one would leave that page, or save a draft.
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
		document.documentElement.removeEventListener('keydown', keepKey);
		toast.reveal(sameAccount);
	}

	$effect(() => {
		const [lock, active] = [appLock.locked, session.activeId];
		untrack(() => {
			if (lock && !locked) {
				[locked, account, same] = [true, active, true];
				curtain.down = true;
				document.documentElement.addEventListener('keydown', keepKey);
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
