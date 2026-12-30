import { on } from 'svelte/events';
import { isTypingTarget } from '#lib/ui/platform.ts';
import { registerShortcuts } from '#lib/ui/shortcuts.svelte.ts';

interface LetterKey {
	/** One lower-case letter. */
	key: string;
	/** What the page's button for it says, as the `?` dialog lists it. */
	label: () => string;
	/** Whether it is there to be pressed. */
	when: () => boolean;
	/** The windows it works under: 1 for a page shown in a pane. None by default. */
	under?: () => number;
	run: () => void;
}

/**
 * A letter for the page's main action, listed in the `?` dialog while it works. Not while typing, not
 * under an open window, and not where the letter ends one of the app's own (G, then C).
 */
export function letterKey({ key, label, when, under = () => 0, run }: LetterKey): void {
	registerShortcuts(() => when() && [{ keys: [[key]], label: label() }]);
	$effect(() =>
		on(window, 'keydown', (event) => {
			if (event.defaultPrevented || event.repeat || event.key.toLowerCase() !== key) return;
			if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
			if (!when() || isTypingTarget(event.target)) return;
			if (document.querySelectorAll('dialog[open]').length > under()) return;
			event.preventDefault();
			run();
		})
	);
}
