<script lang="ts">
	import { untrack } from 'svelte';
	import { on } from 'svelte/events';
	import { setFabTop } from './fabTop.ts';
	import {
		iconPlace,
		labelFits,
		labelFitsBeside,
		labelReaches,
		moved,
		placeByBar,
		type IconPlace,
		type TextPlace
	} from './labelRoom.ts';
	import { expanded } from './media.ts';
	import { overPage } from './overPage.ts';
	import type { PopoverTriggerProps } from './Popover.svelte';
	import { onBarsUnpinned, onTabBar, shellBars } from './shellBars.ts';
	import { tooltip } from './tooltip.svelte.ts';
	import { internalHref, type Href, type Icon } from './types.ts';

	/** The trigger props a `Menu` hands its trigger, for a button that opens one. */
	interface Props extends Partial<Omit<PopoverTriggerProps, 'onclick'>> {
		/** The page's main action; from 1024 px up the page shows it in its header instead. */
		label: string;
		icon: Icon;
		href?: Href;
		onclick?: (event: MouseEvent) => void;
		/** Keyboard shortcut, as `aria-keyshortcuts` spells it. */
		shortcut?: string;
		/** A second action, smaller and icon-only, stacked above the main one. */
		secondary?: boolean;
		/** Why the action can't be taken here: the button stays in place, greyed and inert. */
		unavailable?: string;
		/** Shows a subtle status dot on the corner (e.g. hidden calendars). */
		flagged?: boolean;
		/** Extra screen-reader text announced while `flagged` is true. */
		flaggedHint?: string;
		/** Fades and scales the button out (0 = full, 1 = hidden), e.g. under an expanding sheet. */
		fade?: number;
		/** Reserves space below scrolling content so the button never covers the last row. */
		spacer?: boolean;
		/**
		 * Text that does not scroll away from under the button: where the label would reach over it, the
		 * button shows its icon alone.
		 */
		clearOf?: TextPlace;
		/** Where the icon alone stands, for text that cannot stand beside it either; read with `clearOf`. */
		iconAt?: IconPlace;
	}

	let {
		label,
		icon: FabIcon,
		href,
		onclick,
		shortcut,
		secondary = false,
		unavailable,
		flagged = false,
		flaggedHint,
		fade = 0,
		spacer = true,
		clearOf,
		iconAt = $bindable(),
		...trigger
	}: Props = $props();

	const link = $derived(internalHref(href));
	/** Down the page the button folds to its icon, out of the reader's way; back up, it unfolds. */
	let scrolledDown = $state(false);
	let tight = $state(false);
	/** In a low window it stands beside the tab bar instead of above it. */
	let beside = $state(false);
	/** It has found its place: until then it takes it at once, not seen folding as the page opens. */
	let settled = $state(false);
	const folded = $derived(secondary || scrolledDown || tight);
	const hidden = $derived(fade >= 0.9);
	const accessibleLabel = $derived(
		folded ? (flagged && flaggedHint ? `${label} · ${flaggedHint}` : label) : undefined
	);
	const fadeStyle = $derived(
		fade > 0 ? `opacity:${1 - fade};--fab-scale:${1 - fade * 0.2}` : undefined
	);

	function foldOnScroll() {
		let last = window.scrollY;
		return on(
			window,
			'scroll',
			() => {
				const y = window.scrollY;
				if (Math.abs(y - last) < 8) return;
				scrolledDown = y > last && y > 0;
				last = y;
			},
			{ passive: true }
		);
	}

	/** Told on only where it moved: `clearOf` may be made from it, and a new one measures again. */
	let place: IconPlace | undefined;

	/** The label shows only where the window holds it, and where it leaves `clearOf` free. */
	function keepClear(button: HTMLElement) {
		const main = secondary
			? (button.parentElement?.querySelector<HTMLElement>('.fab:not(.secondary)') ?? button)
			: button;
		let bar: HTMLElement | undefined;
		const look = (text?: TextPlace) => {
			const { tabs } = shellBars();
			if (tabs && tabs !== bar) {
				if (bar) resized.unobserve(bar);
				resized.observe((bar = tabs));
			}
			const by = placeByBar(main);
			beside = by === 'beside';
			tight =
				by === 'crowded' ||
				!labelFits(button) ||
				(beside && !labelFitsBeside(button)) ||
				(!!text && labelReaches(button, text));
			const now = iconPlace(button);
			if (moved(place, now)) iconAt = place = now;
			setFabTop(button);
		};
		const update = () => look(untrack(() => clearOf));
		// On the next frame: folding changes the button's own size, which is not to be done while sizes
		// are being told, or browsers report it as an error of the page.
		let frame = 0;
		const resized = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(update);
		});
		resized.observe(button);
		const offs = [on(window, 'resize', update), onBarsUnpinned(update), onTabBar(update)];
		$effect(() => {
			// Once it stands there, its place is told on.
			void beside;
			look(clearOf);
		});
		// Once its place is drawn, a frame later.
		let settling = requestAnimationFrame(() => {
			settling = requestAnimationFrame(() => (settled = true));
		});
		return () => {
			cancelAnimationFrame(frame);
			cancelAnimationFrame(settling);
			resized.disconnect();
			offs.forEach((off) => off());
			setFabTop(button, true);
		};
	}
