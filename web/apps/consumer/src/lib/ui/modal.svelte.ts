import type { Attachment } from 'svelte/attachments';
import { containOverscroll } from './overscroll.ts';
import { computeDialogBottomOcclusion, syncViewportMetrics } from './viewport.ts';

interface ModalOptions {
	open: () => boolean;
	dismissible: () => boolean;
	/** Lets the caller play an exit animation before closing in response to the user. */
	requestClose?: () => void;
	/** Called when the dialog closes on its own (Escape, outside click, a form with method=dialog). */
	close: () => void;
	/** Called once the dialog has closed, whatever closed it. */
	closed?: () => void;
	/** When true, calibrates top-layer bottom occlusion against `visualViewport` (bottom sheets). */
	bottomAnchored?: () => boolean;
}

/**
 * The control a dialog returns the focus to: the focused one as it opens, or, when that is inside a
 * popover the dialog closes as it opens (a menu whose item opened it), the control that opened the
 * popover, for the item will be gone.
 */
function openerOf(dialog: HTMLDialogElement): HTMLElement | null {
	const active = document.activeElement;
	if (!(active instanceof HTMLElement) || active === document.body) return null;
	const popover = active.closest<HTMLElement>('[popover]');
	if (!popover?.id || popover.contains(dialog)) return active;
	return (
		document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(popover.id)}"]`) ?? active
	);
}

/** Whether the focus has fallen to the page, or sits on something no longer drawn. */
function focusLost(): boolean {
	const active = document.activeElement;
	return (
		!(active instanceof HTMLElement) ||
		active === document.body ||
		!active.isConnected ||
		active.getClientRects().length === 0 ||
		!!active.closest('dialog:not([open]), [inert]')
	);
}

/**
 * Drives a native `<dialog>` from an `open` flag: modal, top layer, focus returns to the opener on
 * close. Escape and a click on the backdrop close it unless it is not dismissible. Initial focus
 * goes to `[autofocus]` if present, else to the dialog itself so its title is announced.
 */
export function modal(options: ModalOptions): Attachment<HTMLDialogElement> {
	return (dialog) => {
		dialog.tabIndex = -1;
		/* The browser returns the focus to what had it, unless that has gone meanwhile (see openerOf). */
		let opener: HTMLElement | null = null;

		// A swipe on a dialog that has nothing to scroll goes on to the page, and on a page without a
		// pull area of its own the browser's pull-to-refresh would reload the app and lose what was typed.
		$effect(() => {
			if (options.open()) return containOverscroll();
		});

		const clearDialogInset = () => {
			dialog.style.removeProperty('--dialog-vv-bottom');
			dialog.style.removeProperty('--dialog-safe-bottom');
		};

		const syncDialogBottom = () => {
			syncViewportMetrics();
			if (!dialog.open || !options.bottomAnchored?.()) {
				clearDialogInset();
				return;
			}
			const vv = window.visualViewport;
			if (!vv) return;
			// Skip measurement mid-slide/drag transform so we never mistake a slide animation for occlusion.
			const computed = getComputedStyle(dialog);
			if (computed.transform !== 'none' && computed.transform !== 'matrix(1, 0, 0, 1, 0, 0)') {
				return;
			}
			const appliedBottomOffset = Number.parseFloat(computed.bottom) || 0;
			const occlusion = computeDialogBottomOcclusion({
				rectBottom: dialog.getBoundingClientRect().bottom,
				appliedBottomOffset,
				vvOffsetTop: vv.offsetTop,
				vvHeight: vv.height,
				vvScale: vv.scale
			});
			dialog.style.setProperty('--dialog-vv-bottom', `${occlusion}px`);
			dialog.style.setProperty(
				'--dialog-safe-bottom',
				occlusion > 0 ? '0px' : 'env(safe-area-inset-bottom, 0px)'
			);
		};

		$effect(() => {
			const open = options.open();
			if (open && !dialog.open) {
				opener = openerOf(dialog);
				dialog.showModal();
				const target = dialog.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? dialog;
				target.focus();
				syncViewportMetrics();
			} else if (!open && dialog.open) {
				dialog.close();
				clearDialogInset();
			}
		});

		$effect(() => {
			if (!options.open()) return;
			const vv = window.visualViewport;
			const timers = [
				setTimeout(syncDialogBottom, 60),
				setTimeout(syncDialogBottom, 260),
				setTimeout(syncDialogBottom, 520)
			];
			const onTransitionEnd = (ev: TransitionEvent) => {
				if (ev.target === dialog && ev.propertyName === 'transform') syncDialogBottom();
			};
			vv?.addEventListener('resize', syncDialogBottom);
			vv?.addEventListener('scroll', syncDialogBottom);
			window.addEventListener('resize', syncDialogBottom);
			dialog.addEventListener('transitionend', onTransitionEnd);
			return () => {
				for (const t of timers) clearTimeout(t);
				vv?.removeEventListener('resize', syncDialogBottom);
				vv?.removeEventListener('scroll', syncDialogBottom);
				window.removeEventListener('resize', syncDialogBottom);
				dialog.removeEventListener('transitionend', onTransitionEnd);
				clearDialogInset();
			};
		});

		let pressedOutside = false;
		const outside = (e: PointerEvent | MouseEvent) => {
			if (e.target !== dialog) return false;
			const r = dialog.getBoundingClientRect();
			return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
		};
		const pointerdown = (e: PointerEvent) => {
			pressedOutside = outside(e);
		};
		const click = (e: MouseEvent) => {
			if (pressedOutside && outside(e) && dialog.open && options.dismissible()) {
				if (options.requestClose) options.requestClose();
				else dialog.close();
			}
			pressedOutside = false;
		};
		const cancel = (e: Event) => {
			if (!options.dismissible()) e.preventDefault();
			else if (options.requestClose) {
				e.preventDefault();
				options.requestClose();
			}
		};
		const close = () => {
			if (options.open()) options.close();
			options.closed?.();
			const back = opener;
			opener = null;
			/* After the updates the closing set off, and after a `returnFocus` of the caller's. */
			requestAnimationFrame(() => {
				if (dialog.open || !back?.isConnected || back.getClientRects().length === 0) return;
				if (focusLost()) back.focus();
			});
		};

		dialog.addEventListener('pointerdown', pointerdown);
		dialog.addEventListener('click', click);
		dialog.addEventListener('cancel', cancel);
		dialog.addEventListener('close', close);
		return () => {
			dialog.removeEventListener('pointerdown', pointerdown);
			dialog.removeEventListener('click', click);
			dialog.removeEventListener('cancel', cancel);
			dialog.removeEventListener('close', close);
			if (dialog.open) dialog.close();
		};
	};
}
