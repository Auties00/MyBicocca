<script lang="ts">
	import IconArrowClockwise from '~icons/ph/arrow-clockwise';
	import IconPlus from '~icons/ph/plus';
	import IconStar from '~icons/ph/star';
	import CourseCard from '#lib/features/elearning/components/CourseCard.svelte';
	import CourseFilterBar, {
		type FilterOption
	} from '#lib/features/elearning/components/CourseFilterBar.svelte';
	import { formatNumber } from '#lib/format/numbers.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Button from '#lib/ui/Button.svelte';
	import IconButton from '#lib/ui/IconButton.svelte';
	import Page from '#lib/ui/Page.svelte';
	import PageHeader from '#lib/ui/PageHeader.svelte';
	import PreviewAppShell, { type PreviewShellClass } from './PreviewAppShell.svelte';
	import {
		PREVIEW_COURSE_GROUPS,
		PREVIEW_DEADLINES_BY_COURSE,
		PREVIEW_ELEARNING_NOW
	} from './previewData.ts';

	interface Props {
		sizeClass: PreviewShellClass;
	}

	let { sizeClass }: Props = $props();

	const filterOptions = $derived<FilterOption[]>([
		{ token: 'all', label: m.elearning_filter_all() },
		{ token: 'favourites', label: m.elearning_filter_favourites(), icon: IconStar },
		{ token: 'year:2', label: m.elearning_filter_year({ year: 2 }) },
		{ token: 'year:3', label: m.elearning_filter_year({ year: 3 }) }
	]);

	const courseCount = $derived(
		m.elearning_category_courses({
			count: PREVIEW_COURSE_GROUPS.length,
			shown: formatNumber(PREVIEW_COURSE_GROUPS.length)
		})
	);
</script>

{#snippet filters()}
	<div class="filters">
		<CourseFilterBar
			options={filterOptions}
			value="all"
			label={m.elearning_filter_label()}
			onchange={() => {}}
		/>
	</div>
{/snippet}

{#snippet headerActions()}
	<IconButton
		icon={IconArrowClockwise}
		label={m.common_refresh()}
		variant="outline"
		onclick={() => {}}
	/>
	<Button variant="solid" icon={IconPlus} onclick={() => {}}>
		{m.elearning_add_course()}
	</Button>
{/snippet}

<PreviewAppShell {sizeClass} active="elearning">
	<Page width="dashboard">
		<PageHeader
			title={m.elearning_title()}
			subtitle={courseCount}
			actions={sizeClass === 'expanded' ? headerActions : undefined}
			meta={filters}
			pinMeta
		/>

		<ul class="grid" role="list">
			{#each PREVIEW_COURSE_GROUPS as group (group.key)}
				<li class="cell">
					<CourseCard
						{group}
						deadlines={PREVIEW_DEADLINES_BY_COURSE}
						starred={group.editions[0].moodleFavourite}
						onstar={() => {}}
						now={PREVIEW_ELEARNING_NOW}
					/>
				</li>
			{/each}
		</ul>
	</Page>
</PreviewAppShell>

<style>
	.filters {
		flex: 1;
		min-inline-size: 0;
	}

	/* Exact ElearningPage.svelte 4-row subgrid */
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(100%, 290px), 1fr));
		grid-auto-rows: auto auto auto var(--sp-5);
		column-gap: var(--sp-4);
		margin: 0 0 calc(-1 * var(--sp-5));
		padding: 0;
		list-style: none;
	}

	.cell {
		display: grid;
		grid-row: span 4;
		grid-template-rows: subgrid;
		row-gap: 0;
		min-inline-size: 0;
	}

	/* A card with fewer deadlines keeps its own height rather than stretching to its row-mate's. */
	.cell :global(.body) {
		align-self: start;
	}
</style>
