<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import { on } from 'svelte/events';
	import IconX from '~icons/ph/x';
	import { m } from '#lib/paraglide/messages.js';
	import IconButton from './IconButton.svelte';
	import { actionsFill, headingFills, textCutShort } from './lowDialog.ts';
	import { modal } from './modal.svelte.ts';
	import { noticeInSight } from './noticeInSight.ts';
	import { scrollStop } from './scrollStop.ts';
	import { phoneTurned } from './turnedPhone.svelte.ts';
	import { onViewportChange, pinchScale, shownHeight, zoomOverFit } from './viewport.ts';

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
		/**
		 * Its text must be read before its actions (an order with its allergens): where they would leave
		 * it only a few lines, they come after it and the whole dialog scrolls.
		 */
		readFirst?: boolean;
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
		readFirst = false,
		role = 'dialog',
		onclose,
		onclosed,
		returnFocus,
		id: givenId
	}: Props = $props();

	/** Whether the body scrolls, or the title and body together. */
	let bodyScrolls = $state(false);
	let contentScrolls = $state(false);

	const generated = $props.id();
	const id = $derived(givenId ?? generated);

	/** Less than this above the keyboard has no room for a field and for actions that stay in place. */
	const TINY = 140;
	/** Narrower than this, words and actions need the room of the margins: as the styles say of a page. */
	const NARROW = 260;

	/**
	 * Firefox before 125, told by what it does not know. 115 on Android could keep an old picture of what
	 * had scrolled above the keyboard: the PIN's dialog then showed its field twice and no title, until
	 * something else was drawn there. It takes two things to end that, and neither does alone: title and
	 * form go on scrolling together until the dialog closes (with room for all it looks the same), and
	 * what scrolls has a layer of its own (in the styles).
	 */
	const keepsPictures = () =>
		typeof CSS !== 'undefined' &&
		CSS.supports('-moz-appearance', 'none') &&
		!CSS.supports('content-visibility', 'auto');

	/*
	 * Where the dialog sits follows the visible area through `viewport.ts` (`--vv-top`, `--vv-bottom`,
	 * `--vv-left`, `--vv-right`, `--vv-height`), keyboard included. Here: the layout for what the keyboard leaves, the focused
	 * field kept in sight, and Firefox's zoom on a focused field, which `viewport.ts` leaves alone as it
	 * does any zoom.
	 */
	function fitViewport(dialog: HTMLDialogElement) {
		const viewport = window.visualViewport;
		if (!viewport) return;
		/** Where the last look found the field: what it scrolls in, its place and height there, the room there. */
		let found: { scroller: Element; at: number[] } | undefined;
		/**
		 * Brings the field in use back into view, but only once something about it is another than at the
		 * last look, by more than browsers round. Firefox also pans a page it enlarged: who had scrolled on
		 * to the actions, the field still in use, was scrolled back to it, and the button slipped from
		 * under the finger.
		 */
		const revealField = () => {
			const field = document.activeElement;
			if (
				!(field instanceof HTMLElement) ||
				!field.matches('input, textarea, [contenteditable]') ||
				!dialog.contains(field)
			)
				return;
			const scroller = dialog.hasAttribute('data-tiny')
				? dialog
				: field.closest<HTMLElement>(
						dialog.hasAttribute('data-head-scrolls') ? '.content' : '.body'
					);
			if (!scroller) return;
			const bounds = scroller.getBoundingClientRect();
			const rect = field.getBoundingClientRect();
			const at = [rect.top - bounds.top + scroller.scrollTop, rect.height, bounds.height];
			if (found?.scroller === scroller && found.at.every((was, i) => Math.abs(at[i] - was) <= 1))
				return;
			found = { scroller, at };
			if (rect.bottom > bounds.bottom) scroller.scrollTop += rect.bottom - bounds.bottom + 4;
			else if (rect.top < bounds.top) scroller.scrollTop += rect.top - bounds.top - 4;
		};
		const unfollow = () => {
			dialog.style.removeProperty('--visible-left');
			dialog.style.removeProperty('--visible-width');
			dialog.style.removeProperty('--visible-top');
			dialog.style.removeProperty('--visible-height');
			dialog.removeAttribute('data-zoomed');
			dialog.removeAttribute('data-narrow');
		};
		const release = () => {
			unfollow();
			dialog.removeAttribute('data-compact');
			dialog.removeAttribute('data-head-scrolls');
			dialog.removeAttribute('data-tiny');
		};
		const typing = () =>
			document.activeElement?.matches('input, textarea, [contenteditable]') === true &&
			dialog.contains(document.activeElement);
		let typed = false;
		let cutShort = false;
		const textScale = () =>
			parseFloat(getComputedStyle(dialog).getPropertyValue('--text-scale')) || 1;
		const head = dialog.querySelector<HTMLElement>('.head');
		const heading = dialog.querySelector<HTMLElement>('.heading');
		const foot = () => dialog.querySelector<HTMLElement>(':scope > .foot');
		let followed: number | undefined;
		/** Until when every zoom counts as Firefox's: it settles its own for 0.4 s after a turn. */
		let settling = 0;
		/**
		 * Until when a title is measured afresh at a size seen before: just upright again, Firefox on iOS 27.2
		 * gives the new size with the title still laid out as before, and what that made of it stayed.
		 */
		let turning = 0;
		/** How wide the screen was, in px of a page not enlarged: a turn changes it, no zoom does. */
		let screenWidth = 0;
		/** The zoom is the user's own: a turn leaves it so. */
		let left = false;
		let size = '';
		const together = keepsPictures();
		const update = () => {
			// A phone on its side: the dialog keeps what it had upright, as the page does, and goes on
			// following. The message that covers both holds the focus in it, at a zoom not the field's.
			if (untrack(() => phoneTurned.holding)) return;
			// Firefox enlarges a focused field as the keyboard opens and leaves the page so: follow it, also
			// once the focus has gone. Any other zoom is the user's own: the dialog stops
			// following and stays as the whole window has room for it.
			const zoomed = zoomOverFit() > 1;
			// Turned on its side, a tablet goes on showing the part of the desktop site it showed upright, now
			// enlarged, whether or not the focus is still in here: the actions were below the screen.
			const across = viewport.width * viewport.scale;
			if (screenWidth && !left && Math.abs(across / screenWidth - 1) > 0.05)
				settling = performance.now() + 1000;
			screenWidth = across;
			if (dialog.contains(document.activeElement) || performance.now() < settling)
				followed = viewport.scale;
			left = zoomed && viewport.scale !== followed;
			if (zoomed && !left) {
				dialog.style.setProperty('--visible-left', viewport.offsetLeft + 'px');
				dialog.style.setProperty('--visible-width', viewport.width + 'px');
				dialog.style.setProperty('--visible-top', viewport.offsetTop + 'px');
				dialog.style.setProperty('--visible-height', viewport.height + 'px');
				dialog.setAttribute('data-zoomed', '');
				// The page stays 320 px wide for the styles, whatever Firefox shows of it.
				dialog.toggleAttribute('data-narrow', viewport.width < NARROW);
			} else unfollow();
			// Enlarged on a narrow phone, the title alone wraps over most of the height.
			const zoom = left ? pinchScale() : 1;
			const height = Math.round(shownHeight() * zoom);
			const width = Math.round(viewport.width * zoom);
			const narrow = width < 280 && height < 640;
			const compact = height < 400 || narrow;
			dialog.toggleAttribute('data-compact', compact);
			// Measured in the compact layout, which the whole one scrolls in too.
			const actions = foot()?.offsetHeight ?? 0;
			// At the same size it only comes: its scrollbar can put the close button under the title, which
			// is wider and shorter then, and would take it away again, for ever.
			const now = `${width} ${height}`;
			const same = now === size;
			const had = same && dialog.hasAttribute('data-head-scrolls');
			const kept = had && performance.now() >= turning;
			size = now;
			const scrolls = dialog.toggleAttribute(
				'data-head-scrolls',
				compact ||
					kept ||
					(together && dialog.hasAttribute('data-head-scrolls')) ||
					headingFills(height, heading?.offsetHeight ?? 0, actions)
			);
			// Once, for the reason above.
			if (had && !scrolls) turning = 0;
			// Only ends while a field is typed in, and at that size after it: the press on an action takes the
			// focus, the keyboard goes a moment later, and the action must not move from under the finger.
			typed = typing() || (same && typed);
			cutShort =
				readFirst &&
				((same && cutShort) ||
					((cutShort || !typed) &&
						textCutShort(height, head?.offsetHeight ?? 0, actions, textScale())));
			dialog.toggleAttribute(
				'data-tiny',
				height < TINY || actionsFill(height, actions) || cutShort
			);
			revealField();
		};
		update();
		const stopFollowing = onViewportChange(update);
		// That comes with the next frame, and Firefox draws none for a second or more as the keyboard opens.
		const offResize = on(viewport, 'resize', update);
		let held = false;
		$effect(() => {
			if (phoneTurned.holding) {
				held = true;
				return;
			}
			if (held) turning = performance.now() + 2000;
			held = false;
			// Upright again, Firefox shows the page about as enlarged as before.
			if (dialog.hasAttribute('data-zoomed')) settling = performance.now() + 1000;
			untrack(update);
		});
		// Chrome 91 measures the old size in `update`: look again once the new one is laid out.
		const resized = new ResizeObserver(revealField);
		resized.observe(dialog);
		// Its text and actions change without one too: a second step has other words and adds "Back", an
		// error text its lines. In the next frame, since what follows may change their own width.
		let next = 0;
		const parts = new ResizeObserver(() => {
			cancelAnimationFrame(next);
			next = requestAnimationFrame(update);
		});
		for (const part of [heading, foot()]) if (part) parts.observe(part);
		// A scrollbar that comes or goes narrows the page without a resize of the viewport.
		const page = new ResizeObserver(update);
		page.observe(document.documentElement);
		// Another field, or this one once more.
		const focused = () => {
			found = undefined;
			revealField();
		};
		dialog.addEventListener('focusin', focused);
		return () => {
			stopFollowing();
			offResize();
			resized.disconnect();
			page.disconnect();
			parts.disconnect();
			cancelAnimationFrame(next);
			dialog.removeEventListener('focusin', focused);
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
	{@attach open ? noticeInSight : undefined}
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
	<div
		class={['content', { still: !contentScrolls }]}
		{@attach scrollStop(
			() => `${id}-title`,
			(now) => (contentScrolls = now)
		)}
	>
		<header class="head">
			<div class="heading">
				<h2 id="{id}-title" class="title">{title}</h2>
				{#if description}<p id="{id}-description" class="description">{description}</p>{/if}
			</div>
			{#if dismissible}
				<IconButton
					icon={IconX}
					label={m.ui_close()}
					onclick={() => {
						open = false;
						onclose?.();
					}}
				/>
			{/if}
		</header>
		{#if children}<div
				class={['body', { 'over-foot': footer, still: !bodyScrolls && !contentScrolls }]}
				{@attach scrollStop(
					() => `${id}-title`,
					(now) => (bodyScrolls = now)
				)}
			>
				{@render children()}
			</div>{/if}
	</div>
	{#if footer}<footer class={['foot', { lined: bodyScrolls || contentScrolls }]}>
			{@render footer()}
		</footer>{/if}
</dialog>

<style>
	.dialog {
		--w: 520px;
		position: fixed;
		inset: var(--vv-top) var(--vv-right) var(--vv-bottom) var(--vv-left);
		margin: auto;
		inline-size: min(100% - var(--vv-left) - var(--vv-right) - 32px, var(--w));
		block-size: fit-content;
		/* The home indicator's room, less what the keyboard covers of it: a phone on its side has none
		   to spare, and the actions covered the field. */
		max-block-size: min(
			var(--vv-height, 100dvh) - 32px - var(--safe-top) -
				max(0px, var(--safe-bottom) - var(--vv-bottom)),
			760px
		);
		border-radius: var(--r-xl);
		background: var(--surface-raised);
		color: var(--text);
		box-shadow: var(--elev-overlay), var(--inner-light);
		/* Here and not once open: it keeps its display until it has left, and nothing else of `[open]`. */
		flex-direction: column;
		overscroll-behavior: contain;
		opacity: 0;
		transform: translateY(6px) scale(0.97);
		transition:
			opacity 120ms var(--ease-out),
			transform 120ms var(--ease-out),
			overlay var(--dur-base) allow-discrete,
			display var(--dur-base) allow-discrete;
	}

	/* Firefox's zoom on a focused field, which viewport.ts leaves alone: the dialog keeps to it. */
	.dialog:global([data-zoomed]) {
		inset: var(--visible-top) calc(100% - var(--visible-width) - var(--visible-left))
			calc(100% - var(--visible-height) - var(--visible-top)) var(--visible-left);
		inline-size: min(var(--visible-width) - 32px, var(--w));
		max-block-size: min(var(--visible-height) - 32px, 760px);
	}

	/*
	 * Kept on a layer of its own once open, as it was while it faded in: centred at a fraction of a
	 * pixel, a dialog painted with the page once the transition ended, then again after a resize
	 * (a phone turned and back), drew its lower edge and buttons a pixel off from where it began.
	 */
	.dialog[open] {
		display: flex;
		opacity: 1;
		transform: none;
		will-change: transform;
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
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: flex-end;
		gap: 0 12px;
		padding: 18px 12px 0 24px;
	}

	.heading {
		/* The close button goes under a title it would leave no room for a word (a page at 300%). */
		flex: 1 1 min(6.5rem, 100%);
		min-inline-size: 0;
		display: grid;
		gap: 4px;
		padding-block-start: 6px;
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.description {
		min-inline-size: 0;
		color: var(--text-muted);
		font-size: 0.9375rem;
	}

	.body {
		/* A list's rows would be white on white. */
		--row-fill: var(--row-tint);
		/* Safari can resolve a zero flex basis before sizing the fit-content dialog. */
		flex: 1 1 auto;
		min-block-size: 0;
		overflow: auto;
		/*
		 * Its own, beside the dialog's and the page's (modal.svelte.ts): Firefox for Android asks only the
		 * scroller under the finger, and a swipe down reloaded the app and lost what was typed. One that
		 * no longer scrolls is held by `still` below.
		 */
		overscroll-behavior: contain;
		padding: 16px 24px 24px;
	}

	/* Its own Tab stop while it scrolls with only text in it (scrollStop): the body, or the title
	   and body together. */
	.body:focus-visible,
	.content:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	.foot {
		flex-shrink: 0;
		display: flex;
		flex-wrap: wrap-reverse;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 24px 24px;
	}

	/* Only while something of the body lies behind it. */
	.lined {
		box-shadow: 0 -1px 0 var(--hairline);
	}

	.over-foot {
		padding-block-end: 12px;
	}

	.content {
		display: contents;
	}

	.content:has(+ .foot) .head:only-child {
		padding-block-end: 8px;
	}

	/* Keep the actions fixed while the title and form can scroll together. */
	.dialog:global([data-head-scrolls]) .content {
		display: flex;
		flex-direction: column;
		min-block-size: 0;
		/* As the body's. */
		overscroll-behavior: contain;
		overflow: auto;
	}

	/* What scrolls as a whole stays a flex column, its parts at their full height: why, in Overlay. */
	.dialog:global([data-head-scrolls]) .content > :global(*),
	.dialog:global([data-tiny]) > :global(*),
	.dialog:global([data-tiny]) .content > :global(*) {
		flex: none;
	}

	.dialog:global([data-head-scrolls]) .body {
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
		/* Centred: the clock's room above, and as much below. */
		max-block-size: calc(
			var(--visible-height, var(--vv-height, 100dvh)) - 8px - 2 * var(--safe-top)
		);
		overflow: auto;
	}

	.dialog:global([data-tiny]) .content {
		overflow: visible;
	}

	/* The dialog scrolls then, from a swipe on its body too, which newer Chrome would hold back. */
	.dialog:global([data-tiny]) .body {
		overscroll-behavior: auto;
	}

	/*
	 * What has nothing to scroll takes no finger's drag. Firefox for Android, up to 144 at least, passes
	 * over the overscroll-behavior of a box that scrolled while the keyboard was up and fits again since:
	 * a swipe down on the PIN's dialog reloaded the app, on phones 400 and 444 px high (Firefox 115 and 128).
	 */
	.dialog:not(:global([data-tiny])),
	.dialog:not(:global([data-tiny])) .still {
		touch-action: var(--touch-still);
	}

	@media (width < 600px) {
		.foot > :global(*) {
			flex: 1 1 auto;
		}

		/* Two share the row equally; a label too long for its half takes a row of its own. */
		.foot > :global(.btn:first-child:nth-last-child(2)),
		.foot > :global(.btn:first-child:nth-last-child(2) + .btn) {
			flex: 1 1 calc(50% - 4px);
		}

		/* Large labels may wrap, so they would fit any half: they keep their own width, and go under each other. */
		:global(html[data-large-text]) .foot > :global(.btn:first-child:nth-last-child(2)),
		:global(html[data-large-text]) .foot > :global(.btn:first-child:nth-last-child(2) + .btn) {
			flex-basis: auto;
		}
	}

	/* A phone's page zoomed to 200% and 300%, 195 and 130 px wide: words and actions need the room. */
	@media (width < 260px) {
		.dialog:not(:global([data-zoomed])) {
			inline-size: min(100% - 16px, var(--w));
		}

		.head,
		.body,
		.foot {
			padding-inline: 12px;
		}
	}

	/* So does as narrow a part of a page that Firefox enlarged: "Annulla" at 200% broke in two. */
	.dialog:global([data-narrow]) {
		inline-size: min(var(--visible-width) - 16px, var(--w));
	}

	.dialog:global([data-narrow]) :is(.head, .body, .foot) {
		padding-inline: 12px;
	}

	/* Firefox before 125 could keep an old picture of what scrolls: `keepsPictures`. */
	@supports (-moz-appearance: none) and (not (content-visibility: auto)) {
		.body,
		.dialog:global([data-head-scrolls]) .content {
			will-change: transform;
		}

		/* Its line stays above that layer. */
		.foot {
			position: relative;
		}
	}
</style>
