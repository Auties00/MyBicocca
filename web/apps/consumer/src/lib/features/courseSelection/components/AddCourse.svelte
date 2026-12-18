<script lang="ts">
	import { tick, untrack } from 'svelte';
	import IconMagnifyingGlass from '~icons/ph/magnifying-glass-duotone';
	import IconPlus from '~icons/ph/plus';
	import { academicYearLabel } from '#lib/data/academicYear.ts';
	import { m } from '#lib/paraglide/messages.js';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import ErrorState from '#lib/ui/ErrorState.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import ListRow from '#lib/ui/ListRow.svelte';
	import Overlay from '#lib/ui/Overlay.svelte';
	import SearchField from '#lib/ui/SearchField.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import type { CourseSelectionController } from '../controller.svelte.ts';
	import { courseName, foundCourseLine } from '../labels.ts';
	import type { CourseYearGroup } from '../plan.ts';
	import type { FoundCourse } from '../search.ts';
	import { CourseSearchController } from '../search.svelte.ts';

	interface Props {
		controller: CourseSelectionController;
		/** The year of the degree the course joins: its academic year is the one searched. */
		group: Pick<CourseYearGroup, 'courseYear' | 'academicYear'>;
		open: boolean;
	}

	let { controller, group, open = $bindable() }: Props = $props();

	/* Read once: the parent keys this component on the year, so each year gets its own search. */
	const { scope, year, courseYear } = untrack(() => ({
		scope: controller.scope,
		year: group.academicYear,
		courseYear: group.courseYear
	}));
	const search =
		scope &&
		new CourseSearchController(
			scope,
			year,
			() => new Set(controller.courses.map((course) => course.code))
		);

	let input = $state<HTMLInputElement>();

	$effect(() => {
		if (open) void tick().then(() => input?.focus());
		else search?.stop();
	});

	function pick(course: FoundCourse) {
		void controller.add(course, courseYear);
		search?.type('');
		open = false;
	}
</script>

<!-- A course of another degree programme, found by name among those offered in the year. -->
<Overlay
	bind:open
	title={m.courses_add_title()}
	subtitle={m.courses_add_subtitle({ year: academicYearLabel(year) })}
	size="md"
>
	{#if search}
		<div class="add">
			<SearchField
				label={m.courses_add_search()}
				bind:value={() => search.text, (text) => search.type(text)}
				bind:input
			/>
			<div class="found" aria-busy={search.searching}>
				{#if search.error}
					<ErrorState message={m.courses_add_error()} onretry={() => search.retry()} />
				{:else if search.result === undefined && search.searching}
					<div class="placeholder" role="status">
						<span class="sr-only">{m.courses_add_searching()}</span>
						{#each [62, 48, 70] as width (width)}
							<div class="placeholder-row" aria-hidden="true">
								<Skeleton variant="text" width="{width}%" />
								<Skeleton variant="text" width="40%" />
							</div>
						{/each}
					</div>
				{:else if search.result === undefined}
					<EmptyState
						title={m.courses_add_hint_title()}
						body={m.courses_add_hint_body()}
						icon={IconMagnifyingGlass}
						tone="neutral"
						size="panel"
					/>
				{:else if search.result.courses.length === 0}
					<EmptyState
						title={m.courses_add_empty_title()}
						body={m.courses_add_empty_body({ year: academicYearLabel(year) })}
						icon={IconMagnifyingGlass}
						tone="neutral"
						size="panel"
					/>
				{:else}
					<div class={['results', { stale: search.searching }]}>
						<ListGroup label={m.courses_add_title()}>
							{#each search.result.courses as course (course.code)}
								{#snippet plus()}
									<IconPlus class="plus" aria-hidden="true" />
								{/snippet}
								<ListRow
									title={courseName(course.name)}
									titleLang="it"
									description={foundCourseLine(course)}
									trailing={plus}
									onclick={() => pick(course)}
								/>
							{/each}
						</ListGroup>
						{#if search.result.more}
							<p class="more">{m.courses_add_more()}</p>
						{/if}
					</div>
				{/if}
			</div>
			<span class="sr-only" aria-live="polite">
				{#if search.result && !search.searching}
					{m.courses_add_results({ count: search.result.courses.length })}
				{/if}
			</span>
		</div>
	{/if}
</Overlay>

<style>
	.add {
		display: grid;
		gap: 16px;
	}

	/* Tall enough for the hint and for a few results, so the sheet doesn't jump between them. */
	.found {
		display: grid;
		align-content: start;
		min-block-size: 240px;
	}

	.results {
		/* Rows on an overlay, whose surface is the rows' own, are tinted apart from it. */
		--row-fill: color-mix(in oklch, var(--bg) 75%, var(--surface));
		display: grid;
		gap: 12px;
		transition: opacity var(--dur-fast) var(--ease-out);
	}

	/* The results of the text before, while those of the new one come. */
	.stale {
		opacity: 0.55;
	}

	.results :global(.plus) {
		inline-size: 18px;
		block-size: 18px;
		color: var(--text-subtle);
	}

	.more {
		color: var(--text-muted);
		font: var(--type-meta);
		letter-spacing: var(--track-meta);
		text-wrap: pretty;
	}

	.placeholder {
		display: grid;
		gap: 2px;
		overflow: hidden;
		border-radius: var(--r-lg);
	}

	.placeholder-row {
		display: grid;
		align-content: center;
		gap: 6px;
		min-block-size: 60px;
		padding: 10px 16px;
		background: color-mix(in oklch, var(--bg) 75%, var(--surface));
	}
</style>
