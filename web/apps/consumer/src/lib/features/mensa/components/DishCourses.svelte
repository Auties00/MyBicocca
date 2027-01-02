<!--
	Dishes by kind. In one column each kind opens and closes under its name; in two all are open, under a
	line of their names that stays in sight and goes to each.
-->
<script lang="ts" generics="D extends { id: number }">
	import { tick, type Snippet } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import IconArrowsInLineVertical from '~icons/ph/arrows-in-line-vertical';
	import IconArrowsOutLineVertical from '~icons/ph/arrows-out-line-vertical';
	import { m } from '#lib/paraglide/messages.js';
	import Chip from '#lib/ui/Chip.svelte';
	import { fadeOverflow } from '#lib/ui/fadeOverflow.ts';
	import IconButton from '#lib/ui/IconButton.svelte';
	import ListGroup from '#lib/ui/ListGroup.svelte';
	import { reducedMotion } from '#lib/ui/media.ts';
	import { stickyStrip } from '#lib/ui/stickyStrip.ts';
	import { firstColumn, type CourseFolds } from '../courseFolds.svelte.ts';
	import CourseFold from './CourseFold.svelte';

	interface Course {
		id: number;
		name: string;
		dishes: readonly D[];
	}

	interface Props {
		/** The kinds, in their order. */
		courses: readonly Course[];
		folds: CourseFolds;
		/** In two columns, how many dishes of each kind; the rest are one press away. */
		limit?: number;
		/** A dish's `DishRow`. */
		row: Snippet<[D, Course]>;
		/** Between the kinds and the dishes. */
		notice?: Snippet;
		/** With no dish to show. */
		empty: Snippet;
	}

	let { courses, folds, limit = Infinity, row, notice, empty }: Props = $props();

	/** Two or three kinds are opened one by one. */
	const FOLD_FROM = 4;

	let room = $state<HTMLElement>();
	const whole = new SvelteSet<number>();

	const shown = $derived(courses.filter((course) => course.dishes.length > 0));
	const count = $derived(shown.reduce((sum, course) => sum + course.dishes.length, 0));
	const allOpen = $derived(shown.every((course, index) => folds.isOpen(course.id, index)));

	/* One dish more stands in the place its "show all" would take. */
	const few = (course: Course) => (course.dishes.length > limit + 1 ? limit : course.dishes.length);
	/* By what stands there at first: opened whole, a kind leaves the others in their column. */
	const columns = $derived.by(() => {
		const first = firstColumn(shown.map(few));
		return [shown.slice(0, first), shown.slice(first)].filter((column) => column.length > 0);
	});

	const placeOf = (id: number) => room?.querySelector<HTMLElement>(`[data-course="${id}"]`);

	function toggleAll() {
		const open = !allOpen;
		for (const course of shown) folds.set(course.id, open);
	}

	/** Brings a kind under the line of names, and its name to the eye: two of them may stand side by side. */
	function goTo(id: number) {
		const place = placeOf(id);
		const title = place?.querySelector<HTMLElement>('h2');
		if (!place || !title) return;
		const still = reducedMotion.current;
		place.scrollIntoView({ block: 'start', behavior: still ? 'instant' : 'smooth' });
		title.tabIndex = -1;
		title.focus({ preventScroll: true });
		if (!still)
			title.parentElement?.parentElement?.animate([{ background: 'var(--container)' }, {}], 1200);
	}

	/** The button goes: the first dish it brought takes the focus. */
	async function showAll(course: Course) {
		whole.add(course.id);
		await tick();
		const rows = placeOf(course.id)?.querySelectorAll('.rows > li');
		rows?.[few(course)]
			?.querySelector<HTMLElement>('button.dish-name')
			?.focus({ preventScroll: true });
	}
</script>

{#if shown.length === 0}
	{@render notice?.()}
	{@render empty()}
{:else}
	{#if folds.folding}
		{#if shown.length >= FOLD_FROM}
			<div class="toolbar">
				<p class="count">{m.mensa_cart_count({ count })}</p>
				<IconButton
					icon={allOpen ? IconArrowsInLineVertical : IconArrowsOutLineVertical}
					label={allOpen ? m.mensa_collapse_all() : m.mensa_expand_all()}
					onclick={toggleAll}
				/>
			</div>
		{/if}
	{:else if shown.length > 1}
		<div class="strip" data-sticky-join {@attach stickyStrip}>
			<nav class="course-filter" aria-label={m.mensa_course()} {@attach fadeOverflow}>
				{#each shown as course (course.id)}
					<Chip onclick={() => goTo(course.id)}>{course.name}</Chip>
				{/each}
			</nav>
		</div>
	{/if}
	{@render notice?.()}
	<div class="courses" bind:clientWidth={folds.width} bind:this={room}>
		{#if folds.folding}
			<ul class="folds" role="list">
				{#each shown as course, index (course.id)}
					<li>
						<CourseFold
							title={course.name}
							count={course.dishes.length}
							bind:open={() => folds.isOpen(course.id, index), (open) => folds.set(course.id, open)}
						>
							{#each course.dishes as dish, i (`${dish.id}-${i}`)}
								{@render row(dish, course)}
							{/each}
						</CourseFold>
					</li>
				{/each}
			</ul>
		{:else}
			<div class={['columns', { two: columns.length > 1 }]}>
				{#each columns as column, side (side)}
					<div class="column">
						{#each column as course (course.id)}
							{@const some = whole.has(course.id)
								? course.dishes
								: course.dishes.slice(0, few(course))}
							<div class="course" data-course={course.id}>
								<ListGroup title={course.name} size="sm">
									{#snippet actions()}
										<span class="count">{course.dishes.length}</span>
									{/snippet}
									{#each some as dish, i (`${dish.id}-${i}`)}
										{@render row(dish, course)}
									{/each}
									{#if some.length < course.dishes.length}
										<li class="more">
											<button
												type="button"
												aria-label={`${m.mensa_show_all({ count: course.dishes.length })}: ${course.name}`}
												onclick={() => showAll(course)}
											>
												{m.mensa_show_all({ count: course.dishes.length })}
											</button>
										</li>
									{/if}
								</ListGroup>
							</div>
						{/each}
					</div>
				{/each}
			</div>
		{/if}
	</div>
{/if}

<style>
	.courses {
		min-inline-size: 0;
	}

	.toolbar {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		/* The button's own height gives the line its room. */
		margin-block: -6px;
		padding-inline-start: 16px;
	}

	.count {
		margin: 0;
		color: var(--text-muted);
		font: var(--type-ui);
		font-variant-numeric: tabular-nums;
	}

	.strip {
		position: sticky;
		inset-block-start: var(--shell-inset-top);
		z-index: var(--z-sticky);
		min-inline-size: 0;
		margin-block: calc(-1 * var(--sp-2));
		padding-block: var(--sp-2);
		background: var(--bg);
	}

	/* One line at every width: it fades where more of it stands, and scrolls. */
	.course-filter {
		display: flex;
		gap: var(--sp-2);
		margin: -4px;
		padding: 4px;
		overflow-x: auto;
		/* The chips' room for a finger, 2 to 6px below them: a finger drawn up scrolled the row by that, and nothing else. */
		overflow-y: hidden;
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

	.course-filter > :global(*) {
		flex: none;
	}

	.folds {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		align-items: start;
		gap: var(--sp-3);
	}

	.columns.two {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}

	.column {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--sp-3);
	}

	.course {
		min-inline-size: 0;
	}

	.course :global(h2:focus:not(:focus-visible)) {
		outline: none;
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
