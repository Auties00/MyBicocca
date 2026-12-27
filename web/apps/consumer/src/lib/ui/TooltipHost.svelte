<script lang="ts">
	import { isPopoverOpen } from '#lib/ui/popoverOpen.ts';
	import Kbd from './Kbd.svelte';
	import { roomIn, topHolder } from './topHolder.ts';
	import { tooltipId, tooltipState } from './tooltip.svelte.ts';
	import { tooltipAt } from './tooltipPlace.ts';

	let el = $state<HTMLElement>();
	let x = $state(0);
	let y = $state(0);
	/* No place found yet: no size, or no side clear of its control (`tooltipAt`). */
	let unplaced = $state(false);

	const gap = 8;
	const margin = 8;

	/* Without a layer of its own it would show under the dialog its button is in. */
	const layered = typeof CSS !== 'undefined' && CSS.supports('selector(:popover-open)');

	type Shown = NonNullable<typeof tooltipState.current>;

	function place(tip: HTMLElement, shown: Shown, holder: HTMLElement | undefined) {
		const room = roomIn(holder);
		const at = tooltipAt(
			shown.anchor.getBoundingClientRect(),
			tip.offsetWidth,
			tip.offsetHeight,
			room,
			shown.placement,
			gap,
			margin
		);
		unplaced = !at;
		if (!at) return;
		x = at.left - room.origin.x;
		y = at.top - room.origin.y;
	}

	/* Placed again once it has its size: a label measured before its text was laid out has none. */
	$effect(() => {
		if (!el) return;
		const tip = el;
		const resized = new ResizeObserver(() => {
			const shown = tooltipState.current;
			if (shown && isPopoverOpen(tip))
				place(tip, shown, layered ? undefined : topHolder(shown.anchor));
		});
		resized.observe(tip);
		return () => resized.disconnect();
	});

	$effect(() => {
		const shown = tooltipState.current;
		if (!el) return;
		if (!shown) {
			if (isPopoverOpen(el)) el.hidePopover();
			return;
		}
		const holder = layered ? undefined : topHolder(shown.anchor);
		if (holder && el.parentElement !== holder) holder.append(el);
		if (!isPopoverOpen(el)) {
			/* Throws while another popover is opening (a menu opened from the keyboard): skip this one. */
			try {
				el.showPopover();
			} catch {
				return;
			}
		}
		place(el, shown, holder);
	});
</script>

<svelte:window
	onscroll={() => {
		const shown = tooltipState.scrolled() ? tooltipState.current : null;
		if (el && shown) place(el, shown, layered ? undefined : topHolder(shown.anchor));
	}}
/>

<!-- A tooltip with nothing to say, fading out, is no tooltip: it has the role only while shown. -->
<div
	bind:this={el}
	id={tooltipId}
	class="tooltip"
	popover="manual"
	role={tooltipState.current ? 'tooltip' : undefined}
	style:transform="translate({x}px, {y}px)"
	style:visibility={unplaced ? 'hidden' : undefined}
>
	{#if tooltipState.current}
		<span>{tooltipState.current.text}</span>
		{#if tooltipState.current.shortcut}
			<Kbd keys={tooltipState.current.shortcut} tone="inverse" />
		{/if}
	{/if}
</div>

<style>
	.tooltip {
		position: fixed;
		inset: 0 auto auto 0;
		margin: 0;
		align-items: center;
		gap: 8px;
		max-inline-size: min(320px, calc(100vw - 16px));
		padding: 6px 10px;
		border-radius: var(--r-xs);
		background: light-dark(var(--g12), var(--g11));
		color: var(--g1);
		font: var(--type-label);
		letter-spacing: 0.01em;
		box-shadow: var(--elev-2);
		pointer-events: none;
		opacity: 0;
		transition:
			opacity var(--dur-fast) var(--ease-out),
			display var(--dur-fast) allow-discrete,
			overlay var(--dur-fast) allow-discrete;
	}

	.tooltip:popover-open {
		display: flex;
		opacity: 1;
	}

	@starting-style {
		.tooltip:popover-open {
			opacity: 0;
		}
	}
</style>
