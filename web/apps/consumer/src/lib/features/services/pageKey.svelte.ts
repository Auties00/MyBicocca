import { curtain } from '#lib/ui/curtain.svelte.ts';
import { isTypingTarget } from '#lib/ui/platform.ts';
import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';

/** A page's main action by its letter, as "?" lists it. */
export interface PageKey {
	/** A small letter that neither the shell nor a list uses (j, k, g). */
	key: string;
	label: string;
	run: () => unknown;
}

/**
 * Has a page answer to the letter of its main action while `source` gives one. Not while something is
 * typed, nor under an open window or the lock. Call it while the component initializes.
 */
export function pageKey(source: () => PageKey | false | undefined): void {
	registerShortcuts(() => {
		const action = source();
		return action && [{ keys: [[action.key]], label: action.label }];
	});
	$effect(() => {
		const keydown = (event: KeyboardEvent) => {
			if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
			if (curtain.down || event.repeat || isTypingTarget(event.target)) return;
			if (document.querySelector('dialog[open]')) return;
			const action = source();
			if (!action || event.key.toLowerCase() !== action.key) return;
			event.preventDefault();
			action.run();
		};
		window.addEventListener('keydown', keydown);
		return () => window.removeEventListener('keydown', keydown);
	});
}
