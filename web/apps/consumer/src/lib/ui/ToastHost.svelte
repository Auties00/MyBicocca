<script lang="ts">
	import { untrack } from 'svelte';
	import { isPopoverOpen } from '#lib/ui/popoverOpen.ts';
	import type { Attachment } from 'svelte/attachments';
	import { cubicOut } from 'svelte/easing';
	import type { TransitionConfig } from 'svelte/transition';
	import IconCheckCircle from '~icons/ph/check-circle-fill';
	import IconInfo from '~icons/ph/info-fill';
	import IconWarning from '~icons/ph/warning-fill';
	import IconWarningCircle from '~icons/ph/warning-circle-fill';
	import IconX from '~icons/ph/x';
	import { m } from '#lib/paraglide/messages.js';
	import Button from './Button.svelte';
	import { curtain } from './curtain.svelte.ts';
	import { onTopDialog } from './modalMark.ts';
	import { toast, type Toast, type ToastTone } from './toast.svelte.ts';
	import type { Icon } from './types.ts';
	import { pinched, visiblePart } from './viewport.ts';
	import { phoneTurned } from './turnedPhone.svelte.ts';

	const glyphs: Record<ToastTone, Icon | undefined> = {
		neutral: undefined,
		info: IconInfo,
		success: IconCheckCircle,
		warning: IconWarning,
		danger: IconWarningCircle
	};

	/** Toasts behind the front one peek out this far. */
	const gap = 14;
	const visible = 3;

	/** Whether a popover has a layer of its own, above dialogs too: with the polyfill it has none. */
	const layered = typeof CSS !== 'undefined' && CSS.supports('selector(:popover-open)');

	let host = $state<HTMLElement>();
	let speaker = $state<HTMLElement>();
	/** The modal dialog it stands in now. */
	let dialog = $state.raw<HTMLDialogElement>();
	let expanded = $state(false);
	let pointed = false;
	let pageHidden = $state(false);
	let heights = $state<Record<number, number>>({});
	let swipe = $state<{ id: number; dx: number }>();

	/*
	 * While a modal dialog is open the toasts stand in the topmost one: all else is inert, a toast's
	 * buttons and its words for a screen reader too, and without a layer of its own it is covered. Moved
	 * at once, or a dialog taken off the page would take them with it, and without coming in again.
	 */
	$effect(() => {
		if (!host || !speaker) return;
		const [box, voice] = [host, speaker];
		const home = document.createComment('');
		voice.before(home);
		let frame = 0;
		const place = (top: HTMLDialogElement | undefined) => {
			if (top) top.append(voice, box);
			else home.after(voice, box);
		};
		const stop = onTopDialog((top) =>
			untrack(() => {
				if (top === dialog) return;
				dialog = top;
				spoken = '';
				expanded = pointed = false;
				swipe = undefined;
				box.style.setProperty('--toast-move', '0s');
				place(top);
				if (toast.items.length > 0) raise(box);
				cancelAnimationFrame(frame);
				frame = requestAnimationFrame(() => {
					frame = requestAnimationFrame(() => box.style.removeProperty('--toast-move'));
				});
			})
		);
		return () => {
			stop();
			cancelAnimationFrame(frame);
			place(undefined);
			home.remove();
		};
	});

	/**
	 * What a screen reader is told: a moment after the toast came, for its dialog may close with it, and
	 * words that move are lost or said twice. A sheet that slides away is inert, and says nothing.
	 */
	let spoken = $state('');
	$effect(() => {
		const words = toast.announcement;
		spoken = '';
		let timer = setTimeout(function say() {
			if (speaker?.closest('[inert]')) timer = setTimeout(say, 150);
			else spoken = words;
		}, 150);
		return () => clearTimeout(timer);
	});

	const FIELDS = 'input:not([type="checkbox"], [type="radio"]), textarea, [contenteditable]';

	/** Each dialog's field filled in last, also after another dialog stood over it. */
	const fields = new WeakMap<HTMLElement, Element>();
	/** That of the topmost: still the same with the focus on a button, or on a toast. */
	let field = $state.raw<Element>();
	$effect(() => {
		field = dialog && fields.get(dialog);
		if (!dialog) return;
		const top = dialog;
		const focused = (now: EventTarget | null) => {
			if (!(now instanceof Element) || !now.matches(FIELDS)) return;
			fields.set(top, now);
			field = now;
		};
		if (top.contains(document.activeElement)) focused(document.activeElement);
		const focusin = (e: FocusEvent) => focused(e.target);
		top.addEventListener('focusin', focusin);
		return () => top.removeEventListener('focusin', focusin);
	});

	/** How far the front toast stands up, for the dialog's buttons and that field. */
	let lift = $state(0);
	$effect(() => {
		if (!dialog || !host) {
			lift = 0;
			return;
		}
		// The last one leaves from where it stood, not down over the field and the buttons.
		if (toast.items.length === 0) return;
		const [top, box, front] = [dialog, host, heights[toast.items[0].id] ?? 56];
		const filled = field;
		const measure = () => (lift = overFoot(top, box, front, filled));
		measure();
		// Not in the observer's own turn: what it moves would be measured again there.
		let frame = 0;
		const sizes = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		});
		sizes.observe(top);
		// The keyboard, which moves a dialog it does not make smaller: viewport.ts writes it there.
		const keyboard = new MutationObserver(measure);
		keyboard.observe(document.documentElement, { attributeFilter: ['style'] });
		return () => {
			sizes.disconnect();
			cancelAnimationFrame(frame);
			keyboard.disconnect();
		};
	});

	function overFoot(top: HTMLElement, box: HTMLElement, front: number, filled?: Element) {
		const place = box.getBoundingClientRect();
		// A sheet still sliding in: where its parts come to stand. Inside it, the toasts slide with it.
		const slid = layered ? new DOMMatrix(getComputedStyle(top).transform).m42 : 0;
		const ceiling = layered ? visiblePart().offsetTop : top.getBoundingClientRect().top;
		let foot = place.bottom;
		for (const part of [top.querySelector(':scope > footer'), filled]) {
			const at = part?.getBoundingClientRect();
			if (!at || at.right <= place.left || at.left >= place.right) continue;
			const over = at.top - slid - 8;
			if (at.top - slid >= foot || at.bottom - slid <= foot - front) continue;
			// No room over it: a toast half out of sight helps nobody.
			if (over - front >= ceiling + 8) foot = over;
		}
		return place.bottom - foot;
	}

	/* Re-entering the top layer keeps new toasts above any popover opened since. */
	$effect(() => {
		if (!host || toast.items.length === 0) return;
		void toast.items[0].id;
		raise(host);
	});

	function raise(host: HTMLElement) {
		if (isPopoverOpen(host)) host.hidePopover();
		/*
		 * The popover polyfill (before Chrome 114, Firefox 125 and Safari 17) gives the focus to the first
		 * control of what it opens, here a toast's close button, and a toast stays while it has the focus.
		 * It prefers what is marked `autofocus`: the list, which can't take it, so nothing moves. Only while
		 * it opens: the router looks for that mark in the whole page after a navigation.
		 */
		const list = host.firstElementChild;
		list?.setAttribute('autofocus', '');
		host.showPopover();
		list?.removeAttribute('autofocus');
	}

	function offset(index: number): number {
		if (!expanded) return index * gap;
		let sum = 0;
		for (const t of toast.items.slice(0, index)) sum += (heights[t.id] ?? 56) + 8;
		return sum;
	}

	/** Each toast's own timer, paused while the stack is expanded, the page hidden or covered, or the browser asking. */
	function lifetime(item: Toast): Attachment<HTMLElement> {
		return () => {
			if (item.duration === 0) return;
			let remaining = item.duration;
			$effect(() => {
				if (expanded || pageHidden || toast.held || phoneTurned.covering) return;
				const started = performance.now();
				const timer = setTimeout(() => toast.dismiss(item.id), remaining);
				return () => {
					clearTimeout(timer);
					remaining -= performance.now() - started;
				};
			});
		};
	}

	let startX = 0;
	function swipeStart(event: PointerEvent, id: number) {
		if (pinched() || (event.target instanceof Element && event.target.closest('button'))) return;
		startX = event.clientX;
		swipe = { id, dx: 0 };
		(event.currentTarget as Element).setPointerCapture(event.pointerId);
	}

	function swipeMove(event: PointerEvent) {
		if (swipe) swipe.dx = event.clientX - startX;
	}

	let lastSwipe: { id: number; dx: number } | undefined;
	function swipeEnd() {
		if (!swipe) return;
		lastSwipe = Math.abs(swipe.dx) > 64 ? { ...swipe } : undefined;
		if (lastSwipe) toast.dismiss(lastSwipe.id);
		swipe = undefined;
	}

	/** Leaves sideways after a swipe, otherwise sinks and fades. */
	function leave(node: HTMLElement, id: number): TransitionConfig {
		const dx = lastSwipe?.id === id ? lastSwipe.dx : 0;
		const scale = Number(getComputedStyle(node).getPropertyValue('--scale')) || 1;
		const y = parseFloat(getComputedStyle(node).getPropertyValue('--y')) || 0;
		return {
			duration: 200,
			easing: cubicOut,
			css: (t) =>
				`opacity: ${t}; transform: translateX(${dx + Math.sign(dx) * (1 - t) * 120}px) translateY(${y + (dx ? 0 : (1 - t) * 12)}px) scale(${scale});`
		};
	}

	/** On mouseleave too: Firefox 115 sends no pointerleave when the toast under the mouse has gone. */
	function away() {
		expanded = pointed = false;
	}

	/**
	 * Closes the stack once a toast has gone with what kept it open: Firefox 115 does not tell of a focus
	 * that goes with its button, and the toasts left, or the next one, would stay for good.
	 */
	function settle() {
		requestAnimationFrame(() => {
			if (toast.items.length && (pointed || host?.contains(document.activeElement))) return;
			expanded = false;
		});
	}

	/** What had the focus in the dialog before a toast took it. */
	let before: EventTarget | null = null;

	/** The focus stays in the dialog, instead of falling to the page with the button pressed. */
	function close(item: Toast) {
		if (dialog && host?.contains(document.activeElement)) {
			const back = before instanceof HTMLElement && dialog.contains(before) ? before : dialog;
			back.focus({ preventScroll: true });
		}
		toast.dismiss(item.id);
	}

	function act(item: Toast, run: () => void) {
		run();
		close(item);
	}
