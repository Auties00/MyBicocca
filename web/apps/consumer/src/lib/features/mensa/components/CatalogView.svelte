<script lang="ts">
	import IconStar from '~icons/ph/star';
	import type { CompassAllergen, CompassMenuDish } from '@mybicocca/data-api/compass';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import Banner from '#lib/ui/Banner.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import SearchField from '#lib/ui/SearchField.svelte';
	import SectionHeader from '#lib/ui/SectionHeader.svelte';
	import { dishIllustrationUrl } from '../artwork.ts';
	import {
		courseRank,
		dishAllergenSeverity,
		formatDishName,
		isFrozenNotice,
		localizeAllergenLabel,
		MENSA_ELIGIBILITY_RULES,
		normalizedForSearch,
		realDishImageUrl,
		shouldHideDishForAllergens,
		stripDishPlaceNote,
		visibleCaloricInfo,
		type EligibilityRule
	} from '../model.ts';
	import AllergenIcons from './AllergenIcons.svelte';

	interface Props {
		dishes: readonly CompassMenuDish[] | undefined;
		loading: boolean;
		error: unknown;
		retrying: boolean;
		onretry: () => void;
		allergenIds: readonly number[];
		hideMatchingDishes: boolean;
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
		favoriteDishIds,
		canFavorite,
		ontoggleFavorite,
		onopenDish,
		formatMoney,
		formatError
	}: Props = $props();

	let searchQuery = $state('');
	let selectedCourseId = $state<number | null>(null);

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
			(dish) => !shouldHideDishForAllergens(dish, allergenIds, hideMatchingDishes)
		)
	);

	const hiddenAllergenCount = $derived(searchMatchedDishes.length - visibleDishes.length);

	const courseChips = $derived.by(() => {
		const grouped: Record<number, { id: number; name: string; count: number }> = {};
		for (const dish of visibleDishes) {
			const c = dish.dishType;
			if (!c) continue;
			const existing = grouped[c.id];
			if (existing) existing.count++;
			else grouped[c.id] = { id: c.id, name: c.name, count: 1 };
		}
		if (selectedCourseId !== null && !(selectedCourseId in grouped)) {
			const fallbackCourse = (dishes ?? []).find(
				(d) => d.dishType?.id === selectedCourseId
			)?.dishType;
			if (fallbackCourse) {
				grouped[selectedCourseId] = { id: fallbackCourse.id, name: fallbackCourse.name, count: 0 };
			}
		}
		return Object.values(grouped).sort((a, b) => courseRank(a.id) - courseRank(b.id));
	});

	const filteredByCourse = $derived(
		selectedCourseId === null
			? visibleDishes
			: visibleDishes.filter((dish) => dish.dishType?.id === selectedCourseId)
	);

	function matchedByKind(dish: CompassMenuDish): {
		major: CompassAllergen[];
		trace: CompassAllergen[];
	} {
		const active = new Set(allergenIds);
		if (!active.size) return { major: [], trace: [] };
		return {
			major: dish.majorAllergens.filter((item) => !isFrozenNotice(item) && active.has(item.id)),
			trace: dish.traceAllergens.filter((item) => !isFrozenNotice(item) && active.has(item.id))
		};
	}
</script>

