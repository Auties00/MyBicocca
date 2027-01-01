import type { onNavigate } from '$app/navigation';
import { still } from './still.ts';

type Navigation = Parameters<Parameters<typeof onNavigate>[0]>[0];

const placeOf = ({ pathname, hash }: Pick<URL, 'pathname' | 'hash'>) => pathname + hash;

/** The card that opens this page with a click anywhere on it. */
const cardTo = (url: URL) =>
	[...document.querySelectorAll<HTMLAnchorElement>('main a.whole')]
		.find((a) => placeOf(a) === placeOf(url))
		?.closest<HTMLElement>('.frame');

/** The top of the page, or the part of it that the address names. */
const topOf = ({ hash }: URL) =>
	document.querySelector<HTMLElement>(
		hash ? `main #${CSS.escape(hash.slice(1))}` : 'main [data-page-head]'
	);

function seen(element: HTMLElement | null | undefined): HTMLElement | undefined {
	const room = element?.closest('main')?.getBoundingClientRect();
	if (!element || !room) return undefined;
	const { top, bottom } = element.getBoundingClientRect();
	return bottom > room.top + 24 && top < room.bottom - 24 ? element : undefined;
}

/** What was clicked if it is the card or the top of a page; going through the history needs no click. */
function leaving(navigation: Navigation, from: URL, to: URL): HTMLElement | undefined {
	const [card, top] = [cardTo(to), topOf(from)];
	if (navigation.type === 'popstate') return seen(card) ?? seen(top);
	if (navigation.type !== 'link' || !(navigation.event.target instanceof Node)) return undefined;
	const { target } = navigation.event;
	return [card, top].find((one) => one?.contains(target)) ?? undefined;
}

let running = 0;

/**
 * For `onNavigate`: a card turns into the top of the page it opens, and back; the rest only fades.
 * The styles for it are in theme.css.
 */
export function turnPage(navigation: Navigation): Promise<void> | undefined {
	const [from, to] = [navigation.from?.url, navigation.to?.url];
	if (!from || !to || from.pathname === to.pathname) return undefined;
	if (!('startViewTransition' in document) || still()) return undefined;

	const mine = ++running;
	const root = document.documentElement;
	let hero = leaving(navigation, from, to);
	const wasTop = hero === topOf(from);
	hero?.style.setProperty('view-transition-name', 'hero');
	root.dataset.turning = '';

	return new Promise((resolve) => {
		const transition = document.startViewTransition(async () => {
			resolve();
			await navigation.complete.catch(() => {});
			// Only then is the page where it was scrolled to before.
			await new Promise((done) => setTimeout(done));
			hero?.style.removeProperty('view-transition-name');
			hero &&= seen(wasTop ? cardTo(from) : topOf(to));
			hero?.style.setProperty('view-transition-name', 'hero');
			if (hero) root.style.setProperty('--hero', getComputedStyle(hero).background);
		});
		transition.ready.catch(() => {});
		void transition.finished
			.catch(() => {})
			.then(() => {
				hero?.style.removeProperty('view-transition-name');
				if (mine !== running) return;
				delete root.dataset.turning;
				root.style.removeProperty('--hero');
			});
	});
}
