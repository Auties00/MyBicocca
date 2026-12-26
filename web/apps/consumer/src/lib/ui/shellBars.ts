import { visiblePart } from './viewport.ts';
import { visibleTop } from './visibleTop.ts';

const element = (bar: string) => document.querySelector<HTMLElement>(`[data-shell-${bar}]`);

/** The shell's top bar and its phone tab bar, those of them the page has. */
export const shellBars = () => ({ top: element('topbar'), tabs: element('tabbar') });

const UNPINNED = 'data-bars-unpinned';

/** Whether they scroll with the page instead of staying over it, in a window too low for them (AppShell). */
export const barsUnpinned = () => document.documentElement.hasAttribute(UNPINNED);

function onRoot(attribute: string, listener: () => void): () => void {
	const observer = new MutationObserver(listener);
	observer.observe(document.documentElement, { attributeFilter: [attribute] });
	return () => observer.disconnect();
}

/** Calls `listener` whenever that changes, until the function returned is called. */
export const onBarsUnpinned = (listener: () => void) => onRoot(UNPINNED, listener);

/**
 * Calls `listener` once the phone's tab bar has come or gone, until the function returned is called. It
 * goes while the keyboard is up where that shrinks the window, and comes back after the window's
 * `resize` was heard.
 */
export const onTabBar = (listener: () => void) => onRoot('data-tab-bar', listener);

/**
 * What the shell's bars take of a page they are pinned over, in px, whether they are now or not
 * (`barsUnpinned`): unpinned, a bar keeps its height, and the tab bar the margin that is its gap to the
 * screen's edge. Less what the browser's own bar adds to that gap (`--chrome-bottom`), which comes and
 * goes as the page scrolls, and the answer with it.
 */
export function barsTake(): number {
	const { top, tabs } = shellBars();
	if (!tabs) return top?.offsetHeight ?? 0;
	const style = getComputedStyle(tabs);
	const px = (value: string) => parseFloat(value) || 0;
	const gap = px(style.marginBottom) - px(style.getPropertyValue('--chrome-bottom'));
	return (top?.offsetHeight ?? 0) + tabs.offsetHeight + gap;
}

/**
 * What they cover of the visible area now, in px: the top bar above, the tab bar below, less what the
 * keyboard hides of them. Nothing while they are unpinned: they are then part of the page, in sight or
 * not as it scrolls.
 */
export function barsCover(): number {
	if (barsUnpinned()) return 0;
	const visible = visiblePart();
	// Where the visible part starts in the rects' coordinates: Safari's, with the keyboard up, already
	// count from it (visibleTop.ts).
	const start = visibleTop(visible, window.scrollY);
	const end = start + visible.height;
	const { top, tabs } = shellBars();
	const above = top?.getBoundingClientRect();
	const below = tabs?.getBoundingClientRect();
	return (
		(above?.height ? Math.max(0, above.bottom - start) : 0) +
		(below?.height ? Math.max(0, end - below.top) : 0)
	);
}
