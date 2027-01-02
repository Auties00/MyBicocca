<script lang="ts">
	import IconBell from '~icons/ph/bell-simple';
	import IconBellRinging from '~icons/ph/bell-simple-ringing';
	import IconArrowRight from '~icons/ph/arrow-right';
	import IconCloudWarning from '~icons/ph/cloud-warning';
	import { now } from '#lib/data/clock.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { shellHref } from '#lib/shell/nav.ts';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import type { DeadlinesQuery } from '../deadlines.svelte.ts';
	import { staleLine, streamList, summaryParts, summaryRoom } from '../labels.ts';

	interface Props {
		deadlines: DeadlinesQuery;
		/** banner: the hub's pinned strip; nav: the slimmer card atop the services list. */
		variant?: 'banner' | 'nav';
		/** The deadlines page is open. */
		current?: boolean;
	}

	let { deadlines, variant = 'banner', current = false }: Props = $props();

	/** Nothing to show, or an empty list that can't vouch for the sources it lacks. */
	const failed = $derived(
		deadlines.status === 'error' || (deadlines.data?.length === 0 && !deadlines.complete)
	);
	const parts = $derived(
		summaryParts({
			status: deadlines.status,
			complete: deadlines.complete,
			deadlines: deadlines.data
		})
	);
	/** What the figures can't vouch for: a source that never loaded, or a refresh that failed. */
	const caveat = $derived.by(() => {
		if (failed || deadlines.data === undefined) return undefined;
		if (deadlines.missing.length > 0)
			return {
				label: m.services_card_partial(),
				hint: m.services_deadlines_partial({ sources: streamList(deadlines.missing) })
			};
		if (deadlines.stale && deadlines.updatedAt !== undefined)
			return {
				label: m.services_card_stale(),
				hint: staleLine(deadlines.updatedAt, now.current)
			};
		return undefined;
	});
	const urgent = $derived((deadlines.summary?.urgent ?? 0) > 0);
	const Glyph = $derived(failed ? IconCloudWarning : urgent ? IconBellRinging : IconBell);
</script>

