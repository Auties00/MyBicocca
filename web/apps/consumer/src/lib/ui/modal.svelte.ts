import { navigating, page } from '$app/state';
import type { Attachment } from 'svelte/attachments';
import { windowOpened } from './backClosesWindow.ts';
import { focusBackIfFallen, leaveFieldIn, movedByLayer, openerFor } from './opener.ts';
import { curtain } from './curtain.svelte.ts';
import { firstFocus } from './firstFocus.ts';
import { markModal } from './modalMark.ts';
import { hideMenusUnder } from './menusUnderModal.ts';
import { containOverscroll } from './overscroll.ts';
import { ownPress } from './ownPress.ts';
import { keepPageScroll } from './pageScroll.ts';
import { keepTabInside } from './tabWrap.ts';
import {
	computeDialogBottomOcclusion,
	onViewportChange,
	pinchScale,
	syncViewportMetrics,
	visiblePart
} from './viewport.ts';
import { visibleTop } from './visibleTop.ts';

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
	/** When true, an entry of the history opened it, and Back closes it by leaving that entry. */
	ownEntry?: () => boolean;
}

/**
 * `control`, or, when it is inside a popover that `dialog` closes as it opens (a menu's item), the
 * control that opened the popover, for the item will be gone.
 */
export function outsideMenus(control: HTMLElement, dialog: HTMLDialogElement): HTMLElement {
	const popover = control.closest<HTMLElement>('[popover]');
	if (!popover?.id || popover.contains(dialog)) return control;
	return (
		document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(popover.id)}"]`) ?? control
	);
}

/** The control a dialog returns the focus to: the one that opened it (see openerFor), menus aside. */
function openerOf(dialog: HTMLDialogElement): HTMLElement | null {
	const control = openerFor(dialog);
	return control && outsideMenus(control, dialog);
}

/**
 * Drives a native `<dialog>` from an `open` flag: modal, top layer, focus returns to the opener on
 * close. Escape and a click on the backdrop close it unless it is not dismissible. Initial focus
 * goes to `[autofocus]` if present, else to the dialog itself so its title is announced. Tab goes
 * round inside it while it is open (see tabWrap).
 */
export function modal(options: ModalOptions): Attachment<HTMLDialogElement> {
	return (dialog) => {
		dialog.tabIndex = -1;
		/* The browser returns the focus to what had it, unless that has gone meanwhile (see openerOf). */
		let opener: HTMLElement | null = null;
		/* The address as it opened: another one when it closes means a navigation has run. */
		let openedAt = '';
		let releaseTab: (() => void) | null = null;
		/* The page behind keeps still while it is open. */
		let releasePage: (() => void) | null = null;
		/* Back closes it, as Escape does, where the browser doesn't by itself. */
		let releaseBack: (() => void) | null = null;
		/* A press that began before it showed, as on the page it came over by itself, is not for it. */
		let releasePress: (() => void) | null = null;
		const letGoOfPage = () => {
			releasePage?.();
			releasePage = null;
			releaseBack?.();
			releaseBack = null;
		};
		const letGo = () => {
			releaseTab?.();
			releaseTab = null;
			releasePress?.();
			releasePress = null;
			letGoOfPage();
		};
		const dismiss = () => {
			if (options.requestClose) options.requestClose();
			else {
				letGoOfPage();
				dialog.close();
			}
		};

		// A swipe on a dialog that has nothing to scroll goes on to the page, and on a page without a
		// pull area of its own the browser's pull-to-refresh would reload the app and lose what was typed.
		$effect(() => {
			if (options.open()) return containOverscroll();
		});

		/* The page behind keeps its scroll as the screen turns or the window changes size (see pageScroll). */
		$effect(() => {
			if (options.open()) return keepPageScroll();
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
			if (!window.visualViewport) return;
			const visible = visiblePart();
			// Skip measurement mid-slide/drag transform so we never mistake a slide animation for occlusion.
			const computed = getComputedStyle(dialog);
			if (computed.transform !== 'none' && computed.transform !== 'matrix(1, 0, 0, 1, 0, 0)') {
				return;
			}
			const appliedBottomOffset = Number.parseFloat(computed.bottom) || 0;
			const occlusion = computeDialogBottomOcclusion({
				rectBottom: dialog.getBoundingClientRect().bottom,
				appliedBottomOffset,
				vvOffsetTop: visibleTop(visible, window.scrollY),
				vvHeight: visible.height,
				vvScale: pinchScale()
			});
			dialog.style.setProperty('--dialog-vv-bottom', `${occlusion}px`);
			dialog.style.setProperty(
				'--dialog-safe-bottom',
				occlusion > 0 ? '0px' : 'var(--safe-bottom)'
			);
		};

		$effect(() => {
			const open = options.open();
			// One that would come while the app is locked waits for the PIN.
			if (open && !dialog.open && !curtain.down) {
				opener = openerOf(dialog);
				openedAt = page.url.href;
				// The menu whose item opened it closes, as showModal does where popovers are native.
				hideMenusUnder(dialog);
				movedByLayer(() => dialog.showModal());
				releasePress ??= ownPress(dialog) ?? null;
				releasePage ??= markModal(dialog);
				releaseTab ??= keepTabInside(dialog);
				releaseBack ??= windowOpened({
					dismissible: options.dismissible,
					ownEntry: options.ownEntry,
					dismiss
				});
				const target = firstFocus(dialog);
				movedByLayer(() => target.focus());
				/* A dialog that scrolls as a whole begins with its title and text, not with the button that
				   took the focus under them. */
				if (!target.matches('input, textarea, [contenteditable]')) dialog.scrollTop = 0;
				syncViewportMetrics();
			} else if (!open && dialog.open) {
				// Before it closes, or a message standing in it is gone until `close` runs.
				letGoOfPage();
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
			/* Safari 15, turned with the keyboard up, moves the page without an event: found by looking. */
			const stopFollowing = onViewportChange(syncDialogBottom);
			return () => {
				stopFollowing();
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
			if (pressedOutside && outside(e) && dialog.open && options.dismissible()) dismiss();
			pressedOutside = false;
		};
		const cancel = (e: Event) => {
			if (!options.dismissible()) e.preventDefault();
			else if (options.requestClose) {
				e.preventDefault();
				options.requestClose();
			} else if (e.target === dialog && !e.defaultPrevented) letGoOfPage(); // it closes now
		};
		const close = () => {
			letGo();
			leaveFieldIn(dialog);
			if (options.open()) options.close();
			const back = opener;
			opener = null;
			/*
			 * Not when its action navigates (a palette's goto, a sheet's link): SvelteKit blurs before the
			 * page updates and then puts the focus on the new page's start, which a restore would undo.
			 * The navigation may have begun before it closed (pending now), still be running a frame
			 * later, or be over by then or before it closed (the address has changed since it opened).
			 */
			const navigated = () => navigating.to !== null || page.url.href !== openedAt;
			const navigatedBefore = navigated();
			/*
			 * After the updates the closing set off. Asked for before the caller hears of the closing, so
			 * that this runs before a `returnFocus` of the caller's, which is for an opener that is gone:
			 * browsers put the focus back on an opener still there themselves as the dialog closes, but
			 * Chrome 91 leaves it in the closed dialog, and the caller's would take the opener's place.
			 */
			requestAnimationFrame(() => {
				if (dialog.open || navigatedBefore || navigated()) return;
				focusBackIfFallen(back);
			});
			options.closed?.();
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
			letGo();
			leaveFieldIn(dialog);
			if (dialog.open) dialog.close();
		};
	};
}
