<script lang="ts" generics="D extends { id: number }">
	import { tick, type Snippet } from 'svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { fadeOverflow } from '#lib/ui/fadeOverflow.ts';
	import FilterChip from '#lib/ui/FilterChip.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';

	interface Course {
		id: number;
		name: string;
		dishes: readonly D[];
	}

	interface Props {
		/** The kinds to choose from, in their order; one without a dish has its chip alone. */
		courses: readonly Course[];
		/** The one kind shown; none shows them all. */
		chosen: number | undefined;
		/** With all kinds shown, how many dishes of each; the rest are one press away. */
		limit?: number;
		/** A dish's `DishRow`. */
		row: Snippet<[D, Course]>;
		/** Between the kinds and the dishes. */
		notice?: Snippet;
		/** With no dish to show. */
		empty: Snippet;
	}

	let { courses, chosen = $bindable(), limit = Infinity, row, notice, empty }: Props = $props();

	let line = $state<HTMLElement>();

	const shown = $derived(
		courses.filter(
			(course) => course.dishes.length > 0 && (chosen === undefined || course.id === chosen)
		)
	);

	/* The row pressed goes with the other kinds: the page goes back to the choice, now on this one. */
	async function showAll(id: number) {
		chosen = id;
		await tick();
		const chip = line?.querySelector<HTMLElement>('[aria-pressed="true"]');
		chip?.focus({ preventScroll: true });
		chip?.scrollIntoView({ block: 'start', inline: 'center' });
	}
</script>

<nav class="course-filter" aria-label={m.mensa_course()} bind:this={line} {@attach fadeOverflow}>
	<FilterChip
		label={m.mensa_all_courses()}
		bind:selected={() => chosen === undefined, () => (chosen = undefined)}
	/>
	{#each courses as course (course.id)}
		<FilterChip
			label={course.name}
			bind:selected={
				() => chosen === course.id, (selected) => (chosen = selected ? course.id : undefined)
			}
		/>
	{/each}
</nav>
{@render notice?.()}
{#if shown.length === 0}
	{@render empty()}
{:else}
	<div class="courses">
		<div class="course-grid" class:multi-col={shown.length > 1}>
			{#each shown as course (course.id)}
				<!-- One dish more stands in the place its "show all" would take. -->
				{@const some =
					chosen === undefined && course.dishes.length > limit + 1
						? course.dishes.slice(0, limit)
						: course.dishes}
				<div class="course">
					<ListGroup title={course.name} size="sm">
						{#snippet actions()}
							<span class="course-count">{course.dishes.length}</span>
						{/snippet}
						{#each some as dish, i (`${dish.id}-${i}`)}
							{@render row(dish, course)}
						{/each}
						{#if some.length < course.dishes.length}
							<li class="more">
								<button
									type="button"
									aria-label={`${m.mensa_show_all({ count: course.dishes.length })}: ${course.name}`}
									onclick={() => showAll(course.id)}
								>
									{m.mensa_show_all({ count: course.dishes.length })}
								</button>
							</li>
						{/if}
					</ListGroup>
				</div>
			{/each}
		</div>
	</div>
{/if}

<style>
	.courses {
		container: courses / inline-size;
	}
	/* One line at every width: it fades where more of it stands, and scrolls. */
	.course-filter {
		display: flex;
		gap: var(--sp-2);
		margin: -4px calc(-1 * var(--gutter));
		padding: 4px var(--gutter);
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scrollbar-width: none;
		mask-image: linear-gradient(
			to right,
			transparent,
			black var(--fade-start, 0px),
			black calc(100% - var(--fade-end, 0px)),
			transparent
		);
	}
	.course-filter::-webkit-scrollbar {
		display: none;
	}
	@media (width >= 600px) {
		.course-filter {
			margin: -4px;
			padding: 4px;
		}
	}
	.course-grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
		align-items: start;
	}
	@container courses (width >= 600px) {
		.course-grid.multi-col {
			display: block;
			columns: 2 280px;
			column-gap: var(--sp-3);
		}
		.course-grid.multi-col .course {
			break-inside: avoid;
			/* Its own room, not a margin: Safari takes the margin over to the next column's top. */
			padding-block-end: var(--sp-3);
		}
	}
	.course {
		min-inline-size: 0;
	}
	.course-count {
		color: var(--text-muted);
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}
	.more {
		background: var(--row-fill, var(--surface));
	}
	.more button {
		inline-size: 100%;
		min-block-size: var(--control-h-lg);
		padding: 8px 16px;
		color: var(--accent-text);
		font: var(--type-ui-strong);
		text-align: start;
	}
	.more button:focus-visible {
		outline-offset: -2px;
	}
	@media (hover: hover) {
		.more button:hover {
			background: var(--surface-hover);
		}
	}
</style>