<div class="catalog-layout">
	<section class="panel eligibility-card">
		<SectionHeader title={m.mensa_eligibility_title()} />
		<ul class="rules-grid">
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
	</section>

	<section class="panel catalog-panel">
		<SectionHeader title={m.mensa_catalog_tab()} description={m.mensa_catalog_subtitle()} />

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

			{#if hiddenAllergenCount > 0}
				<Banner
					tone="neutral"
					message={m.mensa_allergens_hidden_count({
						hidden: hiddenAllergenCount,
						total: searchMatchedDishes.length
					})}
				/>
			{/if}

			<nav class="course-filter" aria-label={m.mensa_course()}>
				<button class:active={selectedCourseId === null} onclick={() => (selectedCourseId = null)}>
					{m.mensa_all_courses()} <small>{visibleDishes.length}</small>
				</button>
				{#each courseChips as chip (chip.id)}
					<button
						class:active={selectedCourseId === chip.id}
						onclick={() => (selectedCourseId = chip.id)}
					>
						{chip.name} <small>{chip.count}</small>
					</button>
				{/each}
			</nav>

			{#if filteredByCourse.length === 0}
				<EmptyState title={m.mensa_catalog_empty()} body={m.mensa_catalog_empty_hint()} />
			{:else}
				<ul class="catalog-list">
					{#each filteredByCourse as dish (dish.id)}
						{@const severity = dishAllergenSeverity(dish, allergenIds)}
						{@const matched = matchedByKind(dish)}
						{@const cal = visibleCaloricInfo(dish.caloricIcon, dish.color)}
						{@const fallbackArt = dishIllustrationUrl(dish.id, dish.name, dish.dishType?.id)}
						{@const photoUrl = realDishImageUrl(dish.image, true)}
						{@const isFav = favoriteDishIds.includes(dish.id)}
						<li
							class:allergen-warning={severity === 'contains'}
							class:allergen-trace={severity === 'trace'}
						>
							<button class="catalog-open" onclick={() => onopenDish(dish, filteredByCourse)}>
								<img
									class:is-photo={Boolean(photoUrl)}
									src={photoUrl ?? fallbackArt}
									alt=""
									loading={photoUrl ? 'lazy' : undefined}
									decoding="async"
									onerror={(event) => {
										const img = event.currentTarget as HTMLImageElement;
										if (img.src !== fallbackArt) {
											img.classList.remove('is-photo');
											img.src = fallbackArt;
										}
									}}
								/>
								<span class="catalog-meta">
									<strong>{formatDishName(dish.name)}</strong>
									<span class="meta-line">
										{#if dish.dishType?.name}<small>{dish.dishType.name}</small>{/if}
										{#if cal}
											<small class="dish-kcal">
												{#if cal.color}
													<span class="kcal-dot" style:background={cal.color} aria-hidden="true"
													></span>
												{/if}
												{cal.text}
											</small>
										{/if}
										{#if dish.customLetters.length}
											<small>{dish.customLetters.map((letter) => letter.label).join(' · ')}</small>
										{/if}
									</span>
									{#if matched.major.length}
										<small class="warning-badge contains">
											{m.mensa_allergen_contains({
												list: matched.major
													.map((a) => localizeAllergenLabel(a, getLocale()))
													.join(', ')
											})}
										</small>
									{/if}
									{#if matched.trace.length}
										<small class="warning-badge trace">
											{m.mensa_allergen_traces({
												list: matched.trace
													.map((a) => localizeAllergenLabel(a, getLocale()))
													.join(', ')
											})}
										</small>
									{/if}
									{#if dish.majorAllergens.some((item) => !isFrozenNotice(item))}
										<AllergenIcons
											items={dish.majorAllergens.filter((item) => !isFrozenNotice(item))}
											compact
										/>
									{/if}
								</span>
							</button>
							{#if canFavorite}
								<button
									class="icon-action"
									aria-label={isFav ? m.mensa_unsave_dish() : m.mensa_save_dish()}
									onclick={() => ontoggleFavorite(dish)}
								>
									<IconStar
										style={isFav ? 'color:var(--accent-text);fill:currentColor' : undefined}
									/>
								</button>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</section>
</div>

<style>
	.catalog-layout {
		display: grid;
		gap: var(--sp-5);
		min-width: 0;
	}
	.panel {
		display: grid;
		gap: var(--sp-3);
		padding: var(--sp-5);
		border: 1px solid var(--hairline);
		border-radius: var(--r-lg);
		background: var(--surface-raised);
		min-width: 0;
	}
	.rules-grid {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
		gap: var(--sp-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.rules-grid li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--sp-3);
		padding: var(--sp-3);
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: var(--surface);
	}
	.rule-copy {
		display: grid;
		gap: 2px;
	}
	.rule-copy strong {
		font: var(--type-label);
	}
	.rule-copy small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.rule-price {
		flex-shrink: 0;
		padding: var(--sp-1) var(--sp-2);
		border-radius: var(--r-sm);
		background: var(--container);
		color: var(--accent-text);
		font: var(--type-ui-strong);
		font-variant-numeric: tabular-nums;
	}
	.course-filter {
		display: flex;
		flex-wrap: wrap;
		gap: var(--sp-2);
	}
	.course-filter button {
		display: inline-flex;
		align-items: center;
		gap: var(--sp-2);
		flex: 0 0 auto;
		padding: var(--sp-2) var(--sp-3);
		border: 1px solid var(--hairline);
		border-radius: 999px;
		background: var(--surface);
		color: var(--text-muted);
		font: var(--type-meta);
		cursor: pointer;
	}
	.course-filter button.active {
		border-color: var(--accent);
		background: var(--container);
		color: var(--accent-text);
	}
	.catalog-list {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
		gap: var(--sp-2);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.catalog-list li {
		display: flex;
		align-items: center;
		gap: var(--sp-2);
		padding: var(--sp-2);
		border: 1px solid var(--hairline);
		border-radius: var(--r-md);
		background: var(--surface);
	}
	.catalog-list li.allergen-warning {
		border-inline-start: 3px solid var(--danger);
	}
	.catalog-list li.allergen-trace {
		border-inline-start: 3px solid var(--warning);
	}
	.catalog-open {
		display: flex;
		align-items: center;
		flex: 1;
		min-width: 0;
		gap: var(--sp-3);
		padding: 0;
		border: 0;
		background: transparent;
		color: var(--text);
		text-align: start;
		cursor: pointer;
	}
	.catalog-open img {
		width: 52px;
		height: 52px;
		flex: 0 0 52px;
		border-radius: var(--r-sm);
		background: var(--container);
		object-fit: contain;
		padding: 4px;
	}
	.catalog-open img.is-photo {
		object-fit: cover;
		padding: 0;
	}
	.catalog-meta {
		display: grid;
		gap: 3px;
		min-width: 0;
	}
	.catalog-meta strong {
		font: var(--type-label);
	}
	.catalog-meta small {
		color: var(--text-muted);
		font: var(--type-meta);
	}
	.meta-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--sp-2);
	}
	.dish-kcal {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-variant-numeric: tabular-nums;
	}
	.kcal-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		flex: 0 0 8px;
	}
	.warning-badge {
		inline-size: fit-content;
		max-width: 100%;
		padding: 1px var(--sp-2);
		border-radius: var(--r-xs);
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
	.icon-action {
		display: inline-grid;
		place-items: center;
		min-inline-size: 36px;
		min-block-size: 36px;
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

	@media (width < 320px) {
		.course-filter button {
			flex-shrink: 1;
			min-inline-size: 0;
			max-inline-size: 100%;
			border-radius: var(--r-md);
			text-align: start;
		}
	}
</style>
