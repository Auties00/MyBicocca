<script lang="ts">
	import { untrack } from 'svelte';
	import IconStar from '~icons/ph/star';
	import IconStarFill from '~icons/ph/star-fill';
	import IconTag from '~icons/ph/tag';
	import type { CompassMenuDish } from '@mybicocca/data-api/compass';
	import { m } from '#lib/paraglide/messages.js';
	import Banner from '#lib/ui/Banner.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import SearchField from '#lib/ui/SearchField.svelte';
	import {
		courseRank,
		formatDishName,
		MENSA_ELIGIBILITY_RULES,
		normalizedForSearch,
		shouldHideDishForAllergens,
		stripDishPlaceNote,
		type EligibilityRule
	} from '../model.ts';
	import { CourseFolds } from '../courseFolds.svelte.ts';
	import DishCourses from './DishCourses.svelte';
	import DishRow from './DishRow.svelte';

	interface Props {
		dishes: readonly CompassMenuDish[] | undefined;
		loading: boolean;
		error: unknown;
		retrying: boolean;
		onretry: () => void;
		allergenIds: readonly number[];
		hideMatchingDishes: boolean;
		/** The dish that is open: not hidden under the student's hand once its details name an allergen. */
		openDishId?: number;
		favoriteDishIds: readonly number[];
		canFavorite: boolean;
		ontoggleFavorite: (dish: CompassMenuDish) => void;
		onopenDish: (dish: CompassMenuDish, orderedList: readonly CompassMenuDish[]) => void;
		formatMoney: (value: number) => string;
		formatError: (err: unknown) => string;
	}

	let {
		dishes,
		loading,
		error,
		retrying,
		onretry,
		allergenIds,
		hideMatchingDishes,
		openDishId,
		favoriteDishIds,
		canFavorite,
		ontoggleFavorite,
		onopenDish,
		formatMoney,
		formatError
	}: Props = $props();

	/** Of each kind at first, side by side: 183 dishes made a page 22 windows long. */
	const FEW = 5;

	let rulesOpen = $state(false);
	let searchQuery = $state('');
	const searching = $derived(searchQuery.trim() !== '');
	/** In one column the kinds are an index, all closed; what a search finds is open. */
	const folds = new CourseFolds(() => searching);
	$effect(() => {
		void searchQuery;
		untrack(() => folds.reset());
	});

	function ruleCopy(id: EligibilityRule['id']): { title: string; body: string } {
		switch (id) {
			case 'full':
				return { title: m.mensa_rule_full_title(), body: m.mensa_rule_full_body() };
			case 'reduced':
				return { title: m.mensa_rule_reduced_title(), body: m.mensa_rule_reduced_body() };
			case 'salad':
				return { title: m.mensa_rule_salad_title(), body: m.mensa_rule_salad_body() };
			case 'single':
				return { title: m.mensa_rule_single_title(), body: m.mensa_rule_single_body() };
			case 'box_sandwich':
				return {
					title: m.mensa_rule_box_sandwich_title(),
					body: m.mensa_rule_box_sandwich_body()
				};
			case 'box_pizza':
				return { title: m.mensa_rule_box_pizza_title(), body: m.mensa_rule_box_pizza_body() };
		}
	}

	const searchMatchedDishes = $derived.by(() => {
		const list = dishes ?? [];
		const q = normalizedForSearch(searchQuery);
		return list
			.filter((dish) => !q || normalizedForSearch(stripDishPlaceNote(dish.name)).includes(q))
			.sort((a, b) => {
				const rankDiff = courseRank(a.dishType?.id) - courseRank(b.dishType?.id);
				return rankDiff !== 0 ? rankDiff : a.name.localeCompare(b.name);
			});
	});

	const visibleDishes = $derived(
		searchMatchedDishes.filter(
			(dish) =>
				dish.id === openDishId || !shouldHideDishForAllergens(dish, allergenIds, hideMatchingDishes)
		)
	);

	const hiddenAllergenCount = $derived(searchMatchedDishes.length - visibleDishes.length);

	/** By kind, in the menu's order. */
	const courses = $derived.by(() => {
		const kinds: { id: number; name: string; dishes: CompassMenuDish[] }[] = [];
		for (const dish of visibleDishes) {
			const id = dish.dishType?.id ?? 0;
			const kind = kinds.find((some) => some.id === id);
			if (kind) kind.dishes.push(dish);
			else kinds.push({ id, name: dish.dishType?.name ?? m.mensa_course_other(), dishes: [dish] });
		}
		return kinds.sort((a, b) => courseRank(a.id) - courseRank(b.id));
	});

	/** As they stand on the page, for the way from one dish to the next. */
	const inOrder = $derived(courses.flatMap((course) => course.dishes));