</script>

{#snippet content()}
	<FabIcon aria-hidden="true" />
	<span class="label" aria-hidden={folded}>{label}</span>
	{#if !folded && flagged && flaggedHint}<span class="sr-only">, {flaggedHint}</span>{/if}
{/snippet}

{#if !expanded.current}
	{#if spacer}
		<!-- Room under the last row, so the button never covers it. -->
		<div class={['space', { second: secondary }]} aria-hidden="true"></div>
	{/if}
	{#if unavailable !== undefined}
		<button
			type="button"
			class={[
				'fab',
				'unavailable',
				{ folded, beside, settled, secondary, flagged, faded: fade > 0, hidden }
			]}
			style={fadeStyle}
			aria-disabled="true"
			aria-hidden={hidden || undefined}
			aria-label={accessibleLabel}
			{@attach tooltip(unavailable)}
			{@attach secondary ? undefined : foldOnScroll}
			{@attach overPage}
			{@attach keepClear}>{@render content()}</button
		>
	{:else if link}
		<a
			class={['fab', { folded, beside, settled, secondary, flagged, faded: fade > 0, hidden }]}
			style={fadeStyle}
			href={link}
			aria-hidden={hidden || undefined}
			aria-label={accessibleLabel}
			aria-keyshortcuts={shortcut}
			tabindex={hidden ? -1 : undefined}
			{onclick}
			{@attach secondary ? undefined : foldOnScroll}
			{@attach overPage}
			{@attach keepClear}>{@render content()}</a
		>
	{:else}
		<button
			{...trigger}
			type="button"
			class={['fab', { folded, beside, settled, secondary, flagged, faded: fade > 0, hidden }]}
			style={fadeStyle}
			aria-hidden={hidden || undefined}
			aria-label={accessibleLabel}
			aria-keyshortcuts={shortcut}
			tabindex={hidden ? -1 : undefined}
			{onclick}
			{@attach secondary ? undefined : foldOnScroll}
			{@attach overPage}
			{@attach keepClear}>{@render content()}</button
		>
	{/if}
{/if}

<style>
	.space {
		block-size: var(--control-h-lg);
	}

	/* The page's own padding is room enough for the smaller one, but where text is enlarged. */
	.space.second {
		display: none;
		block-size: var(--control-h);
	}

	.fab {
		--fab-icon: calc(20px * var(--icon-scale));
		--fab-gap: 8px;
		--fab-end: 20px;
		--fab-bottom: max(var(--gutter), calc(var(--shell-inset-bottom) + 16px));
		position: fixed;
		inset-inline-end: calc(var(--gutter) + var(--safe-right));
		inset-block-end: var(--fab-bottom);
		z-index: var(--z-nav);
		display: inline-flex;
		align-items: center;
		block-size: var(--control-h-lg);
		min-inline-size: var(--control-h-lg);
		padding-inline: calc((var(--control-h-lg) - var(--fab-icon)) / 2) var(--fab-end);
		border-radius: var(--r-md);
		background: var(--accent);
		color: var(--on-accent);
		box-shadow:
			inset 0 1px 0 light-dark(oklch(100% 0 0 / 0.16), oklch(100% 0 0 / 0.22)),
			0 0 0 1px light-dark(oklch(0% 0 0 / 0.06), oklch(0% 0 0 / 0.38)),
			0 4px 10px -2px color-mix(in oklch, var(--shadow-color) 24%, transparent),
			0 14px 30px -10px color-mix(in oklch, var(--shadow-color) 36%, transparent);
		font: var(--type-ui-strong);
		text-decoration: none;
		white-space: nowrap;
		touch-action: manipulation;
		transform-origin: bottom right;
		transition:
			padding var(--dur-base) var(--ease-out),
			background-color var(--dur-fast) var(--ease-out),
			transform var(--dur-spring) var(--spring-pop);
	}

	.fab.faded {
		transform: scale(var(--fab-scale, 1));
		transition: none;
	}

	.fab.hidden {
		pointer-events: none;
	}

	/* Subtle indicator dot on the corner while some feeds are hidden. */
	.fab.flagged::after {
		content: '';
		position: absolute;
		inset-block-start: -3px;
		inset-inline-end: -3px;
		inline-size: 11px;
		block-size: 11px;
		border-radius: var(--r-pill);
		background: var(--accent);
		box-shadow: 0 0 0 2px var(--bg);
		pointer-events: none;
	}

	.fab :global(svg) {
		flex: none;
		inline-size: var(--fab-icon);
		block-size: var(--fab-icon);
	}

	.label {
		overflow: hidden;
		max-inline-size: 16em;
		padding-inline-start: var(--fab-gap);
		transition:
			max-inline-size var(--dur-base) var(--ease-out),
			padding var(--dur-base) var(--ease-out),
			opacity var(--dur-fast) var(--ease-out);
	}

	.folded {
		padding-inline-end: calc((var(--control-h-lg) - var(--fab-icon)) / 2);
	}

	.fab:not(.settled),
	.fab:not(.settled) .label {
		transition: none;
	}

	/* Level with the tab bar (`placeByBar`). */
	.beside {
		--fab-bottom: calc(
			var(--chrome-bottom) + max(10px, var(--safe-bottom)) +
				(var(--tabbar-h) - var(--control-h-lg)) / 2
		);
	}

	/* Above the main button, on the same edge: the page's second action. */
	.secondary {
		--fab-size: var(--control-h);
		inset-block-end: calc(var(--fab-bottom) + var(--control-h-lg) + 12px);
		block-size: var(--fab-size);
		min-inline-size: var(--fab-size);
		padding-inline: calc((var(--fab-size) - var(--fab-icon)) / 2);
		background: var(--container);
		color: var(--on-container);
		box-shadow:
			0 0 0 1px light-dark(transparent, var(--hairline-strong)),
			var(--elev-2),
			var(--inner-light);
	}

	@media (hover: hover) {
		.secondary:hover {
			background: var(--container-hover);
		}
	}

	.folded .label {
		max-inline-size: 0;
		padding-inline-start: 0;
		opacity: 0;
	}

	@media (hover: hover) {
		.fab:hover {
			background: var(--accent-hover);
		}
	}

	.unavailable,
	.unavailable:hover {
		background: color-mix(in oklch, var(--text) 12%, var(--surface));
		color: color-mix(in oklch, var(--text) 45%, transparent);
		box-shadow: var(--elev-1);
		cursor: not-allowed;
	}

	.fab:not(.unavailable, .faded):active {
		transform: scale(0.96);
		transition-duration: var(--dur-base), var(--dur-fast), var(--dur-instant);
	}

	.fab:focus-visible {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}

	/*
	 * In a window too low for the shell's bars (AppShell) it would cover half of what is left: it
	 * stands after the page's content, as the tab bar does.
	 */
	:global(html[data-bars-unpinned]) .fab {
		position: relative;
		inset: auto;
		display: flex;
		flex: none;
		align-self: flex-end;
		justify-self: end;
		inline-size: fit-content;
		margin-inline-start: auto;
	}

	:global(html[data-bars-unpinned] [data-page-fill]) .fab {
		margin: var(--sp-3) var(--gutter) var(--sp-4) auto;
	}

	:global(html[data-bars-unpinned]) .space {
		display: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.fab,
		.label {
			transition: none;
		}
	}

	:global(html[data-large-text]) .space.second {
		display: block;
	}

	/* Never wider than a phone. */
	:global(html[data-large-text]) .fab {
		font-size: min(0.875rem, 6.4vw);
	}
</style>
