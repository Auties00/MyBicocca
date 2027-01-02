<script lang="ts">
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import { primaryDestinations, type DestinationId } from '#lib/ui/destinations.ts';
	import { getPageChrome } from '#lib/ui/pageChrome.svelte.ts';
	import { activeDestination } from './nav.ts';
	import { shownPath } from './pending.svelte.ts';
	import { reselectDestination } from './reselect.ts';
	import { keepCurrentDestination } from './tabMemory.svelte.ts';
	import { fitNames } from './tabNames.ts';

	interface Props {
		destinationHref: (id: DestinationId) => string;
		/** In a window too low for it (AppShell): at the page's end, not over it. */
		unpinned?: boolean;
	}

	let { destinationHref, unpinned = false }: Props = $props();

	const active = $derived(activeDestination(page.url.pathname));
	/* A tap is answered at once: the destination being loaded already shows as current. */
	const shown = $derived(activeDestination(shownPath()));
	const index = $derived(primaryDestinations.findIndex((d) => d.id === shown));
	const reselect = reselectDestination(getPageChrome());
</script>

<nav
	class={['tabbar', { unpinned }]}
	{@attach fitNames}
	aria-label={m.shell_nav_label()}
	style:--index={Math.max(0, index)}
	style:--tab-count={primaryDestinations.length}
	data-shell-tabbar
>
	<span class={['indicator', { hidden: index < 0 }]} aria-hidden="true"></span>
	{#each primaryDestinations as destination (destination.id)}
		{@const current = destination.id === shown}
		<!-- eslint-disable svelte/no-navigation-without-resolve -- a resolved shell path or the URL last shown -->
		<a
			class={['tab', { current }]}
			href={destinationHref(destination.id)}
			data-shell-destination
			onclick={destination.id === active ? reselect : keepCurrentDestination}
			aria-current={destination.id === active ? 'page' : undefined}
		>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
			<span class="icon" aria-hidden="true">
				<destination.icon class="regular" />
				<destination.iconActive class="filled" />
			</span>
			<span class="label" data-tab-name>{destination.label()}</span>
		</a>
	{/each}
</nav>

<style>
	.tabbar {
		/* Its labels are limited too. */
		--icon-scale: 1;
		--icon-top: 8px;
		--icon-h: 30px;
		--bar-pad: 4px;
		position: fixed;
		inset-inline: 0;
		inset-block-end: 0;
		z-index: var(--z-nav);
		display: grid;
		grid-template-columns: repeat(var(--tab-count), minmax(0, 1fr));
		inline-size: max-content;
		min-inline-size: min(calc(64px * var(--tab-count) + 8px), 100% - 20px);
		max-inline-size: calc(100% - 20px);
		block-size: var(--tabbar-h);
		margin-inline: auto;
		/* Its gap to the screen's edge, or to the page's end. */
		margin-block-end: calc(var(--chrome-bottom) + max(10px, var(--safe-bottom)));
		padding-inline: var(--bar-pad);
		border-radius: var(--r-xl);
		background: var(--veil-raised);
		-webkit-backdrop-filter: var(--veil-filter);
		backdrop-filter: var(--veil-filter);
		box-shadow: var(--elev-3), var(--inner-light);
		view-transition-name: shell-tabbar;
	}

	.unpinned {
		position: relative;
	}

	.indicator {
		position: absolute;
		inset-block-start: var(--icon-top);
		inset-inline-start: var(--bar-pad);
		inline-size: calc((100% - 2 * var(--bar-pad)) / var(--tab-count));
		block-size: var(--icon-h);
		transform: translateX(calc(var(--index) * 100%));
		transition:
			transform var(--dur-spring) var(--spring-standard),
			opacity var(--dur-fast) var(--ease-out);
		pointer-events: none;
	}

	.indicator::before {
		content: '';
		position: absolute;
		inset-block: 0;
		inset-inline: max(0px, (100% - 56px) / 2);
		border-radius: var(--r-pill);
		background: var(--container);
	}

	.hidden {
		opacity: 0;
	}

	.tab {
		position: relative;
		display: grid;
		justify-items: center;
		align-content: start;
		gap: 3px;
		padding-block-start: var(--icon-top);
		padding-inline: 6px;
		color: var(--text-muted);
		font: 600 0.6875rem / 1.2 var(--font-ui);
		letter-spacing: 0.01em;
		text-decoration: none;
		touch-action: manipulation;
		-webkit-user-select: none;
		user-select: none;
	}

	.tab:focus-visible {
		outline-offset: -4px;
		border-radius: var(--r-lg);
	}

	.icon {
		display: grid;
		place-items: center;
		block-size: var(--icon-h);
		transition: transform var(--dur-spring) var(--spring-pop);
	}

	.icon :global(svg) {
		grid-area: 1 / 1;
		inline-size: 22px;
		block-size: 22px;
		transition: opacity 120ms var(--ease-out);
	}

	.icon :global(.filled),
	.current .icon :global(.regular) {
		opacity: 0;
	}

	.current .icon :global(.filled) {
		opacity: 1;
	}

	.tab:active .icon {
		transform: scale(0.88);
		transition-duration: var(--dur-instant);
	}

	.current {
		color: var(--text);
	}

	.current .icon {
		color: var(--on-container);
	}

	.label {
		max-inline-size: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/*
	 * In a window too narrow for the names (a phone's page zoomed to 150%), a step at a time, as far as
	 * they need to stand whole (`fitNames`): first the room the bar and the tabs keep free.
	 */
	.tabbar:global([data-names]) {
		--bar-pad: 2px;
		inline-size: calc(100% - 8px);
		max-inline-size: none;
	}

	.tabbar:global([data-names]) .tab {
		padding-inline: 2px;
	}

	/* Then each tab as wide as its own name asks, the mark of the current one drawn by its icon. */
	.tabbar:global([data-names~='packed']) {
		grid-template-columns: repeat(var(--tab-count), auto);
	}

	.tabbar:global([data-names~='packed']) .tab {
		padding-inline: 3px;
	}

	.tabbar:global([data-names~='packed']) .indicator {
		display: none;
	}

	.tabbar:global([data-names~='packed']) .icon {
		position: relative;
		justify-self: stretch;
	}

	.tabbar:global([data-names~='packed']) .icon :global(svg) {
		position: relative;
	}

	.tabbar:global([data-names~='packed']) .current .icon::before {
		content: '';
		position: absolute;
		inset-block: 0;
		inset-inline: max(0px, (100% - 56px) / 2);
		border-radius: var(--r-pill);
		background: var(--container);
	}

	/* Then narrower letters, never smaller ones. */
	.tabbar:global([data-names~='narrow']) .tab {
		font-stretch: 87.5%;
		letter-spacing: 0;
	}

	.tabbar:global([data-names~='narrowest']) .tab {
		font-stretch: 75%;
		letter-spacing: 0;
	}

	/* At last the icons alone, all four: the names are not seen, still read out. */
	.tabbar:global([data-names~='icons']) {
		--icon-top: calc((var(--tabbar-h) - var(--icon-h)) / 2);
	}

	.tabbar:global([data-names~='icons']) .label {
		opacity: 0;
	}

	@media print {
		.tabbar {
			display: none;
		}
	}

	/* Tab names stop where the longest still fits, as iOS leaves its own tab bars at one size. */
	:global(html[data-large-text]) .tab {
		padding-inline: 2px;
		font-size: min(0.6875rem, max(11px, 3.6vw), 16px);
	}
</style>
