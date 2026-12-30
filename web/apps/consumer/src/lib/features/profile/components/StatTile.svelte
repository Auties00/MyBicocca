<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import Card from '#lib/ui/Card.svelte';
	import Meter from '#lib/ui/Meter.svelte';
	import Stat from '#lib/ui/Stat.svelte';
	import type { Icon } from '#lib/ui/types.ts';

	interface Props {
		href: ResolvedPathname;
		label: string;
		/** Null when Esse3 has none yet: shown as a dash. */
		value: number | null;
		decimals?: number;
		/** Quiet suffix after the value ("/ 21"). */
		unit?: string;
		/** The tile's one footer line: a short caption, or a progress bar with its faint percentage. */
		footer: { caption: string } | { ratio: number; text: string };
		/** What following the tile does, for screen readers ("Calcola media ipotetica"). */
		action: string;
		icon?: Icon;
		countUp?: string;
	}

	let {
		href,
		label,
		value,
		decimals = 0,
		unit,
		footer: line,
		action,
		icon: Glyph,
		countUp
	}: Props = $props();
</script>

<Card {href} padding="none">
	<div class={['tile', { glyph: Glyph && value !== null }]}>
		<Stat
			layout="tile"
			size="md"
			sans
			{label}
			value={value ?? '—'}
			{decimals}
			unit={value === null ? undefined : unit}
			countUp={value === null ? undefined : countUp}
		>
			{#snippet footer()}
				{#if 'caption' in line}
					<span class="caption">{line.caption}</span>
				{:else}
					<Meter value={line.ratio} max={1} {label} valueText={line.text} hideLabel />
				{/if}
			{/snippet}
		</Stat>
		<span class="sr-only">{action}</span>
		{#if Glyph && value !== null}
			<span class="icon" aria-hidden="true"><Glyph /></span>
		{/if}
	</div>
</Card>

<style>
	.tile {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-block-size: var(--tile-h, 118px);
		padding: var(--tile-pad, 16px);
		container: tile / inline-size;
	}

	.caption {
		overflow: hidden;
		color: var(--text-muted);
		font: var(--type-meta);
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* The calculator stands at the end of the caption's line, which keeps clear of it. */
	.glyph .caption {
		padding-inline-end: 42px;
	}

	.icon {
		position: absolute;
		inset-block-end: var(--tile-pad, 16px);
		inset-inline-end: var(--tile-pad, 16px);
		display: grid;
		place-items: center;
		inline-size: 34px;
		block-size: 34px;
		border-radius: var(--r-sm);
		background: var(--accent);
		color: var(--on-accent);
		box-shadow: var(--inner-light);
		transition: transform var(--dur-spring) var(--spring-pop);
	}

	.icon :global(svg) {
		inline-size: 22px;
		block-size: 22px;
	}

	@media (hover: hover) {
		.tile:hover .icon {
			transform: scale(1.06);
		}
	}

	/* A narrow tile holds "99,46 su 110" and the calculator alone, without its square. */
	@container tile (width < 120px) {
		.glyph .caption {
			padding-inline-end: 24px;
		}

		.icon {
			inline-size: 20px;
			block-size: 20px;
			background: none;
			color: var(--accent-text);
			box-shadow: none;
		}

		.icon :global(svg) {
			inline-size: 20px;
			block-size: 20px;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.icon {
			transition: none;
		}
	}

	/* Up beside the label, where the lines below no longer leave it a corner. */
	:global(html[data-large-text]) .icon {
		inset-block: 8px auto;
		inset-inline-end: 8px;
	}

	:global(html[data-large-text]) .caption {
		white-space: normal;
	}

	:global(html[data-large-text]) .glyph .caption {
		padding-inline-end: 0;
	}

	/* Nor is a caption cut on a phone less than 390 px wide. */
	@media (width < 390px) {
		.caption {
			white-space: normal;
		}
	}
</style>
