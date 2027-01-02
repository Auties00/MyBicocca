<script lang="ts">
	import { tick, untrack, type Snippet } from 'svelte';
	import IconX from '~icons/ph/x';
	import IconArrowLeft from '~icons/ph/arrow-left';
	import { m } from '#lib/paraglide/messages.js';
	import { keepFieldInSight } from './fieldInSight.ts';
	import IconButton from './IconButton.svelte';
	import { modal } from './modal.svelte.ts';
	import { noticeInSight } from './noticeInSight.ts';
	import { compact } from './media.ts';
	import { roomOverKeyboard, tooLow } from './pulledPage.ts';
	import { scrollStop } from './scrollStop.ts';
	import { onViewportChange, pinched, shownHeight, visiblePart } from './viewport.ts';
	import Pieces from './Pieces.svelte';

	interface Props {
		open: boolean;
		title: string;
		/** The title's own language, where it isn't the app's: a course's or an exam's name. */
		titleLang?: string;
		subtitle?: string;
		/** Pinned strip between the header and scrolling body (e.g. a career switcher). */
		subheader?: Snippet;
		children: Snippet;
		/** Sticky actions at the bottom. */
		footer?: Snippet;
		/** Icon buttons next to the close button. */
		actions?: Snippet;
		/** Presentation from 600 px up: a centred dialog, or a pane docked to the right edge. */
		wide?: 'dialog' | 'side';
		size?: 'sm' | 'md' | 'lg' | 'xl';
		/** Shows a back arrow, for a page pushed inside the overlay. */
		onback?: () => void;
		/** Which of its pages a window with several shows: a new one starts at its top, the focus on the window. */
		page?: string;
		dismissible?: boolean;
		/** Asked when the user dismisses it: false keeps it open, as over unsaved changes. */
		onbeforeclose?: () => boolean;
		/**
		 * The subheader and the body are built as it opens and go once it has left the screen: for content
		 * that is costly, or that starts anew each time. Without it they are always there.
		 */
		onlyWhileShown?: boolean;
		/** Show the sheet and backdrop immediately when opened. */
		instantEntrance?: boolean;
		/** Its address opens it, not a control: Back goes to the entry before, and that closes it. */
		ownEntry?: boolean;
		/** The user dismissed it (close button, Escape, outside click, drag down). */
		onclose?: () => void;
	}

	let {
		open = $bindable(),
		title,
		titleLang,
		subtitle,
		subheader,
		children,
		footer,
		actions,
		wide = 'dialog',
		size = 'md',
		onback,
		page,
		dismissible = true,
		onbeforeclose,
		onlyWhileShown = false,
		instantEntrance = false,
		ownEntry = false,
		onclose
	}: Props = $props();

	const id = $props.id();

	let sheet = $state<HTMLDialogElement>();
	let drag = $state(0);
	let dragging = $state(false);
	let closing = $state(false);
	/** Whether the body scrolls. */
	let scrolling = $state(false);
	let pointer: number | undefined;
	let startY = 0;
	let lastY = 0;
	let lastT = 0;
	let velocity = 0;

	/** Still on screen after it closed, while it slides or fades out. */
	let leaving = $state(false);
	const filled = $derived(!onlyWhileShown || open || leaving);

	$effect(() => {
		if (!onlyWhileShown) return;
		if (open) {
			leaving = true;
			return;
		}
		let reopened = false;
		/* After the update that closes the dialog, which starts its transitions. */
		void tick()
			.then(() => Promise.allSettled(sheet?.getAnimations().map(({ finished }) => finished) ?? []))
			.then(() => {
				if (!reopened) leaving = false;
			});
		return () => {
			reopened = true;
		};
	});

	let shownPage = untrack(() => page);
	$effect(() => {
		if (page === shownPage) return;
		shownPage = page;
		if (!open) return;
		void tick().then(() => {
			sheet?.querySelector<HTMLElement>(':scope > .body')?.scrollTo(0, 0);
			/*
			 * As a window that opens: its title is read, and Tab begins at its first control. Safari, which
			 * doesn't focus a pressed button, has the focus on the window already and Tab going on from the press.
			 */
			if (document.activeElement === sheet) sheet?.blur();
			sheet?.focus({ preventScroll: true });
		});
	});

	function dismiss() {
		open = false;
		onclose?.();
	}

	async function requestDismiss() {
		if (!open || !dismissible || closing) return;
		if (onbeforeclose?.() === false) {
			drag = 0;
			return;
		}
		const dialog = sheet;
		if (compact.current && dialog?.open) {
			// Keep the sheet and its content mounted until it slides offscreen.
			pointer = undefined;
			dragging = false;
			closing = true;
			await tick();
			const slide = dialog
				.getAnimations()
				.find(
					(animation) =>
						animation instanceof CSSTransition && animation.transitionProperty === 'transform'
				);
			await slide?.finished.catch(() => {});
			closing = false;
			drag = 0;
			if (sheet !== dialog || !dialog.open) return;
		}
		if (open) dismiss();
	}

	function pointerdown(event: PointerEvent) {
		if (!compact.current || !dismissible || closing || pointer !== undefined || event.button !== 0)
			return;
		if (pinched()) return;
		if (
			event.target instanceof Element &&
			event.target.closest('button, a, input, select, textarea')
		)
			return;
		pointer = event.pointerId;
		dragging = true;
		startY = lastY = event.clientY;
		lastT = event.timeStamp;
		velocity = 0;
		if (event.currentTarget instanceof Element)
			event.currentTarget.setPointerCapture(event.pointerId);
	}

	function pointermove(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		const dy = event.clientY - startY;
		/* Resist upward pulls: the sheet is already at full height. */
		drag = dy > 0 ? dy : -Math.min(24, Math.sqrt(-dy) * 2);
		const dt = event.timeStamp - lastT;
		if (dt > 0) velocity = (event.clientY - lastY) / dt;
		lastY = event.clientY;
		lastT = event.timeStamp;
	}

	function pointerup(event: PointerEvent) {
		if (event.pointerId !== pointer) return;
		pointer = undefined;
		dragging = false;
		const height = sheet?.offsetHeight ?? 1;
		const flick = drag > 24 && velocity > 0.5 && event.timeStamp - lastT < 100;
		if (event.type === 'pointerup' && (drag > height * 0.3 || flick)) void requestDismiss();
		else drag = 0;
	}

	/* On phones the header is the sheet's grip: drag it down to dismiss. */
	function draggable(header: HTMLElement) {
		header.addEventListener('pointerdown', pointerdown);
		header.addEventListener('pointermove', pointermove);
		header.addEventListener('pointerup', pointerup);
		header.addEventListener('pointercancel', pointerup);
		header.addEventListener('lostpointercapture', pointerup);
		return () => {
			header.removeEventListener('pointerdown', pointerdown);
			header.removeEventListener('pointermove', pointermove);
			header.removeEventListener('pointerup', pointerup);
			header.removeEventListener('pointercancel', pointerup);
			header.removeEventListener('lostpointercapture', pointerup);
		};
	}

	/*
	 * Where a pinned header and footer leave the body less than this (a phone on its side with its
	 * keyboard up: 119 px visible on an iPhone SE on iOS 18.6, CI run 51411820906), the actions fall
	 * below the keys. Then the whole dialog scrolls, header and actions with it. Judged by the room
	 * left for the body, not by the window alone: at a large text size the header and footer grow.
	 */
	const BODY_ROOM = 96;

	/** Marks the dialog `data-short` while its body would have less than BODY_ROOM, following it. */
	function short(dialog: HTMLDialogElement) {
		const pinned = () =>
			[
				...dialog.querySelectorAll<HTMLElement>(
					':scope > .head, :scope > .subheader, :scope > .foot'
				)
			]
				.map((part) => part.offsetHeight)
				.reduce((sum, height) => sum + height, 0);
		const room = roomOverKeyboard();
		const follow = () => {
			const { clientHeight, clientWidth } = document.documentElement;
			const height = shownHeight();
			const kept = room({
				height,
				top: visiblePart().offsetTop,
				windowHeight: clientHeight,
				windowWidth: clientWidth
			});
			/* 8 px kept free round it, as the short dialog's own height keeps. */
			const free = pinned() + 8;
			dialog.toggleAttribute('data-short', tooLow(kept - free, height - free, BODY_ROOM));
		};
		follow();
		const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(follow);
		/* The pinned parts as they come and go (a subheader of tabs that shows later), each followed. */
		const watch = () => {
			resize?.disconnect();
			for (const part of dialog.querySelectorAll(
				':scope > .head, :scope > .subheader, :scope > .foot'
			))
				resize?.observe(part);
			follow();
		};
		watch();
		const parts = new MutationObserver(watch);
		parts.observe(dialog, { childList: true });
		const stop = onViewportChange(follow);
		return () => {
			resize?.disconnect();
			parts.disconnect();
			stop();
		};
	}

	/* After `short`, which decides what scrolls: the body, or the dialog as a whole. */
	function fieldInSight(dialog: HTMLDialogElement) {
		return keepFieldInSight(dialog, () =>
			dialog.hasAttribute('data-short')
				? dialog
				: dialog.querySelector<HTMLElement>(':scope > .body')
		);
	}
