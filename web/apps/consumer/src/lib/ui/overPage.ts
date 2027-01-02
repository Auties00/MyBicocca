import type { Attachment } from 'svelte/attachments';
import { onBarsUnpinned } from './shellBars.ts';

let hold: boolean | undefined;

/**
 * Whether `position: fixed` inside a size container counts from the container instead of the window, as
 * container queries were first specified (Chrome 120, Firefox 115 and Safari 17.5 do, Chrome 129 and
 * Safari 18.6 do not): measured once, on a box of its own.
 */
export function containersHoldFixed(): boolean {
	if (hold !== undefined) return hold;
	const container = document.createElement('div');
	container.style.cssText =
		'position:absolute;inset:0 auto auto 100px;inline-size:10px;visibility:hidden;container-type:inline-size';
	const fixed = document.createElement('div');
	fixed.style.cssText = 'position:fixed;inset:0 auto auto 0';
	container.append(fixed);
	document.body.append(container);
	hold = fixed.getBoundingClientRect().left > 50;
	container.remove();
	return hold;
}

/** The outermost size container around `node`: the page (Page.svelte), or what stands for it. */
export function outermostContainer(node: Node): Element | undefined {
	let found: Element | undefined;
	for (let e = node.parentElement; e; e = e.parentElement) {
		const type = getComputedStyle(e).getPropertyValue('container-type');
		if (type && type !== 'normal') found = e;
	}
	return found;
}

/** The elements that stand after their page now, each with the mark it left in its own place. */
const outside = new WeakMap<Node, Comment>();

/** Whether `b` comes after `a` in the document. */
const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & 4) !== 0;

/**
 * For whatever floats over the page with `position: fixed`: the page is a size container, and where one
 * holds what is fixed inside it (`containersHoldFixed`), the page's main button stands at the page's
 * end and scrolls away with it. There the element is moved to right after the page, inside the shell
 * still, while its style makes it fixed; in the page's flow (a wide window, a low one: `data-unpinned`,
 * `data-bars-unpinned`) it is back in its own place. Nothing happens in other browsers.
 *
 * Never on the first of a component's several elements where the component is alone in an `{#if}` or an
 * `{#each}` (`{#if x}<CompileBar />{/if}`): Svelte removes such a block from that element on, by its next
 * siblings, and would take what follows the page. Inside an element, or after another node, it is safe.
 */
export const overPage: Attachment<HTMLElement> = (element) => {
	if (!containersHoldFixed()) return;
	const place = document.createComment('');
	element.before(place);
	const follow = () => {
		const fixed = getComputedStyle(element).position === 'fixed';
		if (fixed === outside.has(element)) return;
		const container = fixed ? outermostContainer(place) : undefined;
		if (fixed && !container) return;
		const active = document.activeElement;
		const focused = active instanceof HTMLElement && element.contains(active) ? active : undefined;
		if (container) {
			let next = container.nextSibling;
			for (let other = next && outside.get(next); next && other && follows(other, place);) {
				next = next.nextSibling;
				other = next ? outside.get(next) : undefined;
			}
			container.parentNode?.insertBefore(element, next);
			outside.set(element, place);
		} else {
			place.after(element);
			outside.delete(element);
		}
		// Moved, the element with the focus has lost it.
		focused?.focus({ preventScroll: true });
	};
	follow();
	const pinned = new MutationObserver(follow);
	pinned.observe(element, { attributeFilter: ['data-unpinned'] });
	const stopBars = onBarsUnpinned(follow);
	window.addEventListener('resize', follow);
	return () => {
		pinned.disconnect();
		stopBars();
		window.removeEventListener('resize', follow);
		place.remove();
		// Out of its place, it is not where Svelte looks for what it removes.
		if (outside.delete(element)) element.remove();
	};
};
