<script lang="ts">
	import type { CompassAllergen } from '@mybicocca/data-api/compass';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import {
		dishAllergenMatches,
		dishAllergens,
		localizeAllergenLabel,
		type DetailState,
		type DishAllergens
	} from '../model.ts';

	interface Props {
		/** By its entry in the menu and its own details (dishDetails.svelte.ts). */
		dish: DishAllergens;
		/** The person's own allergens: all the dish holds are named, contained and in traces. */
		allergenIds: readonly number[];
		/** Where the details are asked for: while they are missing, that is said too. */
		details?: DetailState;
	}

	let { dish, allergenIds, details }: Props = $props();

	const matches = $derived(dishAllergenMatches(dish, allergenIds));
	const { allergensMissing } = $derived(dishAllergens(dish));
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
{#if allergenIds.length && details === 'loading'}
	<small class="details">{m.mensa_allergens_checking()}</small>
{:else if allergenIds.length && allergensMissing}
	<small class="details">{m.mensa_allergens_missing()}</small>
{:else if allergenIds.length && details === 'failed'}
	<small class="details">{m.mensa_allergens_menu_only()}</small>
{/if}

<style>
	.details {
		display: block;
		color: var(--text-muted);
		font: var(--type-meta);
	}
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