{#snippet phrases(of: string[])}
	{#each of as part, index (index)}
		{#if index > 0}<span class="separator" aria-hidden="true">&nbsp;·</span>{/if}
		<span class="part">{part}</span>
	{/each}
{/snippet}

<a
	class={['card', variant, { current, urgent }]}
	href={shellHref('services/deadlines')}
	aria-current={current ? 'page' : undefined}
>
	<span class="tile" aria-hidden="true"><Glyph /></span>
	<span class="text">
		<!-- The caveat sits beside the title, so the card keeps its height; under it where both don't fit. -->
		<span class="head">
			<span class="title">{m.shell_service_deadlines()}</span>
			{#if caveat}
				<span class="caveat" {@attach tooltip(caveat.hint)}>
					<IconCloudWarning aria-hidden="true" />
					<span class={{ 'sr-only': variant === 'nav' }}>{caveat.label}</span>
				</span>
			{/if}
		</span>
		<span class="lines">
			<span class="line" aria-live="polite">{@render phrases(parts)}</span>
			<!--
				The place of the summary while it loads. In a phone's large text it took four lines where
				"Caricamento…" had one, and pushed the services down by 85 px as it came.
				With nothing due it takes fewer lines, and the services move up instead: the rarer of the two.
			-->
			{#if deadlines.status === 'pending'}
				<span class="line room" aria-hidden="true">{@render phrases(summaryRoom(now.current))}</span
				>
			{/if}
		</span>
	</span>
	{#if variant === 'banner'}
		<span class="go" aria-hidden="true"><IconArrowRight /></span>
	{/if}
</a>

<style>
	.card {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 14px;
		padding: 16px 16px 16px 14px;
		border-radius: var(--r-xl);
		background: var(--container);
		color: var(--on-container);
		box-shadow: var(--inner-light);
		text-decoration: none;
		touch-action: manipulation;
		-webkit-tap-highlight-color: transparent;
		transition:
			transform var(--dur-spring) var(--spring-pop),
			background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.card:hover {
			background: var(--container-hover);
			transition-duration: var(--dur-spring), 0s;
		}
	}

	.card:active {
		transform: scale(0.985);
		transition-duration: var(--dur-instant);
	}

	.tile {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		inline-size: 44px;
		block-size: 44px;
		border-radius: 15px;
		background: color-mix(in oklch, currentColor 11%, transparent);
	}

	.tile :global(svg) {
		inline-size: 24px;
		block-size: 24px;
	}

	.urgent .tile {
		background: var(--accent);
		color: var(--on-accent);
	}

	/* Under the tile where the room beside it holds no word: a phone's page zoomed to 300%. */
	.text {
		display: grid;
		flex: 1 1 min(6rem, 140px);
		gap: 1px;
		min-inline-size: 0;
	}

	/* As wide as the title at the least, whatever the text size: it is 5.3rem, and one word. */
	.banner .text {
		flex-basis: 6rem;
	}

	.head {
		display: flex;
		align-items: center;
		gap: 8px;
		min-inline-size: 0;
	}

	.banner .head {
		flex-wrap: wrap;
		row-gap: 2px;
	}

	.title {
		min-inline-size: 0;
		font: var(--type-title-s);
		font-size: 1.1875rem;
		letter-spacing: -0.015em;
	}

	.caveat {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		flex-shrink: 0;
		min-block-size: 20px;
		padding: 0 7px 0 5px;
		border-radius: var(--r-xs);
		background: var(--warning-container);
		color: var(--on-warning-container);
		font: 600 0.75rem / 1 var(--font-ui);
		white-space: nowrap;
	}

	.caveat :global(svg) {
		inline-size: 14px;
		block-size: 14px;
	}

	/* Both in one cell: it is as high as the taller. */
	.lines {
		display: grid;
	}

	.lines > .line {
		grid-area: 1 / 1;
		min-inline-size: 0;
	}

	.room {
		visibility: hidden;
	}

	.line {
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
		opacity: 0.86;
		text-wrap: pretty;
	}

	.go {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		inline-size: 36px;
		block-size: 36px;
		border-radius: var(--r-pill);
		background: color-mix(in oklch, currentColor 11%, transparent);
		transition: transform var(--dur-spring) var(--spring-pop);
	}

	.go :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	@media (hover: hover) {
		.card:hover .go {
			transform: translateX(2px);
		}
	}

	/* On the narrowest phones the arrow gives its room to the summary, which then fits one line. */
	@container page (width < 340px) {
		.go {
			display: none;
		}
	}

	/* The same where there are no container queries: at 195px it stood on a line of its own. */
	@media (width < 340px) {
		.go {
			display: none;
		}
	}

	/* So it does on any phone with enlarged text: beside it the title broke inside the word. */
	@media (width < 600px) {
		:global(html[data-large-text]) .go {
			display: none;
		}
	}

	/*
	 * In the services pane the deadlines are a row like the services under them: a small chip
	 * (the accent while something is urgent), the name, the summary on one quiet line.
	 */
	.nav {
		gap: 12px;
		/* The height of the sidebar's MyBicocca row, so the pane's first row shares its centre. */
		min-block-size: 44px;
		padding: 2px 10px 2px 6px;
		border-radius: var(--r-md);
		background: none;
		color: var(--text);
		box-shadow: none;
	}

	@media (hover: hover) {
		.nav:not(.current):hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.nav:active {
		transform: none;
	}

	.nav .tile {
		inline-size: 32px;
		block-size: 32px;
		border-radius: var(--r-sm);
		background: var(--container);
		color: var(--accent-text);
	}

	.nav .tile :global(svg) {
		inline-size: 18px;
		block-size: 18px;
	}

	.nav.urgent .tile {
		background: var(--accent);
		color: var(--on-accent);
	}

	.nav .title {
		font: var(--type-ui);
		letter-spacing: normal;
	}

	.nav .caveat {
		padding-inline: 4px;
	}

	/* Two lines at most. */
	.nav .line {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		opacity: 1;
	}

	.nav.current {
		background: var(--container);
		color: var(--on-container);
		box-shadow: none;
	}

	.nav.current .title {
		font-weight: 600;
	}

	.nav.current .line {
		color: inherit;
		opacity: 0.8;
	}

	.current {
		box-shadow:
			var(--inner-light),
			inset 0 0 0 1.5px color-mix(in oklch, var(--accent) 55%, transparent);
	}
</style>
