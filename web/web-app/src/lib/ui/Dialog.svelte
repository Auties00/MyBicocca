<script lang="ts">
	import type { Snippet } from 'svelte';
	import IconX from '~icons/ph/x';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from './IconButton.svelte';
	import { modal } from './modal.svelte.ts';

	interface Props {
		open: boolean;
		title: string;
		description?: string;
		children?: Snippet;
		/** Actions, right-aligned (stacked on narrow screens). Put the primary action last. */
		footer?: Snippet;
		size?: 'sm' | 'md' | 'lg';
		/** false while something must not be interrupted: no Escape, no outside click, no close button. */
		dismissible?: boolean;
		/** alertdialog for confirmations that interrupt the user. */
		role?: 'dialog' | 'alertdialog';
		/** The user dismissed it (close button, Escape, outside click); not called when `open` is set to false. */
		onclose?: () => void;
		/** It has closed, whatever closed it (also `open` set to false). */
		onclosed?: () => void;
		/**
		 * Where focus goes once it has closed, if the element that opened it is gone (a deleted
		 * post, an Enrol button replaced by a link) and focus would fall to the page.
		 */
		returnFocus?: () => HTMLElement | null | undefined;
		/** Base of its ids: the title is `{id}-title`, the description `{id}-description`. */
		id?: string;
	}

	let {
		open = $bindable(),
		title,
		description,
		children,
		footer,
		size = 'md',
		dismissible = true,
		role = 'dialog',
		onclose,
		onclosed,
		returnFocus,
		id: givenId
	}: Props = $props();

	const generated = $props.id();
	const id = $derived(givenId ?? generated);

	/** Less than this above the keyboard has no room for a field and for actions that stay in place. */
	const TINY = 140;

	// The software keyboard can shrink and pan the visual viewport while dvh stays unchanged.
	function fitViewport(dialog: HTMLDialogElement) {
		const viewport = window.visualViewport;
		if (!viewport) return;
		const revealField = () => {
			const field = document.activeElement;
			if (
				!(field instanceof HTMLElement) ||
				!field.matches('input, textarea, [contenteditable]') ||
				!dialog.contains(field)
			)
				return;
			const scroller =
				viewport.height < TINY
					? dialog
					: field.closest<HTMLElement>(dialog.hasAttribute('data-compact') ? '.content' : '.body');
			if (!scroller) return;
			const bounds = scroller.getBoundingClientRect();
			const rect = field.getBoundingClientRect();
			if (rect.bottom > bounds.bottom) scroller.scrollTop += rect.bottom - bounds.bottom + 4;
			else if (rect.top < bounds.top) scroller.scrollTop += rect.top - bounds.top - 4;
		};
		const release = () => {
			dialog.style.removeProperty('--visible-left');
			dialog.style.removeProperty('--visible-width');
			dialog.style.removeProperty('--visible-top');
			dialog.style.removeProperty('--visible-height');
			dialog.removeAttribute('data-compact');
			dialog.removeAttribute('data-tiny');
		};
		let followed: number | undefined;
		const update = () => {
			// Firefox enlarges a focused field as the keyboard opens and leaves the page so: follow it, also
			// once the focus has gone. Any other zoom is the user's, who pans over the whole page: what was
			// followed before no longer holds, least of all once the device has turned.
			const zoomed =
				viewport.scale !== 1 && viewport.width < document.documentElement.clientWidth - 1;
			if (dialog.contains(document.activeElement)) followed = viewport.scale;
			else if (zoomed && viewport.scale !== followed) {
				release();
				return;
			}
			dialog.style.setProperty('--visible-left', viewport.offsetLeft + 'px');
			dialog.style.setProperty('--visible-width', viewport.width + 'px');
			dialog.style.setProperty('--visible-top', viewport.offsetTop + 'px');
			dialog.style.setProperty('--visible-height', viewport.height + 'px');
			// Enlarged on a narrow phone, the title alone wraps over most of the height.
			const narrow = viewport.width < 280 && viewport.height < 640;
			dialog.toggleAttribute('data-compact', viewport.height < 400 || narrow);
			dialog.toggleAttribute('data-tiny', viewport.height < TINY);
			revealField();
		};
		update();
		// Chrome 91 measures the old size in `update`: look again once the new one is laid out.
		const resized = new ResizeObserver(revealField);
		resized.observe(dialog);
		// A scrollbar that comes or goes narrows the page without a resize of the viewport.
		const page = new ResizeObserver(update);
		page.observe(document.documentElement);
		dialog.addEventListener('focusin', revealField);
		viewport.addEventListener('resize', update);
		viewport.addEventListener('scroll', update);
		// Safari 15 turned with the keyboard up pans the page to the field without a viewport event: on
		// WebKit, while a field of the dialog has the focus (the keyboard is up), a visible area that
		// moved unheard is followed all the same.
		let seen = '';
		let watch: ReturnType<typeof setInterval> | undefined;
		const look = () => {
			const now = [viewport.offsetLeft, viewport.offsetTop, viewport.width, viewport.height].join();
			if (now !== seen) {
				seen = now;
				update();
			}
		};
		const isField = (target: EventTarget | null) =>
			target instanceof HTMLElement &&
			target.matches('input, textarea, [contenteditable]') &&
			dialog.contains(target);
		const stopWatching = () => {
			clearInterval(watch);
			watch = undefined;
		};
		const watchField = (event: FocusEvent) => {
			if (watch === undefined && isField(event.target)) watch = setInterval(look, 250);
		};
		const leaveField = (event: FocusEvent) => {
			if (!isField(event.relatedTarget)) stopWatching();
		};
		const webkit = navigator.vendor.startsWith('Apple');
		if (webkit) {
			dialog.addEventListener('focusin', watchField);
			dialog.addEventListener('focusout', leaveField);
			if (isField(document.activeElement)) watch = setInterval(look, 250);
		}
		return () => {
			resized.disconnect();
			page.disconnect();
			dialog.removeEventListener('focusin', revealField);
			viewport.removeEventListener('resize', update);
			viewport.removeEventListener('scroll', update);
			if (webkit) {
				dialog.removeEventListener('focusin', watchField);
				dialog.removeEventListener('focusout', leaveField);
			}
			stopWatching();
			release();
		};
	}

	function closed() {
		onclosed?.();
		if (!returnFocus) return;
		/* After the updates the closing set off, which may be what removes the opener. */
		requestAnimationFrame(() => {
			/* Still on a button of the closed (fading) dialog, or already fallen to the page. */
			const active = document.activeElement;
			const kept = active && active !== document.body && !active.closest('dialog:not([open])');
			if (!kept) returnFocus?.()?.focus();
		});
	}
