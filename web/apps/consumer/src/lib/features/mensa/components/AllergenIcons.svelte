<script lang="ts">
	import type { CompassAllergen } from '@mybicocca/data-api/compass';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { tooltip } from '#lib/ui/tooltip.svelte.ts';
	import { allergenIconUrl } from '../artwork.ts';
	import { cleanAllergenLabel, localizeAllergenLabel } from '../model.ts';
	let { items, compact = false }: { items: CompassAllergen[]; compact?: boolean } = $props();
</script>

<span class:compact class="allergen-icons">
	{#each items as item, i (item.id)}
		{@const label = localizeAllergenLabel(item, getLocale()) || cleanAllergenLabel(item.name)}
		<span class="allergen" {@attach compact ? tooltip(label) : undefined}>
			<img
				src={allergenIconUrl(item.id)}
				alt={compact ? `${label}${i < items.length - 1 ? ', ' : ''}` : ''}
				decoding="async"
			/>
			{#if !compact}<span>{label}</span>{/if}
		</span>
	{/each}
</span>

<style>
	.allergen-icons {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
	}
	.allergen {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-1);
		min-height: 26px;
		padding: 2px var(--sp-2);
		border: 1px solid var(--hairline);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.allergen img {
		width: 20px;
		height: 20px;
		object-fit: contain;
	}
	/* Four of them stand beside the calories on a phone. */
	.compact {
		gap: var(--sp-1);
	}
	.compact .allergen {
		min-height: 24px;
		padding: 1px 5px;
	}
	.compact .allergen img {
		width: 17px;
		height: 17px;
	}
</style>