</script>

<dialog
	bind:this={sheet}
	{@attach short}
	{@attach fieldInSight}
	{@attach open ? noticeInSight : undefined}
	class={[
		'overlay',
		`wide-${wide}`,
		size,
		{ dragging, closing, footless: !footer, 'instant-entrance': instantEntrance }
	]}
	aria-labelledby="{id}-title"
	aria-describedby={subtitle ? `${id}-subtitle` : undefined}
	inert={closing}
	style:--drag="{drag}px"
	{@attach modal({
		open: () => open,
		dismissible: () => dismissible,
		requestClose: requestDismiss,
		close: dismiss,
		bottomAnchored: () => compact.current,
		ownEntry: () => ownEntry
	})}
>
	<header class={['head', { 'has-back': !!onback }]} {@attach draggable}>
		<span class="handle" aria-hidden="true"></span>
		{#if onback}
			<IconButton icon={IconArrowLeft} label={m.ui_back()} onclick={onback} />
		{/if}
		<div class="heading">
			<h2 id="{id}-title" class="title" lang={titleLang}>{title}</h2>
			{#if subtitle}<p id="{id}-subtitle" class="subtitle"><Pieces parts={subtitle} /></p>{/if}
		</div>
		<div class="actions">
			{#if actions}{@render actions()}{/if}
			{#if dismissible}
				<IconButton icon={IconX} label={m.ui_close()} onclick={requestDismiss} />
			{/if}
		</div>
	</header>
	{#if subheader && filled}<div class="subheader">{@render subheader()}</div>{/if}
	<div
		class={['body', { 'over-foot': footer, still: !scrolling }]}
		{@attach scrollStop(
			() => `${id}-title`,
			(now) => (scrolling = now)
		)}
	>
		{#if filled}{@render children()}{/if}
	</div>
	{#if footer}<footer class={['foot', { lined: scrolling }]}>{@render footer()}</footer>{/if}
</dialog>

<style>
	.overlay {
		--w: 560px;
		position: fixed;
		/* Here and not once open: it keeps its display until it has left, and nothing else of `[open]`. */
		flex-direction: column;
		margin: 0;
		background: var(--surface-raised);
		color: var(--text);
		box-shadow:
			0 0 0 1px light-dark(transparent, var(--hairline-strong)),
			var(--elev-overlay),
			var(--inner-light);
		overscroll-behavior: contain;
	}

	.overlay[open] {
		display: flex;
	}

	/*
	 * An open modal dialog scrolls by the browser's own style. The body is the scroller: what leaks out
	 * of it (the badge's 3D card, in perspective) must not scroll the dialog and take its header away.
	 * Before Safari 16 there is no clip: hidden keeps a finger from scrolling it.
	 */
	.overlay[open]:not([data-short]) {
		overflow: hidden;
		overflow: clip;
	}

	.overlay::backdrop {
		/* Before Chrome 122 and Safari 17.4 a backdrop inherits no variables. */
		background: var(--scrim, rgb(0 0 0 / 0.4));
		opacity: 0;
		transition:
			opacity var(--dur-slow) var(--ease-out),
			overlay var(--dur-slow) allow-discrete,
			display var(--dur-slow) allow-discrete;
	}

	.overlay[open]:not(.closing)::backdrop {
		opacity: 1;
	}

	@starting-style {
		.overlay[open]:not(.closing, .instant-entrance)::backdrop {
			opacity: 0;
		}
	}

	.sm {
		--w: 420px;
	}

	.lg {
		--w: 760px;
	}

	.xl {
		--w: 980px;
	}

	.head {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 0 8px;
		padding: 18px 12px 12px 24px;
		user-select: none;
	}

	.has-back {
		padding-inline-start: 12px;
	}

	.handle {
		display: none;
		position: absolute;
		inset-block-start: 8px;
		inset-inline-start: 50%;
		inline-size: 36px;
		block-size: 4px;
		margin-inline-start: -18px;
		border-radius: var(--r-pill);
		background: var(--g8);
	}

	.heading {
		/* The buttons go under a title they would leave no room for a word (a page at 200%). */
		flex: 1 1 min(6.5rem, 100%);
		display: grid;
		gap: 2px;
		min-inline-size: 0;
		padding-block: 6px;
	}

	/* Between two buttons a word has room for longer: Close stays beside it. */
	.has-back .heading {
		flex-basis: min(5.5rem, 100%);
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-m);
		letter-spacing: var(--track-title-m);
	}

	.subtitle {
		min-inline-size: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		justify-content: flex-end;
		gap: 4px;
		margin-inline-start: auto;
	}

	.head:has(+ .subheader) {
		padding-block-end: 8px;
	}

	.subheader {
		display: flex;
		align-items: center;
		min-inline-size: 0;
		padding: 2px 24px 14px;
		box-shadow: 0 1px 0 var(--hairline);
	}

	.body {
		/* A list's rows would be white on white. */
		--row-fill: var(--row-tint);
		/* As in Dialog: Safari resolves a zero basis before it sizes the fit-content sheet, and kept
		   nothing of the body but what the header covered. */
		flex: 1 1 auto;
		min-block-size: 0;
		overflow: auto;
		/* As in Dialog: Firefox's pull-to-refresh asks only the scroller under the finger. */
		overscroll-behavior: contain;
		padding: 4px 24px 24px;
		scrollbar-width: thin;
		/*
		 * Nothing drawn in it reaches outside it: the badge's 3D card, in perspective, otherwise leaks
		 * out, and Safari before 16, which has no overflow: clip on the dialog (hidden there), scrolls
		 * the dialog to it on Tab and carries the header away (24 px in WebKit at 667x375). What is
		 * fixed inside it is in the top layer (menus, dialogs) or moved out (the popover polyfill).
		 */
		contain: paint;
	}

	/* As in Dialog: Firefox's pull-to-refresh over what scrolled once and has nothing to scroll now. */
	.overlay:not([data-short]) .still {
		touch-action: var(--touch-still);
	}

	/* Its own Tab stop while it scrolls with only text in it (scrollStop). */
	.body:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: -2px;
	}

	.over-foot {
		padding-block-end: 12px;
	}

	.subheader + .body {
		padding-block-start: 16px;
	}

	.foot {
		display: flex;
		flex-wrap: wrap-reverse;
		align-items: center;
		justify-content: flex-end;
		gap: 8px;
		padding: 12px 24px 24px;
	}

	/* Only while something of the body lies behind it. */
	.lined {
		box-shadow: 0 -1px 0 var(--hairline);
	}

	/* Compact: a bottom sheet that follows the finger. */
	@media (width < 600px) {
		.overlay {
			inset: auto var(--vv-right) var(--dialog-vv-bottom, var(--vv-bottom)) var(--vv-left);
			inline-size: calc(100% - var(--vv-left) - var(--vv-right));
			max-inline-size: 100%;
			/* The visible height already leaves out what is above it (--vv-top). */
			max-block-size: calc(var(--vv-height, 100dvh) - var(--safe-top) - 20px);
			border-radius: var(--r-xl) var(--r-xl) 0 0;
			transform: translateY(100%);
			transition:
				transform var(--dur-sheet) var(--ease-sheet),
				overlay var(--dur-sheet) allow-discrete,
				display var(--dur-sheet) allow-discrete;
		}

		.overlay[open] {
			transform: translateY(var(--drag));
		}

		/*
		 * Firefox up to 160 on Android paints what is fixed only as far down as the page was seen with
		 * its toolbar out. Once that folds, a sheet ends lower: what stands wholly below, as the words
		 * on its button, was gone as the sheet came to rest. What may move is painted whole.
		 */
		@supports (-moz-appearance: none) {
			.overlay[open] {
				will-change: transform;
			}
		}

		.overlay.closing[open] {
			transform: translateY(100%);
		}

		.overlay.closing::backdrop {
			transition-duration: var(--dur-sheet);
		}

		@starting-style {
			.overlay[open]:not(.instant-entrance) {
				transform: translateY(100%);
			}
		}

		.dragging {
			transition: none;
		}

		.head {
			padding-block-start: 22px;
			padding-inline: calc(16px + var(--safe-left)) calc(12px + var(--safe-right));
			touch-action: var(--touch-grip);
			cursor: grab;
		}

		.head.has-back {
			padding-inline-start: calc(12px + var(--safe-left));
		}

		.subheader {
			padding: 2px calc(16px + var(--safe-right)) 12px calc(16px + var(--safe-left));
		}

		.body {
			padding-inline: calc(16px + var(--safe-left)) calc(16px + var(--safe-right));
		}

		.foot {
			padding-inline: calc(16px + var(--safe-left)) calc(16px + var(--safe-right));
		}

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

		/* It has nothing to scroll: a finger drawn over it would pull the page behind the sheet, on
		   iOS with the keyboard up as far as past its end. */
		.overlay:not([data-short]) .foot {
			touch-action: var(--touch-grip);
		}

		.dragging .head {
			cursor: grabbing;
		}

		.handle {
			display: block;
		}

		.footless .body,
		.foot {
			padding-block-end: calc(16px + var(--dialog-safe-bottom, var(--sheet-safe-bottom)));
		}
	}

	@media (width >= 600px) {
		.wide-dialog {
			/* The home indicator's room, less what the keyboard covers of it. */
			--free-bottom: max(0px, var(--safe-bottom) - var(--vv-bottom));
			inset: var(--vv-top) var(--vv-right) var(--vv-bottom) var(--vv-left);
			margin: auto;
			inline-size: min(100% - var(--vv-left) - var(--vv-right) - 48px, var(--w));
			block-size: fit-content;
			/* Its margins give way on a visible height too small for them (a phone on its side, its
			   keyboard up): half of it stays the dialog's. */
			max-block-size: min(
				max(
					var(--vv-height, 100dvh) - 48px - var(--safe-top) - var(--free-bottom),
					var(--vv-height, 100dvh) / 2
				),
				800px
			);
			border-radius: var(--r-xl);
			opacity: 0;
			transform: translateY(8px) scale(0.97);
			transition:
				opacity 140ms var(--ease-out),
				transform 140ms var(--ease-out),
				overlay var(--dur-slow) allow-discrete,
				display var(--dur-slow) allow-discrete;
		}

		.wide-dialog.xl {
			max-block-size: max(
				var(--vv-height, 100dvh) - 40px - var(--safe-top) - var(--free-bottom),
				var(--vv-height, 100dvh) / 2
			);
		}

		.wide-dialog[open] {
			opacity: 1;
			transform: none;
			transition-duration: var(--dur-slow);
			transition-timing-function: var(--ease-out-expo);
		}

		@starting-style {
			.wide-dialog[open] {
				opacity: 0;
				transform: translateY(8px) scale(0.97);
			}
		}

		.wide-side {
			--w: 440px;
			inset: calc(8px + var(--viewport-inset-top)) calc(8px + var(--safe-right) + var(--vv-right))
				calc(8px + var(--vv-bottom) + var(--sheet-safe-bottom)) auto;
			inline-size: min(100% - var(--vv-left) - var(--vv-right) - 16px, var(--w));
			block-size: auto;
			max-block-size: none;
			border-radius: var(--r-xl);
			transform: translateX(calc(100% + 16px));
			transition:
				transform var(--dur-sheet) var(--ease-sheet),
				overlay var(--dur-sheet) allow-discrete,
				display var(--dur-sheet) allow-discrete;
		}

		.wide-side.lg {
			--w: 560px;
		}

		.wide-side[open] {
			transform: none;
		}

		@starting-style {
			.wide-side[open] {
				transform: translateX(calc(100% + 16px));
			}
		}
	}

	/*
	 * Too little room for the body under a pinned header and footer (BODY_ROOM): the whole dialog is the scroller, so
	 * the title, the fields, the actions and the way out are each reached by scrolling inside it.
	 * It stays a flex column, its parts at their full height: from flex to block, Safari's engine kept the
	 * body a while as low as it had been squeezed, and drew the actions over the form.
	 */
	.overlay[open]:global([data-short]) {
		overflow-y: auto;
		max-block-size: calc(var(--vv-height, 100dvh) - 8px);
	}

	.overlay:global([data-short]) > :global(*) {
		flex: none;
	}

	.overlay:global([data-short]) .body {
		overflow: visible;
		contain: none;
	}

	/*
	 * Firefox 115 to 122 on Android could leave an old picture of what scrolls in here on the screen. On a
	 * layer of its own it is painted anew. From 125 on Firefox knows `content-visibility`; 128 drew it right.
	 */
	@supports (-moz-appearance: none) and (not (content-visibility: auto)) {
		.body {
			will-change: transform;
		}
	}
</style>
