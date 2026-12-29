import type { BeforeNavigate } from '$app/navigation';

/** An open window (Dialog, Overlay): whether Back may close it now, and how. */
export interface OpenWindow {
	dismissible: () => boolean;
	dismiss: () => void;
}

/* The topmost last. */
const windows: OpenWindow[] = [];

/** Counts `window` among the open ones until the returned function is called. */
export function windowOpened(window: OpenWindow): () => void {
	windows.push(window);
	return () => {
		const at = windows.lastIndexOf(window);
		if (at >= 0) windows.splice(at, 1);
	};
}

type Step = Pick<BeforeNavigate, 'type' | 'shallow'> & { delta?: number };

/**
 * Whether `navigation` is a step back that closes the window on top instead of leaving the page under
 * it. A page's own guard asks this first, or it would ask about leaving as well.
 *
 * Chrome on Android closes a modal dialog on Back by itself, and then no step back comes here: Back is
 * never needed twice. A window whose opening is an entry of its own (the Profile's pane, a PDF over the
 * page) goes with that entry, a shallow step, which is left alone.
 */
export function backClosesWindow(navigation: Step): boolean {
	return (
		navigation.type === 'popstate' &&
		!navigation.shallow &&
		(navigation.delta ?? 0) < 0 &&
		windows.at(-1)?.dismissible() === true
	);
}

/** Closes the window on top when `navigation` is such a step back, which it calls off. */
export function closeOnBack(navigation: Step & Pick<BeforeNavigate, 'cancel'>): void {
	if (!backClosesWindow(navigation)) return;
	const top = windows.at(-1);
	navigation.cancel();
	top?.dismiss();
}
