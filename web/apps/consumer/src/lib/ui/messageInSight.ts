import type { Attachment } from 'svelte/attachments';

/** Kept free between what is shown and the scroller's edge, in px. */
const EDGE = 4;

/** Those to look at in the next frame, of which one is shown. */
const called = new Set<HTMLElement>();
/** By a form that was sent: then the first message counts, wherever the focus is. */
let submitted = false;

/** What scrolls round `message` in its dialog: which part does depends on the room (Dialog, Overlay). */
function scrollerOf(message: HTMLElement, dialog: HTMLElement): HTMLElement | null {
	for (let part = message.parentElement; part; part = part.parentElement) {
		if (
			part.scrollHeight > part.clientHeight + 1 &&
			/auto|scroll/.test(getComputedStyle(part).overflowY)
		)
			return part;
		if (part === dialog) return null;
	}
	return null;
}

function show(message: HTMLElement, sent: boolean): void {
	const dialog = message.closest<HTMLElement>('dialog[open]');
	const scroller = dialog && scrollerOf(message, dialog);
	if (!scroller) return;
	const bounds = scroller.getBoundingClientRect();
	const { top, bottom } = message.getBoundingClientRect();
	const room = bounds.bottom - bounds.top - 2 * EDGE;
	const box = message.closest('[data-field-box]');
	const label = box?.getBoundingClientRect().top ?? top;
	const active = document.activeElement;
	const typing =
		!sent && active?.matches('input, textarea, [contenteditable]') && box?.contains(active);
	const input = typing ? active : null;
	/* With its field where both fit; else under the input being typed in, which stays; else alone. */
	const from = bottom - label <= room ? label : (input?.getBoundingClientRect().top ?? top);
	const above = bounds.top + EDGE - from;
	const below = bottom + EDGE - bounds.bottom;
	if (above > 0) scroller.scrollTop -= above;
	else if (below > 0) scroller.scrollTop += Math.min(below, -above);
}

function showOne(): void {
	const messages = [...called].filter(
		(message) => message.isConnected && message.textContent.trim()
	);
	messages.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
	const active = document.activeElement;
	const focused = messages.find((message) => message.closest('[data-field-box]')?.contains(active));
	const sent = submitted;
	const message = sent ? messages[0] : (focused ?? messages[0]);
	called.clear();
	submitted = false;
	if (message) show(message, sent);
}

function call(message: HTMLElement, sent = false): void {
	if (!message.closest('dialog[open]')) return;
	submitted ||= sent;
	/* In the next frame: the dialog grows for it first, and another step may have moved the focus. */
	if (!called.size) requestAnimationFrame(showOne);
	called.add(message);
}

/** The same for a notice that is no field's: the answer to what was pressed (noticeInSight.ts). */
export const bringIntoView = (notice: HTMLElement) => call(notice, true);

/**
 * Brings a field's message into view in a dialog: in large text it stands under the actions that stay in
 * place, and pressing "Next" seemed to do nothing. As it comes, as its `text` changes, and each time
 * its form is sent and refused, for it may have been scrolled away since. As little as it takes, its
 * field with it. Only the dialog's own scroller moves (`scrollIntoView` moves the page behind too). For
 * the element that holds the message, and is there without one.
 */
export const messageInSight =
	(text: () => string | undefined): Attachment<HTMLElement> =>
	(message) => {
		if (text()) call(message);
		const form = message.closest('form');
		const sent = () => call(message, true);
		form?.addEventListener('submit', sent);
		return () => form?.removeEventListener('submit', sent);
	};