</script>

<svelte:document onvisibilitychange={() => (pageHidden = document.hidden)} />

<div bind:this={speaker} class="sr-only" aria-live="polite" aria-atomic="true">{spoken}</div>

<!-- Its class never changes: the popover polyfill marks it open with one, which Svelte would take away. -->
<section
	bind:this={host}
	class="toaster"
	data-inside={(dialog && !layered) || undefined}
	popover="manual"
	aria-label={m.ui_notifications()}
	onpointerenter={() => (expanded = pointed = true)}
	onpointerleave={away}
	onmouseleave={away}
	onfocusin={(e) => {
		expanded = true;
		if (!host?.contains(e.relatedTarget as Node | null)) before = e.relatedTarget;
	}}
	onfocusout={(e) => {
		if (!host?.contains(e.relatedTarget as Node | null)) expanded = false;
	}}
>
	<ol
		class={['stack', { expanded, concealed: curtain.down }]}
		style:--front-h="{heights[toast.items[0]?.id] ?? 56}px"
		style:--over-foot="{lift}px"
	>
		{#each toast.items as item, index (item.id)}
			{@const Glyph = glyphs[item.tone]}
			{@const dragging = swipe?.id === item.id}
			<li
				class={['toast', item.tone, { behind: index > 0, hidden: index >= visible, dragging }]}
				style:z-index={toast.items.length - index}
				style:--y="{-offset(index)}px"
				style:--scale={expanded ? 1 : 1 - index * 0.05}
				style:--dx="{dragging ? swipe?.dx : 0}px"
				bind:offsetHeight={heights[item.id]}
				inert={index >= visible}
				out:leave={item.id}
				onoutroend={settle}
				onpointerdown={(e) => swipeStart(e, item.id)}
				onpointermove={swipeMove}
				onpointerup={swipeEnd}
				onpointercancel={swipeEnd}
				{@attach lifetime(item)}
			>
				{#if Glyph}<span class="glyph"><Glyph aria-hidden="true" /></span>{/if}
				<div class="text">
					<p class="message">{item.message}</p>
					{#if item.description}<p class="description">{item.description}</p>{/if}
				</div>
				{#if item.undo}
					{@const undo = item.undo}
					<Button variant="ghost" size="sm" onclick={() => act(item, undo)}>{m.ui_undo()}</Button>
				{:else if item.action}
					{@const action = item.action}
					<Button variant="ghost" size="sm" onclick={() => act(item, action.onclick)}>
						{action.label}
					</Button>
				{/if}
				<button class="close" type="button" aria-label={m.ui_dismiss()} onclick={() => close(item)}>
					<IconX aria-hidden="true" />
				</button>
			</li>
		{/each}
	</ol>
</section>

<style>
	.toaster {
		--rest: calc(var(--toast-offset, 16px) + var(--sheet-safe-bottom));
		position: fixed;
		inset: auto var(--vv-right) calc(var(--rest) + var(--vv-bottom)) var(--vv-left);
		margin: 0 auto;
		inline-size: min(380px, calc(100vw - 24px));
		overflow: visible;
		background: none;
		pointer-events: none;
	}

	/* At once, not as its toasts fade away. */
	.concealed {
		display: none;
	}

	@media (width >= 1024px) {
		.toaster {
			inset-inline: auto 24px;
			inset-block-end: 24px;
		}
	}

	/*
	 * Above the page's floating buttons (`--fab-top`, fabTop.ts), as far as the front message has room
	 * there. Moved by a transform: a page with buttons can follow one without, and nothing jumps.
	 */
	.stack {
		--over-fabs: calc(var(--fab-top, 0px) + 8px - var(--rest) - var(--vv-bottom));
		--room: calc(var(--vv-height) - var(--rest) - var(--front-h) - 8px);
		position: relative;
		margin: 0;
		padding: 0;
		list-style: none;
		transform: translateY(
			calc(-1 * max(0px, min(max(var(--over-fabs), var(--over-foot)), var(--room))))
		);
		transition: transform var(--toast-move, var(--dur-base)) var(--ease-out);
	}

	/*
	 * The page's tab bar and buttons are under the dialog. The bar comes back as a field loses the focus,
	 * to a toast's own button too, and would move the toast under the finger.
	 */
	:global(dialog) .toaster {
		--toast-offset: 16px;
	}

	:global(dialog) .stack {
		--over-fabs: 0px;
	}

	/*
	 * In a dialog that holds what is fixed in it and cuts off what is outside: at the foot of what it
	 * shows, also where it scrolls as a whole, and taking no room in it.
	 */
	.toaster[data-inside] {
		position: sticky;
		flex: none;
		align-self: center;
		inset: auto 0 calc(12px + var(--sheet-safe-bottom));
		inline-size: min(380px, 100% - 24px);
		block-size: 0;
	}

	.toaster[data-inside] .stack {
		position: absolute;
		inset: auto 0 0;
		transform: translateY(calc(-1 * var(--over-foot)));
	}

	@media (prefers-reduced-motion: reduce) {
		.stack {
			transition: none;
		}
	}

	.toast {
		position: absolute;
		inset: auto 0 0;
		display: flex;
		align-items: center;
		gap: 10px;
		min-block-size: 52px;
		padding: 8px 8px 8px 14px;
		border-radius: var(--r-md);
		background: var(--surface-raised);
		color: var(--text);
		box-shadow: var(--elev-3), var(--inner-light);
		pointer-events: auto;
		touch-action: var(--touch-swipe);
		transform: translateX(var(--dx)) translateY(var(--y)) scale(var(--scale));
		transform-origin: center bottom;
		transition:
			transform var(--toast-move, 400ms) var(--ease-out),
			opacity var(--toast-move, 400ms) var(--ease-out);
	}

	@starting-style {
		.toast {
			transform: translateY(calc(100% + 16px));
			opacity: 0;
		}
	}

	.toast:first-child {
		position: relative;
	}

	/* Collapsed, the cards behind take the front card's height so only their top edge shows. */
	.stack:not(.expanded) .behind {
		block-size: var(--front-h);
		overflow: hidden;
	}

	.stack:not(.expanded) .behind > * {
		opacity: 0;
	}

	.hidden {
		opacity: 0;
		pointer-events: none;
	}

	.dragging {
		transition: none;
	}

	.glyph {
		display: grid;
		color: var(--toast-icon, var(--text-muted));
	}

	.glyph :global(svg) {
		inline-size: var(--icon);
		block-size: var(--icon);
	}

	.success {
		--toast-icon: var(--success);
	}

	.info {
		--toast-icon: var(--info);
	}

	.warning {
		--toast-icon: var(--warning);
	}

	.danger {
		--toast-icon: var(--danger);
	}

	.text {
		flex: 1;
		min-inline-size: 0;
	}

	.message {
		font: var(--type-ui-strong);
	}

	.description {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.close {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		inline-size: 28px;
		block-size: 28px;
		border-radius: var(--r-pill);
		color: var(--icon-subtle);
	}

	.close :global(svg) {
		inline-size: 16px;
		block-size: 16px;
	}

	@media (hover: hover) {
		.close:hover {
			background: var(--state-hover);
			color: var(--text);
		}
	}
</style>
