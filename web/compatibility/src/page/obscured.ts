// WCAG 2.2's Focus Not Obscured (Minimum, 2.4.11): the control with the keyboard's focus is not hidden
// in full by the page's own fixed or sticky content, such as its top bar or a strip of tabs under it.
import { barsOver } from './axe.ts';
import { describe } from './dom.ts';

/**
 * What hides the control with the focus entirely, described: every point of it inside the viewport
 * lies under a bar (`barsOver`). Null when some of it shows, when it is outside the viewport (the
 * browser scrolls to it; nothing of the page covers it), or when nothing has the focus.
 */
export function focusObscured(): string | null {
	const e = document.activeElement;
	if (!e || e === document.body || e === document.documentElement) return null;
	const bars = barsOver(e);
	if (!bars.length || bars.some((bar) => !bar)) return null;
	return `${describe(e)} under ${describe(bars[0]!)}`;
}

/**
 * Whether a strip that sticks (a course's tabs, `selector`) is stuck now: at its `top` in the window,
 * within a pixel, while the box that holds it has gone on up past it.
 */
function stuck(selector: string): boolean {
	const strip = document.querySelector(selector);
	if (!strip?.parentElement) return false;
	const style = getComputedStyle(strip);
	if (style.position !== 'sticky') return false;
	const at = parseFloat(style.top);
	const top = strip.getBoundingClientRect().top;
	return Number.isFinite(at) && Math.abs(top - at) <= 1 && strip.parentElement.getBoundingClientRect().top < top - 1;
}

/**
 * Where the focus stands, for a walk through a page: whether it is in `main`; its top below the top of
 * `main` (its place in the page where the window scrolls it, in the view where a pane inside `main`
 * does); its top in the window now (which moves while the page scrolls to it); and whether the strip
 * `sticky` names is stuck under the top bar then. Nulls where nothing has the focus.
 */
export function focusPlace(sticky = '[data-course-subtabs]'): { inMain: boolean; depth: number | null; top: number | null; stuck: boolean } {
	const e = document.activeElement;
	const main = document.querySelector('main');
	if (!e || e === document.body || e === document.documentElement) return { inMain: false, depth: null, top: null, stuck: stuck(sticky) };
	const top = e.getBoundingClientRect().top;
	return {
		inMain: !!main?.contains(e),
		depth: main ? Math.round(top - main.getBoundingClientRect().top) : null,
		top: Math.round(top),
		stuck: stuck(sticky)
	};
}
