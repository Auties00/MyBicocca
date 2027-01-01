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
	import { afterPress, followPresses } from './afterPress.ts';
	import { anchors, anchorsBadly } from './anchoring.ts';
	import { followMoves } from './followMoves.ts';
	import { holdStill, letGo } from './holdStill.ts';
	import { focusBackIfFallen } from './opener.ts';
	import { tabOut } from './tabOut.ts';
	import { tapOnlyCloses } from './tapBeside.ts';
	import { onTabLeft } from './tabLeft.ts';
	import { closeOnEscape, roomIn, topHolder, type Room } from './topHolder.ts';
	import { leavesWindow, sideWithRoom, squeezed, untransformed } from './windowRoom.ts';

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
	const anchored = anchors();
	/* Safari from 26 on: by hand, but where the browser's own placement would put it. */
	const inItsPlace = anchorsBadly();
	/* The placement on the other side, up or down, of the trigger. */
	const ACROSS: Record<PopoverPlacement, PopoverPlacement> = {
		'bottom-start': 'top-start',
		'bottom-end': 'top-end',
		'top-start': 'bottom-start',
		'top-end': 'bottom-end',
		'right-start': 'right-end',
		'right-end': 'right-start'
	};
	/* Without a top layer the polyfill leaves it in its place, under whatever is drawn after. */
	const layered = typeof CSS !== 'undefined' && CSS.supports('selector(:popover-open)');

	let surface = $state<HTMLElement>();
	/* The content is built on first open and kept: a row's menu costs nothing until it opens. */
	let built = $state(false);
	let opener: HTMLElement | null = null;
	let closedAt = -Infinity;
	/* Whether the focus was in it as it began to close (Escape), rather than gone elsewhere (a press). */
	let focusWasInside = false;
	/* In the window. */
	let x = $state<number>();
	let y = $state<number>();
	let origin = $state.raw<Room['origin']>({ x: 0, y: 0 });
	let byHand = $state(!anchored);
	/* On the other side of the trigger than `placement` says. */
	let turned = $state(false);
	const side = $derived(turned ? ACROSS[placement] : placement);

	/*
	 * None has been pressed where it is mounted open: an account menu that was a sheet a moment ago. And
	 * the one pressed may be gone with the menu still open: the app's bar brings another as it narrows.
	 */
	function button(): HTMLElement | null {
		const shows = (element: HTMLElement) => element.getBoundingClientRect().width > 0;
		if (opener && shows(opener)) return opener;
		const buttons = document.querySelectorAll<HTMLElement>(`[aria-controls="${CSS.escape(id)}"]`);
		return [...buttons].find(shows) ?? opener;
	}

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
		const source = opener;
		afterPress(event, () => showFrom(source));
	}

	function showFrom(source: HTMLElement | null) {
		if (!surface) return;
		const holder = layered ? undefined : topHolder(source);
		holder?.append(surface);
		letGo(surface);
		setSide(surface, false);
		setByHand(surface, !anchored);
		const room = roomIn(holder);
		origin = room.origin;
		if (holder) {
			surface.style.setProperty('--room-wide', `${room.right - room.left}px`);
			surface.style.setProperty('--room-high', `${room.bottom - room.top}px`);
		}
		const beside = button();
		if (!anchored && beside) place(beside);
		try {
			surface.showPopover(source ? { source } : undefined);
		} catch {
			surface.showPopover();
		}
		if (anchored && source) {
			/*
			 * Safari 26.5 leaves it under a button low in the window, whatever `position-try-order` says:
			 * the first of two entries showed, and nothing told of the second.
			 */
			if (squeezed(surface, source)) setSide(surface, true);
			/* In a zoomed page it takes the window for taller: the last entries were out of reach below. */
			if (leavesWindow(untransformed(surface))) {
				setByHand(surface, true);
				place(source);
			}
		}
		if (byHand) keepInside(surface, room);
		if (inItsPlace) placeBeside();
	}

	/* In the DOM at once, for what is measured next. */
	function setSide(box: HTMLElement, value: boolean) {
		turned = value;
		box.dataset.side = side;
	}

	function setByHand(box: HTMLElement, value: boolean) {
		byHand = value;
		box.classList.toggle('manual', value);
	}

	/* Without CSS anchor positioning, or where that fails: place it once from the trigger's box. */
	function place(source: HTMLElement) {
		if (!surface) return;
		const r = source.getBoundingClientRect();
		const gap = 6;
		const [edge, align] = side.split('-');
		if (edge === 'bottom') y = r.bottom + gap;
		else if (edge === 'top') y = r.top - gap;
		else y = align === 'start' ? r.top : r.bottom;
		if (edge === 'right') x = r.right + gap;
		else x = align === 'start' ? r.left : r.right;
	}

	/* What anchor positioning does by itself: back from an edge of its room it would cross. */
	function keepInside(box: HTMLElement, room: Room) {
		if (x === undefined || y === undefined) return;
		const margin = 8;
		const [edge, align] = side.split('-');
		const { offsetWidth: w, offsetHeight: h } = box;
		const left = edge !== 'right' && align === 'end' ? x - w : x;
		const top = edge === 'top' || (edge === 'right' && align === 'end') ? y - h : y;
		x += Math.max(room.left + margin, Math.min(left, room.right - w - margin)) - left;
		y += Math.max(room.top + margin, Math.min(top, room.bottom - h - margin)) - top;
	}

	/*
	 * What the browser's own placement does as well: on the side with more room, no higher than that,
	 * clear of the system's edges, and never over its trigger.
	 */
	function placeBeside() {
		const source = button();
		if (!surface || !source) return;
		const beside = source.getBoundingClientRect();
		/* Its part of the page is gone, and it with it. */
		if (!beside.width) return;
		const room = roomIn(undefined);
		origin = room.origin;
		/* As high as it would be with room for all of it: what it had scrolled to is lost by that. */
		const scrolled = surface.scrollTop;
		surface.style.removeProperty('--room-high');
		/* Beside its button it has the window's height, also if it stood above another a moment ago. */
		if (placement.startsWith('right')) setSide(surface, false);
		else {
			const above = placement.startsWith('top');
			/* The gap to the trigger and the margin to the edge. */
			const around = 6 + 8;
			const free = sideWithRoom(above, surface.offsetHeight + around, beside, room);
			setSide(surface, free.above !== above);
			surface.style.setProperty('--room-high', `${free.high - around + 16}px`);
		}
		surface.scrollTop = scrolled;
		place(source);
		keepInside(surface, room);
	}

	/* An anchored one follows its trigger by itself: as the page scrolls, and as an iPad is turned. */
	$effect(() => {
		if (open && inItsPlace) return followMoves(button, placeBeside);
	});

	$effect(followPresses);

	/* Moved to open, it is no longer where Svelte would find it to remove. */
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
		const out = tabOut(event, surface, button());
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

	/* Without close requests of its own, Escape would close the dialog it stands in as well. */
	$effect(() => {
		if (open && surface && !layered) return closeOnEscape(surface);
	});

	function onbeforetoggle(event: ToggleEvent) {
		if (event.newState !== 'closed' || !surface) return;
		focusWasInside = surface.contains(document.activeElement);
		if (!byHand) holdStill(surface);
	}

	function ontoggle(event: ToggleEvent) {
		open = event.newState === 'open';
		if (open && surface) onopen?.(surface);
		else {
			closedAt = performance.now();
			if (focusWasInside) restore();
		}
		focusWasInside = false;
	}

	/*
	 * Closing puts the focus back on what had it as it opened; in Safari, which does not focus a
	 * button that is clicked, that is the page or what holds the trigger (see focusFell): the trigger
	 * takes it, unless the focus has moved on.
	 */
	function restore() {
		const back = opener;
		requestAnimationFrame(() => focusBackIfFallen(back));
	}

	$effect(() => {
		if (!surface) return;
		const shown = isPopoverOpen(surface);
		if (open && !shown) {
			/* Opened from outside: build the content first, and show it once that has rendered. */
			if (built) showFrom(opener);
			else built = true;
		} else if (!open && shown) surface.hidePopover();
	});

	$effect(() => {
		if (open && surface) return tapOnlyCloses(surface);
	});

	$effect(() => {
		const shown = surface;
		if (open && shown) return onTabLeft(shown, () => shown.hidePopover());
	});

	const triggerProps: PopoverTriggerProps = $derived({
		onclick: toggle,
		'aria-expanded': open,
		'aria-controls': id,
		'aria-haspopup': kind,
		style: anchored ? `anchor-name: ${anchor}` : ''
	});
