<script lang="ts" module>
	import { isPopoverOpen } from '#lib/ui/popoverOpen.ts';
	export type PopoverPlacement =
		'bottom-start' | 'bottom-end' | 'top-start' | 'top-end' | 'right-start' | 'right-end';

	/** Spread these on the trigger element (a Button or a native button). */
	export interface PopoverTriggerProps {
		onclick: (event: MouseEvent) => void;
		'aria-expanded': boolean;
		'aria-controls': string;
		'aria-haspopup': 'menu' | 'dialog';
		style: string;
	}
</script>

<script lang="ts">
	import { flushSync, type Snippet } from 'svelte';
	import { tabOut } from './tabOut.ts';

	interface Props {
		/** Renders the opener; spread the given props on it. */
		trigger: Snippet<[PopoverTriggerProps]>;
		children: Snippet;
		open?: boolean;
		placement?: PopoverPlacement;
		/** Accessible name of the popover surface. */
		label?: string;
		/** menu: the content is a role=menu list (see Menu). */
		kind?: 'dialog' | 'menu';
		/** CSS width of the surface. */
		width?: string;
		/** After opening, with the surface element: move focus here. */
		onopen?: (surface: HTMLElement) => void;
	}

	let {
		trigger,
		children,
		open = $bindable(false),
		placement = 'bottom-start',
		label,
		kind = 'dialog',
		width,
		onopen
	}: Props = $props();

	const id = $props.id();
	const anchor = `--popover-${id}`;
	/* Chrome 125 to 128 anchor but call the placement inset-area: those are placed by hand. */
	const anchored =
		typeof CSS !== 'undefined' &&
		CSS.supports('anchor-name', '--a') &&
		CSS.supports('position-area', 'block-end');
	/* Without a top layer the polyfill leaves it in its place, under whatever is drawn after. */
	const layered = typeof CSS !== 'undefined' && CSS.supports('selector(:popover-open)');

	let surface = $state<HTMLElement>();
	/* The content is built on first open and kept: a row's menu costs nothing until it opens. */
	let built = $state(false);
	let opener: HTMLElement | null = null;
	let closedAt = 0;
	let x = $state<number>();
	let y = $state<number>();

	/* A click on the trigger first light-dismisses the open popover; don't reopen it right after. */
	const reopenGuard = 250;

	function toggle(event: MouseEvent) {
		if (!surface) return;
		if (!open && performance.now() - closedAt < reopenGuard) return;
		opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
		if (open) {
			surface.hidePopover();
			return;
		}
		/* In the DOM before it shows, for `onopen` to focus inside it. */
		if (!built) {
			built = true;
			flushSync();
		}
		showFrom(opener);
	}

	function showFrom(source: HTMLElement | null) {
		if (!surface) return;
		if (!layered) document.body.append(surface);
		if (!anchored && source) place(source);
		try {
			surface.showPopover(source ? { source } : undefined);
		} catch {
			surface.showPopover();
		}
		if (!anchored) keepInside(surface);
	}

	/* Without CSS anchor positioning: place it once from the trigger's box. */
	function place(source: HTMLElement) {
		if (!surface) return;
		const r = source.getBoundingClientRect();
		const gap = 6;
		const [side, align] = placement.split('-');
		if (side === 'bottom') y = r.bottom + gap;
		else if (side === 'top') y = r.top - gap;
		else y = align === 'start' ? r.top : r.bottom;
		if (side === 'right') x = r.right + gap;
		else x = align === 'start' ? r.left : r.right;
	}

	/* What anchor positioning does by itself: back from an edge of the window it would cross. */
	function keepInside(box: HTMLElement) {
		if (x === undefined || y === undefined) return;
		const margin = 8;
		const [side, align] = placement.split('-');
		const { offsetWidth: w, offsetHeight: h } = box;
		const left = side !== 'right' && align === 'end' ? x - w : x;
		const top = side === 'top' || (side === 'right' && align === 'end') ? y - h : y;
		x += Math.max(margin, Math.min(left, window.innerWidth - w - margin)) - left;
		y += Math.max(margin, Math.min(top, window.innerHeight - h - margin)) - top;
	}

	/* Moved to the page's end to open, it is no longer where Svelte would find it to remove. */
	$effect(() => {
		const moved = surface;
		return () => {
			if (!layered) moved?.remove();
		};
	});

	/* Tab past its first or last control closes it: the focus never sits outside it while it is open. */
	function keydown(event: KeyboardEvent) {
		if (!surface || !isPopoverOpen(surface)) return;
		/* A dialog opened from inside it keeps its own Tab. */
		const dialog = event.target instanceof Element ? event.target.closest('dialog') : null;
		if (dialog && surface.contains(dialog)) return;
		const anchor =
			opener ?? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(id)}"]`);
		const out = tabOut(event, surface, anchor);
		if (!out) return;
		event.preventDefault();
		/*
		 * Closed first, then moved: closing puts the focus back on the trigger, natively when it is
		 * still inside and always with the polyfill (Chrome 91 to 113, Safari 15.5 to 16), which
		 * would undo a move made before it.
		 */
		surface.hidePopover();
		out.to?.focus();
	}

	function ontoggle(event: ToggleEvent) {
		open = event.newState === 'open';
		if (open && surface) onopen?.(surface);
		else closedAt = performance.now();
	}

	/*
	 * An early popover fires its own events instead of `toggle`: `popovershow` and `popoverhide` in
	 * Chromium 109 drawn on a screen (the build the suite tests; headless it has no popover, so the
	 * polyfill's `toggle` comes). Unheard, the menu opened with nothing knowing it: the focus stayed
	 * on its button and the next press closed nothing. `popovershow` comes before the popover is
	 * drawn, when nothing in it takes the focus yet: heard a frame later.
	 */
	$effect(() => {
		const element = surface;
		if (!element) return;
		const shown = () =>
			requestAnimationFrame(() => {
				if (isPopoverOpen(element)) ontoggle({ newState: 'open' } as ToggleEvent);
			});
		/* Nor does it put the focus back on the trigger as the others do: where the closing left it in
		   the hidden popover or on nothing (Escape), it goes back; where a press took it elsewhere, it
		   stays there. */
		const hidden = () => {
			ontoggle({ newState: 'closed' } as ToggleEvent);
			const back = opener;
			requestAnimationFrame(() => {
				const active = document.activeElement;
				if (!back?.isConnected) return;
				if (!active || active === document.body || element.contains(active)) back.focus();
			});
		};
		element.addEventListener('popovershow', shown);
		element.addEventListener('popoverhide', hidden);
		return () => {
			element.removeEventListener('popovershow', shown);
			element.removeEventListener('popoverhide', hidden);
		};
	});

	$effect(() => {
		if (!surface) return;
		const shown = isPopoverOpen(surface);
		if (open && !shown) {
			/* Opened from outside: build the content first, and show it once that has rendered. */
			if (built) showFrom(opener);
			else built = true;
		} else if (!open && shown) surface.hidePopover();
	});

	const triggerProps: PopoverTriggerProps = $derived({
		onclick: toggle,
		'aria-expanded': open,
		'aria-controls': id,
		'aria-haspopup': kind,
		style: `anchor-name: ${anchor}`
	});