</script>

<dialog
	class={['dialog', size]}
	{role}
	aria-labelledby="{id}-title"
	aria-describedby={description ? `${id}-description` : undefined}
	{@attach open ? fitViewport : undefined}
	{@attach modal({
		open: () => open,
		dismissible: () => dismissible,
		close: () => {
			open = false;
			onclose?.();
		},
		closed
	})}
>
	<div class="content">
		<header class="head">
			<div class="heading">
				<h2 id="{id}-title" class="title">{title}</h2>
				{#if description}<p id="{id}-description" class="description">{description}</p>{/if}
			</div>
			{#if dismissible}
				<IconButton
					icon={IconX}
					label={m.ui_close()}
					size="sm"
					onclick={() => {
						open = false;
						onclose?.();
					}}
				/>
			{/if}
		</header>
		{#if children}<div class="body">{@render children()}</div>{/if}
	</div>
	{#if footer}<footer class="foot">{@render footer()}</footer>{/if}
</dialog>

<style>
	.dialog {
		--w: 520px;
		position: fixed;
		inset: 0;
		left: var(--visible-left, 0px);
		right: calc(100% - var(--visible-width, 100%) - var(--visible-left, 0px));
		top: var(--visible-top, 0px);
		bottom: calc(100% - var(--visible-height, 100%) - var(--visible-top, 0px));
		margin: auto;
		inline-size: min(var(--visible-width, 100%) - 32px, var(--w));
		block-size: fit-content;
		max-block-size: min(var(--visible-height, 100vh) - 32px, 760px);
		border-radius: var(--r-xl);
		background: var(--surface-raised);
		color: var(--text);
		box-shadow: var(--elev-overlay), var(--inner-light);
		overscroll-behavior: contain;
		opacity: 0;
		transform: translateY(6px) scale(0.97);
		transition:
			opacity 120ms var(--ease-out),
			transform 120ms var(--ease-out),
			overlay var(--dur-base) allow-discrete,
			display var(--dur-base) allow-discrete;
	}

	.dialog[open] {
		display: flex;
		flex-direction: column;
		opacity: 1;
		transform: none;
		transition-duration: var(--dur-base);
		transition-timing-function: var(--ease-out-expo);
	}

	@starting-style {
		.dialog[open] {
			opacity: 0;
			transform: translateY(6px) scale(0.97);
		}
	}

	.dialog::backdrop {
		/* Before Chrome 122 and Safari 17.4 a backdrop inherits no variables. */
		background: var(--scrim, rgb(0 0 0 / 0.4));
		opacity: 0;
		transition:
			opacity var(--dur-base) var(--ease-out),
			overlay var(--dur-base) allow-discrete,
			display var(--dur-base) allow-discrete;
	}

	.dialog[open]::backdrop {
		opacity: 1;
	}

	@starting-style {
		.dialog[open]::backdrop {
			opacity: 0;
		}
	}

	.sm {
		--w: 420px;
	}

	.lg {
		--w: 720px;
	}

	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
		padding: 22px 16px 0 24px;
	}

	.heading {
		display: grid;
		gap: 6px;
		padding-block-start: 2px;
	}

	.title {
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.description {
		color: var(--text-muted);
		font-size: 0.9375rem;
	}

	.body {
		/* Safari can resolve a zero flex basis before sizing the fit-content dialog. */
		flex: 1 1 auto;
		min-block-size: 0;
		overflow: auto;
		padding: 16px 24px 24px;
	}

	.foot {
		flex-shrink: 0;
		display: flex;
		flex-wrap: wrap-reverse;
		justify-content: flex-end;
		gap: 8px;
		padding: 0 24px 24px;
	}

	.content {
		display: contents;
	}

	.content:has(+ .foot) .head:only-child {
		padding-block-end: 20px;
	}

	/* Keep the actions fixed while the title and form can scroll together. */
	.dialog:global([data-compact]) .content {
		display: block;
		min-block-size: 0;
		overflow: auto;
	}

	.dialog:global([data-compact]) .body {
		overflow: visible;
	}

	.dialog:global([data-compact]) .head,
	.dialog:global([data-compact]) .body,
	.dialog:global([data-compact]) .foot {
		padding-block: 4px;
	}

	/*
	 * A small phone on its side leaves under a hundred pixels above the keyboard: actions that stay in
	 * place would fill them and hide what is typed. Everything scrolls, to the very edges.
	 */
	.dialog:global([data-tiny]) {
		display: block;
		max-block-size: calc(var(--visible-height, 100vh) - 8px);
		overflow: auto;
	}

	.dialog:global([data-tiny]) .content {
		overflow: visible;
	}

	@media (width < 600px) {
		.foot > :global(*) {
			flex: 1 1 auto;
		}
	}
</style>
