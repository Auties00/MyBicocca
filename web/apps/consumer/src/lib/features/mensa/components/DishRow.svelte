<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { CompassAllergen, CompassMenuDish } from '@mybicocca/data-api/compass';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { allergenTip } from '../allergenTip.ts';
	import { dishIllustrationUrl } from '../artwork.ts';
	import {
		dishAllergenSeverity,
		formatDishName,
		isFrozenNotice,
		localizeAllergenLabel,
		realDishImageUrl,
		visibleCaloricInfo
	} from '../model.ts';
	import AllergenIcons from './AllergenIcons.svelte';
	import AllergenWarnings from './AllergenWarnings.svelte';

	interface Props {
		dish: CompassMenuDish;
		courseId?: number;
		/** The person's own allergens: the row says which of them the dish has. */
		allergenIds: readonly number[];
		/** Its details are open beside the list. */
		selected?: boolean;
		/** Why it cannot be ordered here; the row recedes. */
		note?: string;
		/** It cannot be ordered, with or without a reason to read. */
		dimmed?: boolean;
		onopen: () => void;
		/** Buttons at the row's end. */
		actions?: Snippet;
	}

	let {
		dish,
		courseId,
		allergenIds,
		selected = false,
		note,
		dimmed = false,
		onopen,
		actions
	}: Props = $props();

	const names = (items: readonly CompassAllergen[]) =>
		items.map((item) => localizeAllergenLabel(item, getLocale())).join(', ');
	const listed = $derived((dish.majorAllergens ?? []).filter((item) => !isFrozenNotice(item)));
	const severity = $derived(dishAllergenSeverity(dish, allergenIds));
	const cal = $derived(visibleCaloricInfo(dish.caloricIcon, dish.color));
	const photo = $derived(realDishImageUrl(dish.image, true));
	const drawing = $derived(dishIllustrationUrl(dish.id, dish.name, courseId));
</script>

<li
	class="dish"
	class:allergen-warning={severity === 'contains'}
	class:allergen-trace={severity === 'trace'}
	class:selected
	class:dish-unavailable={dimmed}
	data-dish={dish.id}
>
	<button type="button" class="dish-photo" tabindex="-1" aria-hidden="true" onclick={onopen}>
		{#if photo}
			<img
				src={photo}
				alt=""
				loading="lazy"
				decoding="async"
				onerror={(event) => {
					const img = event.currentTarget as HTMLImageElement;
					if (img.src !== drawing) {
						img.classList.add('dish-illustration');
						img.src = drawing;
					}
				}}
			/>
		{:else}
			<img class="dish-illustration" src={drawing} alt="" decoding="async" />
		{/if}
	</button>
	<button type="button" class="dish-name" {@attach allergenTip(names(listed))} onclick={onopen}>
		<strong>{formatDishName(dish.name)}</strong>
		{#if cal || dish.customLetters.length || listed.length}
			<span class="dish-facts">
				{#if cal}<small class="dish-kcal">{cal.text}</small>{/if}
				{#if dish.customLetters.length}
					<small>{dish.customLetters.map((letter) => letter.label).join(' · ')}</small>
				{/if}
				{#if listed.length}<span class="allergen-list"
						><span class="sr-only">{m.mensa_allergens()}:</span><AllergenIcons
							items={listed}
							compact
						/></span
					>{/if}
			</span>
		{/if}
		{#if note}<small class="availability-note">{note}</small>{/if}
		<AllergenWarnings {dish} {allergenIds} />
	</button>
	{#if actions}<div class="dish-actions">{@render actions()}</div>{/if}
</li>

<style>
	.dish {
		display: grid;
		grid-template-columns: 56px minmax(0, 1fr) auto;
		align-items: center;
		gap: 12px;
		padding: 8px 6px 8px 16px;
		overflow: hidden;
		background: var(--row-fill, var(--surface));
		box-shadow: var(--inner-light);
	}
	@media (hover: hover) {
		.dish:hover {
			background: var(--surface-hover);
		}
	}
	.dish.selected {
		background: var(--container);
	}
	/* Over the row's edge, so that its words keep the others' line. */
	.dish.allergen-warning {
		box-shadow: inset 4px 0 0 var(--danger);
	}
	.dish.allergen-trace {
		box-shadow: inset 4px 0 0 var(--warning);
	}
	/*
	 * A dish that cannot be ordered recedes: its picture and actions fade, its words take the muted
	 * ink, which still reads at 4.5:1.
	 */
	.dish.dish-unavailable > .dish-photo,
	.dish.dish-unavailable > .dish-actions {
		opacity: 0.62;
	}
	.dish.dish-unavailable > .dish-name {
		color: var(--text-muted);
	}
	.dish-name {
		display: grid;
		flex: 1;
		min-width: 0;
		gap: 3px;
		padding: var(--sp-1) 0;
		border: 0;
		text-align: start;
		background: transparent;
		color: var(--text);
		font: var(--type-body);
		cursor: pointer;
	}
	/* Whole, however long: who cannot eat something looks for it in the name. */
	.dish-name strong {
		overflow-wrap: anywhere;
		font-weight: 620;
	}
	.dish-photo {
		display: grid;
		place-items: center;
		width: 56px;
		height: 56px;
		padding: 0;
		overflow: hidden;
		border: 0;
		border-radius: var(--r-sm);
		background: var(--surface-sunken);
		cursor: pointer;
	}
	.dish-photo img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 200ms ease;
	}
	.dish-photo .dish-illustration {
		padding: 4px;
		background: var(--container);
		object-fit: contain;
	}
	.dish-photo:hover img {
		transform: scale(1.08);
	}
	.dish-kcal {
		font-variant-numeric: tabular-nums;
	}
	.dish-name small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.availability-note {
		inline-size: fit-content;
		padding: 1px var(--sp-2);
		border-radius: var(--r-xs);
		background: var(--surface-sunken);
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.dish-facts {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 2px var(--sp-2);
	}
	.allergen-list {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--sp-1);
	}
	.dish-actions {
		display: flex;
		gap: 2px;
	}

	/*
	 * Between its picture and its star a dish has a letter's width on a zoomed page, and few words to a
	 * line with large text on a phone: its words go under both.
	 */
	@media (width < 360px) {
		.dish {
			grid-template-columns: 40px minmax(0, 1fr) auto;
			gap: 10px;
		}

		.dish-photo {
			width: 40px;
			height: 40px;
		}
	}

	@media (width < 320px) {
		.dish {
			grid-template-columns: 56px minmax(0, 1fr);
		}

		.dish-name {
			grid-area: 2 / 1 / 3 / -1;
		}

		.dish-actions {
			justify-self: end;
		}
	}

	@media (width < 600px) {
		:global(html[data-large-text]) .dish {
			grid-template-columns: 56px minmax(0, 1fr);
		}

		:global(html[data-large-text]) .dish-name {
			grid-area: 2 / 1 / 3 / -1;
		}

		:global(html[data-large-text]) .dish-actions {
			justify-self: end;
		}
	}
</style>
