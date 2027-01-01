import type { Attachment } from 'svelte/attachments';
import { isMovedByLayer, usedPointerLast } from './opener.ts';
import { ariaShortcut } from './platform.ts';

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right';

export interface TooltipOptions {
	/** Key names as in `Kbd` (e.g. `['mod', 'b']`), shown as keycaps after the text. */
	shortcut?: readonly string[];
	placement?: TooltipPlacement;
}

interface Shown {
	text: string;
	shortcut?: readonly string[];
	placement: TooltipPlacement;
	anchor: HTMLElement;
}

/** Whether `anchor` can still be seen: in the window, and not gone under a bar that stays put. */
function inSight(anchor: HTMLElement): boolean {
	const { left, top, width, height } = anchor.getBoundingClientRect();
	const there = document.elementFromPoint(left + width / 2, top + height / 2);
	return !!there && anchor.contains(there);
}

/** Id of the single tooltip element rendered by `TooltipHost`. */
export const tooltipId = 'ui-tooltip';

const showDelay = 450;
/** Moving between triggers soon after a tooltip hid shows the next one at once. */
const warmWindow = 400;

class TooltipState {
	current = $state<Shown | null>(null);
	#timer: ReturnType<typeof setTimeout> | undefined;
	#hiddenAt = 0;
	/* Whether the keyboard asked for the current one, not a pointer that rests. */
	#byKeyboard = false;

	request(next: Shown, immediate: boolean) {
		this.#byKeyboard = immediate;
		clearTimeout(this.#timer);
		const warm = performance.now() - this.#hiddenAt < warmWindow || this.current !== null;
		if (immediate || warm) this.current = next;
		else this.#timer = setTimeout(() => (this.current = next), showDelay);
	}

	release(anchor: HTMLElement) {
		clearTimeout(this.#timer);
		if (this.current?.anchor === anchor) {
			this.current = null;
			this.#hiddenAt = performance.now();
		}
	}

	/**
	 * The page scrolled. True where the tooltip is to follow its control: Tab scrolls to a control it
	 * finds out of sight, and what that button does is to be read there as well. Any other goes.
	 */
	scrolled(): boolean {
		if (!this.current) return false;
		if (this.#byKeyboard && !usedPointerLast() && inSight(this.current.anchor)) return true;
		this.release(this.current.anchor);
		return false;
	}
}

export const tooltipState = new TooltipState();

/**
 * Shows a tooltip on hover (mouse and pen only) and keyboard focus. Rendered by the one
 * `TooltipHost` in the root layout. When the text repeats the element's accessible name
 * (icon buttons), it is not wired as a description, so screen readers don't hear it twice.
 *
 * ```svelte
 * <button aria-label="Chiudi" {@attach tooltip('Chiudi', { shortcut: ['esc'] })}>…</button>
 * ```
 */
export function tooltip(
	text: string | undefined,
	options: TooltipOptions = {}
): Attachment<HTMLElement> {
	return (node) => {
		if (!text) return;
		const shown: Shown = {
			text,
			shortcut: options.shortcut,
			placement: options.placement ?? 'top',
			anchor: node
		};
		const describes = node.getAttribute('aria-label') !== text && node.textContent?.trim() !== text;
		if (describes) node.setAttribute('aria-describedby', tooltipId);
		if (options.shortcut) node.setAttribute('aria-keyshortcuts', ariaShortcut(options.shortcut));

		const enter = (e: PointerEvent) => {
			if (e.pointerType !== 'touch') tooltipState.request(shown, false);
		};
		/* Whether the page lost the focus, this element still the one to have it. */
		let away = false;
		const focus = () => {
			/* As Safari's own question closes (a download's), the page has its focus back; iOS 15.5 and
			   17.5 then take the button last pressed by finger for one reached by keyboard. So does iOS
			   15.5 with the button that opened a menu, as an entry is chosen; and iOS 18.6 with the first
			   button of a dialog that opens while a field has the focus: over the scanner's close button. */
			const unasked = (away || isMovedByLayer()) && usedPointerLast();
			away = false;
			if (!unasked && node.matches(':focus-visible')) tooltipState.request(shown, true);
		};
		const leave = () => tooltipState.release(node);
		/* A focused trigger taken off the page blurs inside the update that takes it: write after it. */
		const blur = () => {
			away = document.activeElement === node;
			queueMicrotask(leave);
		};
		const key = (e: KeyboardEvent) => {
			if (e.key === 'Escape') leave();
		};

		node.addEventListener('pointerenter', enter);
		node.addEventListener('pointerleave', leave);
		node.addEventListener('pointerdown', leave);
		node.addEventListener('focus', focus);
		node.addEventListener('blur', blur);
		node.addEventListener('keydown', key);
		return () => {
			/* Teardown can run inside an update that reads the tooltip state: write it after that. */
			queueMicrotask(leave);
			if (describes) node.removeAttribute('aria-describedby');
			node.removeEventListener('pointerenter', enter);
			node.removeEventListener('pointerleave', leave);
			node.removeEventListener('pointerdown', leave);
			node.removeEventListener('focus', focus);
			node.removeEventListener('blur', blur);
			node.removeEventListener('keydown', key);
		};
	};
}
