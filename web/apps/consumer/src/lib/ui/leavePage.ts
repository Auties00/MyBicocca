import { afterNavigate, goto, onNavigate, type GotoOptions } from '$app/navigation';
import type { ResolvedPathname } from '$app/types';

/** Where a history entry keeps the address it was opened from. */
const OPENED_FROM = 'mybicocca:opened-from';

/**
 * What the entry said when this document was loaded on it. The router writes that entry anew at
 * the start, so the first page to ask puts it back.
 */
let loaded =
	typeof history === 'undefined'
		? undefined
		: {
				href: location.pathname + location.search,
				openedFrom: history.state?.[OPENED_FROM] as unknown
			};
if (loaded) {
	// Gone back or on before a page asked: the entry in view is another one.
	window.addEventListener('popstate', () => (loaded = undefined), { once: true });
}

function keep(openedFrom: string): void {
	history.replaceState({ ...history.state, [OPENED_FROM]: openedFrom }, '');
}

function keepLoaded(): void {
	const { href, openedFrom } = loaded ?? {};
	loaded = undefined;
	if (typeof openedFrom === 'string' && location.pathname + location.search === href) {
		keep(openedFrom);
	}
}

/** Keeps, for as long as the page is in the history, the address it was opened from. */
export function keepOpener(): void {
	keepLoaded();
	afterNavigate(({ from, type }) => {
		// Come back to, the entry still has it.
		if (from === null || type === 'popstate') return;
		keep(from.url.pathname + from.url.search);
	});
}

/** Opens a page in place of this one, and keeps the address this one was opened from (`keepOpener`). */
export async function replacePage(
	href: ResolvedPathname,
	options?: Pick<GotoOptions, 'reset'>
): Promise<void> {
	const openedFrom: unknown = history.state?.[OPENED_FROM];
	// eslint-disable-next-line svelte/no-navigation-without-resolve -- the type asks for a resolved one
	await goto(href, { ...options, replace: true });
	if (typeof openedFrom === 'string' && location.pathname + location.search === href) {
		keep(openedFrom);
	}
}

/**
 * For a page that is left once its work is done: gives what leaves it for another. Back to that page
 * if this one was opened from it, or else to it in this one's place. In its place when it is also
 * the entry before, the student would find it twice, and the first Back would seem to do nothing.
 * Never from a page that took the place of the one it leaves for: the entry before would be another.
 * Settles once the other page is on screen, or once a guard has kept the student here.
 */
export function pageLeaver(): (
	href: ResolvedPathname,
	options?: Pick<GotoOptions, 'reset'>
) => Promise<void> {
	let settle: (() => void) | undefined;

	keepOpener();
	onNavigate(({ complete }) => {
		if (settle) void complete.then(settle, settle);
	});

	return (href, options) => {
		const openedFrom: unknown = history.state?.[OPENED_FROM];
		const before =
			typeof openedFrom === 'string' && (openedFrom === href || openedFrom.startsWith(`${href}?`));
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- the type asks for a resolved one
		if (!before) return goto(href, { ...options, replace: true });
		return new Promise((resolve) => {
			let popped = 0;
			// A guard that cancels it goes forward again: a second one.
			const onpopstate = () => {
				if (++popped === 2) settle?.();
			};
			settle = () => {
				settle = undefined;
				window.removeEventListener('popstate', onpopstate);
				resolve();
			};
			window.addEventListener('popstate', onpopstate);
			history.back();
		});
	};
}