</script>

{@render trigger(triggerProps)}

<!-- The wrapper stays where Svelte put it when the surface moves. -->
<div class="place">
	<div
		bind:this={surface}
		{id}
		class={['popover', placement, { manual: !anchored }]}
		popover="auto"
		role={kind === 'menu' ? 'presentation' : 'dialog'}
		aria-label={kind === 'menu' ? undefined : label}
		style:position-anchor={anchor}
		style:inline-size={width}
		style:--x={x === undefined ? undefined : `${x}px`}
		style:--y={y === undefined ? undefined : `${y}px`}
		{ontoggle}
		onkeydown={keydown}
	>
		{#if built}{@render children()}{/if}
	</div>
</div>

<style>
	.place {
		display: contents;
	}

	.popover {
		position: fixed;
		inset: auto;
		margin: 6px;
		min-inline-size: 220px;
		max-inline-size: min(360px, calc(100vw - 16px));
		max-block-size: calc(var(--vv-height, 100dvh) - 32px - var(--safe-top) - var(--safe-bottom));
		overflow: auto;
		overscroll-behavior: contain;
		padding: 6px;
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		color: var(--text);
		box-shadow: var(--elev-3), var(--inner-light);
		position-try-fallbacks: flip-block, flip-inline;
		/* The side with more room, and no taller than that room: a menu above a player's bottom bar in a
		   low window would otherwise rise past the top of the screen, out of reach. It scrolls instead. */
		position-try-order: most-block-size;
		opacity: 0;
		transform: scale(0.97) translateY(var(--from-y, -4px));
		transform-origin: var(--origin, top left);
		transition:
			opacity 120ms var(--ease-out),
			transform 120ms var(--ease-out),
			overlay 120ms allow-discrete,
			display 120ms allow-discrete;
	}

	.popover:popover-open {
		opacity: 1;
		transform: none;
		transition-duration: 180ms;
		transition-timing-function: var(--ease-out-expo);
	}

	@starting-style {
		.popover:popover-open {
			opacity: 0;
			transform: scale(0.97) translateY(var(--from-y, -4px));
		}
	}

	@supports (position-area: block-end) {
		.popover:not(.manual) {
			max-block-size: min(calc(100dvh - 32px), calc(100% - 12px));
		}
	}

	.bottom-start {
		position-area: block-end span-inline-end;
	}

	.bottom-end {
		position-area: block-end span-inline-start;
		--origin: top right;
	}

	.top-start {
		position-area: block-start span-inline-end;
		--origin: bottom left;
		--from-y: 4px;
	}

	.top-end {
		position-area: block-start span-inline-start;
		--origin: bottom right;
		--from-y: 4px;
	}

	.right-start {
		position-area: inline-end span-block-end;
	}

	.right-end {
		position-area: inline-end span-block-start;
		--origin: bottom left;
		--from-y: 4px;
	}

	.manual {
		margin: 0;
		inset: var(--y) auto auto var(--x);
	}

	.manual.bottom-end,
	.manual.top-end {
		translate: -100% 0;
	}

	.manual.top-start,
	.manual.top-end,
	.manual.right-end {
		translate: var(--tx, 0) -100%;
	}

	.manual.top-end {
		--tx: -100%;
	}
</style>