</script>

{@render trigger(triggerProps)}

<!--
	The wrapper stays where Svelte put it when the surface moves. No class of the surface may be part of
	a value that changes: Svelte then writes them all, without the one the polyfill keeps it open by.
-->
<div class="place">
	<div
		bind:this={surface}
		{id}
		class="popover"
		class:manual={byHand}
		data-side={side}
		popover="auto"
		role={kind === 'menu' ? 'presentation' : 'dialog'}
		aria-label={kind === 'menu' ? undefined : label}
		style:position-anchor={anchored ? anchor : undefined}
		style:inline-size={width}
		style:--x={x === undefined ? undefined : `${x - origin.x}px`}
		style:--y={y === undefined ? undefined : `${y - origin.y}px`}
		{onbeforetoggle}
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
		min-inline-size: min(220px, calc(var(--room-wide, 100vw) - 16px));
		max-inline-size: min(360px, calc(var(--room-wide, 100vw) - 16px));
		max-block-size: min(
			calc(var(--vv-height, 100dvh) - 32px - var(--safe-top) - var(--safe-bottom)),
			calc(var(--room-high, 100vh) - 16px)
		);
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
			/* Clear of the system's edge as well, whichever side it opens to. */
			max-block-size: min(
				calc(100dvh - 32px),
				calc(100% - 12px - max(var(--safe-top), var(--safe-bottom)))
			);
		}
	}

	/*
	 * Safari 26.0 and 26.1 cancel the opening transition of a box with `position-try-fallbacks` and
	 * leave it at its start: open, and invisible. They are the ones that anchor and do not know
	 * `position-visibility` (Safari 26.2, Chrome 125, Firefox 147): there it opens at once.
	 */
	@supports (position-area: block-end) and (not (position-visibility: always)) {
		.popover:not(.manual) {
			transition: none;
		}
	}

	[data-side='bottom-start'] {
		position-area: block-end span-inline-end;
	}

	[data-side='bottom-end'] {
		position-area: block-end span-inline-start;
		--origin: top right;
	}

	[data-side='top-start'] {
		position-area: block-start span-inline-end;
		--origin: bottom left;
		--from-y: 4px;
	}

	[data-side='top-end'] {
		position-area: block-start span-inline-start;
		--origin: bottom right;
		--from-y: 4px;
	}

	[data-side='right-start'] {
		position-area: inline-end span-block-end;
	}

	[data-side='right-end'] {
		position-area: inline-end span-block-start;
		--origin: bottom left;
		--from-y: 4px;
	}

	.manual {
		position-area: none;
		position-try-fallbacks: none;
		margin: 0;
		/* Not the room beside the place it had: it is measured before it gets its new one. */
		inline-size: max-content;
		inset: var(--y) auto auto var(--x);
	}

	.manual[data-side='bottom-end'],
	.manual[data-side='top-end'] {
		translate: -100% 0;
	}

	.manual[data-side='top-start'],
	.manual[data-side='top-end'],
	.manual[data-side='right-end'] {
		translate: var(--tx, 0) -100%;
	}

	.manual[data-side='top-end'] {
		--tx: -100%;
	}
</style>
