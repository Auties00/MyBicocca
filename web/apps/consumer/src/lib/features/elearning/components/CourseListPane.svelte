<script lang="ts">
	import IconBooks from '~icons/ph/books';
	import { query } from '#lib/data/query.svelte.ts';
	import { session } from '#lib/data/session.svelte.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { courseSlot } from '#lib/ui/courseSlot.ts';
	import SearchField from '#lib/ui/SearchField.svelte';
	import Skeleton from '#lib/ui/Skeleton.svelte';
	import { activeEditions } from '../choices.svelte.ts';
	import { periodLabel } from '../courseCode.ts';
	import { coursesBeside, toEnrolledCourses, type CourseGroup } from '../courses.ts';
	import { getCourseFiling } from '../filing.svelte.ts';
	import { courseHref } from '../links.ts';
	import { enrolledCoursesQuery } from '../queries.ts';

	interface Props {
		/** The course open beside the pane. */
		current: number;
	}

	let { current }: Props = $props();

	/*
	 * The courses' pane, as Services' is: beside an open course where the area has the room, so
	 * moving to another course takes one click rather than a trip back. Its rows are the page's
	 * cards under All, in the same order: a row opens the edition open now, else the one its card
	 * shows.
	 */
	const courses = query(() => session.current && enrolledCoursesQuery(session.current));
	const filed = getCourseFiling().list(() => courses.data !== undefined);
	let search = $state('');

	const listed = $derived.by(() => {
		if (!courses.data || !filed.settled) return undefined;
		const all = toEnrolledCourses(courses.data, getLocale());
		return coursesBeside(all, current, filed.shelves(all), search);
	});

	function shownEdition(group: CourseGroup) {
		return (
			group.editions.find((edition) => edition.id === current) ??
			group.editions.find((edition) => edition.id === activeEditions.get(group.key)) ??
			group.editions[0]
		);
	}
</script>

<nav class="nav" aria-label={m.elearning_title()}>
	<div class="head">
		<SearchField
			label={m.elearning_search_placeholder_course()}
			placeholder={m.elearning_search_placeholder_course()}
			bind:value={search}
		/>
	</div>
	{#if listed === undefined}
		<div class="items" role="status" aria-busy="true">
			<span class="sr-only">{m.common_loading()}</span>
			{#each { length: 8 }, index (index)}
				<Skeleton height="48px" radius="var(--r-md)" />
			{/each}
		</div>
	{:else}
		<ul class="items" role="list">
			{#each listed as group (group.key)}
				{@const course = shownEdition(group)}
				{@const open = course.id === current}
				<li>
					<a
						class={['item', { current: open }]}
						href={courseHref(course.id)}
						data-course={courseSlot(course.id)}
						aria-current={open ? 'page' : undefined}
					>
						<span class="mark" aria-hidden="true"><IconBooks /></span>
						<span class="text">
							<span class="label" lang="it">{course.fullName}</span>
							<span class="value" translate="no">
								{[
									periodLabel(course.code),
									course.idNumber ?? course.shortName,
									group.editions.length > 1
										? m.elearning_editions_more({ count: group.editions.length - 1 })
										: undefined
								]
									.filter(Boolean)
									.join(' · ')}
							</span>
						</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</nav>

<style>
	.nav {
		display: grid;
		gap: var(--sp-3);
		align-content: start;
	}

	/* The height of the sidebar's MyBicocca row, so the field shares its centre. */
	.head {
		display: grid;
		align-content: center;
		min-block-size: 44px;
	}

	.items {
		display: grid;
		gap: 2px;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.item {
		display: flex;
		align-items: center;
		gap: 12px;
		min-block-size: 48px;
		padding: 6px 10px 6px 6px;
		border-radius: var(--r-md);
		color: var(--text);
		text-decoration: none;
		transition: background-color var(--dur-fast) var(--ease-out);
	}

	@media (hover: hover) {
		.item:not(.current):hover {
			background: var(--state-hover);
			transition-duration: 0s;
		}
	}

	.item.current {
		background: var(--container);
		color: var(--on-container);
	}

	.item:focus-visible {
		outline-offset: -2px;
	}

	/* The course's hue in a small chip, as on its card. */
	.mark {
		display: grid;
		place-items: center;
		flex: none;
		inline-size: 28px;
		block-size: 28px;
		border-radius: var(--r-sm);
		background: var(--course-container);
		color: var(--course-ink);
	}

	.mark :global(svg) {
		inline-size: var(--icon-sm);
		block-size: var(--icon-sm);
	}

	.text {
		display: grid;
		flex: 1;
		min-inline-size: 0;
	}

	.label,
	.value {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.label {
		font: var(--type-ui);
	}

	.current .label {
		font-weight: 600;
	}

	.value {
		color: var(--text-muted);
		font: var(--type-meta);
	}

	.current .value {
		color: inherit;
		opacity: 0.8;
	}
</style>