</script>

<div class="catalog-layout">
	<ListGroup label={m.mensa_eligibility_title()}>
		<ListRow
			title={m.mensa_eligibility_title()}
			icon={IconTag}
			iconTone="accent"
			aria-haspopup="dialog"
			onclick={() => (rulesOpen = true)}
		/>
	</ListGroup>

	{#if error && !dishes}
		<ErrorState title={m.mensa_load_failed()} message={formatError(error)} {onretry} {retrying} />
	{:else if loading && !dishes}
		<p class="muted">{m.mensa_loading()}</p>
	{:else}
		<SearchField
			label={m.mensa_catalog_search()}
			placeholder={m.mensa_catalog_search()}
			bind:value={searchQuery}
		/>
		<DishCourses {courses} {folds} limit={searching ? Infinity : FEW}>
			{#snippet notice()}
				{#if hiddenAllergenCount > 0}
					<Banner
						tone="neutral"
						message={m.mensa_allergens_hidden_count({
							hidden: hiddenAllergenCount,
							total: searchMatchedDishes.length
						})}
					/>
				{/if}
			{/snippet}
			{#snippet empty()}
				<EmptyState title={m.mensa_catalog_empty()} body={m.mensa_catalog_empty_hint()} />
			{/snippet}
			{#snippet row(dish, course)}
				{@const saved = favoriteDishIds.includes(dish.id)}
				<DishRow {dish} courseId={course.id} {allergenIds} onopen={() => onopenDish(dish, inOrder)}>
					{#snippet actions()}
						{#if canFavorite}
							<button
								class="icon-action"
								aria-label={`${saved ? m.mensa_unsave_dish() : m.mensa_save_dish()}: ${formatDishName(dish.name)}`}
								onclick={() => ontoggleFavorite(dish)}
								>{#if saved}<IconStarFill style="color:var(--accent-text)" />{:else}<IconStar
									/>{/if}</button
							>
						{/if}
					{/snippet}
				</DishRow>
			{/snippet}
		</DishCourses>
	{/if}
</div>

<Overlay bind:open={rulesOpen} title={m.mensa_eligibility_title()} size="sm">
	<ul class="rules">
		{#each MENSA_ELIGIBILITY_RULES as rule (rule.id)}
			{@const copy = ruleCopy(rule.id)}
			<li>
				<div class="rule-copy">
					<strong>{copy.title}</strong>
					<small>{copy.body}</small>
				</div>
				<span class="rule-price">{formatMoney(rule.priceCents / 100)}</span>
			</li>
		{/each}
	</ul>
	<p class="muted">{m.mensa_eligibility_note()}</p>
</Overlay>

<style>
	.catalog-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
		min-width: 0;
	}
	.rules {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.rules li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-4);
		padding-block: var(--sp-3);
	}
	.rules li + li {
		border-block-start: 1px solid var(--hairline);
	}
	.rule-copy {
		display: grid;
		gap: 2px;
	}
	.rule-copy strong {
		font: var(--type-ui-strong);
	}
	.rule-copy small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.rule-price {
		flex-shrink: 0;
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
	}
	.icon-action {
		display: inline-grid;
		place-items: center;
		min-inline-size: 38px;
		min-block-size: 38px;
		border: 0;
		border-radius: var(--r-sm);
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
	}
	.icon-action:hover {
		background: var(--surface-hover);
		color: var(--text);
	}
	.muted {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-meta);
	}
</style>
