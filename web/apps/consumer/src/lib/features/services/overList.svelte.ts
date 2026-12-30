import { afterNavigate, goto } from '$app/navigation';
import type { ResolvedPathname } from '$app/types';

/**
 * What an address opens over a list without leaving it (a booking's pane, a sheet): closing it goes back
 * to the list's own entry in the history, or, for one reached by a link, puts the list in its place.
 * Call it while the component initializes.
 */
export function overList(listHref: () => ResolvedPathname, open: () => boolean) {
	/* Whether the entry before this one is the list. */
	let fromList = false;
	let stepping = false;
	afterNavigate(({ from, type }) => {
		if (!stepping) fromList = open() && type !== 'popstate' && from?.url.pathname === listHref();
		stepping = false;
	});

	return {
		close(): void {
			if (fromList) history.back();
			else void goto(listHref(), { replace: true, reset: false });
		},
		/** Another of the list in place of the open one. */
		step(href: ResolvedPathname): void {
			stepping = true;
			void goto(href, { replace: true, reset: false });
		}
	};
}
