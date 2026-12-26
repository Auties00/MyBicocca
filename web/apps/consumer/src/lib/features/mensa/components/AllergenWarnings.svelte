<script lang="ts">
	import type { CompassAllergen, CompassMenuDish } from '@mybicocca/data-api/compass';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { dishAllergenMatches, localizeAllergenLabel } from '../model.ts';

	interface Props {
		dish: Pick<CompassMenuDish, 'majorAllergens' | 'traceAllergens'>;
		/** The person's own allergens: all the dish holds are named, contained and in traces. */
		allergenIds: readonly number[];
	}

	let { dish, allergenIds }: Props = $props();

	const matches = $derived(dishAllergenMatches(dish, allergenIds));
	const names = (items: readonly CompassAllergen[]) =>
		items.map((item) => localizeAllergenLabel(item, getLocale())).join(', ');
</script>

{#if matches.contains.length}
	<small class="warning-badge contains"
		>{m.mensa_allergen_contains({ list: names(matches.contains) })}</small
	>
{/if}
{#if matches.traces.length}
	<small class="warning-badge trace"
		>{m.mensa_allergen_traces({ list: names(matches.traces) })}</small
	>
{/if}

<style>
	.warning-badge {
		display: block;
		inline-size: fit-content;
		max-width: 100%;
		padding: 2px var(--sp-2);
		border-radius: var(--r-xs);
		font: var(--type-meta);
		font-weight: 650;
	}
	.warning-badge.contains {
		background: var(--danger-container);
		color: var(--on-danger-container);
	}
	.warning-badge.trace {
		background: var(--warning-container);
		color: var(--on-warning-container);
	}
</style>
