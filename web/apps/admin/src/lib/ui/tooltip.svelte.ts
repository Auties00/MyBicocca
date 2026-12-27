import type { Attachment } from 'svelte/attachments';
import { on } from 'svelte/events';

export interface Tip {
	text: string;
	/** The shortcut that does the same, such as "Ctrl+Z". */
	keys?: string;
	side?: 'top' | 'right' | 'bottom';
	/** Also shown when tapped, for something whose tap does nothing else. */
	tap?: boolean;
}

/** The one tooltip that can be open. `Tooltip.svelte`, once a page, draws it. */
class Shown {
	of = $state.raw<{ on: HTMLElement; tip: () => Tip | undefined } | null>(null);
	#leaving: ReturnType<typeof setTimeout> | undefined;

	show(node: HTMLElement, tip: () => Tip | undefined): void {
		this.stay();
		this.of = { on: node, tip };
	}

	hide(): void {
		this.stay();
		this.of = null;
	}

	/** Leaves time to move the pointer onto the tooltip itself. */
	leave(): void {
		this.stay();
		this.#leaving = setTimeout(() => this.hide(), 90);
	}

	stay(): void {
		clearTimeout(this.#leaving);
	}
}

export const shownTip = new Shown();

/** Explains an element at once when it is pointed at or reached with the keyboard. */
export function tooltip(tip: () => Tip | undefined): Attachment<HTMLElement> {
	return (node) => {
		const over = (event: PointerEvent) => {
			if (event.pointerType !== 'touch') shownTip.show(node, tip);
		};
		const focus = () => {
			if (node.matches(':focus-visible')) shownTip.show(node, tip);
		};
		const click = () => {
			if (tip()?.tap) shownTip.show(node, tip);
		};
		const mine = () => shownTip.of?.on === node;
		const leave = () => {
			if (mine()) shownTip.leave();
		};
		const hide = () => {
			if (mine()) shownTip.hide();
		};
		// Unlike addEventListener, this also copes with the blur of a button that is being removed.
		const listening = [
			on(node, 'pointerenter', over),
			on(node, 'pointerleave', leave),
			on(node, 'pointerdown', hide),
			on(node, 'click', click),
			on(node, 'focus', focus),
			on(node, 'blur', hide)
		];
		return () => {
			// State can't change while a page is being taken down.
			if (mine()) queueMicrotask(hide);
			listening.forEach((stop) => stop());
		};
	};
}
