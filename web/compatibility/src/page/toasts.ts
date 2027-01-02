// The app's own messages, which go by themselves: one over a control, and one kept up until it is pressed or seen.
import { marked } from './marks.ts';
import { middleReached, reachableColumn } from './place.ts';

/**
 * The text of the app's toast that keeps a finger from the control `seek` marked, or null. Null too
 * when nothing is marked, when the control is in a toast (its own buttons) or in a frame, and when a
 * finger can press it as things stand (its middle and a column of its marks reached: a toast over a
 * corner leaves it pressable). Then a drawn, not faded-out `.toaster .toast` (ToastHost) over its box
 * is named.
 */
export function toastOver(): string | null {
	const control = marked();
	if (!control || control.ownerDocument !== document || control.closest('.toaster')) return null;
	if (middleReached(control) && reachableColumn(control) !== undefined) return null;
	const box = control.getBoundingClientRect();
	for (const toast of document.querySelectorAll<HTMLElement>('.toaster .toast')) {
		const over = toast.getBoundingClientRect();
		const style = getComputedStyle(toast);
		if (!over.width || !over.height || style.visibility === 'hidden' || Number(style.opacity) === 0) continue;
		if (over.left < box.right && over.right > box.left && over.top < box.bottom && over.bottom > box.top)
			return (toast.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
	}
	return null;
}

/**
 * Gives the focus to a control in one of the app's messages, which stay up as long as one of theirs has
 * it (ToastHost). What that message says, or null where there is no such control or it took no focus.
 */
export function holdToast(css: string): string | null {
	const control = [...document.querySelectorAll<HTMLElement>(css)].find((e) => e.closest('.toaster .toast'));
	control?.focus({ preventScroll: true });
	if (!control || document.activeElement !== control) return null;
	return (control.closest('.toast')!.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
}

/** The message `keepToast` waits for, or keeps up: what it says, and since when. */
let kept: { timer: number; said?: string; since: number; button?: HTMLElement } | undefined;

/**
 * From before the press that brings one of the app's messages until `letToastGo`: the message with `text` is kept
 * up as `holdToast` does, from the moment it stands there, since a slow machine may look at the page again only
 * after the message's 5 s. Only its time stops: one the app never shows is never there, and one it takes away goes.
 * Given back where something else took the focus, as a closing dialog does.
 */
export function keepToast(text: string): void {
	letToastGo();
	const now: NonNullable<typeof kept> = { timer: 0, since: 0 };
	const look = () => {
		if (now.button?.isConnected && document.activeElement === now.button) return;
		for (const toast of document.querySelectorAll<HTMLElement>('.toaster .toast')) {
			const said = (toast.textContent ?? '').replace(/\s+/g, ' ').trim();
			if (!said.includes(text) || !toast.getClientRects().length) continue;
			for (const button of toast.querySelectorAll<HTMLElement>('button')) {
				button.focus({ preventScroll: true });
				if (document.activeElement !== button) continue;
				now.button = button;
				now.said ??= said.slice(0, 80);
				now.since ||= performance.now();
				return;
			}
		}
	};
	now.timer = window.setInterval(look, 100);
	kept = now;
}

/**
 * Ends `keepToast`: what the message says and for how long it was kept up, in ms; null where none was. Its time
 * runs on from there, but for `stay`: then it keeps the focus, for a press of its own button that comes next.
 */
export function letToastGo(stay = false): { said: string; ms: number } | null {
	if (!kept) return null;
	const { timer, said, since, button } = kept;
	clearInterval(timer);
	kept = undefined;
	if (!stay && button && document.activeElement === button) button.blur();
	return said === undefined ? null : { said, ms: Math.round(performance.now() - since) };
}
