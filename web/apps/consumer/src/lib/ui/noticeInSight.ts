import type { Attachment } from 'svelte/attachments';
import { bringIntoView } from './messageInSight.ts';

/** A dialog's own actions, in its foot or its form. */
const ACTION = '.foot button, button[type="submit"]';
const CONTROL = 'button, a, input, select, textarea, label';
const NOTICE = '[role="alert"]';

/** The notice that a change put in the page, or whose words it changed. */
function noticeOf({ target, addedNodes }: MutationRecord): HTMLElement | null {
	for (const node of addedNodes) {
		if (!(node instanceof HTMLElement)) continue;
		const notice = node.matches(NOTICE) ? node : node.querySelector<HTMLElement>(NOTICE);
		if (notice) return notice;
	}
	const parent = target instanceof Element ? target : target.parentElement;
	return parent?.closest<HTMLElement>(NOTICE) ?? null;
}

/**
 * Brings the refusal of a dialog's action into view, as `messageInSight` does a field's message: a
 * banner at the top of a form stands out of sight above the button that was pressed. Only as the answer
 * to the last press: a price that fails to load while a quantity is changed moves nothing.
 *
 * A form disables its fields while it is sent, and the field where Enter was pressed loses the focus: the
 * refusal gives it to the button that sends the form.
 */
export const noticeInSight: Attachment<HTMLElement> = (dialog) => {
	let sender: HTMLElement | null = null;
	const answer = new MutationObserver((changes) => {
		const notice = changes.map(noticeOf).find((found) => found?.textContent?.trim());
		if (!notice) return;
		answer.disconnect();
		bringIntoView(notice);
		const active = document.activeElement;
		if (!active || active === document.body) sender?.focus({ preventScroll: true });
	});
	const listen = () =>
		answer.observe(dialog, { subtree: true, childList: true, characterData: true });
	const pressed = ({ target }: Event) => {
		const control = target instanceof Element && target.closest(CONTROL);
		if (!control) return;
		sender = null;
		answer.disconnect();
		if (control.matches(ACTION)) listen();
	};
	const sent = ({ submitter }: SubmitEvent) => {
		sender = submitter;
		listen();
	};
	dialog.addEventListener('click', pressed, true);
	/* Enter in a field sends its form without a press. */
	dialog.addEventListener('submit', sent, true);
	return () => {
		answer.disconnect();
		dialog.removeEventListener('click', pressed, true);
		dialog.removeEventListener('submit', sent, true);
	};
};
